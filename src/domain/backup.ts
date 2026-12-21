import { StagePreferences } from '../infrastructure/preferences/stagePreferences';
import {
  Announcement,
  Arrangement,
  Assignment,
  AuditLog,
  ChangeProposal,
  ChordPlacement,
  Invitation,
  JoinRequest,
  Membership,
  Notification,
  Participation,
  RehearsalAttendance,
  SongPracticeCheck,
  MonthlyScheduleProposal,
  PendingSyncOperation,
  PerfilMusical,
  ProposalDecisionEvent,
  SectionLine,
  Service,
  Setlist,
  SetlistCollaborator,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionItem,
  Song,
  SongResource,
  SongSection,
  SongTag,
  SyncConflict,
  SyncCursorState,
  Tag,
  Team,
  User,
} from './models';

export const JN_PLAY_BACKUP_FORMAT_ID = 'jn-play-backup' as const;
export const JN_PLAY_BACKUP_FORMAT_VERSION = 1 as const;
export const JN_PLAY_APP_VERSION = '1.0.0';

export const BACKUP_STORE_NAMES = [
  'teams',
  'app_state',
  'songs',
  'arrangements',
  'song_sections',
  'section_lines',
  'chord_placements',
  'tags',
  'song_tags',
  'pending_sync_operations',
  'setlists',
  'setlist_draft_items',
  'setlist_versions',
  'setlist_version_items',
  'users',
  'memberships',
  'perfiles_musicales',
  'services',
  'assignments',
  'participations',
  'announcements',
  'notifications',
  'audit_logs',
  'sync_conflicts',
  'sync_cursors',
  'song_resources',
  'invitations',
  'join_requests',
  'setlist_collaborators',
  'change_proposals',
  'proposal_decision_events',
  'rehearsal_attendance',
  'song_practice_checks',
  'monthly_schedule_proposals',
] as const;

export type BackupStoreName = (typeof BACKUP_STORE_NAMES)[number];

export interface BackupAppStateEntry {
  key: string;
  value: string;
  updated_at: string;
}

export interface BackupStoresData {
  teams: Team[];
  app_state: BackupAppStateEntry[];
  songs: Song[];
  arrangements: Arrangement[];
  song_sections: SongSection[];
  section_lines: SectionLine[];
  chord_placements: ChordPlacement[];
  tags: Tag[];
  song_tags: SongTag[];
  pending_sync_operations: PendingSyncOperation[];
  setlists: Setlist[];
  setlist_draft_items: SetlistDraftItem[];
  setlist_versions: SetlistVersion[];
  setlist_version_items: SetlistVersionItem[];
  users: User[];
  memberships: Membership[];
  perfiles_musicales: PerfilMusical[];
  services: Service[];
  assignments: Assignment[];
  participations: Participation[];
  announcements: Announcement[];
  notifications: Notification[];
  audit_logs: AuditLog[];
  sync_conflicts: SyncConflict[];
  sync_cursors: SyncCursorState[];
  song_resources: SongResource[];
  invitations: Invitation[];
  join_requests: JoinRequest[];
  setlist_collaborators: SetlistCollaborator[];
  change_proposals: ChangeProposal[];
  proposal_decision_events: ProposalDecisionEvent[];
  rehearsal_attendance: RehearsalAttendance[];
  song_practice_checks: SongPracticeCheck[];
  monthly_schedule_proposals: MonthlyScheduleProposal[];
}

export interface JnPlayBackupFile {
  format_id: typeof JN_PLAY_BACKUP_FORMAT_ID;
  format_version: typeof JN_PLAY_BACKUP_FORMAT_VERSION;
  schema_version: number;
  app_version: string;
  exported_at: string;
  scope: 'full_local_workspace';
  included_stores: readonly BackupStoreName[];
  counts: Record<BackupStoreName, number>;
  stores: BackupStoresData;
  preferences: {
    stage_preferences?: StagePreferences;
  };
  integrity: {
    algorithm: 'SHA-256' | 'none';
    digest_hex: string | null;
  };
}

