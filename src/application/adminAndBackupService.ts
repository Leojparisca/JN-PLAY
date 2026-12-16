import {
  BACKUP_STORE_NAMES,
  BackupStoreName,
  BackupValidationResult,
  JN_PLAY_APP_VERSION,
  JN_PLAY_BACKUP_FORMAT_ID,
  JN_PLAY_BACKUP_FORMAT_VERSION,
  JnPlayBackupFile,
  buildCanonicalIntegrityInput,
  computeSha256Hex,
  validateAndNormalizeBackup,
} from '../domain/backup';
import {
  TeamConfigInput,
  validateTeamConfigInput,
} from '../domain/communicationsValidation';
import { computeAnnouncementLifecycleStatus } from '../domain/communicationsValidation';
import { AuditLog, Team } from '../domain/models';
import {
  AuditRepository,
  BackupRepository,
  LastBackupMeta,
} from '../infrastructure/idb/communicationsAndAuditRepository';
import { CURRENT_DB_VERSION, PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  StorageEstimateInfo,
  TeamRepository,
  getBrowserStorageInfo,
} from '../infrastructure/idb/repositories';
import {
  loadStagePreferences,
  saveStagePreferences,
} from '../infrastructure/preferences/stagePreferences';
import { DomainValidationError } from './workspaceService';

export interface AdminOverview {
  team: Team;
  counts: {
    membersActive: number;
    membersTotal: number;
    songsActive: number;
    setlistsActive: number;
    servicesTotal: number;
    announcementsVisible: number;
    announcementsTotal: number;
    notificationsUnread: number;
    pendingSyncOps: number;
    auditLogs: number;
  };
  storageInfo: StorageEstimateInfo;
  lastBackup: LastBackupMeta | null;
}

export interface GeneratedBackupPackage {
  file: JnPlayBackupFile;
  json: string;
  filename: string;
  meta: LastBackupMeta;
}

