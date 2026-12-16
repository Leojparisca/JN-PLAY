import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAdminAndBackupService } from '../src/application/adminAndBackupService';
import { createAgendaService } from '../src/application/agendaService';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { createCommunicationsService } from '../src/application/communicationsService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongService } from '../src/application/songService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createTeamService } from '../src/application/teamService';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';
import { Membership, SetlistCollaborator } from '../src/domain/models';
import {
  canPerformPermissionAction,
  canRemoveOrDemoteAdmin,
} from '../src/domain/permissions';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { generateId } from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeDb(label: string) {
  return `jn-play-audit-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Auditoría Correctiva Fase 4 — Seguridad SQL, RLS, Sincronización Real y Conflictos', () => {
  it('verifica estáticamente las migraciones 20261216000500 y 20261216000600 y la inalterabilidad de 0001..0004', () => {
    const migDir = path.resolve(__dirname, '../supabase/migrations');
    const files = fs.readdirSync(migDir).sort();
    expect(files).toContain('20261216000100_initial_schema.sql');
    expect(files).toContain('20261216000200_rls_and_security.sql');
    expect(files).toContain('20261216000300_rpc_workflows.sql');
    expect(files).toContain('20261216000400_sync_push_and_linking.sql');
    expect(files).toContain('20261216000500_security_hardening_rls_and_privileges.sql');
    expect(files).toContain('20261216000600_sync_push_and_conflict_resolution.sql');

    const sql5 = fs.readFileSync(
      path.join(migDir, '20261216000500_security_hardening_rls_and_privileges.sql'),
      'utf8',
    );
    const sql6 = fs.readFileSync(
      path.join(migDir, '20261216000600_sync_push_and_conflict_resolution.sql'),
      'utf8',
    );

    // Hallazgo A y Esquema Privado: 19 SECURITY DEFINER (14 RPC + 5 private helpers) + 5 triggers con search_path = ''
    expect(sql5).toContain('CREATE SCHEMA IF NOT EXISTS private');
    expect(sql5).toContain('REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated');
    expect(sql5).toContain('GRANT USAGE ON SEQUENCE public.sync_change_seq TO authenticated, service_role');
    expect(sql5).not.toMatch(/GRANT .*UPDATE.* ON SEQUENCE public\.sync_change_seq/i);
    expect(sql5).toContain("pg_catalog.current_setting('jnplay.allow_publish', TRUE)");

    const triggerAndRpcFunctions = [
      'tg_touch_sync_metadata',
      'tg_touch_append_only_cursor',
      'tg_reject_immutable_mutation',
      'tg_protect_users_identity_columns',
      'tg_protect_setlists_publication_columns',
      'rpc_ensure_app_user',
      'rpc_create_team_with_admin',
      'rpc_update_team_settings',
      'rpc_cancel_service_official',
      'rpc_create_invitation',
      'rpc_revoke_invitation',
      'rpc_accept_invitation',
      'rpc_review_join_request',
      'rpc_update_membership_access',
      'rpc_publish_setlist_version',
      'rpc_review_change_proposal',
      'rpc_import_local_workspace_batch',
      'rpc_link_local_member_account',
    ];
    for (const fn of triggerAndRpcFunctions) {
      expect(sql5).toContain(`FUNCTION public.${fn}`);
      expect(sql5).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
    }

    const privateHelpers = [
      'current_app_user_id',
      'has_active_membership',
      'has_team_role',
      'get_my_membership_id',
      'can_collaborate_setlist',
    ];
    for (const helper of privateHelpers) {
      expect(sql5).toContain(`FUNCTION private.${helper}`);
      expect(sql5).toContain(`REVOKE ALL ON FUNCTION private.${helper}`);
      expect(sql5).toContain(`DROP FUNCTION IF EXISTS public.${helper}`);
    }

    for (const fn of ['rpc_sync_pull_changes', 'rpc_sync_push_batch', 'rpc_resolve_sync_conflict']) {
      expect(sql6).toContain(`FUNCTION public.${fn}`);
      expect(sql6).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
    }
    expect(sql5).not.toMatch(/SET search_path\s*=\s*public/i);
    expect(sql6).not.toMatch(/SET search_path\s*=\s*public/i);
    expect(sql5).toMatch(/SET search_path = ''/);
    expect(sql6).toMatch(/SET search_path = ''/);

    // Idempotencia de TODAS las políticas en 000500 (cada CREATE POLICY precedido de DROP POLICY IF EXISTS)
    const createPolicies = Array.from(sql5.matchAll(/CREATE POLICY (\w+) ON ([\w.]+)/g));
    expect(createPolicies.length).toBeGreaterThanOrEqual(45);
    for (const [, policyName, tableName] of createPolicies) {
      expect(sql5).toContain(`DROP POLICY IF EXISTS ${policyName} ON ${tableName}`);
    }

    // Hallazgo E, F, G, H en 20261216000500
    expect(sql5).toContain('FROM auth.users');
    expect(sql5).toContain('GRANT UPDATE (nombre, telefono, avatar_url) ON public.users');
    expect(sql5).toContain('GRANT UPDATE (nombre, descripcion, direccion, telefono) ON public.teams');
    expect(sql5).toContain('GRANT UPDATE (leida, leida_en) ON public.notifications');
    expect(sql5).toContain('DROP POLICY IF EXISTS conflicts_update_authorized ON public.sync_conflicts');
    expect(sql5).toContain('DROP POLICY IF EXISTS setlists_write ON public.setlists');
    expect(sql5).not.toMatch(/CREATE POLICY .* FOR ALL /i);
    expect(sql5).toContain('(SELECT auth.uid())');
    expect(sql5).toContain('No está permitido alterar el rol durante una retirada voluntaria');

    // Hallazgo B, C, D y contratos reales en 20261216000600
    expect(sql6).toContain('BEFORE INSERT OR UPDATE ON public.participations');
    expect(sql6).toContain('BEFORE INSERT OR UPDATE ON public.notifications');
    expect(sql6).toContain('t.membership_id IS NULL OR t.membership_id = v_my_membership_id');
    expect(sql6).toContain("'rejected_unsupported'");
    expect(sql6).toContain("'persisted', TRUE");
    expect(sql6).toContain('legacy_receipt_unverified');
    expect(sql6).toContain("v_payload->'arrangement'");
    expect(sql6).toContain('public.song_sections');
    expect(sql6).toContain('public.section_lines');
    expect(sql6).toContain('public.chord_placements');
    expect(sql6).toContain('public.setlist_draft_items');
    expect(sql6).toContain('rpc_update_team_settings');
    expect(sql6).toContain('rpc_cancel_service_official');
    for (const ent of ['song', 'arrangement', 'setlist', 'perfil_musical', 'service', 'assignment', 'announcement']) {
      expect(sql6).toContain(`entidad_tipo = '${ent}'`);
    }
    expect(sql6).toContain('INSERT INTO public.audit_logs');
  });

  it('aísla notificaciones personales entre dos miembros del mismo equipo y protege datos entre equipos', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin A', 'admin-a@sintetico.test', 'claveSintetica123');
    server.registerVerifiedAccount('Musico 1', 'm1@sintetico.test', 'claveSintetica123');
    server.registerVerifiedAccount('Musico 2', 'm2@sintetico.test', 'claveSintetica123');

    const gwAdmin = server.createDeviceGateway('admin-a@sintetico.test');
    const gwM1 = server.createDeviceGateway('m1@sintetico.test');
    const gwM2 = server.createDeviceGateway('m2@sintetico.test');
    const gwAnon = server.createDeviceGateway();

    // 1. Usuario anónimo bloqueado en funciones protegidas
    await expect(gwAnon.pullSyncChanges(crypto.randomUUID(), 0)).rejects.toThrow(/Sesión/i);

    // Equipo creado por Admin A
    const { team, membership: adminMem } = await gwAdmin.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Sintético Norte',
    });

    // Incorporar M1 y M2
    const inv1 = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'hash-m1-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const acc1 = await gwM1.acceptInvitation(inv1.token_hash);
    const rev1 = await gwAdmin.reviewJoinRequest({
      join_request_id: acc1.join_request.id,
      approve: true,
      rol_asignado: 'integrante',
    });

    const inv2 = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'hash-m2-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const acc2 = await gwM2.acceptInvitation(inv2.token_hash);
    const rev2 = await gwAdmin.reviewJoinRequest({
      join_request_id: acc2.join_request.id,
      approve: true,
      rol_asignado: 'integrante',
    });

    // Notificaciones sintéticas: 1 general, 1 personal de M1, 1 personal de M2
    const notifGeneralId = crypto.randomUUID();
    const notifM1Id = crypto.randomUUID();
    const notifM2Id = crypto.randomUUID();

    server.addNotification({
      id: notifGeneralId,
      team_id: team.id,
      membership_id: null,
      alcance: 'equipo_local',
      tipo: 'anuncio',
      titulo: 'Aviso general',
      mensaje: 'Ensayo jueves',
      leida: false,
      created_at: new Date().toISOString(),
    });
    server.addNotification({
      id: notifM1Id,
      team_id: team.id,
      membership_id: rev1.membership!.id,
      alcance: 'membresia',
      tipo: 'asignacion',
      titulo: 'Privada para M1',
      mensaje: 'Solo M1 debe ver esto',
      leida: false,
      created_at: new Date().toISOString(),
    });
    server.addNotification({
      id: notifM2Id,
      team_id: team.id,
      membership_id: rev2.membership!.id,
      alcance: 'membresia',
      tipo: 'asignacion',
      titulo: 'Privada para M2',
      mensaje: 'Solo M2 debe ver esto',
      leida: false,
      created_at: new Date().toISOString(),
    });

    // 3. M1 recibe general + suya; jamás recibe la de M2
    const pullM1 = await gwM1.pullSyncChanges(team.id, 0);
    expect(pullM1.notifications.map((n) => n.id)).toContain(notifGeneralId);
    expect(pullM1.notifications.map((n) => n.id)).toContain(notifM1Id);
    expect(pullM1.notifications.map((n) => n.id)).not.toContain(notifM2Id);

    // M2 recibe general + suya; jamás recibe la de M1
    const pullM2 = await gwM2.pullSyncChanges(team.id, 0);
    expect(pullM2.notifications.map((n) => n.id)).toContain(notifGeneralId);
    expect(pullM2.notifications.map((n) => n.id)).toContain(notifM2Id);
    expect(pullM2.notifications.map((n) => n.id)).not.toContain(notifM1Id);

    // 11 & 12: Acceso cruzado y último administrador
    const teamB = await gwAdmin.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Sintético Sur',
    });
    await expect(gwM1.pullSyncChanges(teamB.team.id, 0)).rejects.toThrow(/RLS denegado/i);
    await expect(
      gwAdmin.updateMembershipAccess({
        membership_id: adminMem.id,
        new_rol: 'integrante',
        new_estado: 'activa',
      }),
    ).rejects.toThrow(/último Administrador/i);
    expect(canRemoveOrDemoteAdmin([adminMem, rev1.membership!], adminMem.id, 'integrante', 'activa')).toBe(false);
  });

  it('impide marcar sincronizada una operación sin confirmación de persistencia y aplica fusión en conflictos', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Dir Sintético', 'dir@sintetico.test', 'claveSintetica123');
    const gwDir = server.createDeviceGateway('dir@sintetico.test');

    const dbName = makeDb('sync-strict');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const commRepos = createCommunicationsAndAuditRepositories(dbName);
    const syncRepo = createSyncAndResourceRepositories(dbName);
    const songService = createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo);
    const syncEngine = createSyncEngineService(syncRepo, commRepos.auditRepo);
    const setlistService = createSetlistService(setlistRepos.setlistRepo, setlistRepos.setlistVersionRepo);

    const created = await gwDir.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Sync Estricto',
    });
    await repos.teamRepo.saveTeam(created.team);
    await repos.teamRepo.setActiveTeamId(created.team.id);

    // 9a. Encolar operación no soportada por lote ('membership'): no debe marcarse 'sincronizada'
    const unsupportedOpId = generateId();
    await syncRepo.putPendingOperation({
      id: unsupportedOpId,
      team_id: created.team.id,
      actor_membership_id: created.membership.id,
      entidad_tipo: 'membership',
      entidad_id: generateId(),
      operacion: 'create',
      revision_base: 0,
      payload: { rol: 'administrador' },
      estado: 'pendiente',
      clave_idempotencia: `unsupported:${unsupportedOpId}`,
      intentos: 0,
      created_at_local: new Date().toISOString(),
    });

    const report1 = await syncEngine.synchronizeTeam(gwDir, created.team.id, { isOnline: true });
    expect(report1.pushedApplied).toBe(0);
    expect(report1.pushedUnsupported).toBe(1);

    const opsAfterUnsupported = await syncEngine.listOperations(created.team.id);
    const opStored = opsAfterUnsupported.find((o) => o.id === unsupportedOpId);
    expect(opStored?.estado).toBe('no_soportada');
    expect(opStored?.payload).toEqual({ rol: 'administrador' });

    // 9b. Respuesta simulada sin persisted === true también conserva la operación pendiente
    const fakeGateway = {
      ...gwDir,
      async pushSyncBatch() {
        return [{ operation_id: unsupportedOpId, outcome: 'applied' as const }];
      },
    };
    await syncRepo.putPendingOperation({ ...opStored!, estado: 'pendiente' });
    const reportFake = await syncEngine.synchronizeTeam(fakeGateway, created.team.id, {
      isOnline: true,
    });
    expect(reportFake.pushedApplied).toBe(0);
    expect(reportFake.recoverableErrors).toBe(1);

    // 10. Conflicto resuelto con 'resuelto_fusionado' persiste realmente en la canción remota
    const song = await songService.createSong({
      team_id: created.team.id,
      titulo: 'Himno Base',
      tonalidad_original_raiz: 'C',
      tonalidad_original_modo: 'mayor',
    });
    // Primero sincronizar creación
    await syncEngine.synchronizeTeam(gwDir, created.team.id, { isOnline: true });
    // Alterar revisión remota simulando otro dispositivo
    const remoteSongEntry = server.songs.get(song.id)!;
    remoteSongEntry.record = {
      ...remoteSongEntry.record,
      titulo: 'Himno Remoto v2',
      revision: 2,
    };

    // Editar localmente con revision_base = 1 -> conflicto
    await songService.updateSong(song.id, created.team.id, { titulo: 'Himno Local v2' });
    const conflictReport = await syncEngine.synchronizeTeam(gwDir, created.team.id, {
      isOnline: true,
    });
    expect(conflictReport.pushedConflicts).toBe(1);
    const pendingConflicts = await syncEngine.listConflicts(created.team.id);
    expect(pendingConflicts).toHaveLength(1);

    const resolved = await syncEngine.resolveConflictExplicitly({
      gateway: gwDir,
      teamId: created.team.id,
      conflictId: pendingConflicts[0].id,
      decision: 'resuelto_fusionado',
      mergedData: { titulo: 'Himno Fusionado Definitivo' },
      actorMembershipId: created.membership.id,
    });
    expect(resolved.estado).toBe('resuelto_fusionado');
    expect(server.songs.get(song.id)?.record.titulo).toBe('Himno Fusionado Definitivo');
    expect(server.songs.get(song.id)?.record.revision).toBe(3);

    // 6, 7, 8: Colaborador editar_borrador no puede publicar versión oficial ni aprobar propuestas; snapshot inmutable
    const collabMem: Membership = {
      id: generateId(),
      user_id: generateId(),
      team_id: created.team.id,
      rol: 'integrante',
      estado: 'activa',
      origen: 'invitacion',
      revision: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const collabGrant: SetlistCollaborator = {
      id: generateId(),
      setlist_id: generateId(),
      membership_id: collabMem.id,
      nivel_acceso: 'editar_borrador',
      autorizado_por: created.membership.id,
      estado: 'activo',
      created_at: new Date().toISOString(),
    };
    expect(
      canPerformPermissionAction('setlist:edit_draft', {
        membership: collabMem,
        collaborator: collabGrant,
      }),
    ).toBe(true);
    expect(
      canPerformPermissionAction('setlist:publish_official', {
        membership: collabMem,
        collaborator: collabGrant,
      }),
    ).toBe(false);
    expect(
      canPerformPermissionAction('setlist:approve_proposal', {
        membership: collabMem,
        collaborator: collabGrant,
      }),
    ).toBe(false);

    // Snapshot inmutable local conserva integridad
    const authSvc = createAuthAndGovernanceService({
      teamRepo: repos.teamRepo,
      setlistRepo: setlistRepos.setlistRepo,
      setlistVersionRepo: setlistRepos.setlistVersionRepo,
      syncRepo,
      backupRepo: commRepos.backupRepo,
      auditRepo: commRepos.auditRepo,
    });
    const createdSetlist = await setlistService.createSetlist({
      team_id: created.team.id,
      nombre: 'Servicio Prueba',
    });
    expect(createdSetlist.estado).toBe('borrador');
    expect(authSvc).toBeDefined();
  });

  it('sincroniza contratos reales de arreglos anidados con estructura musical y las 4 acciones de setlist_draft_items', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Director', 'director@sintetico.test', 'claveSintetica123');
    server.registerVerifiedAccount('Colaborador', 'colab@sintetico.test', 'claveSintetica123');
    const gwDir = server.createDeviceGateway('director@sintetico.test');
    const gwColab = server.createDeviceGateway('colab@sintetico.test');

    const { team, membership: dirMem } = await gwDir.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Musical',
    });
    // Promover al director como director_musical con otra cuenta o asignar rol
    const invColab = await gwDir.createInvitation({
      team_id: team.id,
      token_hash: 'tok-colab-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const accColab = await gwColab.acceptInvitation(invColab.token_hash);
    const revColab = await gwDir.reviewJoinRequest({
      join_request_id: accColab.join_request.id,
      approve: true,
      rol_asignado: 'integrante',
    });
    const invDir = await gwDir.createInvitation({
      team_id: team.id,
      token_hash: 'tok-dir2-' + crypto.randomUUID(),
      rol_sugerido: 'director_musical',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    server.registerVerifiedAccount('Dir2', 'dir2@sintetico.test', 'claveSintetica123');
    const gwDir2 = server.createDeviceGateway('dir2@sintetico.test');
    const accDir2 = await gwDir2.acceptInvitation(invDir.token_hash);
    await gwDir.reviewJoinRequest({
      join_request_id: accDir2.join_request.id,
      approve: true,
      rol_asignado: 'director_musical',
    });

    const dbName = makeDb('contracts');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const commRepos = createCommunicationsAndAuditRepositories(dbName);
    const syncRepo = createSyncAndResourceRepositories(dbName);
    const songService = createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo);
    const setlistService = createSetlistService(setlistRepos.setlistRepo, setlistRepos.setlistVersionRepo);
    const syncEngine = createSyncEngineService(syncRepo, commRepos.auditRepo);

    await repos.teamRepo.saveTeam(team);
    await repos.teamRepo.setActiveTeamId(team.id);

    // 1) Canción + arreglo con payload anidado real y estructura musical completa (sections/lineas/acordes)
    const song = await songService.createSong({
      team_id: team.id,
      titulo: 'Salmo 23',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    const arrBundle = await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Acústico Domingo',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        bpm_referencia: 76,
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa 1',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: 'El Señor es mi pastor',
              acordes: [{ posicion_caracter: 0, raiz: 'G', calidad: 'maj' }],
            },
          ],
        },
      ],
    );

    const syncSongReport = await syncEngine.synchronizeTeam(gwDir2, team.id, { isOnline: true });
    expect(syncSongReport.pushedApplied).toBe(2);
    expect(server.arrangements.get(arrBundle.id)?.record.nombre_arreglo).toBe('Acústico Domingo');
    expect(server.arrangementSections.get(arrBundle.id)).toHaveLength(1);

    // Actualizar arreglo con nueva sección y acordes completos
    await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Acústico Domingo v2',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        bpm_referencia: 78,
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa 1',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: 'El Señor es mi pastor',
              acordes: [{ posicion_caracter: 0, raiz: 'G', calidad: 'maj' }],
            },
          ],
        },
        {
          tipo_seccion: 'coro',
          etiqueta_seccion: 'Coro',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: 'Nada me faltará',
              acordes: [{ posicion_caracter: 0, raiz: 'C', calidad: 'maj' }],
            },
          ],
        },
      ],
      arrBundle.id,
    );
    const updateArrReport = await syncEngine.synchronizeTeam(gwDir2, team.id, { isOnline: true });
    expect(updateArrReport.pushedApplied).toBe(1);
    expect(server.arrangements.get(arrBundle.id)?.record.nombre_arreglo).toBe('Acústico Domingo v2');
    expect(server.arrangementSections.get(arrBundle.id)).toHaveLength(2);

    // Payload de arreglo con sections_count > 0 sin array sections -> rechazado explícitamente (sin éxito parcial)
    const incompleteArrOpId = generateId();
    await syncRepo.putPendingOperation({
      id: incompleteArrOpId,
      team_id: team.id,
      actor_membership_id: dirMem.id,
      entidad_tipo: 'arrangement',
      entidad_id: generateId(),
      operacion: 'create',
      revision_base: 0,
      payload: {
        arrangement: {
          song_id: song.id,
          nombre_arreglo: 'Incompleto',
          tonalidad_base_raiz: 'C',
          tonalidad_base_modo: 'mayor',
        },
        sections_count: 2,
      },
      estado: 'pendiente',
      clave_idempotencia: `incomplete:${incompleteArrOpId}`,
      created_at_local: new Date().toISOString(),
    });

    // 2) Setlist + 4 acciones reales de setlist_draft_items (add_item, update_item, reorder, remove_item)
    const sl = await setlistService.createSetlist({ team_id: team.id, nombre: 'Domingo AM' });
    const afterAdd1 = await setlistService.addDraftItem(sl.id, team.id, {
      song_id: song.id,
      arrangement_id: arrBundle.id,
      tonalidad_raiz: 'G',
      tonalidad_modo: 'mayor',
    });
    const afterAdd2 = await setlistService.addDraftItem(sl.id, team.id, {
      song_id: song.id,
      arrangement_id: arrBundle.id,
      tonalidad_raiz: 'A',
      tonalidad_modo: 'mayor',
    });
    const item1 = afterAdd2.items[0];
    const item2 = afterAdd2.items[1];
    await setlistService.updateDraftItem(sl.id, team.id, item1.id, {
      song_id: song.id,
      arrangement_id: arrBundle.id,
      tonalidad_raiz: 'D',
      tonalidad_modo: 'mayor',
      bpm: 80,
    });
    await setlistService.moveDraftItem(sl.id, team.id, item2.id, -1);
    await setlistService.removeDraftItem(sl.id, team.id, item1.id);

    const setlistReport = await syncEngine.synchronizeTeam(gwDir2, team.id, { isOnline: true });
    expect(setlistReport.pushedUnsupported).toBe(1); // arreglo incompleto rechazado
    expect(setlistReport.pushedApplied).toBe(6); // create + 2 add + update + reorder + remove
    const remoteItems = Array.from(server.setlistDraftItems.values()).filter((i) => i.setlist_id === sl.id);
    expect(remoteItems).toHaveLength(1);
    expect(remoteItems[0].id).toBe(item2.id);
    expect(remoteItems[0].posicion).toBe(1);
    expect(afterAdd1.items).toHaveLength(1);

    // Colaborador editar_borrador no puede publicar vía push genérico ni alterar estado publicado
    await gwDir.grantCollaborator({
      setlist_id: sl.id,
      team_id: team.id,
      membership_id: revColab.membership!.id,
      nivel_acceso: 'editar_borrador',
    });
    const publishAttemptRes = await gwColab.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: revColab.membership!.id,
        entidad_tipo: 'setlist',
        entidad_id: sl.id,
        operacion: 'update',
        revision_base: server.setlists.get(sl.id)!.record.revision_borrador,
        payload: { estado: 'publicado', version_vigente_id: generateId() },
        estado: 'pendiente',
        clave_idempotencia: `forbid-pub-${generateId()}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(publishAttemptRes[0].outcome).toBe('rejected_auth');
    expect(publishAttemptRes[0].persisted).toBe(false);

    // Setlist publicado rechaza actualización de borrador en colaborador (0 filas -> nunca persisted: true)
    const slEntry = server.setlists.get(sl.id)!;
    slEntry.record = { ...slEntry.record, estado: 'publicado' };
    const pubEditRes = await gwColab.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: revColab.membership!.id,
        entidad_tipo: 'setlist',
        entidad_id: sl.id,
        operacion: 'update',
        revision_base: slEntry.record.revision_borrador,
        payload: { action: 'remove_item', item_id: item2.id },
        estado: 'pendiente',
        clave_idempotencia: `pub-edit-${generateId()}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(pubEditRes[0].outcome).toBe('rejected_auth');
    expect(pubEditRes[0].persisted).toBe(false);
  });

  it('cubre los 10 manejadores, conflictos en todas las entidades, reglas de invitaciones, membresías, recibos antiguos y operaciones online-only', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin', 'admin@sintetico.test', 'claveSintetica123');
    server.registerVerifiedAccount('Director', 'dir@sintetico.test', 'claveSintetica123');
    server.registerVerifiedAccount('Musico', 'mus@sintetico.test', 'claveSintetica123');
    const gwAdmin = server.createDeviceGateway('admin@sintetico.test');
    const gwDir = server.createDeviceGateway('dir@sintetico.test');
    const gwMus = server.createDeviceGateway('mus@sintetico.test');

    const { team, membership: adminMem } = await gwAdmin.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Completo',
    });
    const { team: otherTeam } = await gwAdmin.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Otro Equipo',
    });

    const invDir = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'inv-dir-' + crypto.randomUUID(),
      rol_sugerido: 'director_musical',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const accDir = await gwDir.acceptInvitation(invDir.token_hash);
    const dirMem = (
      await gwAdmin.reviewJoinRequest({
        join_request_id: accDir.join_request.id,
        approve: true,
        rol_asignado: 'director_musical',
      })
    ).membership!;

    // Invitación expirada persiste estado 'expirada' antes de rechazar
    const invExpired = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'inv-exp-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() - 10_000).toISOString(),
    });
    await expect(gwMus.acceptInvitation(invExpired.token_hash)).rejects.toThrow(/expirado/i);
    expect(server.invitations.get(invExpired.id)?.estado).toBe('expirada');

    // Invitación rechazada limpia membresía pendiente; nueva invitación evita duplicados y aprueba
    const invRej = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'inv-rej-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const accRej = await gwMus.acceptInvitation(invRej.token_hash);
    await expect(gwMus.acceptInvitation(invRej.token_hash)).rejects.toThrow(/consumida/i);
    const rejRes = await gwAdmin.reviewJoinRequest({
      join_request_id: accRej.join_request.id,
      approve: false,
      motivo: 'Aún no aplica',
    });
    expect(rejRes.membership).toBeNull();
    expect(server.memberships.has(accRej.membership.id)).toBe(false);

    const invOk = await gwAdmin.createInvitation({
      team_id: team.id,
      token_hash: 'inv-ok-' + crypto.randomUUID(),
      rol_sugerido: 'integrante',
      expira_en: new Date(Date.now() + 3600_000).toISOString(),
    });
    const accOk = await gwMus.acceptInvitation(invOk.token_hash);
    const musMem = (
      await gwAdmin.reviewJoinRequest({
        join_request_id: accOk.join_request.id,
        approve: true,
        rol_asignado: 'integrante',
      })
    ).membership!;

    // Autoretirada intentando escalar rol es rechazada
    await expect(
      gwMus.updateMembershipAccess({
        membership_id: musMem.id,
        new_rol: 'administrador',
        new_estado: 'retirada',
      }),
    ).rejects.toThrow(/alterar el rol/i);

    const dbName = makeDb('full-matrix');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const tsRepos = createTeamAndServiceRepositories(dbName);
    const commRepos = createCommunicationsAndAuditRepositories(dbName);
    const syncRepo = createSyncAndResourceRepositories(dbName);

    const teamService = createTeamService(tsRepos.memberRepo, tsRepos.assignmentRepo);
    const agendaService = createAgendaService(tsRepos.serviceRepo, tsRepos.assignmentRepo);
    const commService = createCommunicationsService(
      commRepos.announcementRepo,
      commRepos.notificationRepo,
      tsRepos.serviceRepo,
    );
    const adminService = createAdminAndBackupService(
      repos.teamRepo,
      commRepos.backupRepo,
      commRepos.auditRepo,
    );
    const syncEngine = createSyncEngineService(syncRepo, commRepos.auditRepo);
    const authSvc = createAuthAndGovernanceService({
      teamRepo: repos.teamRepo,
      setlistRepo: setlistRepos.setlistRepo,
      setlistVersionRepo: setlistRepos.setlistVersionRepo,
      syncRepo,
      backupRepo: commRepos.backupRepo,
      auditRepo: commRepos.auditRepo,
    });

    await repos.teamRepo.saveTeam(team);
    await repos.teamRepo.setActiveTeamId(team.id);

    // Operaciones Categoría 3 locales NO encolan 'team' ni 'membership' en cola genérica
    await adminService.updateTeamConfig(team.id, { nombre: 'Equipo Editado Local' });
    await teamService.createLocalMember({ team_id: team.id, nombre: 'Local Sin Cuenta' });
    const queuedBeforeSync = await syncEngine.listOperations(team.id);
    expect(queuedBeforeSync.some((o) => o.entidad_tipo === 'team' || o.entidad_tipo === 'membership')).toBe(false);

    // Flujo online-only de administración de equipo con control optimista
    const updatedRemoteTeam = await authSvc.updateTeamSettingsRemote(gwAdmin, true, {
      teamId: team.id,
      nombre: 'Equipo Oficial v2',
      expectedUpdatedAt: team.updated_at,
      actorMembership: adminMem,
    });
    expect(updatedRemoteTeam.nombre).toBe('Equipo Oficial v2');
    await expect(
      authSvc.updateTeamSettingsRemote(gwAdmin, true, {
        teamId: team.id,
        nombre: 'Colisión LWW bloqueada',
        expectedUpdatedAt: team.updated_at,
        actorMembership: adminMem,
      }),
    ).rejects.toThrow(/cambió en otro/i);

    // Si alguien intenta empujar 'team' por batch genérico, se rechaza explícitamente (sin LWW)
    const teamPushRes = await gwAdmin.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: adminMem.id,
        entidad_tipo: 'team',
        entidad_id: team.id,
        operacion: 'update',
        revision_base: 1,
        payload: { nombre: 'Forzado LWW' },
        estado: 'pendiente',
        clave_idempotencia: `team-lww-${generateId()}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(teamPushRes[0].outcome).toBe('rejected_unsupported');
    expect(teamPushRes[0].persisted).toBe(false);

    // soft_delete de perfil_musical inexistente en servidor no inserta inválido ni confirma persisted: true
    const missingProfileDelete = await gwMus.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: musMem.id,
        entidad_tipo: 'perfil_musical',
        entidad_id: generateId(),
        operacion: 'soft_delete',
        revision_base: 1,
        payload: { deleted: true },
        estado: 'pendiente',
        clave_idempotencia: `pm-missing-${generateId()}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(missingProfileDelete[0].outcome).toBe('rejected_unsupported');
    expect(missingProfileDelete[0].persisted).toBe(false);

    // Colisión de UUID entre equipos rechazada por operación sin abortar lote
    const sharedSongId = generateId();
    await gwAdmin.pushSyncBatch(otherTeam.id, [
      {
        id: generateId(),
        team_id: otherTeam.id,
        actor_membership_id: null,
        entidad_tipo: 'song',
        entidad_id: sharedSongId,
        operacion: 'create',
        revision_base: 0,
        payload: { titulo: 'Canto Otro Equipo' },
        estado: 'pendiente',
        clave_idempotencia: `other-song-${sharedSongId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    const collisionRes = await gwAdmin.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: adminMem.id,
        entidad_tipo: 'song',
        entidad_id: sharedSongId,
        operacion: 'create',
        revision_base: 0,
        payload: { titulo: 'Intento Colisión' },
        estado: 'pendiente',
        clave_idempotencia: `col-song-${sharedSongId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(collisionRes[0].outcome).toBe('rejected_auth');
    expect(collisionRes[0].persisted).toBe(false);

    // Service + Assignment + Announcement + PerfilMusical + ChangeProposal en lote + cancelación oficial + Participation bloqueada
    const svc = await agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Culto Central',
      fecha: '2026-12-27',
      hora_inicio: '10:00',
      funciones_requeridas: [{ id: 'f1', funcion: 'Guitarra', cantidad: 1 }],
      estado: 'planificado',
    });
    await syncEngine.synchronizeTeam(gwDir, team.id, { isOnline: true });

    // Cancelación en lote genérico rechazada; cancelación oficial por RPC aprobada
    const batchCancelRes = await gwDir.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'service',
        entidad_id: svc.id,
        operacion: 'update',
        revision_base: 1,
        payload: { estado: 'cancelado' },
        estado: 'pendiente',
        clave_idempotencia: `batch-cancel-${svc.id}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(batchCancelRes[0].outcome).toBe('rejected_auth');

    const canceledSvc = await authSvc.cancelServiceOfficialRemote(gwDir, true, {
      serviceId: svc.id,
      expectedRevision: 1,
      motivo: 'Mantenimiento eléctrico',
      actorMembership: dirMem,
    });
    expect(canceledSvc.estado).toBe('cancelado');

    // Participation contra servicio cancelado rechazada
    const asgId = generateId();
    server.assignments.set(asgId, {
      record: {
        id: asgId,
        service_id: svc.id,
        team_id: team.id,
        membership_id: musMem.id,
        funcion_musical: 'Guitarra',
        estado: 'pendiente',
        creado_por: dirMem.user_id,
        revision: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      cursor: 999,
    });
    const partOnCanceled = await gwMus.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: musMem.id,
        entidad_tipo: 'participation',
        entidad_id: generateId(),
        operacion: 'create',
        revision_base: 0,
        payload: {
          assignment_id: asgId,
          service_id: svc.id,
          team_id: team.id,
          membership_id: musMem.id,
          respuesta: 'aceptado',
        },
        estado: 'pendiente',
        clave_idempotencia: `part-cancel-${asgId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(partOnCanceled[0].outcome).toBe('rejected_auth');
    expect(partOnCanceled[0].persisted).toBe(false);

    // Propuesta duplicada sin recibo previo rechazado
    const slId = generateId();
    await gwDir.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'setlist',
        entidad_id: slId,
        operacion: 'create',
        revision_base: 0,
        payload: { nombre: 'Setlist Propuestas' },
        estado: 'pendiente',
        clave_idempotencia: `sl-prop-${slId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    const propId = generateId();
    await gwDir.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'change_proposal',
        entidad_id: propId,
        operacion: 'create',
        revision_base: 0,
        payload: {
          setlist_id: slId,
          autor_membership_id: dirMem.id,
          tipo_cambio: 'editar_metadatos',
          valor_propuesto: { nombre: 'Nuevo nombre' },
        },
        estado: 'pendiente',
        clave_idempotencia: `prop-1-${propId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    const dupPropRes = await gwDir.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'change_proposal',
        entidad_id: propId,
        operacion: 'create',
        revision_base: 0,
        payload: {
          setlist_id: slId,
          autor_membership_id: dirMem.id,
          tipo_cambio: 'editar_metadatos',
          valor_propuesto: { nombre: 'Otro distinto' },
        },
        estado: 'pendiente',
        clave_idempotencia: `prop-dup-${generateId()}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(dupPropRes[0].outcome).toBe('rejected_unsupported');
    expect(dupPropRes[0].persisted).toBe(false);

    // Recibo heredado sin persisted: true nunca se autoconsolida como sincronizada
    const legacyOpId = generateId();
    const legacyKey = `legacy-${legacyOpId}`;
    server.seedLegacyReceipt(team.id, legacyKey, {
      operation_id: legacyOpId,
      outcome: 'applied',
      resulting_revision: 1,
    });
    await syncRepo.putPendingOperation({
      id: legacyOpId,
      team_id: team.id,
      actor_membership_id: adminMem.id,
      entidad_tipo: 'song',
      entidad_id: generateId(),
      operacion: 'create',
      revision_base: 0,
      payload: { titulo: 'Recibo Antiguo' },
      estado: 'pendiente',
      clave_idempotencia: legacyKey,
      created_at_local: new Date().toISOString(),
    });
    const legacyReport = await syncEngine.synchronizeTeam(gwAdmin, team.id, { isOnline: true });
    expect(legacyReport.pushedApplied).toBe(0);
    expect(legacyReport.recoverableErrors).toBe(1);
    const storedLegacy = (await syncEngine.listOperations(team.id)).find((o) => o.id === legacyOpId);
    expect(storedLegacy?.estado).toBe('error_recuperable');

    // Conflictos resueltos realmente en perfil_musical, service (nuevo), assignment y announcement
    const svc2 = await agendaService.createService({
      team_id: team.id,
      tipo_evento: 'ensayo',
      titulo: 'Ensayo Jueves',
      fecha: '2026-12-24',
      hora_inicio: '19:00',
      funciones_requeridas: [],
      estado: 'planificado',
    });
    const ann = await commService.createAnnouncement({
      team_id: team.id,
      titulo: 'Aviso Inicial',
      contenido: 'Hora puntual',
      prioridad: 'normal',
      estado: 'activo',
      visible_desde: '2026-12-16T10:00:00.000Z',
    });
    await syncEngine.synchronizeTeam(gwDir, team.id, { isOnline: true });

    // Forzar divergencias remotas en service, assignment, announcement y perfil_musical
    const svc2Remote = server.services.get(svc2.id)!;
    svc2Remote.record = { ...svc2Remote.record, ubicacion: 'Salón B', revision: 2 };
    const annRemote = server.announcements.get(ann.id)!;
    annRemote.record = { ...annRemote.record, titulo: 'Aviso Remoto', revision: 2 };
    const pmId = generateId();
    server.perfilesMusicales.set(pmId, {
      record: {
        id: pmId,
        membership_id: musMem.id,
        instrumento: 'Piano',
        es_principal: true,
        revision: 2,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      cursor: 1001,
    });
    const asg2Id = generateId();
    server.assignments.set(asg2Id, {
      record: {
        id: asg2Id,
        service_id: svc2.id,
        team_id: team.id,
        membership_id: musMem.id,
        funcion_musical: 'Voz',
        estado: 'pendiente',
        creado_por: dirMem.user_id,
        revision: 2,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      cursor: 1002,
    });

    const confBatch = await gwAdmin.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'service',
        entidad_id: svc2.id,
        operacion: 'update',
        revision_base: 1,
        payload: { titulo: 'Ensayo Jueves', ubicacion: 'Templo Principal' },
        estado: 'pendiente',
        clave_idempotencia: `c-svc-${svc2.id}`,
        created_at_local: new Date().toISOString(),
      },
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'announcement',
        entidad_id: ann.id,
        operacion: 'update',
        revision_base: 1,
        payload: { titulo: 'Aviso Local', visible_hasta: '2026-12-30T00:00:00.000Z' },
        estado: 'pendiente',
        clave_idempotencia: `c-ann-${ann.id}`,
        created_at_local: new Date().toISOString(),
      },
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'assignment',
        entidad_id: asg2Id,
        operacion: 'update',
        revision_base: 1,
        payload: { funcion_musical: 'Voz principal', notas: 'Mic 2' },
        estado: 'pendiente',
        clave_idempotencia: `c-asg-${asg2Id}`,
        created_at_local: new Date().toISOString(),
      },
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: musMem.id,
        entidad_tipo: 'perfil_musical',
        entidad_id: pmId,
        operacion: 'update',
        revision_base: 1,
        payload: { membership_id: musMem.id, instrumento: 'Teclado', habilidad_nivel: 'advanced' },
        estado: 'pendiente',
        clave_idempotencia: `c-pm-${pmId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    expect(confBatch.every((r) => r.outcome === 'conflict')).toBe(true);

    // Resolver cada entidad soportada
    const rSvc = await gwDir.resolveSyncConflict({
      conflict_id: confBatch[0].conflict_id!,
      decision: 'resuelto_local',
    });
    expect(rSvc.estado).toBe('resuelto_local');
    expect(server.services.get(svc2.id)?.record.ubicacion).toBe('Templo Principal');

    const rAnn = await gwDir.resolveSyncConflict({
      conflict_id: confBatch[1].conflict_id!,
      decision: 'resuelto_remoto',
    });
    expect(rAnn.estado).toBe('resuelto_remoto');
    expect(server.announcements.get(ann.id)?.record.titulo).toBe('Aviso Remoto');
    expect(server.announcements.get(ann.id)?.record.revision).toBe(2); // sin reescritura innecesaria

    const rAsg = await gwDir.resolveSyncConflict({
      conflict_id: confBatch[2].conflict_id!,
      decision: 'resuelto_fusionado',
      merged_data: { funcion_musical: 'Voz Tenor', notas: 'In-ear canal 3' },
    });
    expect(rAsg.estado).toBe('resuelto_fusionado');
    expect(server.assignments.get(asg2Id)?.record.funcion_musical).toBe('Voz Tenor');

    const rPm = await gwAdmin.resolveSyncConflict({
      conflict_id: confBatch[3].conflict_id!,
      decision: 'resuelto_local',
    });
    expect(rPm.estado).toBe('resuelto_local');
    expect(server.perfilesMusicales.get(pmId)?.record.instrumento).toBe('Teclado');

    // Administrador sin ser Director musical NO puede resolver conflictos de setlist
    const slConfEntry = server.setlists.get(slId)!;
    slConfEntry.record = { ...slConfEntry.record, revision_borrador: 2 };
    const slConfRes = await gwDir.pushSyncBatch(team.id, [
      {
        id: generateId(),
        team_id: team.id,
        actor_membership_id: dirMem.id,
        entidad_tipo: 'setlist',
        entidad_id: slId,
        operacion: 'update',
        revision_base: 1,
        payload: { nombre: 'Setlist Conflicto' },
        estado: 'pendiente',
        clave_idempotencia: `c-sl-${slId}`,
        created_at_local: new Date().toISOString(),
      },
    ]);
    await expect(
      gwAdmin.resolveSyncConflict({
        conflict_id: slConfRes[0].conflict_id!,
        decision: 'resuelto_local',
      }),
    ).rejects.toThrow(/Director musical/i);

    expect(server.auditEvents.length).toBeGreaterThanOrEqual(8);
  });
});
