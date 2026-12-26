import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAgendaService } from '../src/application/agendaService';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongResourceService } from '../src/application/songResourceService';
import { createSongService } from '../src/application/songService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createTeamService } from '../src/application/teamService';
import { createWorkspaceService } from '../src/application/workspaceService';
import { Membership, Service, SetlistVersion } from '../src/domain/models';
import { canPerformPermissionAction } from '../src/domain/permissions';
import {
  MAX_AUTO_SYNC_RETRIES,
  generateSecureInvitationToken,
} from '../src/domain/syncAndConflict';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { closeAllDbConnections, getJnPlayDb } from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';
import { RemoteBackendGateway } from '../src/infrastructure/remote/backendGateway';
import { ServiceForm } from '../src/ui/components/ServiceForm';
import { TeamInviteDialog } from '../src/ui/components/TeamInviteDialog';
import { UserAvatar } from '../src/ui/design-system';
import {
  invalidateProfilePhotoCache,
  seedProfilePhotoCache,
} from '../src/ui/hooks/useProfilePhoto';
import { SetlistsPage } from '../src/ui/pages/SetlistsPage';
import { SongsPage } from '../src/ui/pages/SongsPage';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeDb(label: string) {
  return `jn-play-ux4-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildDeviceApp(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const teamAndServiceRepos = createTeamAndServiceRepositories(dbName);
  const syncRepos = createSyncAndResourceRepositories(dbName);
  const commRepos = createCommunicationsAndAuditRepositories(dbName);

  const workspaceService = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
  const songService = createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo);
  const resourceService = createSongResourceService(syncRepos);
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
    teamAndServiceRepos,
    syncRepos,
    commRepos,
    workspaceService,
    songService,
    resourceService,
    setlistService,
    teamService,
    agendaService,
    authService,
    syncEngine,
  };
}

describe('Tareas 1–4: Caché global de avatar, Borrado permanente, Confirmación in-place y ServiceForm 2 pasos', () => {
  beforeEach(async () => {
    await invalidateProfilePhotoCache();
  });

  afterEach(async () => {
    cleanup();
    await invalidateProfilePhotoCache();
    closeAllDbConnections();
  });

  it('deduplica descargas de foto de perfil, sobrevive desmontaje/offline y actualiza al invalidar', async () => {
    const createObjectUrlSpy = vi.fn(
      (blob: Blob) => `blob:mock-${blob.size}-${Math.random().toString(36).slice(2, 6)}`,
    );
    const revokeObjectUrlSpy = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: revokeObjectUrlSpy,
    });

    try {
      const downloadProfilePhoto = vi.fn(async () => new Blob(['avatar-v1'], { type: 'image/webp' }));
      const gateway = { downloadProfilePhoto } as unknown as RemoteBackendGateway;

      // Dos avatares simultáneos compartiendo la misma ruta solo descargan una vez
      const firstMount = render(
        <div>
          <UserAvatar name="Ana María" avatarUrl="u1/photo.webp" gateway={gateway} online size="sm" />
          <UserAvatar name="Ana María" avatarUrl="u1/photo.webp" gateway={gateway} online size="lg" />
        </div>,
      );

      await waitFor(() => {
        const imgs = firstMount.container.querySelectorAll('img');
        expect(imgs.length).toBe(2);
      });
      expect(downloadProfilePhoto).toHaveBeenCalledTimes(1);
      const urlBeforeUnmount = (firstMount.container.querySelector('img') as HTMLImageElement).src;

      // Al desmontar el primer árbol NO se revoca el objectURL compartido y otro módulo offline lo reutiliza
      firstMount.unmount();
      expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

      const secondMount = render(
        <UserAvatar
          name="Ana María"
          avatarUrl="u1/photo.webp"
          gateway={gateway}
          online={false}
          size="sm"
        />,
      );
      await waitFor(() => {
        const img = secondMount.container.querySelector('img') as HTMLImageElement | null;
        expect(img).not.toBeNull();
        expect(img?.src).toBe(urlBeforeUnmount);
      });
      expect(downloadProfilePhoto).toHaveBeenCalledTimes(1);

      // Al actualizar foto en ProfilePage, seedProfilePhotoCache revoca la anterior y emite la nueva sin recargar
      const nextBlob = new Blob(['avatar-v2-longer-content'], { type: 'image/webp' });
      await seedProfilePhotoCache('u1/photo.webp', nextBlob);
      await waitFor(() => {
        const img = secondMount.container.querySelector('img') as HTMLImageElement;
        expect(img.src).not.toBe(urlBeforeUnmount);
      });
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith(urlBeforeUnmount);

      // Al invalidar explícitamente sin seed previo en línea, vuelve a descargar
      secondMount.rerender(
        <UserAvatar
          name="Ana María"
          avatarUrl="u1/photo.webp"
          gateway={gateway}
          online
          size="sm"
        />,
      );
      await invalidateProfilePhotoCache('u1/photo.webp');
      await waitFor(() => {
        expect(downloadProfilePhoto).toHaveBeenCalledTimes(2);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('valida permisos de borrado permanente, limpia dependencias locales, conserva snapshots históricos y sincroniza tombstones', async () => {
    // 1) Permisos por rol
    const baseMembership: Membership = {
      id: 'm1',
      user_id: 'u1',
      team_id: 't1',
      rol: 'musico',
      estado: 'activa',
      origen: 'creador',
      revision: 1,
      created_at: '',
      updated_at: '',
    };
    for (const rol of ['administrador', 'director_musical', 'lider', 'cantante', 'musico'] as const) {
      const allowed = rol === 'administrador' || rol === 'director_musical';
      expect(canPerformPermissionAction('song:delete', { membership: { ...baseMembership, rol } })).toBe(
        allowed,
      );
      expect(
        canPerformPermissionAction('setlist:delete', { membership: { ...baseMembership, rol } }),
      ).toBe(allowed);
      expect(canPerformPermissionAction('service:delete', { membership: { ...baseMembership, rol } })).toBe(allowed);
    }

    // 2) Sincronización multi-dispositivo de borrado permanente de canción y setlist
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin Norte', 'admin@norte.org', 'claveSegura123');
    server.registerVerifiedAccount('Músico Norte', 'musico@norte.org', 'claveSegura123');

    const appAdmin = buildDeviceApp(makeDb('del-admin'));
    const appMember = buildDeviceApp(makeDb('del-member'));
    const gwAdmin = server.createDeviceGateway('admin@norte.org');
    const gwMember = server.createDeviceGateway('musico@norte.org');

    const created = await appAdmin.authService.createRemoteTeamAndSelect(gwAdmin, true, {
      nombre: 'Equipo Borrado',
    });
    const teamId = created.team.id;

    // Incorporar segundo dispositivo
    const inv = await appAdmin.authService.createInvitationWithOneTimeToken(gwAdmin, true, {
      teamId,
      rolSugerido: 'musico',
      expiresInHours: 168,
      actorMembership: created.membership,
    });
    const jr = await appMember.authService.submitJoinRequest(
      gwMember,
      true,
      teamId,
      'Músico Norte',
      inv.rawToken,
    );
    await appAdmin.authService.reviewJoinRequest(gwAdmin, true, {
      request: jr,
      approve: true,
      rolAsignado: 'musico',
      actorMembership: created.membership,
    });
    await appMember.repos.teamRepo.saveTeam(created.team);
    await appMember.repos.teamRepo.setActiveTeamId(teamId);

    // Crear canciones con arreglos, setlist, versión oficial y servicio vinculado
    const songKeep = await appAdmin.songService.createSong({
      team_id: teamId,
      titulo: 'Cántico Firme',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    const arrKeep = await appAdmin.songService.saveArrangement(
      {
        song_id: songKeep.id,
        team_id: teamId,
        nombre_arreglo: 'Principal',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        es_predeterminado: true,
      },
      [],
    );

    const songDelete = await appAdmin.songService.createSong({
      team_id: teamId,
      titulo: 'Canción Temporal',
      tonalidad_original_raiz: 'C',
      tonalidad_original_modo: 'mayor',
    });
    const arrDelete = await appAdmin.songService.saveArrangement(
      {
        song_id: songDelete.id,
        team_id: teamId,
        nombre_arreglo: 'Principal',
        tonalidad_base_raiz: 'C',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        es_predeterminado: true,
      },
      [],
    );

    const sl = await appAdmin.setlistService.createSetlist({
      team_id: teamId,
      nombre: 'Setlist Dominical',
    });
    await appAdmin.setlistService.addDraftItem(sl.id, teamId, {
      song_id: songKeep.id,
      arrangement_id: arrKeep.id,
      tonalidad_raiz: 'G',
      tonalidad_modo: 'mayor',
    });
    await appAdmin.setlistService.addDraftItem(sl.id, teamId, {
      song_id: songDelete.id,
      arrangement_id: arrDelete.id,
      tonalidad_raiz: 'C',
      tonalidad_modo: 'mayor',
    });

    const localSnap = await appAdmin.setlistService.freezeLocalSnapshot(
      sl.id,
      teamId,
      'Instantánea base',
    );
    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });

    const published = await appAdmin.authService.publishSetlistOfficial(gwAdmin, true, {
      setlistId: sl.id,
      teamId,
      localVersionId: localSnap.version.id,
      notasPublicacion: 'Publicación inicial',
      actorMembership: created.membership,
    });

    const svc = await appAdmin.agendaService.createService({
      team_id: teamId,
      tipo_evento: 'servicio',
      titulo: 'Culto con Setlist',
      fecha: '2026-12-27',
      hora_inicio: '10:00',
      setlist_id: sl.id,
      setlist_version_id: published.id,
      funciones_requeridas: [],
      estado: 'planificado',
    });

    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });
    await appMember.syncEngine.synchronizeTeam(gwMember, teamId, { isOnline: true });

    expect((await appMember.songService.listSongs(teamId)).length).toBe(2);
    expect((await appMember.setlistService.listSetlists(teamId)).length).toBe(1);

    // A) Eliminar canción permanente localmente -> borra del borrador, mantiene snapshot histórico v1
    const refs = await appAdmin.songService.countSongDraftReferences(songDelete.id, teamId);
    expect(refs).toBe(1);
    await appAdmin.songService.deleteSong(songDelete.id, teamId);

    expect(await appAdmin.songService.getSongDetails(songDelete.id, teamId)).toBeUndefined();
    const updatedDraft = await appAdmin.setlistService.getSetlistDetails(sl.id, teamId);
    expect(updatedDraft?.items.map((i) => i.song_id)).toEqual([songKeep.id]);
    const intactSnapshot = await appAdmin.setlistService.getVersionDetails(published.id, teamId);
    expect(intactSnapshot?.items.length).toBe(2);

    // Sincronizar eliminación de canción hacia dispositivo 2
    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });
    await appMember.syncEngine.synchronizeTeam(gwMember, teamId, { isOnline: true });
    expect((await appMember.songService.listSongs(teamId)).map((s) => s.song.id)).toEqual([
      songKeep.id,
    ]);

    // B) Eliminar setlist permanente -> desvincula servicio sin borrarlo y limpia en ambos dispositivos
    const linkedCount = await appAdmin.setlistService.countLinkedServices(sl.id, teamId);
    expect(linkedCount).toBe(1);
    const delSetlistRes = await appAdmin.setlistService.deleteSetlist(sl.id, teamId);
    expect(delSetlistRes.unlinkedServicesCount).toBe(1);

    const svcAfter = await appAdmin.agendaService.getServiceDetails(svc.id, teamId);
    expect(svcAfter).toBeDefined();
    expect(svcAfter?.service.setlist_id).toBeNull();
    expect(svcAfter?.service.setlist_version_id).toBeNull();
    expect(await appAdmin.setlistService.getSetlistDetails(sl.id, teamId)).toBeUndefined();

    // Auditoría local registrada
    const adminDb = await getJnPlayDb(appAdmin.dbName);
    const auditLogs = await adminDb.getAllFromIndex('audit_logs', 'by-team', teamId);
    expect(auditLogs.some((l) => l.accion === 'song_eliminada_permanente')).toBe(true);
    expect(auditLogs.some((l) => l.accion === 'setlist_eliminado_permanente')).toBe(true);

    // Sincronizar eliminación de setlist hacia dispositivo 2
    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });
    await appMember.syncEngine.synchronizeTeam(gwMember, teamId, { isOnline: true });
    expect((await appMember.setlistService.listSetlists(teamId)).length).toBe(0);
    const memberSvc = await appMember.agendaService.getServiceDetails(svc.id, teamId);
    expect(memberSvc).toBeDefined();
    expect(memberSvc?.service.setlist_id ?? null).toBeNull();
    expect(memberSvc?.service.setlist_version_id ?? null).toBeNull();
    // Cancelados también se eliminan localmente y propagan su tombstone al otro dispositivo.
    const currentService = await appAdmin.agendaService.getServiceDetails(svc.id, teamId);
    await appAdmin.authService.cancelServiceOfficialRemote(gwAdmin, true, {
      serviceId: svc.id, expectedRevision: currentService?.service.revision, actorMembership: created.membership,
    });
    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });
    await appMember.syncEngine.synchronizeTeam(gwMember, teamId, { isOnline: true });
    await appAdmin.agendaService.deleteService(svc.id, teamId);
    expect(await appAdmin.agendaService.getServiceDetails(svc.id, teamId)).toBeUndefined();
    const pending = await adminDb.getAllFromIndex('pending_sync_operations', 'by-team', teamId);
    expect(pending.some(op => op.entidad_id === svc.id && op.operacion === 'permanent_delete' && op.estado === 'pendiente')).toBe(true);
    await appAdmin.syncEngine.synchronizeTeam(gwAdmin, teamId, { isOnline: true });
    await appMember.syncEngine.synchronizeTeam(gwMember, teamId, { isOnline: true });
    expect(await appMember.agendaService.getServiceDetails(svc.id, teamId)).toBeUndefined();
  });

  it('muestra diálogos seguros en SongsPage y SetlistsPage con opción de archivar y borrado permanente', async () => {
    const app = buildDeviceApp(makeDb('ui-delete'));
    const team = await app.workspaceService.createLocalTeam('Coro Local');
    const song = await app.songService.createSong({
      team_id: team.id,
      titulo: 'Santo por Siempre',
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
        es_predeterminado: true,
      },
      [],
    );
    const sl = await app.setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Domingo Mañana',
    });
    await app.setlistService.addDraftItem(sl.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'G',
      tonalidad_modo: 'mayor',
    });
    await app.agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Servicio Matutino',
      fecha: '2026-12-28',
      hora_inicio: '09:00',
      setlist_id: sl.id,
      funciones_requeridas: [],
      estado: 'planificado',
    });

    // 1) SongsPage: confirmar borrado permanente de canción
    const songsView = render(
      <SongsPage
        activeTeam={team}
        songService={app.songService}
        resourceService={app.resourceService}
        gateway={null}
        isOnline={false}
        onPendingChange={vi.fn(async () => {})}
        onGoHome={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Santo por Siempre/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar permanentemente' }));
    expect(
      await screen.findByRole('dialog', { name: /Eliminar canción permanentemente/i }),
    ).toBeDefined();
    expect(screen.getByText(/1 setlist en borrador/i)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Archivar en su lugar' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación permanente' }));
    await waitFor(async () => {
      expect((await app.songService.listSongs(team.id)).length).toBe(0);
    });
    songsView.unmount();

    // 2) SetlistsPage: confirmar borrado permanente desde ⋯ Más opciones
    render(
      <SetlistsPage
        activeTeam={team}
        setlistService={app.setlistService}
        songService={app.songService}
        teamService={app.teamService}
        agendaService={app.agendaService}
        authService={app.authService}
        syncRepo={app.syncRepos}
        gateway={null}
        isOnline={false}
        selectedSetlistId={null}
        onSelectSetlistId={vi.fn()}
        onPendingChange={vi.fn(async () => {})}
        onOpenSongInLibrary={vi.fn()}
        onOpenStageMode={vi.fn()}
        onGoHome={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /En borrador/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.click(await screen.findByRole('button', { name: /Más opciones/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar permanentemente' }));
    expect(
      await screen.findByRole('dialog', { name: /Eliminar setlist permanentemente/i }),
    ).toBeDefined();
    expect(screen.getByText(/vinculado a 1 servicio/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación permanente' }));
    await waitFor(async () => {
      expect((await app.setlistService.listSetlists(team.id)).length).toBe(0);
    });
    const svcs = await app.agendaService.listServices(team.id);
    expect(svcs.length).toBe(1);
    expect(svcs[0].setlist_id ?? null).toBeNull();
  });

  it('muestra confirmación in-place al copiar enlace de invitación en TeamInviteDialog', async () => {
    const app = buildDeviceApp(makeDb('invite-copy'));
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const authStub = {
      createInvitationWithOneTimeToken: vi.fn(async () => ({
        invitation: {
          id: 'inv-1',
          team_id: 't1',
          rol_sugerido: 'musico',
          expira_en: '2026-12-31T00:00:00.000Z',
          estado: 'pendiente',
        },
        rawToken: 'tok-abc-123',
      })),
    } as unknown as ReturnType<typeof createAuthAndGovernanceService>;

    const actorMembership: Membership = {
      id: 'm-admin',
      user_id: 'u-admin',
      team_id: 't1',
      rol: 'administrador',
      estado: 'activa',
      origen: 'creador',
      revision: 1,
      created_at: '',
      updated_at: '',
    };

    render(
      <TeamInviteDialog
        open
        teamId="t1"
        teamName={app ? 'Coro' : 'Coro'}
        actorMembership={actorMembership}
        gateway={null}
        isOnline
        authService={authStub}
        onCreated={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Generar enlace de invitación/i }));
    const copyBtn = await screen.findByRole('button', { name: 'Copiar enlace' });
    fireEvent.click(copyBtn);
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeDefined();
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('ServiceForm opera en 2 pasos móviles, auto-selecciona la última versión y soporta chips con stepper', async () => {
    const app = buildDeviceApp(makeDb('service-form-2step'));
    const team = await app.workspaceService.createLocalTeam('Equipo Alabanza');
    const song = await app.songService.createSong({
      team_id: team.id,
      titulo: 'Rey de Reyes',
      tonalidad_original_raiz: 'D',
      tonalidad_original_modo: 'mayor',
    });
    const arr = await app.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Principal',
        tonalidad_base_raiz: 'D',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        es_predeterminado: true,
      },
      [],
    );
    const sl = await app.setlistService.createSetlist({ team_id: team.id, nombre: 'Setlist Domingo' });
    await app.setlistService.addDraftItem(sl.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'D',
      tonalidad_modo: 'mayor',
    });
    const snap1 = await app.setlistService.freezeLocalSnapshot(sl.id, team.id, 'Snap local');

    // Simular v2 publicada oficialmente junto a v1 local para comprobar prioridad de versión
    const v2Published: SetlistVersion = {
      ...snap1.version,
      id: 'ver-published-2',
      numero_version: 2,
      estado_publicacion: 'publicada_oficial',
      created_at: new Date().toISOString(),
    };
    const db = await getJnPlayDb(app.dbName);
    await db.put('setlist_versions', v2Published);

    const summaries = await app.setlistService.listSetlists(team.id);
    const onSubmit = vi.fn(async () => {});

    const { container, unmount } = render(
      <ServiceForm
        teamId={team.id}
        members={[]}
        setlists={summaries}
        setlistService={app.setlistService}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    // Paso 1: chips rápidos de título y tipo de evento
    expect(screen.getByText(/Paso 1 de 2/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Culto Dominical' }));
    expect((screen.getByLabelText(/Título \*/i) as HTMLInputElement).value).toBe('Culto Dominical');

    // Al elegir Setlist, auto-selecciona v2 · Publicada oficialmente y oculta selector detrás de Cambiar versión
    fireEvent.change(screen.getByLabelText(/Setlist asociado/i), {
      target: { value: sl.id },
    });
    expect(await screen.findByText(/Versión seleccionada: v2 · Publicada oficialmente/i)).toBeDefined();
    expect(screen.queryByLabelText(/Versión concreta del setlist/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar versión' }));
    expect(screen.getByLabelText(/Versión concreta del setlist/i)).toBeDefined();

    // Ir a Paso 2: agregar función preset con 1 toque y ajustar cantidad a 2
    fireEvent.click(screen.getByRole('button', { name: /Siguiente: equipo/i }));
    expect(screen.getByText(/Paso 2 de 2/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /\+ Coro/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar Coro' }));
    expect(container.querySelector('.jn-chip-stepper-val')?.textContent).toBe('2');

    fireEvent.change(screen.getByLabelText(/Mujeres/i), { target: { value: 'Azul marino' } });
    fireEvent.change(screen.getByLabelText(/Ubicación/i), { target: { value: 'Templo Norte' } });

    fireEvent.click(screen.getByRole('button', { name: 'Guardar servicio' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));

    const submitted = (onSubmit.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(submitted.titulo).toBe('Culto Dominical');
    expect(submitted.setlist_id).toBe(sl.id);
    expect(submitted.setlist_version_id).toBe('ver-published-2');
    expect(submitted.funciones_requeridas).toEqual([
      expect.objectContaining({ funcion: 'Coro', cantidad: 2 }),
    ]);
    expect(submitted.vestimenta).toEqual({ mujeres: 'Azul marino' });
    expect(submitted.ubicacion).toBe('Templo Norte');
    unmount();

    // Compatibilidad al editar servicio existente conservando v1 fijada previamente
    const existingService: Service = {
      id: 'svc-edit-1',
      team_id: team.id,
      tipo_evento: 'ensayo',
      titulo: 'Ensayo Especial',
      fecha: '2026-12-30',
      hora_inicio: '19:00',
      setlist_id: sl.id,
      setlist_version_id: snap1.version.id,
      funciones_requeridas: [{ id: 'slot-1', funcion: 'Coro', cantidad: 3 }],
      estado: 'confirmado',
      revision: 2,
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-20T00:00:00.000Z',
    };

    render(
      <ServiceForm
        key={existingService.id}
        teamId={team.id}
        initialService={existingService}
        members={[]}
        setlists={summaries}
        setlistService={app.setlistService}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Versión seleccionada: v1 · Instantánea local/i),
    ).toBeDefined();
    expect((screen.getByLabelText(/Título \*/i) as HTMLInputElement).value).toBe('Ensayo Especial');
  });

  it('rechaza generar token de invitación si crypto.getRandomValues no está disponible', async () => {
    vi.stubGlobal('crypto', { subtle: crypto.subtle });
    try {
      await expect(generateSecureInvitationToken()).rejects.toThrow(/crypto\.getRandomValues/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('aplica backoff, ventana proximo_reintento_at y MAX_AUTO_SYNC_RETRIES a resourceOps recuperables', async () => {
    const app = buildDeviceApp(makeDb('res-backoff'));
    const team = await app.workspaceService.createLocalTeam('Equipo Recursos');
    const song = await app.songService.createSong({
      team_id: team.id,
      titulo: 'Cántico Backoff',
      tonalidad_original_raiz: 'C',
      tonalidad_original_modo: 'mayor',
    });

    const uploadSongResource = vi.fn(async () => {
      throw new Error('network timeout');
    });
    const gwStub = {
      getSession: vi.fn(async () => ({ userId: 'u1', email: 'u1@test.org' })),
      pushSyncBatch: vi.fn(async (_teamId, ops) =>
        ops.map((o: { id: string }) => ({
          operation_id: o.id,
          outcome: 'applied',
          persisted: true,
          resulting_revision: 1,
        })),
      ),
      uploadSongResource,
      pullSyncChanges: vi.fn(async () => ({
        next_cursor: 1,
        songs: [],
        arrangements: [],
        setlists: [],
        setlist_versions: [],
        services: [],
        assignments: [],
        participations: [],
        announcements: [],
        notifications: [],
        sync_conflicts: [],
      })),
    } as unknown as RemoteBackendGateway;

    // Primero sincronizar la canción padre para desbloquear la dependencia del recurso
    await app.syncEngine.synchronizeTeam(gwStub, team.id, { isOnline: true });

    await app.resourceService.addResource({
      teamId: team.id,
      songId: song.id,
      tipo: 'pdf',
      filename: 'guia.pdf',
      mimeType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4').buffer,
      actorMembershipId: null,
      gateway: gwStub,
      isOnline: false,
      keepOfflineCopy: true,
    });

    const first = await app.syncEngine.synchronizeTeam(gwStub, team.id, { isOnline: true });
    expect(first.recoverableErrors).toBe(1);
    expect(uploadSongResource).toHaveBeenCalledTimes(1);

    const opsAfter1 = await app.syncEngine.listOperations(team.id);
    const resOp1 = opsAfter1.find((o) => o.entidad_tipo === 'song_resource');
    expect(resOp1?.estado).toBe('error_recuperable');
    expect(resOp1?.intentos).toBe(1);
    expect(resOp1?.proximo_reintento_at).toBeDefined();

    // Dentro de la ventana proximo_reintento_at NO vuelve a intentar subir
    const withinWindow = await app.syncEngine.synchronizeTeam(gwStub, team.id, { isOnline: true });
    expect(withinWindow.recoverableErrors).toBe(0);
    expect(uploadSongResource).toHaveBeenCalledTimes(1);

    // Al alcanzar MAX_AUTO_SYNC_RETRIES incluso vencida la ventana, detiene reintentos automáticos
    await app.syncRepos.putPendingOperation({
      ...resOp1!,
      intentos: MAX_AUTO_SYNC_RETRIES,
      proximo_reintento_at: new Date(Date.now() - 1000).toISOString(),
    });
    await app.syncEngine.synchronizeTeam(gwStub, team.id, { isOnline: true });
    expect(uploadSongResource).toHaveBeenCalledTimes(1);
  });
});
