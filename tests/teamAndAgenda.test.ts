import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createAgendaService } from '../src/application/agendaService';
import { createSetlistService } from '../src/application/setlistService';
import { createSongService } from '../src/application/songService';
import { createTeamService } from '../src/application/teamService';
import { DomainValidationError, createWorkspaceService } from '../src/application/workspaceService';
import { buildMonthGrid, shiftMonth } from '../src/domain/agendaDates';
import { computeServiceFunctionCoverage } from '../src/domain/teamAndServiceValidation';
import {
  CURRENT_DB_VERSION,
  PersistenceError,
  closeAllDbConnections,
  getJnPlayDb,
} from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';

function makeDbName(label: string): string {
  return `jn-play-f34-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Fase 3.4 - Equipo, Agenda, Servicios, Asignaciones, Participación y Migración v2→v3', () => {
  it('migra IndexedDB desde v2 con datos reales de Canciones y Setlists a v3 sin pérdidas', async () => {
    const dbName = makeDbName('migration-v2-v3');
    const v2Db = await openDB(dbName, 2, {
      upgrade(db) {
        db.createObjectStore('teams', { keyPath: 'id' }).createIndex('by-nombre', 'nombre');
        db.createObjectStore('app_state', { keyPath: 'key' });
        const songs = db.createObjectStore('songs', { keyPath: 'id' });
        songs.createIndex('by-team', 'team_id');
        songs.createIndex('by-titulo', 'titulo');
        const arrs = db.createObjectStore('arrangements', { keyPath: 'id' });
        arrs.createIndex('by-song', 'song_id');
        arrs.createIndex('by-team', 'team_id');
        db.createObjectStore('song_sections', { keyPath: 'id' }).createIndex(
          'by-arrangement',
          'arrangement_id',
        );
        db.createObjectStore('section_lines', { keyPath: 'id' }).createIndex(
          'by-section',
          'section_id',
        );
        db.createObjectStore('chord_placements', { keyPath: 'id' }).createIndex(
          'by-line',
          'line_id',
        );
        db.createObjectStore('tags', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        const st = db.createObjectStore('song_tags', { keyPath: 'id' });
        st.createIndex('by-song', 'song_id');
        st.createIndex('by-tag', 'tag_id');
        const sync = db.createObjectStore('pending_sync_operations', { keyPath: 'id' });
        sync.createIndex('by-team', 'team_id');
        sync.createIndex('by-estado', 'estado');
        const setlists = db.createObjectStore('setlists', { keyPath: 'id' });
        setlists.createIndex('by-team', 'team_id');
        setlists.createIndex('by-estado', 'estado');
        const dItems = db.createObjectStore('setlist_draft_items', { keyPath: 'id' });
        dItems.createIndex('by-setlist', 'setlist_id');
        dItems.createIndex('by-song', 'song_id');
        const vers = db.createObjectStore('setlist_versions', { keyPath: 'id' });
        vers.createIndex('by-setlist', 'setlist_id');
        vers.createIndex('by-team', 'team_id');
        db.createObjectStore('setlist_version_items', { keyPath: 'id' }).createIndex(
          'by-version',
          'setlist_version_id',
        );
      },
    });

    await v2Db.put('teams', {
      id: 'team-2',
      nombre: 'Equipo v2',
      created_by: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    });
    await v2Db.put('setlists', {
      id: 'sl-2',
      team_id: 'team-2',
      nombre: 'Setlist v2',
      estado: 'borrador',
      version_vigente_id: null,
      revision_borrador: 1,
      created_by: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    });
    v2Db.close();

    const v3Db = await getJnPlayDb(dbName);
    expect(v3Db.version).toBe(CURRENT_DB_VERSION);
    expect(Array.from(v3Db.objectStoreNames)).toEqual(
      expect.arrayContaining([
        'teams',
        'songs',
        'setlists',
        'setlist_versions',
        'users',
        'memberships',
        'perfiles_musicales',
        'services',
        'assignments',
        'participations',
      ]),
    );
    expect((await v3Db.get('teams', 'team-2'))?.nombre).toBe('Equipo v2');
    expect((await v3Db.get('setlists', 'sl-2'))?.nombre).toBe('Setlist v2');
  });

  it('gestiona integrantes locales, perfiles musicales múltiples y aislamiento por equipo sin simular roles', async () => {
    const dbName = makeDbName('team');
    const base = createIndexedDbRepositories(dbName);
    const tsRepos = createTeamAndServiceRepositories(dbName);
    const workspace = createWorkspaceService(base.teamRepo, base.syncQueueRepo);
    const teamService = createTeamService(tsRepos.memberRepo, tsRepos.assignmentRepo);

    const teamA = await workspace.createLocalTeam('Equipo A');
    const teamB = await workspace.createLocalTeam('Equipo B');

    const memberA = await teamService.createLocalMember({
      team_id: teamA.id,
      nombre: 'Daniela Ríos',
      email: 'daniela@ejemplo.com',
      telefono: '555-1234',
    });

    expect(memberA.user.es_registro_local).toBe(true);
    expect(memberA.membership.rol).toBeNull();
    expect(memberA.membership.estado).toBe('pendiente');
    expect(memberA.membership.origen).toBe('registro_local');

    await teamService.saveMusicalProfile(teamA.id, {
      membership_id: memberA.membership.id,
      instrumento: 'Piano',
      funcion: 'Teclado principal',
      habilidad_nivel: 'advanced',
      es_principal: true,
    });
    await teamService.saveMusicalProfile(teamA.id, {
      membership_id: memberA.membership.id,
      instrumento: 'Voz',
      funcion: 'Coros',
      habilidad_nivel: 'intermediate',
    });

    const summary = await teamService.getTeamMusicalSummary(teamA.id);
    expect(summary.totalActive).toBe(1);
    expect(summary.instruments).toHaveLength(2);

    // Equipo B no puede ver ni consultar a Daniela
    expect(await teamService.listMembers(teamB.id)).toHaveLength(0);
    await expect(
      teamService.getMemberDetails(memberA.membership.id, teamB.id),
    ).rejects.toBeInstanceOf(PersistenceError);

    // Validación de datos obligatorios
    await expect(
      teamService.createLocalMember({ team_id: teamA.id, nombre: '   ' }),
    ).rejects.toBeInstanceOf(DomainValidationError);

    // Archivado local conserva perfil
    await teamService.setMemberArchived(memberA.membership.id, teamA.id, true);
    expect(await teamService.listMembers(teamA.id)).toHaveLength(0);
    const archivedList = await teamService.listMembers(teamA.id, { includeArchived: true });
    expect(archivedList).toHaveLength(1);
    expect(archivedList[0].perfiles).toHaveLength(2);
  });

  it('ejecuta flujo completo de servicio, setlist version, funciones, asignaciones, historial de participación y cancelación', async () => {
    const dbName = makeDbName('full-flow');
    const base = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const tsRepos = createTeamAndServiceRepositories(dbName);

    const workspace = createWorkspaceService(base.teamRepo, base.syncQueueRepo);
    const songService = createSongService(
      base.songRepo,
      base.arrangementRepo,
      base.syncQueueRepo,
    );
    const setlistService = createSetlistService(
      setlistRepos.setlistRepo,
      setlistRepos.setlistVersionRepo,
    );
    const teamService = createTeamService(tsRepos.memberRepo, tsRepos.assignmentRepo);
    const agendaService = createAgendaService(tsRepos.serviceRepo, tsRepos.assignmentRepo);

    const team = await workspace.createLocalTeam('Alabanza Central');
    const teamOther = await workspace.createLocalTeam('Otro Equipo');

    const member1 = await teamService.createLocalMember({ team_id: team.id, nombre: 'Lucas Paz' });
    const member2 = await teamService.createLocalMember({ team_id: team.id, nombre: 'Ana Sol' });
    const memberOther = await teamService.createLocalMember({
      team_id: teamOther.id,
      nombre: 'Externo',
    });

    await teamService.saveMusicalProfile(team.id, {
      membership_id: member1.membership.id,
      instrumento: 'Piano',
      funcion: 'Piano',
    });

    const song = await songService.createSong({ team_id: team.id, titulo: 'Grande Es Tu Amor' });
    const arr = await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Base',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'auto',
      },
      [],
    );
    const setlist = await setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Domingo 20',
    });
    await setlistService.addDraftItem(setlist.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'G',
      tonalidad_modo: 'mayor',
    });
    const snap = await setlistService.freezeLocalSnapshot(setlist.id, team.id);

    // Validación de horas inválidas
    await expect(
      agendaService.createService({
        team_id: team.id,
        tipo_evento: 'servicio',
        titulo: 'Servicio Inválido',
        fecha: '2026-12-20',
        hora_inicio: '12:00',
        hora_fin: '11:00',
        responsable_membership_id: null,
        funciones_requeridas: [],
        estado: 'planificado',
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);

    // Crea servicio asociando versión concreta del setlist y funciones requeridas
    const service = await agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Culto Dominical',
      fecha: '2026-12-20',
      hora_inicio: '10:00',
      hora_fin: '12:00',
      ubicacion: 'Auditorio A',
      responsable_membership_id: member1.membership.id,
      setlist_id: setlist.id,
      setlist_version_id: snap.version.id,
      funciones_requeridas: [
        { id: 'slot-1', funcion: 'Piano', cantidad: 1 },
        { id: 'slot-2', funcion: 'Voz principal', cantidad: 1 },
      ],
      estado: 'planificado',
    });

    // Asignación con integrante de otro equipo falla por aislamiento
    await expect(
      agendaService.createAssignment({
        service_id: service.id,
        team_id: team.id,
        membership_id: memberOther.membership.id,
        funcion_musical: 'Piano',
      }),
    ).rejects.toBeInstanceOf(PersistenceError);

    // Asignar Lucas a Piano -> estado inicial 'pendiente' (no debe contar como cubierto aún!)
    const assignment = await agendaService.createAssignment({
      service_id: service.id,
      team_id: team.id,
      membership_id: member1.membership.id,
      funcion_musical: 'Piano',
    });
    expect(assignment.estado).toBe('pendiente');

    let cov = computeServiceFunctionCoverage(service, [assignment]);
    expect(cov[0]).toMatchObject({
      funcion: 'Piano',
      confirmados: 0,
      pendientesOTentativos: 1,
      sinConfirmar: 1,
      sinAsignar: 0,
    });
    expect(cov[1]).toMatchObject({
      funcion: 'Voz principal',
      sinAsignar: 1,
      sinConfirmar: 1,
    });

    // Regla crítica: Participation.membership_id !== Assignment.membership_id debe fallar
    await expect(
      agendaService.registerParticipation({
        assignmentId: assignment.id,
        serviceId: service.id,
        teamId: team.id,
        membershipId: member2.membership.id,
        respuesta: 'aceptado',
      }),
    ).rejects.toBeInstanceOf(PersistenceError);

    // Respuesta válida #1 (tentativa) -> luego respuesta válida #2 (aceptado) conserva historial
    await agendaService.registerParticipation({
      assignmentId: assignment.id,
      serviceId: service.id,
      teamId: team.id,
      membershipId: member1.membership.id,
      respuesta: 'disponible_tentativa',
      comentario: 'Confirmo mañana',
    });
    const finalResp = await agendaService.registerParticipation({
      assignmentId: assignment.id,
      serviceId: service.id,
      teamId: team.id,
      membershipId: member1.membership.id,
      respuesta: 'aceptado',
      comentario: 'Confirmado',
    });
    expect(finalResp.assignment.estado).toBe('aceptada');

    cov = computeServiceFunctionCoverage(service, [finalResp.assignment]);
    expect(cov[0]).toMatchObject({ confirmados: 1, sinConfirmar: 0 });

    // Cancelar servicio -> conserva asignaciones, historial de 2 participaciones y NO archiva el setlist
    const canceled = await agendaService.cancelService(service.id, team.id, 'Lluvia');
    expect(canceled.estado).toBe('cancelado');

    cov = computeServiceFunctionCoverage(canceled, [finalResp.assignment]);
    expect(cov[0].confirmados).toBe(0);

    await closeAllDbConnections();

    const tsAfter = createTeamAndServiceRepositories(dbName);
    const agendaAfter = createAgendaService(tsAfter.serviceRepo, tsAfter.assignmentRepo);
    const setlistAfter = createSetlistService(
      createSetlistRepositories(dbName).setlistRepo,
      createSetlistRepositories(dbName).setlistVersionRepo,
    );

    const svcDetails = await agendaAfter.getServiceDetails(service.id, team.id);
    expect(svcDetails?.service.estado).toBe('cancelado');
    expect(svcDetails?.assignments).toHaveLength(1);
    expect(svcDetails?.assignments[0].participations).toHaveLength(2);
    expect(svcDetails?.assignments[0].participations.filter((p) => p.es_respuesta_vigente)).toHaveLength(1);

    const slDetails = await setlistAfter.getSetlistDetails(setlist.id, team.id);
    expect(slDetails?.setlist.estado).toBe('borrador');
    expect(slDetails?.versionsCount).toBe(1);
  });

  it('construye calendario mensual sin corrimiento de zona horaria', () => {
    const grid = buildMonthGrid(2026, 11); // Diciembre 2026
    expect(grid).toHaveLength(42);
    expect(grid.some((c) => c.isoDate === '2026-12-20' && c.inCurrentMonth)).toBe(true);
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, monthIndex0: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, monthIndex0: 11 });
  });
});
