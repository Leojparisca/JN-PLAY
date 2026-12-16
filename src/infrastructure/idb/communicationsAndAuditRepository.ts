import {
  BACKUP_STORE_NAMES,
  BackupStoresData,
} from '../../domain/backup';
import {
  Announcement,
  AuditLog,
  Notification,
  PendingSyncOperation,
  Team,
} from '../../domain/models';
import {
  DEFAULT_DB_NAME,
  PersistenceError,
  getJnPlayDb,
  mapStorageError,
} from './db';

const LAST_BACKUP_META_KEY = 'last_backup_meta';

export interface LastBackupMeta {
  generated_at: string;
  format_version: number;
  schema_version: number;
  filename: string;
}

export interface AnnouncementRepository {
  listByTeam(teamId: string): Promise<Announcement[]>;
  getById(id: string, teamId: string): Promise<Announcement | undefined>;
  saveAnnouncement(
    announcement: Announcement,
    pendingOp: PendingSyncOperation,
    auditLog: AuditLog,
    notification?: Notification,
  ): Promise<Announcement>;
}

export interface NotificationRepository {
  listByTeam(teamId: string): Promise<Notification[]>;
  countUnreadByTeam(teamId: string): Promise<number>;
  appendIdempotent(notification: Notification): Promise<boolean>;
  markAsRead(notificationId: string, teamId: string): Promise<void>;
  markAllAsRead(teamId: string): Promise<void>;
}

/**
 * Repositorio append-only de auditoría: solo permite insertar y consultar.
 * No expone métodos de actualización ni borrado para registros históricos.
 */
export interface AuditRepository {
  listByTeam(teamId: string): Promise<AuditLog[]>;
  append(entry: AuditLog): Promise<AuditLog>;
}

export interface BackupRepository {
  exportAllStores(): Promise<BackupStoresData>;
  getLastBackupMeta(): Promise<LastBackupMeta | null>;
  saveLastBackupMeta(meta: LastBackupMeta): Promise<void>;
  restoreAllStoresAtomic(stores: BackupStoresData, restoreAudit: AuditLog): Promise<void>;
  updateTeamWithAudit(
    team: Team,
    pendingOp: PendingSyncOperation | undefined,
    auditLog: AuditLog,
  ): Promise<Team>;
}

