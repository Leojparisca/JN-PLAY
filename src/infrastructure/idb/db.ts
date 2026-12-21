import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  Announcement,
  Arrangement,
  Assignment,
  AuditLog,
  ChangeProposal,
  ChordPlacement,
  Invitation,
  JoinRequest,
  LocalResourceBlob,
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
} from '../../domain/models';

export const DEFAULT_DB_NAME = 'jn-play-local';
export const CURRENT_DB_VERSION = 7;

export interface ProfilePhotoBlobEntry {
  path: string;
  blob: Blob;
  updated_at: string;
}

export interface AppStateEntry {
  key: string;
  value: string;
  updated_at: string;
}

export interface JnPlayDBSchema extends DBSchema {
  rehearsal_attendance: {
    key: string; value: RehearsalAttendance;
    indexes: { 'by-service': string; 'by-membership': string; 'by-team': string };
  };
  song_practice_checks: {
    key: string; value: SongPracticeCheck;
    indexes: { 'by-service': string; 'by-membership': string; 'by-team': string };
  };
  monthly_schedule_proposals: {
    key: string; value: MonthlyScheduleProposal;
    indexes: { 'by-team': string };
  };
  teams: {
    key: string;
    value: Team;
    indexes: {
      'by-nombre': string;
    };
  };
  app_state: {
    key: string;
    value: AppStateEntry;
  };
  songs: {
    key: string;
    value: Song;
    indexes: {
      'by-team': string;
      'by-titulo': string;
    };
  };
  arrangements: {
    key: string;
    value: Arrangement;
    indexes: {
      'by-song': string;
      'by-team': string;
    };
  };
  song_sections: {
    key: string;
    value: SongSection;
    indexes: {
      'by-arrangement': string;
    };
  };
  section_lines: {
    key: string;
    value: SectionLine;
    indexes: {
      'by-section': string;
    };
  };
  chord_placements: {
    key: string;
    value: ChordPlacement;
    indexes: {
      'by-line': string;
    };
  };
  tags: {
    key: string;
    value: Tag;
    indexes: {
      'by-team': string;
    };
  };
  song_tags: {
    key: string;
    value: SongTag;
    indexes: {
      'by-song': string;
      'by-tag': string;
    };
  };
  pending_sync_operations: {
    key: string;
    value: PendingSyncOperation;
    indexes: {
      'by-team': string;
      'by-estado': string;
    };
  };
  setlists: {
    key: string;
    value: Setlist;
    indexes: {
      'by-team': string;
      'by-estado': string;
    };
  };
  setlist_draft_items: {
    key: string;
    value: SetlistDraftItem;
    indexes: {
      'by-setlist': string;
      'by-song': string;
    };
  };
  setlist_versions: {
    key: string;
    value: SetlistVersion;
    indexes: {
      'by-setlist': string;
      'by-team': string;
    };
  };
  setlist_version_items: {
    key: string;
    value: SetlistVersionItem;
    indexes: {
      'by-version': string;
    };
  };
  users: {
    key: string;
    value: User;
    indexes: {
      'by-email': string;
    };
  };
  memberships: {
    key: string;
    value: Membership;
    indexes: {
      'by-team': string;
      'by-user': string;
    };
  };
  perfiles_musicales: {
    key: string;
    value: PerfilMusical;
    indexes: {
      'by-membership': string;
    };
  };
  services: {
    key: string;
    value: Service;
    indexes: {
      'by-team': string;
      'by-fecha': string;
      'by-setlist-version': string;
    };
  };
  assignments: {
    key: string;
    value: Assignment;
    indexes: {
      'by-service': string;
      'by-membership': string;
      'by-team': string;
    };
  };
  participations: {
    key: string;
    value: Participation;
    indexes: {
      'by-assignment': string;
      'by-membership': string;
      'by-service': string;
    };
  };
  announcements: {
    key: string;
    value: Announcement;
    indexes: {
      'by-team': string;
      'by-service': string;
    };
  };
  notifications: {
    key: string;
    value: Notification;
    indexes: {
      'by-team': string;
      'by-idempotencia': string;
    };
  };
  audit_logs: {
    key: string;
    value: AuditLog;
    indexes: {
      'by-team': string;
      'by-entidad': string;
    };
  };
  sync_conflicts: {
    key: string;
    value: SyncConflict;
    indexes: {
      'by-team': string;
      'by-entidad': string;
    };
  };
  sync_cursors: {
    key: string;
    value: SyncCursorState;
  };
  song_resources: {
    key: string;
    value: SongResource;
    indexes: {
      'by-team': string;
      'by-song': string;
    };
  };
  local_resource_blobs: {
    key: string;
    value: LocalResourceBlob;
    indexes: {
      'by-team': string;
    };
  };
  invitations: {
    key: string;
    value: Invitation;
    indexes: {
      'by-team': string;
    };
  };
  join_requests: {
    key: string;
    value: JoinRequest;
    indexes: {
      'by-team': string;
    };
  };
  setlist_collaborators: {
    key: string;
    value: SetlistCollaborator;
    indexes: {
      'by-setlist': string;
      'by-membership': string;
    };
  };
  change_proposals: {
    key: string;
    value: ChangeProposal;
    indexes: {
      'by-setlist': string;
      'by-team': string;
    };
  };
  proposal_decision_events: {
    key: string;
    value: ProposalDecisionEvent;
    indexes: {
      'by-proposal': string;
    };
  };
  profile_photo_blobs: {
    key: string;
    value: ProfilePhotoBlobEntry;
  };
}

