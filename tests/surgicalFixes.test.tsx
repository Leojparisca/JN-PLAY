import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAgendaService } from '../src/application/agendaService';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongService } from '../src/application/songService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createTeamService } from '../src/application/teamService';
import { createWorkspaceService } from '../src/application/workspaceService';
import { parseBracketLine } from '../src/domain/lineNotation';
import { Membership, PendingSyncOperation, SyncConflict } from '../src/domain/models';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { closeAllDbConnections, getJnPlayDb } from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';
import { RemoteBackendGateway } from '../src/infrastructure/remote/backendGateway';
import { AccountAndSyncPanel } from '../src/ui/components/AccountAndSyncPanel';
import { AppShell } from '../src/ui/components/AppShell';
import { AgendaPage } from '../src/ui/pages/AgendaPage';
import { SetlistsPage } from '../src/ui/pages/SetlistsPage';
import { StageModeView } from '../src/ui/pages/StageModeView';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeDb(label: string) {
  return `jn-play-fix-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildApp(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const teamAndServiceRepos = createTeamAndServiceRepositories(dbName);
  const syncRepos = createSyncAndResourceRepositories(dbName);
  const commRepos = createCommunicationsAndAuditRepositories(dbName);

  const workspaceService = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
  const songService = createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo);
  const setlistService = createSetlistService(
    setlistRepos.setlistRepo,
    setlistRepos.setlistVersionRepo,
  );
  const teamService = createTeamService(
    teamAndServiceRepos.memberRepo,
    teamAndServiceRepos.assignmentRepo,
  );
  const agendaService = createAgendaService(
    teamAndServiceRepos.serviceRepo,
    teamAndServiceRepos.assignmentRepo,
  );
  const authService = createAuthAndGovernanceService({
    teamRepo: repos.teamRepo,
    setlistRepo: setlistRepos.setlistRepo,
    setlistVersionRepo: setlistRepos.setlistVersionRepo,
    syncRepo: syncRepos,
    backupRepo: commRepos.backupRepo,
    auditRepo: commRepos.auditRepo,
  });
  const syncEngine = createSyncEngineService(syncRepos, commRepos.auditRepo);

  return {
    dbName,
    repos,
    setlistRepos,
    syncRepos,
    workspaceService,
    songService,
    setlistService,
    teamService,
    agendaService,
    authService,
    syncEngine,
  };
}

describe('Correcciones quirúrgicas (cola pendiente, snapshot fresco, Stage Mode)', () => {
  afterEach(async () => {
    cleanup();
    await closeAllDbConnections();
  });

  it('recupera operaciones zombie enviando/sincronizando y permite descartar ops atascadas desde AccountAndSyncPanel', async () => {
    const dbName = makeDb('queue-discard');
    const app = buildApp(dbName);
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Líder', 'leader@example.com', 'claveSegura123');
    const gateway = server.createDeviceGateway('leader@example.com');
    const { team, membership } = await gateway.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Sync',
    });
    const user = await gateway.ensureAppUser();
    const db = await getJnPlayDb(dbName);
    await db.put('teams', team);
    await db.put('memberships', membership);
    await app.repos.teamRepo.setActiveTeamId(team.id);

    await app.songService.createSong({
      team_id: team.id,
      titulo: 'Canción Zombie',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    const initialOps = await app.syncEngine.listOperations(team.id);
    expect(initialOps).toHaveLength(1);
    const zombieOp: PendingSyncOperation = {
      ...initialOps[0],
      estado: 'enviando',
      ultimo_error: 'Corte temporal',
    };
    await app.syncRepos.putPendingOperation(zombieOp);

    const stuckOp: PendingSyncOperation = {
      id: crypto.randomUUID(),
      team_id: team.id,
      actor_membership_id: membership.id,
      entidad_tipo: 'song',
      entidad_id: crypto.randomUUID(),
      operacion: 'create',
      estado: 'rechazada_autorizacion',
      clave_idempotencia: crypto.randomUUID(),
      revision_base: 0,
      payload: { id: crypto.randomUUID(), team_id: team.id, titulo: 'Sin Permiso' },
      ultimo_error: 'Solo Director musical puede editar canciones',
      created_at_local: new Date().toISOString(),
    };
    await app.syncRepos.putPendingOperation(stuckOp);

    await app.syncEngine.synchronizeTeam(gateway, team.id, { isOnline: true });

    const remainingOps = await app.syncEngine.listOperations(team.id);
    expect(remainingOps.find((op) => op.id === zombieOp.id)?.estado).toBe('sincronizada');
    expect(
      remainingOps.filter((op) => op.estado !== 'sincronizada').map((op) => op.id),
    ).toEqual([stuckOp.id]);

    const onPendingChange = vi.fn(async () => {});
    render(
      <AccountAndSyncPanel
        gateway={gateway}
        isOnline={true}
        activeTeamId={team.id}
        localTeams={[team]}
        session={{
          authUserId: user.auth_user_id!,
          email: user.email!,
          emailVerified: true,
        }}
        activeRemoteMembership={membership}
        remoteTeams={[{ team, membership }]}
        authService={app.authService}
        syncService={app.syncEngine}
        syncRepo={app.syncRepos}
        onPendingChange={onPendingChange}
        onSessionChanged={async () => {}}
        onDataSynced={async () => {}}
        onBackHome={() => {}}
      />,
    );

    fireEvent.click(screen.getByText(/Opciones avanzadas/i));
    expect(
      await screen.findByText(/Sin permiso · Solo Director musical puede editar canciones/i),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    await waitFor(async () => {
      const ops = await app.syncEngine.listOperations(team.id);
      expect(ops.filter((op) => op.estado !== 'sincronizada')).toHaveLength(0);
    });
    expect(onPendingChange).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull();
  });

  it('congela una instantánea fresca al publicar aunque ya exista una instantánea previa con igual revision_borrador', async () => {
    const dbName = makeDb('fresh-publish');
    const app = buildApp(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Publicar');
    const song = await app.songService.createSong({
      team_id: team.id,
      titulo: 'Sublime Gracia',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    const arr = await app.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Principal',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [],
    );
    const setlist = await app.setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Servicio Domingo',
    });
    await app.setlistService.addDraftItem(setlist.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'G',
      tonalidad_modo: 'mayor',
    });

    const staleSnap = await app.setlistService.freezeLocalSnapshot(setlist.id, team.id);
    expect(staleSnap.items[0].snapshot_contenido_musical.secciones).toHaveLength(0);

    // Agregar letras al arreglo después de la instantánea previa (sin tocar revision_borrador)
    const parsed = parseBracketLine('[G]Sublime gracia [D]del Señor');
    await app.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Principal',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa 1',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: parsed.textoLetra,
              acordes: parsed.chords,
            },
          ],
        },
      ],
      arr.id,
    );

    const publishSpy = vi
      .spyOn(app.authService, 'publishSetlistOfficial')
      .mockResolvedValue({
        setlist,
        version: staleSnap.version,
        items: staleSnap.items,
      });

    const remoteMembership: Membership = {
      id: 'mem-dir-1',
      user_id: 'usr-1',
      team_id: team.id,
      rol: 'director_musical',
      estado: 'activa',
      joined_at: new Date().toISOString(),
      archived_at: null,
      revision: 1,
      updated_at: new Date().toISOString(),
    };

    render(
      <SetlistsPage
        activeTeam={team}
        setlistService={app.setlistService}
        songService={app.songService}
        teamService={app.teamService}
        agendaService={app.agendaService}
        authService={app.authService}
        syncRepo={app.syncRepos}
        gateway={{} as RemoteBackendGateway}
        isOnline={true}
        activeRemoteMembership={remoteMembership}
        selectedSetlistId={setlist.id}
        onSelectSetlistId={vi.fn()}
        onPendingChange={vi.fn(async () => {})}
        onSyncBeforePublish={async () => true}
        onOpenSongInLibrary={vi.fn()}
        onOpenStageMode={vi.fn()}
        onGoHome={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(publishSpy).toHaveBeenCalledTimes(1);
    });
    const publishedVersionId = publishSpy.mock.calls[0][2].localVersionId;
    expect(publishedVersionId).not.toBe(staleSnap.version.id);

    const freshVersion = await app.setlistService.getVersionDetails(publishedVersionId, team.id);
    expect(freshVersion?.items[0].snapshot_contenido_musical.secciones).toHaveLength(1);
    expect(
      freshVersion?.items[0].snapshot_contenido_musical.secciones[0].lineas[0].texto_letra,
    ).toContain('Sublime gracia');
  });

  it('hidrata en Stage Mode las letras/acordes actualizados del arreglo vivo respetando tono del setlist y cae a snapshot si no existe localmente', async () => {
    const dbName = makeDb('stage-live');
    const app = buildApp(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Stage Live');
    const song = await app.songService.createSong({
      team_id: team.id,
      titulo: 'Cantemos Hoy',
      tonalidad_original_raiz: 'D',
      tonalidad_original_modo: 'mayor',
    });
    const oldParsed = parseBracketLine('[D]Letra antigua');
    const arr = await app.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Acústico',
        tonalidad_base_raiz: 'D',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa 1',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: oldParsed.textoLetra,
              acordes: oldParsed.chords,
            },
          ],
        },
      ],
    );
    const setlist = await app.setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Ensayo Live',
    });
    await app.setlistService.addDraftItem(setlist.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'E',
      tonalidad_modo: 'mayor',
    });
    const frozen = await app.setlistService.freezeLocalSnapshot(setlist.id, team.id);

    await new Promise((r) => setTimeout(r, 5));
    const newParsed = parseBracketLine('[D]Letra renovada con [A]fe');
    await app.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Acústico',
        tonalidad_base_raiz: 'D',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Coro Vivo',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: newParsed.textoLetra,
              acordes: newParsed.chords,
            },
          ],
        },
      ],
      arr.id,
    );

    const view = render(
      <StageModeView
        versionId={frozen.version.id}
        teamId={team.id}
        setlistService={app.setlistService}
        onExit={vi.fn()}
      />,
    );

    expect(await screen.findByText('Coro Vivo')).toBeDefined();
    expect(screen.getByText(/renovada/i)).toBeDefined();
    // D -> E (+2 semitonos): D pasa a E, A pasa a B
    expect(screen.getAllByText('E').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('B')).toBeDefined();

    // Si el arreglo vivo no existe localmente, StageModeView cae al snapshot congelado
    const db = await getJnPlayDb(dbName);
    await db.delete('arrangements', arr.id);
    view.unmount();

    render(
      <StageModeView
        versionId={frozen.version.id}
        teamId={team.id}
        setlistService={app.setlistService}
        onExit={vi.fn()}
      />,
    );
    expect(await screen.findByText('Estrofa 1')).toBeDefined();
    expect(screen.getByText(/antigua/i)).toBeDefined();
  });

  it('filtra conflictos pendientes por actor_membership_id en AppShell y AccountAndSyncPanel', async () => {
    const dbName = makeDb('conflict-actor-filter');
    const app = buildApp(dbName);
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Director', 'director@example.com', 'claveSegura123');
    const gateway = server.createDeviceGateway('director@example.com');
    const { team, membership } = await gateway.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Filtros',
    });
    const user = await gateway.ensureAppUser();
    const otherMembershipId = crypto.randomUUID();
    const now = new Date().toISOString();

    const otherMemberConflict: SyncConflict = {
      id: crypto.randomUUID(),
      pending_operation_id: crypto.randomUUID(),
      team_id: team.id,
      entidad_tipo: 'song',
      entidad_id: crypto.randomUUID(),
      actor_membership_id: otherMembershipId,
      revision_base: 1,
      revision_remota: 2,
      datos_base: null,
      datos_locales: { titulo: 'Edición ajena' },
      datos_remotos: { titulo: 'Versión equipo' },
      estado: 'pendiente',
      resuelto_por_membership_id: null,
      created_at: now,
      updated_at: now,
    };

    const ownConflict: SyncConflict = {
      ...otherMemberConflict,
      id: crypto.randomUUID(),
      pending_operation_id: crypto.randomUUID(),
      actor_membership_id: membership.id,
      datos_locales: { titulo: 'Mi edición' },
    };

    const db = await getJnPlayDb(dbName);
    await db.put('teams', team);
    await db.put('memberships', membership);
    await app.repos.teamRepo.setActiveTeamId(team.id);
    await db.put('sync_conflicts', otherMemberConflict);
    server.conflicts.set(otherMemberConflict.id, { record: otherMemberConflict, cursor: 10 });

    const shellView = render(<AppShell dbName={dbName} remoteGateway={gateway} />);
    await screen.findAllByText('Equipo Filtros');
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByText(/conflicto/i)).toBeNull();
    shellView.unmount();

    const panelOnlyOther = render(
      <AccountAndSyncPanel
        gateway={gateway}
        isOnline={false}
        activeTeamId={team.id}
        localTeams={[team]}
        session={{
          authUserId: user.auth_user_id!,
          email: user.email!,
          emailVerified: true,
        }}
        activeRemoteMembership={membership}
        remoteTeams={[{ team, membership }]}
        authService={app.authService}
        syncService={app.syncEngine}
        syncRepo={app.syncRepos}
        onSessionChanged={async () => {}}
        onDataSynced={async () => {}}
        onBackHome={() => {}}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByText(/Cambios que necesitan tu decisión/i)).toBeNull();
    });
    panelOnlyOther.unmount();

    // Al existir también un conflicto propio, solo cuenta ese (1) e ignora el ajeno
    await db.put('sync_conflicts', ownConflict);
    server.conflicts.set(ownConflict.id, { record: ownConflict, cursor: 11 });

    render(
      <AccountAndSyncPanel
        gateway={gateway}
        isOnline={false}
        activeTeamId={team.id}
        localTeams={[team]}
        session={{
          authUserId: user.auth_user_id!,
          email: user.email!,
          emailVerified: true,
        }}
        activeRemoteMembership={membership}
        remoteTeams={[{ team, membership }]}
        authService={app.authService}
        syncService={app.syncEngine}
        syncRepo={app.syncRepos}
        onSessionChanged={async () => {}}
        onDataSynced={async () => {}}
        onBackHome={() => {}}
      />,
    );
    expect(await screen.findByText('Cambios que necesitan tu decisión (1)')).toBeDefined();
  });

  it('con backend remoto habilitado y sin equipo activo muestra Iniciar sesión y Crear cuenta sin formularios de crear equipo', async () => {
    const dbName = makeDb('remote-entry');
    const server = new InMemoryRemoteProtocolServer();
    const gateway = server.createDeviceGateway();

    render(<AppShell dbName={dbName} remoteGateway={gateway} />);

    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeDefined();
    expect(screen.getAllByText('Iniciar sesión').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Crear cuenta').length).toBeGreaterThan(0);
    expect(screen.queryByText('Crear mi equipo de alabanza')).toBeNull();
    expect(screen.queryByText('Crear un equipo')).toBeNull();
  });

  it('evita duplicar participaciones, sync ops y notificaciones al repetir respuesta idéntica', async () => {
    const dbName = makeDb('participation-idempotent');
    const app = buildApp(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Respuesta');
    const member = await app.teamService.createLocalMember({
      team_id: team.id,
      nombre: 'Músico Prueba',
      rol: 'musico',
    });
    const service = await app.agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Culto Domingo',
      fecha: '2026-12-30',
      hora_inicio: '10:00',
      estado: 'planificado',
      funciones_requeridas: [],
    });
    const assignment = await app.agendaService.createAssignment({
      service_id: service.id,
      team_id: team.id,
      membership_id: member.membership.id,
      funcion_musical: 'Guitarra',
    });

    await app.agendaService.registerParticipation({
      assignmentId: assignment.id,
      serviceId: service.id,
      teamId: team.id,
      membershipId: member.membership.id,
      respuesta: 'aceptado',
    });
    const db = await getJnPlayDb(dbName);
    const notifCountBeforeRepeat = (await db.getAllFromIndex('notifications', 'by-team', team.id))
      .length;

    await app.agendaService.registerParticipation({
      assignmentId: assignment.id,
      serviceId: service.id,
      teamId: team.id,
      membershipId: member.membership.id,
      respuesta: 'aceptado',
    });

    const participations = await db.getAllFromIndex('participations', 'by-assignment', assignment.id);
    const pendingOps = (await db.getAllFromIndex('pending_sync_operations', 'by-team', team.id))
      .filter((op) => op.entidad_tipo === 'participation');
    const notifications = await db.getAllFromIndex('notifications', 'by-team', team.id);

    expect(participations).toHaveLength(1);
    expect(pendingOps).toHaveLength(1);
    expect(notifications).toHaveLength(notifCountBeforeRepeat);
  });

  it('en AgendaPage oculta Aceptar/Tentativa/Rechazar tras aceptar y exige motivo en No podré asistir', async () => {
    const dbName = makeDb('agenda-accepted-flow');
    const app = buildApp(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Agenda');
    const member = await app.teamService.createLocalMember({
      team_id: team.id,
      nombre: 'Cantante',
      rol: 'cantante',
    });
    const service = await app.agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Servicio Especial',
      fecha: '2026-12-30',
      hora_inicio: '18:00',
      estado: 'planificado',
      funciones_requeridas: [],
    });
    const assignment = await app.agendaService.createAssignment({
      service_id: service.id,
      team_id: team.id,
      membership_id: member.membership.id,
      funcion_musical: 'Voz',
    });
    await app.agendaService.registerParticipation({
      assignmentId: assignment.id,
      serviceId: service.id,
      teamId: team.id,
      membershipId: member.membership.id,
      respuesta: 'aceptado',
    });

    render(
      <AgendaPage
        activeTeam={team}
        agendaService={app.agendaService}
        teamService={app.teamService}
        setlistService={app.setlistService}
        activeRemoteMembership={member.membership}
        onPendingChange={vi.fn(async () => {})}
        onGoHome={vi.fn()}
        requestedServiceId={service.id}
      />,
    );

    const declineBtn = await screen.findByRole('button', { name: 'No podré asistir' });
    expect(declineBtn).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Aceptar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tentativa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rechazar' })).toBeNull();

    fireEvent.click(declineBtn);
    const confirmBtn = await screen.findByRole('button', { name: 'Confirmar ausencia' });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Motivo de la ausencia/i), {
      target: { value: 'Viaje de trabajo' },
    });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);
  });
});