export function createCommunicationsAndAuditRepositories(dbName = DEFAULT_DB_NAME): {
  announcementRepo: AnnouncementRepository;
  notificationRepo: NotificationRepository;
  auditRepo: AuditRepository;
  backupRepo: BackupRepository;
} {
  const announcementRepo: AnnouncementRepository = {
    async listByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('announcements', 'by-team', teamId);
        return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar los anuncios del equipo.');
      }
    },

    async getById(id, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const item = await db.get('announcements', id);
        if (!item) return undefined;
        if (item.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El anuncio solicitado no pertenece al equipo activo.',
          );
        }
        return item;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar el anuncio.');
      }
    },

    async saveAnnouncement(announcement, pendingOp, auditLog, notification) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'teams',
            'services',
            'announcements',
            'pending_sync_operations',
            'audit_logs',
            'notifications',
          ],
          'readwrite',
        );

        const team = await tx.objectStore('teams').get(announcement.team_id);
        if (!team) {
          throw new PersistenceError('INTEGRITY_ERROR', 'El equipo indicado no existe.');
        }

        const existing = await tx.objectStore('announcements').get(announcement.id);
        if (existing && existing.team_id !== announcement.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede transferir un anuncio a otro equipo.',
          );
        }

        if (announcement.service_id) {
          const svc = await tx.objectStore('services').get(announcement.service_id);
          if (!svc || svc.team_id !== announcement.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'El servicio asociado al anuncio no pertenece al equipo activo.',
            );
          }
        }

        const existingAudit = await tx.objectStore('audit_logs').get(auditLog.id);
        if (existingAudit) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Un evento de auditoría histórico no puede sobrescribirse.',
          );
        }

        await tx.objectStore('announcements').put(announcement);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.objectStore('audit_logs').put(auditLog);

        if (notification) {
          const notifStore = tx.objectStore('notifications');
          let alreadyExists = false;
          if (notification.clave_idempotencia) {
            const matches = await notifStore
              .index('by-idempotencia')
              .getAll(notification.clave_idempotencia);
            alreadyExists = matches.some((n) => n.team_id === notification.team_id);
          }
          if (!alreadyExists) {
            await notifStore.put(notification);
          }
        }

        await tx.done;
        return announcement;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el anuncio.');
      }
    },
  };

  const notificationRepo: NotificationRepository = {
    async listByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('notifications', 'by-team', teamId);
        return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar las notificaciones.');
      }
    },

    async countUnreadByTeam(teamId) {
      const list = await notificationRepo.listByTeam(teamId);
      return list.filter((n) => !n.leida).length;
    },

    async appendIdempotent(notification) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['notifications'], 'readwrite');
        const store = tx.objectStore('notifications');

        if (notification.clave_idempotencia) {
          const matches = await store
            .index('by-idempotencia')
            .getAll(notification.clave_idempotencia);
          if (matches.some((n) => n.team_id === notification.team_id)) {
            await tx.done;
            return false;
          }
        }

        await store.put(notification);
        await tx.done;
        return true;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo registrar la notificación local.');
      }
    },

    async markAsRead(notificationId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['notifications'], 'readwrite');
        const store = tx.objectStore('notifications');
        const existing = await store.get(notificationId);
        if (!existing || existing.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La notificación no existe o pertenece a otro equipo.',
          );
        }
        if (!existing.leida) {
          await store.put({
            ...existing,
            leida: true,
            leida_en: new Date().toISOString(),
          });
        }
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo marcar la notificación como leída.');
      }
    },

    async markAllAsRead(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['notifications'], 'readwrite');
        const store = tx.objectStore('notifications');
        const all = await store.index('by-team').getAll(teamId);
        const now = new Date().toISOString();
        for (const item of all) {
          if (!item.leida) {
            await store.put({ ...item, leida: true, leida_en: now });
          }
        }
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudieron marcar las notificaciones como leídas.');
      }
    },
  };

  const auditRepo: AuditRepository = {
    async listByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const all = await db.getAll('audit_logs');
        return all
          .filter((entry) => entry.team_id === teamId || entry.team_id === null)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar el historial de auditoría.');
      }
    },

    async append(entry) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['audit_logs'], 'readwrite');
        const store = tx.objectStore('audit_logs');
        const existing = await store.get(entry.id);
        if (existing) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El historial de auditoría es append-only; no se permite modificar registros existentes.',
          );
        }
        await store.put(entry);
        await tx.done;
        return entry;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo registrar el evento de auditoría.');
      }
    },
  };

  const backupRepo: BackupRepository = {
    async exportAllStores() {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction([...BACKUP_STORE_NAMES], 'readonly');
        const data = {} as Record<string, unknown[]>;
        for (const storeName of BACKUP_STORE_NAMES) {
          data[storeName] = await tx.objectStore(storeName).getAll();
        }
        await tx.done;
        return data as unknown as BackupStoresData;
      } catch (err) {
        throw mapStorageError(err, 'No se pudieron leer los almacenes de IndexedDB para exportar.');
      }
    },

    async getLastBackupMeta() {
      try {
        const db = await getJnPlayDb(dbName);
        const entry = await db.get('app_state', LAST_BACKUP_META_KEY);
        if (!entry) return null;
        return JSON.parse(entry.value) as LastBackupMeta;
      } catch {
        return null;
      }
    },

    async saveLastBackupMeta(meta) {
      try {
        const db = await getJnPlayDb(dbName);
        await db.put('app_state', {
          key: LAST_BACKUP_META_KEY,
          value: JSON.stringify(meta),
          updated_at: meta.generated_at,
        });
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar la metadata del último respaldo.');
      }
    },

    async restoreAllStoresAtomic(stores, restoreAudit) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction([...BACKUP_STORE_NAMES], 'readwrite');

        for (const storeName of BACKUP_STORE_NAMES) {
          const objectStore = tx.objectStore(storeName);
          await objectStore.clear();
          const rows = stores[storeName] as unknown[];
          for (const row of rows) {
            await objectStore.put(row as never);
          }
        }

        const auditStore = tx.objectStore('audit_logs');
        const auditExists = await auditStore.get(restoreAudit.id);
        if (!auditExists) {
          await auditStore.put(restoreAudit);
        }

        await tx.done;
      } catch (err) {
        throw mapStorageError(
          err,
          'Falló la restauración atómica. Los datos previos fueron conservados sin cambios parciales.',
        );
      }
    },

    async updateTeamWithAudit(team, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['teams', 'pending_sync_operations', 'audit_logs'], 'readwrite');
        const existing = await tx.objectStore('teams').get(team.id);
        if (!existing) {
          throw new PersistenceError('NOT_FOUND', 'El equipo indicado no existe.');
        }
        const auditExists = await tx.objectStore('audit_logs').get(auditLog.id);
        if (auditExists) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se permite sobrescribir un registro de auditoría.',
          );
        }

        await tx.objectStore('teams').put(team);
        if (pendingOp) {
          await tx.objectStore('pending_sync_operations').put(pendingOp);
        }
        await tx.objectStore('audit_logs').put(auditLog);
        await tx.done;
        return team;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar la configuración del equipo.');
      }
    },
  };

  return { announcementRepo, notificationRepo, auditRepo, backupRepo };
}
