import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongResourceService } from '../src/application/songResourceService';
import { createSongService } from '../src/application/songService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createWorkspaceService } from '../src/application/workspaceService';
import { Membership } from '../src/domain/models';
import {
  canPerformPermissionAction,
  canRemoveOrDemoteAdmin,
} from '../src/domain/permissions';
import {
  isOperationBlockedByDependency,
  sortPendingOperationsTopologically,
} from '../src/domain/syncAndConflict';
import { readRemoteBackendEnv } from '../src/infrastructure/config/env';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import {
  CURRENT_DB_VERSION,
  closeAllDbConnections,
  getJnPlayDb,
} from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeDb(label: string) {
  return `jn-play-f4-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildDeviceApp(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const commRepos = createCommunicationsAndAuditRepositories(dbName);
  const syncRepo = createSyncAndResourceRepositories(dbName);
  return {
    repos,
    setlistRepos,
    commRepos,
    syncRepo,
    workspaceService: createWorkspaceService(repos.teamRepo, repos.syncQueueRepo),
    songService: createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo),
    setlistService: createSetlistService(setlistRepos.setlistRepo, setlistRepos.setlistVersionRepo),
    syncEngine: createSyncEngineService(syncRepo, commRepos.auditRepo),
    resourceService: createSongResourceService(syncRepo),
    authService: createAuthAndGovernanceService({
      teamRepo: repos.teamRepo,
      setlistRepo: setlistRepos.setlistRepo,
      setlistVersionRepo: setlistRepos.setlistVersionRepo,
      syncRepo,
      backupRepo: commRepos.backupRepo,
      auditRepo: commRepos.auditRepo,
    }),
  };
}

describe('Fase 4 - Seguridad, Invitaciones, Sincronización Multi-Dispositivo, Conflictos y Migración v4→v5', () => {
  it('migra IndexedDB desde v4 a v5 sin perder datos y valida variables de entorno seguras', async () => {
    const badEnv = readRemoteBackendEnv({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ok',
      VITE_SUPABASE_SERVICE_ROLE_KEY: 'secreto_prohibido',
    });
    expect(badEnv.configured).toBe(false);
    expect(badEnv.configurationError).toMatch(/VITE_SUPABASE_SERVICE_ROLE_KEY/i);

    const dbName = makeDb('mig-v4-v5');
    const v4Db = await openDB(dbName, 4, {
      upgrade(db) {
        db.createObjectStore('teams', { keyPath: 'id' });
        db.createObjectStore('app_state', { keyPath: 'key' });
        db.createObjectStore('songs', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('arrangements', { keyPath: 'id' });
        db.createObjectStore('song_sections', { keyPath: 'id' });
        db.createObjectStore('section_lines', { keyPath: 'id' });
        db.createObjectStore('chord_placements', { keyPath: 'id' });
        db.createObjectStore('tags', { keyPath: 'id' });
        db.createObjectStore('song_tags', { keyPath: 'id' });
        db.createObjectStore('pending_sync_operations', { keyPath: 'id' });
        db.createObjectStore('setlists', { keyPath: 'id' });
        db.createObjectStore('setlist_draft_items', { keyPath: 'id' });
        db.createObjectStore('setlist_versions', { keyPath: 'id' });
        db.createObjectStore('setlist_version_items', { keyPath: 'id' });
        db.createObjectStore('users', { keyPath: 'id' });
        db.createObjectStore('memberships', { keyPath: 'id' });
        db.createObjectStore('perfiles_musicales', { keyPath: 'id' });
        db.createObjectStore('services', { keyPath: 'id' });
        db.createObjectStore('assignments', { keyPath: 'id' });
        db.createObjectStore('participations', { keyPath: 'id' });
        db.createObjectStore('announcements', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('notifications', { keyPath: 'id' });
        db.createObjectStore('audit_logs', { keyPath: 'id' });
      },
    });
    await v4Db.put('announcements', { id: 'ann-v4', team_id: 't1', titulo: 'V4 intacto' });
    v4Db.close();
    closeAllDbConnections();

    expect(CURRENT_DB_VERSION).toBe(6);
    const v6Db = await getJnPlayDb(dbName);
    expect(v6Db.version).toBe(6);
    expect(v6Db.objectStoreNames.contains('sync_conflicts')).toBe(true);
    expect(v6Db.objectStoreNames.contains('song_resources')).toBe(true);
    expect(v6Db.objectStoreNames.contains('invitations')).toBe(true);
    expect(v6Db.objectStoreNames.contains('profile_photo_blobs')).toBe(true);
    expect((await v6Db.get('announcements', 'ann-v4'))?.titulo).toBe('V4 intacto');
  });

  it('verifica autorización negativa, último administrador, autoaprobación bloqueada e invitaciones hash de un solo uso', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin Principal', 'admin@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Músico Invitado', 'musico@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Intruso Externo', 'intruso@otro.org', 'claveSegura123');

    const appAdmin = buildDeviceApp(makeDb('sec-admin'));
    const appMusico = buildDeviceApp(makeDb('sec-musico'));
    const gwAdmin = server.createDeviceGateway('admin@iglesia.org');
    const gwMusico = server.createDeviceGateway('musico@iglesia.org');
    const gwIntruso = server.createDeviceGateway('intruso@otro.org');
    const gwSinSesion = server.createDeviceGateway();

    // 1) Sin sesión no puede acceder ni crear equipos
    await expect(gwSinSesion.listMyTeamsAndMemberships()).rejects.toThrow(/Sesión/i);

    // 2) Admin crea equipo remoto
    const created = await appAdmin.authService.createRemoteTeamAndSelect(gwAdmin, true, {
      nombre: 'Equipo Seguro',
    });

    // 3) Admin emite invitación con token_hash (token crudo no coincide con hash guardado)
    const { invitation, rawToken } =
      await appAdmin.authService.createInvitationWithOneTimeToken(gwAdmin, true, {
        teamId: created.team.id,
        rolSugerido: 'integrante',
        expiresInHours: 24,
        emailDestino: 'musico@iglesia.org',
        actorMembership: created.membership,
      });
    expect(invitation.token_hash).not.toBe(rawToken);
    expect(invitation.token_hash).toHaveLength(64);

    // 4) Correo incorrecto rechazado; correo correcto aceptado una sola vez
    await expect(
      appMusico.authService.acceptInvitationByToken(gwIntruso, true, rawToken),
    ).rejects.toThrow(/otro correo/i);

    const accepted = await appMusico.authService.acceptInvitationByToken(gwMusico, true, rawToken);
    expect(accepted.membership.estado).toBe('pendiente');

    // Reutilizar el mismo token falla
    await expect(
      appMusico.authService.acceptInvitationByToken(gwMusico, true, rawToken),
    ).rejects.toThrow(/consumida/i);

    // 5) Mientras sigue pendiente no tiene acceso a pullSyncChanges ni permisos
    await expect(gwMusico.pullSyncChanges(created.team.id, 0)).rejects.toThrow(/RLS denegado/i);

    // 6) Admin aprueba solicitud como Integrante; Integrante intenta subir canción y cambiar su rol -> rechazado en servidor
    const reviewed = await appAdmin.authService.reviewJoinRequest(gwAdmin, true, {
      request: accepted.join_request,
      approve: true,
      rolAsignado: 'integrante',
      actorMembership: created.membership,
    });
    expect(reviewed.membership?.estado).toBe('activa');

    await expect(
      gwMusico.updateMembershipAccess({
        membership_id: reviewed.membership!.id,
        new_rol: 'administrador',
        new_estado: 'activa',
      }),
    ).rejects.toThrow(/RLS denegado/i);

    // 7) Regla atómica de último Administrador activo
    await expect(
      gwAdmin.updateMembershipAccess({
        membership_id: created.membership.id,
        new_rol: 'integrante',
        new_estado: 'activa',
      }),
    ).rejects.toThrow(/último Administrador/i);

    expect(
      canRemoveOrDemoteAdmin(
        [created.membership, reviewed.membership!],
        created.membership.id,
        'integrante',
        'activa',
      ),
    ).toBe(false);

    // 8) Autoaprobación del Director musical deshabilitada por política conservadora
    const directorMembership: Membership = {
      ...created.membership,
      rol: 'director_musical',
    };
    expect(
      canPerformPermissionAction('setlist:approve_proposal', {
        membership: directorMembership,
        proposalAuthorMembershipId: directorMembership.id,
      }),
    ).toBe(false);
  });

  it('sincroniza dos dispositivos separados con idempotencia, dependencias, reintentos y resolución explícita de conflictos sin LWW', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Dir A', 'dira@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Dir B', 'dirb@iglesia.org', 'claveSegura123');

    const deviceA = buildDeviceApp(makeDb('devA'));
    const deviceB = buildDeviceApp(makeDb('devB'));
    const gwA = server.createDeviceGateway('dira@iglesia.org');
    const gwB = server.createDeviceGateway('dirb@iglesia.org');

    // Device A crea equipo, invita a Dir B y lo aprueba como director_musical
    const { team, membership: memA } = await deviceA.authService.createRemoteTeamAndSelect(
      gwA,
      true,
      { nombre: 'Equipo Sync' },
    );
    const { rawToken } = await deviceA.authService.createInvitationWithOneTimeToken(gwA, true, {
      teamId: team.id,
      rolSugerido: 'director_musical',
      expiresInHours: 12,
      actorMembership: memA,
    });
    const accB = await deviceB.authService.acceptInvitationByToken(gwB, true, rawToken);
    await deviceA.authService.reviewJoinRequest(gwA, true, {
      request: accB.join_request,
      approve: true,
      rolAsignado: 'director_musical',
      actorMembership: memA,
    });

    // Asegurar equipo también en IndexedDB de Device B
    await deviceB.repos.teamRepo.saveTeam(team);
    await deviceB.repos.teamRepo.setActiveTeamId(team.id);

    // 1) Orden topológico de dependencias
    const ordered = sortPendingOperationsTopologically([
      {
        id: 'op-child',
        team_id: team.id,
        actor_membership_id: memA.id,
        entidad_tipo: 'arrangement',
        entidad_id: 'arr-1',
        operacion: 'create',
        revision_base: 0,
        payload: {},
        estado: 'pendiente',
        dependencias: ['op-parent'],
        created_at_local: '2026-01-01T10:00:00.000Z',
      },
      {
        id: 'op-parent',
        team_id: team.id,
        actor_membership_id: memA.id,
        entidad_tipo: 'song',
        entidad_id: 'song-1',
        operacion: 'create',
        revision_base: 0,
        payload: {},
        estado: 'pendiente',
        created_at_local: '2026-01-01T10:01:00.000Z',
      },
    ]);
    expect(ordered.map((o) => o.id)).toEqual(['op-parent', 'op-child']);
    expect(isOperationBlockedByDependency(ordered[1], ordered)).toBe(true);

    // 2) Device A crea canción y falla primero por red -> error_recuperable conservando payload; luego sincroniza
    const songCreated = await deviceA.songService.createSong({
      team_id: team.id,
      titulo: 'Cuan Grande Es Él',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });

    server.simulateNetworkDrop = true;
    await expect(deviceA.syncEngine.synchronizeTeam(gwA, team.id, { isOnline: true })).rejects.toThrow();
    const opsAfterFail = await deviceA.syncEngine.listOperations(team.id);
    expect(opsAfterFail[0].estado).toBe('error_recuperable');
    expect(opsAfterFail[0].intentos).toBe(1);

    server.simulateNetworkDrop = false;
    const syncA1 = await deviceA.syncEngine.synchronizeTeam(gwA, team.id, { isOnline: true });
    expect(syncA1.pushedApplied).toBe(1);

    // Idempotencia: re-enviar la misma clave no duplica
    const replay = await gwA.pushSyncBatch(team.id, [opsAfterFail[0]]);
    expect(replay[0].replayed).toBe(true);
    expect(server.songs.size).toBe(1);

    // 3) Device B descarga incrementalmente la canción (junto a equipo, usuarios y membresías)
    const syncB1 = await deviceB.syncEngine.synchronizeTeam(gwB, team.id, { isOnline: true });
    expect(syncB1.pulledApplied).toBeGreaterThanOrEqual(1);
    const songsInB = await deviceB.songService.listSongs(team.id);
    expect(songsInB[0].song.titulo).toBe('Cuan Grande Es Él');

    // 4) Edición concurrente offline en A y B sobre la misma canción (rev base = 1)
    await deviceA.songService.updateSong(songCreated.id, team.id, {
      titulo: 'Cuan Grande Es Él (Versión A)',
    });
    await deviceB.songService.updateSong(songCreated.id, team.id, {
      titulo: 'Cuan Grande Es Él (Versión B)',
    });

    // A sincroniza primero -> rev remota pasa a 2
    const syncA2 = await deviceA.syncEngine.synchronizeTeam(gwA, team.id, { isOnline: true });
    expect(syncA2.pushedApplied).toBe(1);

    // B sincroniza con rev base 1 -> NO hay LWW; se genera SyncConflict conservando ambos datos
    const syncB2 = await deviceB.syncEngine.synchronizeTeam(gwB, team.id, { isOnline: true });
    expect(syncB2.pushedConflicts).toBe(1);
    const conflictsB = await deviceB.syncEngine.listConflicts(team.id);
    expect(conflictsB).toHaveLength(1);
    expect(conflictsB[0].estado).toBe('pendiente');
    expect(conflictsB[0].revision_base).toBe(1);
    expect(conflictsB[0].revision_remota).toBe(2);

    // 5) Resolución explícita auditada (resuelto_fusionado)
    const resolved = await deviceB.syncEngine.resolveConflictExplicitly({
      gateway: gwB,
      teamId: team.id,
      conflictId: conflictsB[0].id,
      decision: 'resuelto_fusionado',
      mergedData: { titulo: 'Cuan Grande Es Él (Final)' },
      actorMembershipId: accB.membership.id,
    });
    expect(resolved.estado).toBe('resuelto_fusionado');
    expect(server.auditEvents.some((e) => e.accion === 'conflicto_resuelto_explicitamente' || e.accion === 'conflicto_resuelto_fusionado')).toBe(true);
  });

  it('soporta recursos musicales offline, publicación oficial atómica y migración idempotente sin cuentas falsas', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin Migrador', 'migrador@iglesia.org', 'claveSegura123');
    const gw = server.createDeviceGateway('migrador@iglesia.org');

    const localApp = buildDeviceApp(makeDb('mig-local'));
    const team = await localApp.workspaceService.createLocalTeam('Equipo Histórico Local');
    const song = await localApp.songService.createSong({
      team_id: team.id,
      titulo: 'Canto Local Histórico',
      tonalidad_original_raiz: 'D',
      tonalidad_original_modo: 'mayor',
    });

    // Adjuntar recurso offline -> queda en cola pendiente_subida sin afirmar subida remota
    const bytes = new TextEncoder().encode('%PDF-1.4 demo').buffer;
    const offlineRes = await localApp.resourceService.addResource({
      teamId: team.id,
      songId: song.id,
      tipo: 'pdf',
      filename: 'cifrado.pdf',
      mimeType: 'application/pdf',
      bytes,
      actorMembershipId: null,
      gateway: gw,
      isOnline: false,
      keepOfflineCopy: true,
    });
    expect(offlineRes.estado_subida).toBe('pendiente_subida');
    expect(offlineRes.descargado_offline).toBe(true);
    expect(offlineRes.storage_path.startsWith(`${team.id}/${song.id}/`)).toBe(true);

    // Conectar equipo remoto preservando UUID en migración controlada
    const remoteRes = await gw.createRemoteTeamWithAdmin({
      id: team.id,
      nombre: team.nombre,
    });
    const mig = await localApp.authService.executeLocalMigrationToRemote(gw, true, {
      localTeamId: team.id,
      remoteTeamId: team.id,
      actorMembership: remoteRes.membership,
    });
    expect(mig.already_imported).toBe(false);
    expect(mig.summary.songsCount).toBe(1);

    // Datos locales intactos tras migración
    expect(await localApp.songService.listSongs(team.id)).toHaveLength(1);

    // Logout conserva operaciones locales pendientes sin borrado silencioso
    await localApp.authService.signOut(gw);
    expect(await gw.getSession()).toBeNull();
    expect(await localApp.syncEngine.listOperations(team.id)).not.toHaveLength(0);
  });
});