export interface BackupPreview {
  exportedAt: string;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  teamsCount: number;
  songsCount: number;
  arrangementsCount: number;
  setlistsCount: number;
  setlistVersionsCount: number;
  membersCount: number;
  servicesCount: number;
  assignmentsCount: number;
  announcementsCount: number;
  notificationsCount: number;
  auditLogsCount: number;
  pendingOpsCount: number;
}

export type BackupValidationResult =
  | { ok: true; normalized: JnPlayBackupFile; preview: BackupPreview }
  | { ok: false; errors: string[] };

export function buildCanonicalIntegrityInput(
  payload: Omit<JnPlayBackupFile, 'integrity'>,
): string {
  return JSON.stringify({
    format_id: payload.format_id,
    format_version: payload.format_version,
    schema_version: payload.schema_version,
    app_version: payload.app_version,
    exported_at: payload.exported_at,
    scope: payload.scope,
    included_stores: payload.included_stores,
    counts: payload.counts,
    stores: payload.stores,
    preferences: payload.preferences,
  });
}

export async function computeSha256Hex(text: string): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    const bytes = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasId(item: unknown): item is { id: string } {
  return isObjectRecord(item) && typeof item.id === 'string' && item.id.trim().length > 0;
}

function hasKey(item: unknown): item is { key: string; value: string } {
  return (
    isObjectRecord(item) &&
    typeof item.key === 'string' &&
    item.key.trim().length > 0 &&
    typeof item.value === 'string'
  );
}

const V1_STORES: readonly BackupStoreName[] = [
  'teams',
  'app_state',
  'songs',
  'arrangements',
  'song_sections',
  'section_lines',
  'chord_placements',
  'tags',
  'song_tags',
  'pending_sync_operations',
];

const V2_STORES: readonly BackupStoreName[] = [
  ...V1_STORES,
  'setlists',
  'setlist_draft_items',
  'setlist_versions',
  'setlist_version_items',
];

const V3_STORES: readonly BackupStoreName[] = [
  ...V2_STORES,
  'users',
  'memberships',
  'perfiles_musicales',
  'services',
  'assignments',
  'participations',
];

const V4_STORES: readonly BackupStoreName[] = [
  ...V3_STORES,
  'announcements',
  'notifications',
  'audit_logs',
];

/**
 * Valida estrictamente un JSON de respaldo, verifica su huella SHA-256 (si existe),
 * transforma esquemas compatibles v1..v4 en memoria y verifica integridad referencial
 * completa antes de abrir cualquier transacción IndexedDB.
 */
