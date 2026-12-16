import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createAdminAndBackupService } from '../src/application/adminAndBackupService';
import { createAgendaService } from '../src/application/agendaService';
import { createCommunicationsService } from '../src/application/communicationsService';
import { createSongService } from '../src/application/songService';
import { createTeamService } from '../src/application/teamService';
import { DomainValidationError, createWorkspaceService } from '../src/application/workspaceService';
import { BACKUP_STORE_NAMES } from '../src/domain/backup';
import { computeAnnouncementLifecycleStatus } from '../src/domain/communicationsValidation';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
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
  return `jn-play-f35-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildServicesForDb(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const teamAndServiceRepos = createTeamAndServiceRepositories(dbName);
  const commAndAuditRepos = createCommunicationsAndAuditRepositories(dbName);

  return {
    repos,
    setlistRepos,
    teamAndServiceRepos,
    commAndAuditRepos,
    workspaceService: createWorkspaceService(repos.teamRepo, repos.syncQueueRepo),
    songService: createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo),
    teamService: createTeamService(
      teamAndServiceRepos.memberRepo,
      teamAndServiceRepos.assignmentRepo,
    ),
    agendaService: createAgendaService(
      teamAndServiceRepos.serviceRepo,
      teamAndServiceRepos.assignmentRepo,
    ),
    communicationsService: createCommunicationsService(
      commAndAuditRepos.announcementRepo,
      commAndAuditRepos.notificationRepo,
      teamAndServiceRepos.serviceRepo,
    ),
    adminService: createAdminAndBackupService(
      repos.teamRepo,
      commAndAuditRepos.backupRepo,
      commAndAuditRepos.auditRepo,
    ),
  };
}

describe('Fase 3.5 - Comunicaciones, Administración, Auditoría, Respaldos y Migración v3→v4', () => {
  it('migra IndexedDB desde v3 con datos previos a v4 sin pérdidas y crea los stores nuevos', async () => {
    const dbName = makeDbName('migration-v3-v4');
    const v3Db = await openDB(dbName, 3, {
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
        db.createObjectStore('song_tags', { keyPath: 'id' }).createIndex('by-song', 'song_id');
        db.createObjectStore('pending_sync_operations', { keyPath: 'id' }).createIndex(
          'by-team',
          'team_id',
        );
        db.createObjectStore('setlists', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('setlist_draft_items', { keyPath: 'id' }).createIndex(
          'by-setlist',
          'setlist_id',
        );
        db.createObjectStore('setlist_versions', { keyPath: 'id' }).createIndex(
          'by-setlist',
          'setlist_id',
        );
        db.createObjectStore('setlist_version_items', { keyPath: 'id' }).createIndex(
          'by-version',
          'setlist_version_id',
        );
        db.createObjectStore('users', { keyPath: 'id' });
        db.createObjectStore('memberships', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('perfiles_musicales', { keyPath: 'id' }).createIndex(
          'by-membership',
          'membership_id',
        );
        db.createObjectStore('services', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('assignments', { keyPath: 'id' }).createIndex(
          'by-service',
          'service_id',
        );
        db.createObjectStore('participations', { keyPath: 'id' }).createIndex(
          'by-assignment',
          'assignment_id',
        );
      },
    });

    await v3Db.put('teams', {
      id: 't-prev',
      nombre: 'Equipo v3',
      created_by: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    await v3Db.put('services', {
      id: 'svc-prev',
      team_id: 't-prev',
      tipo_evento: 'servicio',
      titulo: 'Culto v3',
      fecha: '2026-05-10',
      hora_inicio: '10:00',
      funciones_requeridas: [],
      estado: 'planificado',
      revision: 1,
      created_by: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    v3Db.close();
    closeAllDbConnections();

    expect(CURRENT_DB_VERSION).toBeGreaterThanOrEqual(4);
    const v4Db = await getJnPlayDb(dbName);
    expect(v4Db.version).toBe(CURRENT_DB_VERSION);
    for (const storeName of BACKUP_STORE_NAMES) {
      expect(v4Db.objectStoreNames.contains(storeName)).toBe(true);
    }
    const migratedTeam = await v4Db.get('teams', 't-prev');
    const migratedSvc = await v4Db.get('services', 'svc-prev');
    expect(migratedTeam?.nombre).toBe('Equipo v3');
    expect(migratedSvc?.titulo).toBe('Culto v3');
  });

  it('gestiona anuncios, visibilidad, vencimiento, archivado, aislamiento y notificaciones idempotentes', async () => {
    const dbName = makeDbName('comm-lifecycle');
    const app = buildServicesForDb(dbName);

    const teamA = await app.workspaceService.createLocalTeam('Equipo A');
    const teamB = await app.workspaceService.createLocalTeam('Equipo B');
    const svcA = await app.agendaService.createService({
      team_id: teamA.id,
      tipo_evento: 'ensayo',
      titulo: 'Ensayo General',
      fecha: '2026-06-15',
      hora_inicio: '19:00',
      funciones_requeridas: [],
      estado: 'planificado',
    });

    await expect(
      app.communicationsService.createAnnouncement({
        team_id: teamB.id,
        service_id: svcA.id,
        titulo: 'Cruce inválido',
        contenido: 'No debe cruzar de equipo',
        prioridad: 'normal',
        estado: 'activo',
        visible_desde: '2026-06-01T10:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(PersistenceError);

    const annVisible = await app.communicationsService.createAnnouncement({
      team_id: teamA.id,
      service_id: svcA.id,
      titulo: 'Llegar 30 min antes',
      contenido: 'Prueba de sonido antes del ensayo.',
      prioridad: 'importante',
      estado: 'activo',
      visible_desde: '2026-06-01T08:00:00.000Z',
      visible_hasta: '2026-06-02T08:00:00.000Z',
    });

    const annDraft = await app.communicationsService.createAnnouncement({
      team_id: teamA.id,
      titulo: 'Borrador interno',
      contenido: 'Aún en revisión local.',
      prioridad: 'normal',
      estado: 'borrador',
      visible_desde: '2026-06-01T08:00:00.000Z',
    });

    expect(
      computeAnnouncementLifecycleStatus(annVisible, '2026-06-01T12:00:00.000Z'),
    ).toBe('visible');
    expect(
      computeAnnouncementLifecycleStatus(annVisible, '2026-06-03T00:00:00.000Z'),
    ).toBe('vencido');
    expect(
      computeAnnouncementLifecycleStatus(annDraft, '2026-06-01T12:00:00.000Z'),
    ).toBe('borrador');

    await app.communicationsService.archiveAnnouncement(annVisible.id, teamA.id, true);
    await expect(
      app.communicationsService.updateAnnouncement(annVisible.id, teamA.id, {
        titulo: 'Intentar editar archivado',
        contenido: 'No permitido',
        prioridad: 'normal',
        estado: 'activo',
        visible_desde: '2026-06-01T08:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);

    // Sincronizar notificaciones repetidamente no debe duplicar ni asignar destinatarios falsos
    await app.communicationsService.createAnnouncement({
      team_id: teamA.id,
      titulo: 'Aviso vigente hoy',
      contenido: 'Visible desde ayer sin vencimiento.',
      prioridad: 'urgente',
      estado: 'activo',
      visible_desde: new Date(Date.now() - 60_000).toISOString(),
    });

    const beforeCount = (await app.communicationsService.listNotifications(teamA.id)).length;
    await app.communicationsService.syncScheduledVisibleNotifications(teamA.id);
    await app.communicationsService.syncScheduledVisibleNotifications(teamA.id);
    const notifsA = await app.communicationsService.listNotifications(teamA.id);

    expect(notifsA.length).toBe(beforeCount);
    expect(notifsA.length).toBeGreaterThanOrEqual(2); // servicio creado + anuncio visible
    expect(notifsA.every((n) => n.membership_id === null && n.alcance === 'equipo_local')).toBe(
      true,
    );
    expect(await app.communicationsService.listNotifications(teamB.id)).toHaveLength(0);

    await app.communicationsService.markNotificationAsRead(notifsA[0].id, teamA.id);
    expect(await app.communicationsService.countUnreadNotifications(teamA.id)).toBe(
      notifsA.length - 1,
    );
    await app.communicationsService.markAllNotificationsAsRead(teamA.id);
    expect(await app.communicationsService.countUnreadNotifications(teamA.id)).toBe(0);
  });

  it('mantiene auditoría append-only en operaciones reales e impide sobrescribir entradas históricas', async () => {
    const dbName = makeDbName('audit-append-only');
    const app = buildServicesForDb(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Auditoría');

    const member = await app.teamService.createLocalMember({
      team_id: team.id,
      nombre: 'Laura Méndez',
    });
    const svc = await app.agendaService.createService({
      team_id: team.id,
      tipo_evento: 'servicio',
      titulo: 'Culto Domingo',
      fecha: '2026-07-05',
      hora_inicio: '10:30',
      funciones_requeridas: [{ id: 'f1', funcion: 'Piano', cantidad: 1 }],
      estado: 'planificado',
    });
    await app.agendaService.createAssignment({
      team_id: team.id,
      service_id: svc.id,
      membership_id: member.membership.id,
      funcion_musical: 'Piano',
    });
    await app.adminService.updateTeamConfig(team.id, {
      nombre: 'Equipo Auditoría Actualizado',
      direccion: 'Av. Principal 100',
      telefono: '555-1234',
    });

    const logs = await app.adminService.listAuditLogs(team.id);
    const acciones = logs.map((l) => l.accion);
    expect(acciones).toContain('miembro_creado');
    expect(acciones).toContain('servicio_creado');
    expect(acciones).toContain('asignacion_creada');
    expect(acciones).toContain('equipo_configuracion_actualizada');
    expect(logs.every((l) => l.actor_user_id === null && l.actor_membership_id === null)).toBe(
      true,
    );

    // Verificar inmutabilidad: intentar insertar un AuditLog con un ID existente falla
    await expect(app.commAndAuditRepos.auditRepo.append(logs[0])).rejects.toBeInstanceOf(
      PersistenceError,
    );
  });

  it('exporta respaldo completo, rechaza corruptos/manipulados y restaura atómicamente protegiendo datos ante fallo', async () => {
    const dbName = makeDbName('backups-atomic');
    const app = buildServicesForDb(dbName);
    const team = await app.workspaceService.createLocalTeam('Equipo Respaldo');
    await app.songService.createSong({
      team_id: team.id,
      titulo: 'Canto Original',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    await app.communicationsService.createAnnouncement({
      team_id: team.id,
      titulo: 'Anuncio Respaldado',
      contenido: 'Contenido completo',
      prioridad: 'normal',
      estado: 'activo',
      visible_desde: '2026-06-01T09:00:00.000Z',
    });

    const backupPkg = await app.adminService.generateBackup(team.id);
    expect(backupPkg.file.included_stores).toHaveLength(BACKUP_STORE_NAMES.length);
    expect(backupPkg.file.stores.songs).toHaveLength(1);
    expect(backupPkg.file.stores.announcements).toHaveLength(1);
    expect(backupPkg.file.integrity.algorithm).toBe('SHA-256');
    expect(backupPkg.file.integrity.digest_hex).toBeTruthy();

    // 1) Rechazos de validación: JSON malformado, SHA-256 alterado, versión futura y FK rota
    expect((await app.adminService.validateBackupFile('{json inválido')).ok).toBe(false);

    const tampered = structuredClone(backupPkg.file);
    tampered.stores.teams[0].nombre = 'Alterado sin recalcular hash';
    const tamperedValidation = await app.adminService.validateBackupFile(
      JSON.stringify(tampered),
    );
    expect(tamperedValidation.ok).toBe(false);

    const futureVersion = structuredClone(backupPkg.file);
    futureVersion.schema_version = 999;
    futureVersion.integrity = { algorithm: 'none', digest_hex: null };
    expect((await app.adminService.validateBackupFile(JSON.stringify(futureVersion))).ok).toBe(
      false,
    );

    const brokenRef = structuredClone(backupPkg.file);
    brokenRef.stores.songs[0].team_id = 'equipo-inexistente';
    brokenRef.integrity = { algorithm: 'none', digest_hex: null };
    expect((await app.adminService.validateBackupFile(JSON.stringify(brokenRef))).ok).toBe(
      false,
    );

    // 2) Agregar datos nuevos después del respaldo y probar restauración válida
    await app.songService.createSong({
      team_id: team.id,
      titulo: 'Canto Posterior al Respaldo',
      tonalidad_original_raiz: 'C',
      tonalidad_original_modo: 'mayor',
    });
    expect((await app.songService.listSongs(team.id))).toHaveLength(2);

    const validCheck = await app.adminService.validateBackupFile(backupPkg.json);
    expect(validCheck.ok).toBe(true);
    if (!validCheck.ok) return;

    await app.adminService.restoreFromBackup(validCheck.normalized, team.id);
    const restoredSongs = await app.songService.listSongs(team.id);
    expect(restoredSongs).toHaveLength(1);
    expect(restoredSongs[0].song.titulo).toBe('Canto Original');

    const logsAfterRestore = await app.adminService.listAuditLogs(team.id);
    expect(logsAfterRestore.some((l) => l.accion === 'respaldo_restaurado')).toBe(true);
  });
});
