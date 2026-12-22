import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAgendaService } from '../src/application/agendaService';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongResourceService } from '../src/application/songResourceService';
import { createSongService } from '../src/application/songService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createTeamService } from '../src/application/teamService';
import { parseBracketLine } from '../src/domain/lineNotation';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';
import { AppShell } from '../src/ui/components/AppShell';
import { StageModeView } from '../src/ui/pages/StageModeView';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeDb(label: string) {
  return `jn-play-final-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildDevice(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const teamAndServiceRepos = createTeamAndServiceRepositories(dbName);
  const commRepos = createCommunicationsAndAuditRepositories(dbName);
  const syncRepo = createSyncAndResourceRepositories(dbName);
  return {
    repos,
    setlistRepos,
    teamAndServiceRepos,
    syncRepo,
    commRepos,
    songService: createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo),
    setlistService: createSetlistService(setlistRepos.setlistRepo, setlistRepos.setlistVersionRepo),
    teamService: createTeamService(teamAndServiceRepos.memberRepo, teamAndServiceRepos.assignmentRepo),
    agendaService: createAgendaService(teamAndServiceRepos.serviceRepo, teamAndServiceRepos.assignmentRepo),
    resourceService: createSongResourceService(syncRepo),
    syncEngine: createSyncEngineService(syncRepo, commRepos.auditRepo),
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

describe('JN PLAY — Integración Final, Pull Completo, Gobernanza y Modo Escenario', () => {
  it('verifica migración 20261216203800 (índices FK + rpc_restore_setlist_official) y pull completo en 000600', () => {
    const migDir = path.resolve(__dirname, '../supabase/migrations');
    const sql6 = fs.readFileSync(
      path.join(migDir, '20261216000600_sync_push_and_conflict_resolution.sql'),
      'utf8',
    );
    const sql7 = fs.readFileSync(
      path.join(migDir, '20261216203800_fk_indexes_and_online_governance_rpcs.sql'),
      'utf8',
    );

    expect(sql6).toContain("'nombre_arreglo', t.nombre");
    expect(sql6).toContain("'song_sections'");
    expect(sql6).toContain("'section_lines'");
    expect(sql6).toContain("'chord_placements'");
    expect(sql6).toContain("'setlist_draft_items'");
    expect(sql6).toContain("'memberships'");
    expect(sql6).toContain("'imagen_perfil', u.avatar_url");

    expect(sql7).toContain('CREATE INDEX IF NOT EXISTS');
    expect(sql7).toContain('CREATE OR REPLACE FUNCTION public.rpc_restore_setlist_official');
    expect(sql7).toContain("SET search_path = ''");
    expect(sql7).toContain('REVOKE ALL ON FUNCTION public.rpc_restore_setlist_official(UUID, TEXT) FROM PUBLIC, anon');
    expect(sql7).toContain('GRANT EXECUTE ON FUNCTION public.rpc_restore_setlist_official(UUID, TEXT) TO authenticated, service_role');
  });

  it('sincroniza ciclo completo entre dos dispositivos (canción, arreglo con secciones, recurso offline, setlist oficial, agenda, join request y offline->online)', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin Iglesia', 'admin@equipo.test', 'claveSegura123');
    server.registerVerifiedAccount('Director Musical', 'director@equipo.test', 'claveSegura123');
    server.registerVerifiedAccount('Guitarrista Solicitante', 'guitarra@equipo.test', 'claveSegura123');

    const devAdmin = buildDevice(makeDb('adm'));
    const devDir = buildDevice(makeDb('dir'));
    const devMus = buildDevice(makeDb('mus'));

    const gwAdmin = server.createDeviceGateway('admin@equipo.test');
    const gwDir = server.createDeviceGateway('director@equipo.test');
    const gwMus = server.createDeviceGateway('guitarra@equipo.test');

    // Admin crea equipo remoto
    const { team, membership: adminMem } = await devAdmin.authService.createRemoteTeamAndSelect(
      gwAdmin,
      true,
      { nombre: 'Alabanza Integral' },
    );

    // Director solicita ingreso directo y Admin lo aprueba como director_musical
    const dirReq = await devDir.authService.submitJoinRequest(gwDir, true, team.id, 'Director titular');
    const dirApproved = await devAdmin.authService.reviewJoinRequest(gwAdmin, true, {
      request: dirReq,
      approve: true,
      rolAsignado: 'director_musical',
      actorMembership: adminMem,
    });

    // Guitarrista solicita ingreso directo y Admin lo aprueba como integrante
    const musReq = await devMus.authService.submitJoinRequest(gwMus, true, team.id, 'Guitarra');
    const musApproved = await devAdmin.authService.reviewJoinRequest(gwAdmin, true, {
      request: musReq,
      approve: true,
      rolAsignado: 'integrante',
      actorMembership: adminMem,
    });

    await devDir.repos.teamRepo.saveTeam(team);
    await devDir.repos.teamRepo.setActiveTeamId(team.id);
    await devMus.repos.teamRepo.saveTeam(team);
    await devMus.repos.teamRepo.setActiveTeamId(team.id);

    // Director crea canción, arreglo estructurado y adjunta PDF offline
    const song = await devDir.songService.createSong({
      team_id: team.id,
      titulo: 'Gloria en lo Alto',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
      bpm_original: 76,
    });
    const parsed = parseBracketLine('[G]Gloria a [D/F#]Dios');
    const arr = await devDir.songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Full Band',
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
              texto_letra: parsed.textoLetra,
              acordes: parsed.chords,
            },
          ],
        },
        {
          tipo_seccion: 'coro',
          etiqueta_seccion: 'Coro',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: 'Aleluya',
              acordes: parseBracketLine('[C]Ale[D]luya').chords,
            },
          ],
        },
      ],
    );

    const pdfBytes = new TextEncoder().encode('%PDF-1.4 gloria').buffer;
    await devDir.resourceService.addResource({
      teamId: team.id,
      songId: song.id,
      tipo: 'pdf',
      filename: 'gloria.pdf',
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      actorMembershipId: dirApproved.membership!.id,
      gateway: gwDir,
      isOnline: false, // encolado offline primero
      keepOfflineCopy: true,
    });

    // Director crea setlist, congela instantánea, publica oficialmente y crea servicio asignando al Guitarrista
    const setlist = await devDir.setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Domingo Mañana',
    });
    await devDir.setlistService.addDraftItem(setlist.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'A',
      tonalidad_modo: 'mayor',
      bpm: 78,
    });
    const localSnap = await devDir.setlistService.freezeLocalSnapshot(
      setlist.id,
      team.id,
      'Listo para domingo',
    );
    await devDir.syncEngine.synchronizeTeam(gwDir, team.id, { isOnline: true });

    const publishedVer = await devDir.authService.publishSetlistOfficial(gwDir, true, {
      setlistId: setlist.id,
      teamId: team.id,
      localVersionId: localSnap.version.id,
      notasPublicacion: 'Versión oficial domingo',
      actorMembership: dirApproved.membership!,
    });

    // El administrador puede editar y publicar directamente una nueva versión.
    await devAdmin.syncEngine.synchronizeTeam(gwAdmin, team.id, { isOnline: true });
    await devAdmin.setlistService.updateSetlistMetadata(setlist.id, team.id, {
      nombre: 'Domingo Mañana actualizado',
    });
    const updatedSnapshot = await devAdmin.setlistService.freezeLocalSnapshot(setlist.id, team.id);
    await devAdmin.syncEngine.synchronizeTeam(gwAdmin, team.id, { isOnline: true });
    const publishInput = {
      setlistId: setlist.id, teamId: team.id, localVersionId: updatedSnapshot.version.id,
      actorMembership: adminMem,
    };
    const updated = await devAdmin.authService.publishSetlistOfficial(gwAdmin, true, publishInput);
    const retry = await devAdmin.authService.publishSetlistOfficial(gwAdmin, true, publishInput);
    expect(retry.id).toBe(updated.id);
    expect(updated.version_anterior_id).toBe(publishedVer.id);

    const svc = await devDir.agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Culto Matutino',
      fecha: '2026-12-27',
      hora_inicio: '09:30',
      estado: 'planificado',
      setlist_id: setlist.id,
      setlist_version_id: publishedVer.id,
      funciones_requeridas: [{ id: crypto.randomUUID(), funcion: 'Guitarra', cantidad: 1 }],
    });
    const asg = await devDir.agendaService.createAssignment({
      service_id: svc.id,
      team_id: team.id,
      membership_id: musApproved.membership!.id,
      funcion_musical: 'Guitarra',
    });
    await devDir.syncEngine.synchronizeTeam(gwDir, team.id, { isOnline: true });

    // Dispositivo 2 (Guitarrista) sincroniza y recibe canción + arreglo completo + versión oficial + servicio + asignación
    await devMus.syncEngine.synchronizeTeam(gwMus, team.id, { isOnline: true });

    const musSongDetails = await devMus.songService.getSongDetails(song.id, team.id);
    expect(musSongDetails?.arreglos[0].nombre_arreglo).toBe('Full Band');
    expect(musSongDetails?.arreglos[0].secciones).toHaveLength(2);
    expect(musSongDetails?.arreglos[0].secciones[0].lineas[0].acordes).toHaveLength(2);

    const musResources = await devMus.resourceService.listBySong(song.id, team.id);
    expect(musResources).toHaveLength(1);
    const downloadedBytes = await devMus.resourceService.downloadRemoteForOffline(
      musResources[0],
      gwMus,
    );
    expect(downloadedBytes.bytes.byteLength).toBeGreaterThan(0);

    const musVer = await devMus.setlistService.getVersionDetails(publishedVer.id, team.id);
    expect(musVer?.version.estado_publicacion).toBe('publicada_oficial');
    expect(musVer?.items).toHaveLength(1);
    expect((await devMus.setlistService.getSetlistDetails(setlist.id, team.id))?.setlist.version_vigente_id).toBe(updated.id);
    expect((await devMus.setlistService.getVersionDetails(updated.id, team.id))?.items).toHaveLength(1);
    const notices = (await devMus.commRepos.notificationRepo.listByTeam(team.id))
      .filter(n => n.referencia_tipo === 'setlist_version');
    expect(notices).toHaveLength(2);
    await expect(devMus.authService.publishSetlistOfficial(gwMus, true, {
      ...publishInput, actorMembership: musApproved.membership!,
    })).rejects.toThrow();

    // Verificar navegación por secciones de StageMode sobre versión oficial sincronizada
    render(
      <StageModeView
        versionId={publishedVer.id}
        teamId={team.id}
        setlistService={devMus.setlistService}
        isOnline={false}
        onExit={() => {}}
      />,
    );
    expect(await screen.findByRole('navigation', { name: 'Navegación por secciones' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    expect(screen.getByText('Publicada oficialmente')).toBeDefined();

    // Guitarrista responde offline a SU asignación y luego sincroniza
    await devMus.agendaService.registerParticipation({
      assignmentId: asg.id,
      serviceId: svc.id,
      teamId: team.id,
      membershipId: musApproved.membership!.id,
      respuesta: 'aceptado',
      comentario: 'Confirmado desde mi teléfono',
    });
    const musPush = await devMus.syncEngine.synchronizeTeam(gwMus, team.id, { isOnline: true });
    expect(musPush.pushedApplied).toBe(1);

    // Integrante NO puede ejecutar operaciones protegidas ni Categoría 3 sin conexión
    await expect(
      devMus.authService.cancelServiceOfficialRemote(gwMus, false, {
        serviceId: svc.id,
        actorMembership: dirApproved.membership!,
      }),
    ).rejects.toThrow(/exige conexión/i);

    await expect(
      devMus.authService.publishSetlistOfficial(gwMus, true, {
        setlistId: setlist.id,
        teamId: team.id,
        localVersionId: publishedVer.id,
        actorMembership: musApproved.membership!,
      }),
    ).rejects.toThrow(/Director musical/i);
  });

  it('restringe exportación de respaldo completo y muestra controles de gobernanza según rol en UI', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin UI', 'admin-ui@equipo.test', 'claveSegura123');
    server.registerVerifiedAccount('Líder UI', 'lider-ui@equipo.test', 'claveSegura123');

    const gwAdmin = server.createDeviceGateway('admin-ui@equipo.test');
    const created = await gwAdmin.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Gobernanza UI',
    });
    const gwLider = server.createDeviceGateway('lider-ui@equipo.test');
    const req = await gwLider.submitJoinRequest(created.team.id, 'Líder');
    await gwAdmin.reviewJoinRequest({
      join_request_id: req.id,
      approve: true,
      rol_asignado: 'lider',
    });

    const dbName = makeDb('ui-gov');
    render(<AppShell dbName={dbName} remoteGateway={gwLider} />);

    await waitFor(async () => {
      expect((await screen.findAllByText(/Equipo Gobernanza UI/i)).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Equipo' })[0]);
    expect(await screen.findByRole('heading', { name: 'Equipo' })).toBeDefined();
    expect(screen.queryByRole('tab', { name: /Invitar y solicitudes/i })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mi cuenta y perfil' })[0]);
    expect(screen.queryByRole('button', { name: 'Administración y respaldos' })).toBeNull();
  });
});