export function createAdminAndBackupService(
  teamRepo: TeamRepository,
  backupRepo: BackupRepository,
  auditRepo: AuditRepository,
) {
  function buildAuditEntry(
    teamId: string,
    accion: string,
    entidadTipo: string,
    entidadId: string,
    contexto: Record<string, unknown> = {},
  ): AuditLog {
    return {
      id: generateId(),
      team_id: teamId,
      actor_user_id: null,
      actor_membership_id: null,
      accion,
      entidad_tipo: entidadTipo,
      entidad_id: entidadId,
      contexto,
      origen_evento: 'local',
      created_at: new Date().toISOString(),
    };
  }

  return {
    async getAdminOverview(teamId: string): Promise<AdminOverview> {
      const [team, stores, storageInfo, lastBackup] = await Promise.all([
        teamRepo.getTeamById(teamId),
        backupRepo.exportAllStores(),
        getBrowserStorageInfo(),
        backupRepo.getLastBackupMeta(),
      ]);

      if (!team) {
        throw new PersistenceError('NOT_FOUND', 'El equipo activo no existe localmente.');
      }

      const teamMemberships = stores.memberships.filter((m) => m.team_id === teamId);
      const teamAnnouncements = stores.announcements.filter((a) => a.team_id === teamId);
      const nowIso = new Date().toISOString();

      return {
        team,
        counts: {
          membersActive: teamMemberships.filter((m) => m.estado !== 'retirada').length,
          membersTotal: teamMemberships.length,
          songsActive: stores.songs.filter((s) => s.team_id === teamId && s.activa).length,
          setlistsActive: stores.setlists.filter(
            (s) => s.team_id === teamId && s.estado !== 'archivado',
          ).length,
          servicesTotal: stores.services.filter((s) => s.team_id === teamId).length,
          announcementsVisible: teamAnnouncements.filter(
            (a) => computeAnnouncementLifecycleStatus(a, nowIso) === 'visible',
          ).length,
          announcementsTotal: teamAnnouncements.length,
          notificationsUnread: stores.notifications.filter(
            (n) => n.team_id === teamId && !n.leida,
          ).length,
          pendingSyncOps: stores.pending_sync_operations.filter(
            (op) => op.team_id === teamId && op.estado === 'pendiente',
          ).length,
          auditLogs: stores.audit_logs.filter((log) => log.team_id === teamId).length,
        },
        storageInfo,
        lastBackup,
      };
    },

    async updateTeamConfig(teamId: string, input: TeamConfigInput): Promise<Team> {
      const validation = validateTeamConfigInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const existing = await teamRepo.getTeamById(teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El equipo activo no existe localmente.');
      }

      const now = new Date().toISOString();
      const updated: Team = {
        ...existing,
        id: existing.id,
        nombre: input.nombre.trim(),
        descripcion: input.descripcion?.trim() || undefined,
        direccion: input.direccion?.trim() || undefined,
        telefono: input.telefono?.trim() || undefined,
        updated_at: now,
      };

      const auditLog = buildAuditEntry(
        teamId,
        'equipo_configuracion_actualizada',
        'team',
        teamId,
        {
          nombre: updated.nombre,
          tiene_direccion: Boolean(updated.direccion),
          tiene_telefono: Boolean(updated.telefono),
        },
      );

      // La administración oficial de equipo pertenece a Categoría 3 (exige conexión mediante
      // rpc_update_team_settings) y no debe encolarse como LWW en pending_sync_operations.
      return backupRepo.updateTeamWithAudit(updated, undefined, auditLog);
    },

    async listAuditLogs(
      teamId: string,
      filters?: { query?: string; entityType?: string; days?: number },
    ): Promise<AuditLog[]> {
      const logs = await auditRepo.listByTeam(teamId);
      const q = filters?.query?.trim().toLowerCase() ?? '';
      const entityType = filters?.entityType?.trim() ?? '';
      const cutoffMs =
        filters?.days && filters.days > 0
          ? Date.now() - filters.days * 24 * 60 * 60 * 1000
          : null;

      return logs.filter((entry) => {
        if (entityType && entry.entidad_tipo !== entityType) {
          return false;
        }
        if (cutoffMs !== null) {
          const entryMs = Date.parse(entry.created_at);
          if (!Number.isNaN(entryMs) && entryMs < cutoffMs) {
            return false;
          }
        }
        if (!q) return true;
        const metaText = JSON.stringify(entry.contexto);
        return (
          entry.accion.toLowerCase().includes(q) ||
          entry.entidad_tipo.toLowerCase().includes(q) ||
          entry.entidad_id.toLowerCase().includes(q) ||
          metaText.toLowerCase().includes(q)
        );
      });
    },

    async generateBackup(activeTeamId: string | null): Promise<GeneratedBackupPackage> {
      const stores = await backupRepo.exportAllStores();
      const exportedAt = new Date().toISOString();

      const counts = BACKUP_STORE_NAMES.reduce(
        (acc, name) => {
          acc[name] = stores[name].length;
          return acc;
        },
        {} as Record<BackupStoreName, number>,
      );

      const stagePreferences = loadStagePreferences();
      const basePayload: Omit<JnPlayBackupFile, 'integrity'> = {
        format_id: JN_PLAY_BACKUP_FORMAT_ID,
        format_version: JN_PLAY_BACKUP_FORMAT_VERSION,
        schema_version: CURRENT_DB_VERSION,
        app_version: JN_PLAY_APP_VERSION,
        exported_at: exportedAt,
        scope: 'full_local_workspace',
        included_stores: BACKUP_STORE_NAMES,
        counts,
        stores,
        preferences: {
          stage_preferences: stagePreferences,
        },
      };

      const digestHex = await computeSha256Hex(buildCanonicalIntegrityInput(basePayload));
      const file: JnPlayBackupFile = {
        ...basePayload,
        integrity: {
          algorithm: digestHex ? 'SHA-256' : 'none',
          digest_hex: digestHex,
        },
      };

      const filename = `jn-play-backup-${exportedAt.slice(0, 10)}.json`;
      const meta: LastBackupMeta = {
        generated_at: exportedAt,
        format_version: file.format_version,
        schema_version: file.schema_version,
        filename,
      };

      await backupRepo.saveLastBackupMeta(meta);

      const auditTeamId = activeTeamId ?? stores.teams[0]?.id;
      if (auditTeamId) {
        await auditRepo.append(
          buildAuditEntry(auditTeamId, 'respaldo_exportado', 'backup', filename, {
            format_version: file.format_version,
            schema_version: file.schema_version,
            teams: stores.teams.length,
            songs: stores.songs.length,
            setlists: stores.setlists.length,
          }),
        );
      }

      return {
        file,
        json: JSON.stringify(file, null, 2),
        filename,
        meta,
      };
    },

    validateBackupFile(rawJson: string): Promise<BackupValidationResult> {
      return validateAndNormalizeBackup(rawJson, CURRENT_DB_VERSION);
    },

    async restoreFromBackup(
      normalized: JnPlayBackupFile,
      fallbackTeamId?: string | null,
    ): Promise<{ activeTeamId: string | null; teamsCount: number }> {
      const appActiveTeam = normalized.stores.app_state.find(
        (entry) => entry.key === 'active_team_id',
      )?.value;
      const targetTeamId =
        (appActiveTeam && normalized.stores.teams.some((t) => t.id === appActiveTeam)
          ? appActiveTeam
          : normalized.stores.teams[0]?.id) ??
        fallbackTeamId ??
        'system';

      const restoreAudit = buildAuditEntry(
        targetTeamId,
        'respaldo_restaurado',
        'backup',
        normalized.exported_at,
        {
          format_version: normalized.format_version,
          schema_version: normalized.schema_version,
          teams: normalized.stores.teams.length,
          songs: normalized.stores.songs.length,
          setlists: normalized.stores.setlists.length,
          services: normalized.stores.services.length,
        },
      );

      await backupRepo.restoreAllStoresAtomic(normalized.stores, restoreAudit);

      if (normalized.preferences.stage_preferences) {
        saveStagePreferences(normalized.preferences.stage_preferences);
      }

      const nextActiveTeamId =
        appActiveTeam && normalized.stores.teams.some((t) => t.id === appActiveTeam)
          ? appActiveTeam
          : normalized.stores.teams[0]?.id ?? null;

      if (nextActiveTeamId) {
        await teamRepo.setActiveTeamId(nextActiveTeamId);
      }

      return {
        activeTeamId: nextActiveTeamId,
        teamsCount: normalized.stores.teams.length,
      };
    },
  };
}