export async function validateAndNormalizeBackup(
  rawJson: string,
  maxSupportedSchemaVersion: number,
): Promise<BackupValidationResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['El archivo seleccionado no contiene JSON válido.'] };
  }

  if (!isObjectRecord(parsed)) {
    return { ok: false, errors: ['El archivo de respaldo tiene una estructura raíz inválida.'] };
  }

  if (parsed.format_id !== JN_PLAY_BACKUP_FORMAT_ID) {
    return {
      ok: false,
      errors: ['El archivo no corresponde al formato de respaldo oficial de JN PLAY.'],
    };
  }

  if (parsed.format_version !== JN_PLAY_BACKUP_FORMAT_VERSION) {
    return {
      ok: false,
      errors: [`Versión de formato de respaldo no compatible (${String(parsed.format_version)}).`],
    };
  }

  const schemaVersion = parsed.schema_version;
  if (
    typeof schemaVersion !== 'number' ||
    !Number.isInteger(schemaVersion) ||
    schemaVersion < 1 ||
    schemaVersion > maxSupportedSchemaVersion
  ) {
    return {
      ok: false,
      errors: [`Versión de esquema IndexedDB no compatible (${String(schemaVersion)}).`],
    };
  }

  if (!isObjectRecord(parsed.stores)) {
    return { ok: false, errors: ['El respaldo no contiene la sección de almacenes (`stores`).'] };
  }

  const requiredStores =
    schemaVersion === 1
      ? V1_STORES
      : schemaVersion === 2
        ? V2_STORES
        : schemaVersion === 3
          ? V3_STORES
          : schemaVersion === 4
            ? V4_STORES
            : schemaVersion < 7
              ? BACKUP_STORE_NAMES.filter(name => !['rehearsal_attendance', 'song_practice_checks', 'monthly_schedule_proposals'].includes(name))
              : BACKUP_STORE_NAMES;

  for (const storeName of requiredStores) {
    if (!Array.isArray(parsed.stores[storeName])) {
      return {
        ok: false,
        errors: [`Falta el almacén requerido "${storeName}" o su formato es inválido.`],
      };
    }
  }

  // Verificar huella SHA-256 antes de transformar
  if (isObjectRecord(parsed.integrity) && parsed.integrity.algorithm === 'SHA-256') {
    if (typeof parsed.integrity.digest_hex === 'string') {
      const canonical = buildCanonicalIntegrityInput({
        format_id: JN_PLAY_BACKUP_FORMAT_ID,
        format_version: JN_PLAY_BACKUP_FORMAT_VERSION,
        schema_version: schemaVersion,
        app_version: typeof parsed.app_version === 'string' ? parsed.app_version : '1.0.0',
        exported_at: typeof parsed.exported_at === 'string' ? parsed.exported_at : '',
        scope: 'full_local_workspace',
        included_stores: Array.isArray(parsed.included_stores)
          ? (parsed.included_stores as BackupStoreName[])
          : requiredStores,
        counts: isObjectRecord(parsed.counts)
          ? (parsed.counts as Record<BackupStoreName, number>)
          : ({} as Record<BackupStoreName, number>),
        stores: parsed.stores as unknown as BackupStoresData,
        preferences: isObjectRecord(parsed.preferences)
          ? (parsed.preferences as JnPlayBackupFile['preferences'])
          : {},
      });
      const expectedDigest = await computeSha256Hex(canonical);
      if (expectedDigest && expectedDigest !== parsed.integrity.digest_hex) {
        return {
          ok: false,
          errors: [
            'La huella SHA-256 del archivo no coincide: el respaldo está dañado o fue alterado.',
          ],
        };
      }
    }
  }

  // Normalización segura en memoria hacia esquema v4
  const normalizedStores = {} as Record<BackupStoreName, unknown[]>;
  for (const storeName of BACKUP_STORE_NAMES) {
    const rawArr = parsed.stores[storeName];
    if (rawArr === undefined) {
      normalizedStores[storeName] = [];
      continue;
    }
    if (!Array.isArray(rawArr)) {
      return { ok: false, errors: [`El almacén "${storeName}" debe ser un arreglo.`] };
    }
    if (storeName === 'app_state') {
      for (const entry of rawArr) {
        if (!hasKey(entry)) {
          return { ok: false, errors: ['Entrada inválida en `app_state` dentro del respaldo.'] };
        }
      }
    } else if (storeName === 'sync_cursors') {
      for (const entry of rawArr) {
        if (!isObjectRecord(entry) || typeof entry.team_id !== 'string' || !entry.team_id.trim() ||
          typeof entry.last_cursor_seq !== 'number' || entry.last_cursor_seq < 0) {
          return { ok: false, errors: ['Entrada inválida en `sync_cursors` dentro del respaldo.'] };
        }
      }
    } else {
      for (const entry of rawArr) {
        if (!hasId(entry)) {
          return {
            ok: false,
            errors: [`Se encontró un registro sin identificador válido en "${storeName}".`],
          };
        }
      }
    }
    normalizedStores[storeName] = rawArr;
  }

  const stores = normalizedStores as unknown as BackupStoresData;

  // Validación de integridad referencial entre entidades
  const errors: string[] = [];
  const teamIds = new Set(stores.teams.map((t) => t.id));
  const songMap = new Map(stores.songs.map((s) => [s.id, s]));
  const arrMap = new Map(stores.arrangements.map((a) => [a.id, a]));
  const sectionMap = new Map(stores.song_sections.map((s) => [s.id, s]));
  const lineMap = new Map(stores.section_lines.map((l) => [l.id, l]));
  const tagMap = new Map(stores.tags.map((t) => [t.id, t]));
  const setlistMap = new Map(stores.setlists.map((s) => [s.id, s]));
  const versionMap = new Map(stores.setlist_versions.map((v) => [v.id, v]));
  const userIds = new Set(stores.users.map((u) => u.id));
  const membershipMap = new Map(stores.memberships.map((m) => [m.id, m]));
  const serviceMap = new Map(stores.services.map((s) => [s.id, s]));
  const assignmentMap = new Map(stores.assignments.map((a) => [a.id, a]));

  for (const state of stores.app_state) {
    if (state.key === 'active_team_id' && stores.teams.length > 0 && !teamIds.has(state.value)) {
      errors.push('El equipo activo referenciado en `app_state` no existe en `teams`.');
    }
  }

  for (const song of stores.songs) {
    if (!teamIds.has(song.team_id)) {
      errors.push(`Canción "${song.titulo}" referencia un equipo inexistente.`);
    }
  }
  for (const arr of stores.arrangements) {
    const song = songMap.get(arr.song_id);
    if (!song || song.team_id !== arr.team_id) {
      errors.push(`Arreglo "${arr.nombre_arreglo}" tiene referencia inválida de canción/equipo.`);
    }
  }
  for (const sec of stores.song_sections) {
    if (!arrMap.has(sec.arrangement_id)) {
      errors.push(`Sección "${sec.etiqueta_seccion}" referencia un arreglo inexistente.`);
    }
  }
  for (const line of stores.section_lines) {
    if (!sectionMap.has(line.section_id)) {
      errors.push(`Línea "${line.id}" referencia una sección inexistente.`);
    }
  }
  for (const chord of stores.chord_placements) {
    if (!lineMap.has(chord.line_id)) {
      errors.push(`Acorde "${chord.id}" referencia una línea inexistente.`);
    }
  }
  for (const link of stores.song_tags) {
    const song = songMap.get(link.song_id);
    const tag = tagMap.get(link.tag_id);
    if (!song || !tag || song.team_id !== tag.team_id) {
      errors.push('Relación `song_tags` inválida o entre equipos distintos.');
    }
  }
  for (const sl of stores.setlists) {
    if (!teamIds.has(sl.team_id)) {
      errors.push(`Setlist "${sl.nombre}" referencia un equipo inexistente.`);
    }
  }
  for (const item of stores.setlist_draft_items) {
    const sl = setlistMap.get(item.setlist_id);
    const song = songMap.get(item.song_id);
    const arr = arrMap.get(item.arrangement_id);
    if (!sl || !song || !arr || sl.team_id !== song.team_id || arr.song_id !== song.id) {
      errors.push(`Elemento de borrador "${item.id}" con referencias inválidas.`);
    }
  }
  for (const ver of stores.setlist_versions) {
    const sl = setlistMap.get(ver.setlist_id);
    if (!sl || sl.team_id !== ver.team_id) {
      errors.push(`Versión de setlist "${ver.id}" con referencia inválida.`);
    }
  }
  for (const vItem of stores.setlist_version_items) {
    if (!versionMap.has(vItem.setlist_version_id)) {
      errors.push(`Ítem de versión "${vItem.id}" referencia una versión inexistente.`);
    }
  }
  for (const m of stores.memberships) {
    if (!userIds.has(m.user_id) || !teamIds.has(m.team_id)) {
      errors.push(`Membresía "${m.id}" referencia usuario o equipo inexistente.`);
    }
  }
  for (const p of stores.perfiles_musicales) {
    if (!membershipMap.has(p.membership_id)) {
      errors.push(`Perfil musical "${p.id}" referencia una membresía inexistente.`);
    }
  }
  for (const svc of stores.services) {
    if (!teamIds.has(svc.team_id)) {
      errors.push(`Servicio "${svc.titulo}" referencia un equipo inexistente.`);
    }
    if (svc.setlist_id) {
      const sl = setlistMap.get(svc.setlist_id);
      if (!sl || sl.team_id !== svc.team_id) {
        errors.push(`Servicio "${svc.titulo}" referencia un setlist inválido.`);
      }
    }
    if (svc.setlist_version_id) {
      const ver = versionMap.get(svc.setlist_version_id);
      if (!ver || ver.team_id !== svc.team_id) {
        errors.push(`Servicio "${svc.titulo}" referencia una versión de setlist inválida.`);
      }
    }
  }
  for (const asg of stores.assignments) {
    const svc = serviceMap.get(asg.service_id);
    const mem = membershipMap.get(asg.membership_id);
    if (!svc || !mem || svc.team_id !== asg.team_id || mem.team_id !== asg.team_id) {
      errors.push(`Asignación "${asg.id}" con referencias inconsistentes de servicio/membresía.`);
    }
  }
  for (const part of stores.participations) {
    const asg = assignmentMap.get(part.assignment_id);
    if (
      !asg ||
      part.membership_id !== asg.membership_id ||
      part.service_id !== asg.service_id ||
      part.team_id !== asg.team_id
    ) {
      errors.push(
        `Participación "${part.id}" incumple la regla de coincidencia exacta con su asignación.`,
      );
    }
  }
  for (const ann of stores.announcements) {
    if (!teamIds.has(ann.team_id)) {
      errors.push(`Anuncio "${ann.titulo}" referencia un equipo inexistente.`);
    }
    if (ann.service_id) {
      const svc = serviceMap.get(ann.service_id);
      if (!svc || svc.team_id !== ann.team_id) {
        errors.push(`Anuncio "${ann.titulo}" referencia un servicio inválido o de otro equipo.`);
      }
    }
  }
  for (const notif of stores.notifications) {
    if (!teamIds.has(notif.team_id)) {
      errors.push(`Notificación "${notif.id}" referencia un equipo inexistente.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const counts = {} as Record<BackupStoreName, number>;
  for (const name of BACKUP_STORE_NAMES) {
    counts[name] = stores[name].length;
  }

  const exportedAt =
    typeof parsed.exported_at === 'string' && parsed.exported_at
      ? parsed.exported_at
      : new Date().toISOString();
  const appVersion =
    typeof parsed.app_version === 'string' && parsed.app_version
      ? parsed.app_version
      : JN_PLAY_APP_VERSION;

  const normalized: JnPlayBackupFile = {
    format_id: JN_PLAY_BACKUP_FORMAT_ID,
    format_version: JN_PLAY_BACKUP_FORMAT_VERSION,
    schema_version: maxSupportedSchemaVersion,
    app_version: appVersion,
    exported_at: exportedAt,
    scope: 'full_local_workspace',
    included_stores: BACKUP_STORE_NAMES,
    counts,
    stores,
    preferences: isObjectRecord(parsed.preferences)
      ? {
          stage_preferences: isObjectRecord(parsed.preferences.stage_preferences)
            ? (parsed.preferences.stage_preferences as unknown as StagePreferences)
            : undefined,
        }
      : {},
    integrity: isObjectRecord(parsed.integrity)
      ? {
          algorithm: parsed.integrity.algorithm === 'SHA-256' ? 'SHA-256' : 'none',
          digest_hex:
            typeof parsed.integrity.digest_hex === 'string' ? parsed.integrity.digest_hex : null,
        }
      : { algorithm: 'none', digest_hex: null },
  };

  return {
    ok: true,
    normalized,
    preview: {
      exportedAt,
      formatVersion: JN_PLAY_BACKUP_FORMAT_VERSION,
      schemaVersion,
      appVersion,
      teamsCount: stores.teams.length,
      songsCount: stores.songs.length,
      arrangementsCount: stores.arrangements.length,
      setlistsCount: stores.setlists.length,
      setlistVersionsCount: stores.setlist_versions.length,
      membersCount: stores.memberships.length,
      servicesCount: stores.services.length,
      assignmentsCount: stores.assignments.length,
      announcementsCount: stores.announcements.length,
      notificationsCount: stores.notifications.length,
      auditLogsCount: stores.audit_logs.length,
      pendingOpsCount: stores.pending_sync_operations.length,
    },
  };
}