export type PersistenceErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'STORAGE_ERROR'
  | 'NOT_FOUND'
  | 'INTEGRITY_ERROR'
  | 'UNAVAILABLE';

export class PersistenceError extends Error {
  readonly code: PersistenceErrorCode;
  readonly causeError?: unknown;

  constructor(code: PersistenceErrorCode, message: string, causeError?: unknown) {
    super(message);
    this.name = 'PersistenceError';
    this.code = code;
    this.causeError = causeError;
  }
}

export function mapStorageError(error: unknown, fallbackMessage: string): PersistenceError {
  if (error instanceof PersistenceError) {
    return error;
  }
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return new PersistenceError(
      'QUOTA_EXCEEDED',
      'El almacenamiento local del navegador alcanzó su límite de cuota. Libera espacio o exporta un respaldo antes de continuar.',
      error,
    );
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'QuotaExceededError'
  ) {
    return new PersistenceError(
      'QUOTA_EXCEEDED',
      'El almacenamiento local del navegador alcanzó su límite de cuota.',
      error,
    );
  }
  return new PersistenceError('STORAGE_ERROR', fallbackMessage, error);
}

const dbConnections = new Map<string, Promise<IDBPDatabase<JnPlayDBSchema>>>();

/**
 * Inicializa la base IndexedDB con esquema versionado y migraciones ordenadas.
 * La migración v1 crea únicamente los object stores requeridos en Fase 3.1.
 */
export function getJnPlayDb(dbName = DEFAULT_DB_NAME): Promise<IDBPDatabase<JnPlayDBSchema>> {
  const existing = dbConnections.get(dbName);
  if (existing) {
    return existing;
  }

  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new PersistenceError(
        'UNAVAILABLE',
        'IndexedDB no está disponible en este navegador o entorno.',
      ),
    );
  }

  const promise = openDB<JnPlayDBSchema>(dbName, CURRENT_DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const teamsStore = db.createObjectStore('teams', { keyPath: 'id' });
        teamsStore.createIndex('by-nombre', 'nombre');

        db.createObjectStore('app_state', { keyPath: 'key' });

        const songsStore = db.createObjectStore('songs', { keyPath: 'id' });
        songsStore.createIndex('by-team', 'team_id');
        songsStore.createIndex('by-titulo', 'titulo');

        const arrStore = db.createObjectStore('arrangements', { keyPath: 'id' });
        arrStore.createIndex('by-song', 'song_id');
        arrStore.createIndex('by-team', 'team_id');

        const sectionsStore = db.createObjectStore('song_sections', { keyPath: 'id' });
        sectionsStore.createIndex('by-arrangement', 'arrangement_id');

        const linesStore = db.createObjectStore('section_lines', { keyPath: 'id' });
        linesStore.createIndex('by-section', 'section_id');

        const chordsStore = db.createObjectStore('chord_placements', { keyPath: 'id' });
        chordsStore.createIndex('by-line', 'line_id');

        const tagsStore = db.createObjectStore('tags', { keyPath: 'id' });
        tagsStore.createIndex('by-team', 'team_id');

        const songTagsStore = db.createObjectStore('song_tags', { keyPath: 'id' });
        songTagsStore.createIndex('by-song', 'song_id');
        songTagsStore.createIndex('by-tag', 'tag_id');

        const syncStore = db.createObjectStore('pending_sync_operations', { keyPath: 'id' });
        syncStore.createIndex('by-team', 'team_id');
        syncStore.createIndex('by-estado', 'estado');
      }
      if (oldVersion < 2) {
        const setlistsStore = db.createObjectStore('setlists', { keyPath: 'id' });
        setlistsStore.createIndex('by-team', 'team_id');
        setlistsStore.createIndex('by-estado', 'estado');

        const draftItemsStore = db.createObjectStore('setlist_draft_items', { keyPath: 'id' });
        draftItemsStore.createIndex('by-setlist', 'setlist_id');
        draftItemsStore.createIndex('by-song', 'song_id');

        const versionsStore = db.createObjectStore('setlist_versions', { keyPath: 'id' });
        versionsStore.createIndex('by-setlist', 'setlist_id');
        versionsStore.createIndex('by-team', 'team_id');

        const versionItemsStore = db.createObjectStore('setlist_version_items', { keyPath: 'id' });
        versionItemsStore.createIndex('by-version', 'setlist_version_id');
      }
      if (oldVersion < 3) {
        const usersStore = db.createObjectStore('users', { keyPath: 'id' });
        usersStore.createIndex('by-email', 'email');

        const membershipsStore = db.createObjectStore('memberships', { keyPath: 'id' });
        membershipsStore.createIndex('by-team', 'team_id');
        membershipsStore.createIndex('by-user', 'user_id');

        const profilesStore = db.createObjectStore('perfiles_musicales', { keyPath: 'id' });
        profilesStore.createIndex('by-membership', 'membership_id');

        const servicesStore = db.createObjectStore('services', { keyPath: 'id' });
        servicesStore.createIndex('by-team', 'team_id');
        servicesStore.createIndex('by-fecha', 'fecha');
        servicesStore.createIndex('by-setlist-version', 'setlist_version_id');

        const assignmentsStore = db.createObjectStore('assignments', { keyPath: 'id' });
        assignmentsStore.createIndex('by-service', 'service_id');
        assignmentsStore.createIndex('by-membership', 'membership_id');
        assignmentsStore.createIndex('by-team', 'team_id');

        const participationsStore = db.createObjectStore('participations', { keyPath: 'id' });
        participationsStore.createIndex('by-assignment', 'assignment_id');
        participationsStore.createIndex('by-membership', 'membership_id');
        participationsStore.createIndex('by-service', 'service_id');
      }
      if (oldVersion < 4) {
        const announcementsStore = db.createObjectStore('announcements', { keyPath: 'id' });
        announcementsStore.createIndex('by-team', 'team_id');
        announcementsStore.createIndex('by-service', 'service_id');

        const notificationsStore = db.createObjectStore('notifications', { keyPath: 'id' });
        notificationsStore.createIndex('by-team', 'team_id');
        notificationsStore.createIndex('by-idempotencia', 'clave_idempotencia');

        const auditStore = db.createObjectStore('audit_logs', { keyPath: 'id' });
        auditStore.createIndex('by-team', 'team_id');
        auditStore.createIndex('by-entidad', 'entidad_tipo');
      }
      if (oldVersion < 5) {
        const conflictsStore = db.createObjectStore('sync_conflicts', { keyPath: 'id' });
        conflictsStore.createIndex('by-team', 'team_id');
        conflictsStore.createIndex('by-entidad', 'entidad_id');

        db.createObjectStore('sync_cursors', { keyPath: 'team_id' });

        const resourcesStore = db.createObjectStore('song_resources', { keyPath: 'id' });
        resourcesStore.createIndex('by-team', 'team_id');
        resourcesStore.createIndex('by-song', 'song_id');

        const blobsStore = db.createObjectStore('local_resource_blobs', {
          keyPath: 'resource_id',
        });
        blobsStore.createIndex('by-team', 'team_id');

        db.createObjectStore('invitations', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        db.createObjectStore('join_requests', { keyPath: 'id' }).createIndex('by-team', 'team_id');

        const collabStore = db.createObjectStore('setlist_collaborators', { keyPath: 'id' });
        collabStore.createIndex('by-setlist', 'setlist_id');
        collabStore.createIndex('by-membership', 'membership_id');

        const propStore = db.createObjectStore('change_proposals', { keyPath: 'id' });
        propStore.createIndex('by-setlist', 'setlist_id');
        propStore.createIndex('by-team', 'team_id');

        db.createObjectStore('proposal_decision_events', { keyPath: 'id' }).createIndex(
          'by-proposal',
          'proposal_id',
        );
      }
      if (oldVersion < 6) {
        db.createObjectStore('profile_photo_blobs', { keyPath: 'path' });
      }
      if (oldVersion < 7) {
        for (const name of ['rehearsal_attendance', 'song_practice_checks'] as const) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('by-service', 'service_id');
          store.createIndex('by-membership', 'membership_id');
          store.createIndex('by-team', 'team_id');
        }
        db.createObjectStore('monthly_schedule_proposals', { keyPath: 'id' }).createIndex('by-team', 'team_id');
      }
    },
    blocked() {
      // Otra pestaña mantiene abierta una versión anterior de la base local.
    },
  }).catch((err) => {
    dbConnections.delete(dbName);
    throw mapStorageError(err, 'No se pudo inicializar la base de datos local IndexedDB.');
  });

  dbConnections.set(dbName, promise);
  return promise;
}

export async function closeAllDbConnections(): Promise<void> {
  const entries = Array.from(dbConnections.values());
  dbConnections.clear();
  for (const connPromise of entries) {
    try {
      const db = await connPromise;
      db.close();
    } catch {
      // Ignora conexiones que fallaron al abrirse
    }
  }
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 cuando randomUUID no esté disponible en un entorno antiguo
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
