import {
  Assignment,
  AssignmentStatus,
  AssignmentWithHistory,
  AuditLog,
  Membership,
  Notification,
  Participation,
  PendingSyncOperation,
  PerfilMusical,
  Service,
  ServiceWithDetails,
  TeamMemberDetails,
  User,
} from '../../domain/models';
import { normalizeTeamRole } from '../../domain/labels';
import { DEFAULT_DB_NAME, PersistenceError, getJnPlayDb, mapStorageError } from './db';

export interface MemberAssignmentSummary {
  assignment: Assignment;
  service: Service;
  participations: Participation[];
  vigente?: Participation;
}

export interface MemberRepository {
  listByTeam(teamId: string, options?: { includeArchived?: boolean }): Promise<TeamMemberDetails[]>;
  getMemberDetails(membershipId: string, teamId: string): Promise<TeamMemberDetails | undefined>;
  createLocalMember(
    user: User,
    membership: Membership,
    pendingOp?: PendingSyncOperation,
    auditLog?: AuditLog,
  ): Promise<TeamMemberDetails>;
  updateLocalMember(
    user: User,
    membership: Membership,
    pendingOp?: PendingSyncOperation,
    auditLog?: AuditLog,
  ): Promise<TeamMemberDetails>;
  saveMusicalProfile(
    teamId: string,
    profile: PerfilMusical,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
  ): Promise<PerfilMusical>;
  removeMusicalProfile(
    teamId: string,
    membershipId: string,
    profileId: string,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
  ): Promise<void>;
}

export interface ServiceRepository {
  deleteServicePermanently(serviceId: string, teamId: string, pendingOp: PendingSyncOperation, auditLog: AuditLog): Promise<void>;
  listByTeam(teamId: string): Promise<Service[]>;
  getWithDetails(serviceId: string, teamId: string): Promise<ServiceWithDetails | undefined>;
  saveService(
    service: Service,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
    notification?: Notification,
  ): Promise<Service>;
  cancelService(
    serviceId: string,
    teamId: string,
    motivo: string | undefined,
    pendingOp?: PendingSyncOperation,
    auditLog?: AuditLog,
    notification?: Notification,
  ): Promise<Service>;
}

export interface AssignmentRepository {
  getById(assignmentId: string, teamId: string): Promise<Assignment | undefined>;
  listByMembership(membershipId: string, teamId: string): Promise<MemberAssignmentSummary[]>;
  saveAssignment(
    assignment: Assignment,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
    notification?: Notification,
  ): Promise<Assignment>;
  updateAssignmentStatus(
    assignmentId: string,
    teamId: string,
    estado: AssignmentStatus,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
  ): Promise<Assignment>;
  registerParticipation(
    participation: Participation,
    nextAssignmentStatus: AssignmentStatus,
    pendingOp: PendingSyncOperation,
    auditLog?: AuditLog,
    notification?: Notification,
  ): Promise<{ assignment: Assignment; participation: Participation }>;
}

export function createTeamAndServiceRepositories(dbName = DEFAULT_DB_NAME): {
  memberRepo: MemberRepository;
  serviceRepo: ServiceRepository;
  assignmentRepo: AssignmentRepository;
} {
  async function loadMemberDetailsFromDb(
    membership: Membership,
  ): Promise<TeamMemberDetails | undefined> {
    const db = await getJnPlayDb(dbName);
    const [user, perfiles] = await Promise.all([
      db.get('users', membership.user_id),
      db.getAllFromIndex('perfiles_musicales', 'by-membership', membership.id),
    ]);
    if (!user) return undefined;
    return {
      user,
      membership,
      perfiles: perfiles.sort(
        (a, b) => Number(b.es_principal) - Number(a.es_principal) || a.instrumento.localeCompare(b.instrumento, 'es'),
      ),
    };
  }

  const memberRepo: MemberRepository = {
    async listByTeam(teamId, options) {
      try {
        const db = await getJnPlayDb(dbName);
        const includeArchived = options?.includeArchived ?? false;
        const rawMemberships = await db.getAllFromIndex('memberships', 'by-team', teamId);
        const memberships = rawMemberships.map((m) => ({
          ...m,
          rol: normalizeTeamRole(m.rol),
        }));
        const filtered = memberships.filter(
          (m) => includeArchived || (m.estado !== 'retirada' && m.estado !== 'revocada'),
        );

        const list: TeamMemberDetails[] = [];
        for (const m of filtered) {
          const details = await loadMemberDetailsFromDb(m);
          if (details) list.push(details);
        }
        return list.sort((a, b) => a.user.nombre.localeCompare(b.user.nombre, 'es'));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar los integrantes del equipo.');
      }
    },

    async getMemberDetails(membershipId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const rawMembership = await db.get('memberships', membershipId);
        if (!rawMembership) return undefined;
        const membership = {
          ...rawMembership,
          rol: normalizeTeamRole(rawMembership.rol),
        };
        if (membership.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El integrante solicitado no pertenece al equipo activo.',
          );
        }
        return await loadMemberDetailsFromDb(membership);
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar el perfil del integrante.');
      }
    },

    async createLocalMember(user, membership, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['teams', 'users', 'memberships', 'pending_sync_operations', 'audit_logs'],
          'readwrite',
        );

        const team = await tx.objectStore('teams').get(membership.team_id);
        if (!team) {
          throw new PersistenceError('INTEGRITY_ERROR', 'El equipo indicado no existe.');
        }

        if (user.email) {
          const normalized = user.email.toLowerCase();
          const allUsers = await tx.objectStore('users').getAll();
          if (allUsers.some((u) => u.email?.toLowerCase() === normalized)) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'Ya existe un registro con ese correo electrónico.',
            );
          }
        }

        await tx.objectStore('users').put(user);
        await tx.objectStore('memberships').put(membership);
        if (pendingOp) {
          await tx.objectStore('pending_sync_operations').put(pendingOp);
        }
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;

        return { user, membership, perfiles: [] };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo registrar el integrante local.');
      }
    },

    async updateLocalMember(user, membership, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['users', 'memberships', 'perfiles_musicales', 'pending_sync_operations', 'audit_logs'],
          'readwrite',
        );

        const existingMembership = await tx.objectStore('memberships').get(membership.id);
        if (!existingMembership || existingMembership.team_id !== membership.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La membresía no existe o pertenece a otro equipo.',
          );
        }

        if (user.email) {
          const normalized = user.email.toLowerCase();
          const allUsers = await tx.objectStore('users').getAll();
          if (allUsers.some((u) => u.id !== user.id && u.email?.toLowerCase() === normalized)) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'Otro integrante ya tiene asignado ese correo electrónico.',
            );
          }
        }

        await tx.objectStore('users').put(user);
        await tx.objectStore('memberships').put(membership);
        const perfiles = await tx
          .objectStore('perfiles_musicales')
          .index('by-membership')
          .getAll(membership.id);
        if (pendingOp) {
          await tx.objectStore('pending_sync_operations').put(pendingOp);
        }
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;

        return { user, membership, perfiles };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar el integrante local.');
      }
    },

    async saveMusicalProfile(teamId, profile, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['memberships', 'perfiles_musicales', 'pending_sync_operations', 'audit_logs'],
          'readwrite',
        );

        const membership = await tx.objectStore('memberships').get(profile.membership_id);
        if (!membership || membership.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El perfil musical debe pertenecer a un integrante del equipo activo.',
          );
        }

        const store = tx.objectStore('perfiles_musicales');
        const siblings = await store.index('by-membership').getAll(profile.membership_id);

        const duplicate = siblings.find(
          (p) =>
            p.id !== profile.id &&
            p.instrumento.trim().toLowerCase() === profile.instrumento.trim().toLowerCase() &&
            (p.funcion ?? '').trim().toLowerCase() === (profile.funcion ?? '').trim().toLowerCase(),
        );
        if (duplicate) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Este integrante ya tiene registrado ese mismo instrumento y función en el equipo.',
          );
        }

        if (profile.es_principal) {
          for (const sibling of siblings) {
            if (sibling.id !== profile.id && sibling.es_principal) {
              await store.put({ ...sibling, es_principal: false, updated_at: profile.updated_at });
            }
          }
        }

        await store.put(profile);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;
        return profile;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el perfil musical.');
      }
    },

    async removeMusicalProfile(teamId, membershipId, profileId, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['memberships', 'perfiles_musicales', 'pending_sync_operations', 'audit_logs'],
          'readwrite',
        );

        const membership = await tx.objectStore('memberships').get(membershipId);
        if (!membership || membership.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El perfil no pertenece al equipo activo.',
          );
        }

        const profile = await tx.objectStore('perfiles_musicales').get(profileId);
        if (!profile || profile.membership_id !== membershipId) {
          throw new PersistenceError('NOT_FOUND', 'El perfil musical indicado no existe.');
        }

        await tx.objectStore('perfiles_musicales').delete(profileId);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo eliminar el perfil musical.');
      }
    },
  };

  const serviceRepo: ServiceRepository = {
    async deleteServicePermanently(serviceId, teamId, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['services', 'assignments', 'participations', 'rehearsal_attendance',
          'song_practice_checks', 'announcements', 'pending_sync_operations', 'audit_logs'], 'readwrite');
        const service = await tx.objectStore('services').get(serviceId);
        if (!service || service.team_id !== teamId) throw new PersistenceError('NOT_FOUND', 'El servicio no existe en el equipo activo.');
        const assignments = await tx.objectStore('assignments').index('by-service').getAll(serviceId);
        const removed = new Set(assignments.map(a => a.id));
        for (const a of await tx.objectStore('assignments').index('by-team').getAll(teamId)) {
          if (a.reemplaza_a_assignment_id && removed.has(a.reemplaza_a_assignment_id) && !removed.has(a.id))
            await tx.objectStore('assignments').put({ ...a, reemplaza_a_assignment_id: null });
        }
        for (const p of await tx.objectStore('participations').index('by-service').getAll(serviceId)) await tx.objectStore('participations').delete(p.id);
        for (const a of assignments) await tx.objectStore('assignments').delete(a.id);
        for (const a of await tx.objectStore('rehearsal_attendance').index('by-service').getAll(serviceId)) await tx.objectStore('rehearsal_attendance').delete(a.id);
        for (const a of await tx.objectStore('song_practice_checks').index('by-service').getAll(serviceId)) await tx.objectStore('song_practice_checks').delete(a.id);
        for (const a of await tx.objectStore('announcements').index('by-service').getAll(serviceId)) await tx.objectStore('announcements').put({ ...a, service_id: null });
        const queue = tx.objectStore('pending_sync_operations');
        for (const op of await queue.index('by-team').getAll(teamId)) {
          if (op.estado !== 'sincronizada' && ((op.entidad_tipo === 'assignment' && removed.has(op.entidad_id)) ||
            (['participation', 'rehearsal_attendance', 'song_practice_check'].includes(op.entidad_tipo) && op.payload.service_id === serviceId))) await queue.delete(op.id);
        }
        await tx.objectStore('services').delete(serviceId);
        await queue.put(pendingOp);
        await tx.objectStore('audit_logs').put(auditLog);
        await tx.done;
      } catch (err) { throw mapStorageError(err, 'No se pudo eliminar permanentemente el servicio.'); }
    },
    async listByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('services', 'by-team', teamId);
        return list.sort((a, b) => {
          const byDate = a.fecha.localeCompare(b.fecha);
          return byDate !== 0 ? byDate : a.hora_inicio.localeCompare(b.hora_inicio);
        });
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la agenda de servicios.');
      }
    },

    async getWithDetails(serviceId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const service = await db.get('services', serviceId);
        if (!service) return undefined;
        if (service.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El servicio solicitado no pertenece al equipo activo.',
          );
        }

        let responsable: TeamMemberDetails | undefined;
        if (service.responsable_membership_id) {
          const respMembership = await db.get('memberships', service.responsable_membership_id);
          if (respMembership && respMembership.team_id === teamId) {
            responsable = await loadMemberDetailsFromDb(respMembership);
          }
        }

        const rawAssignments = (
          await db.getAllFromIndex('assignments', 'by-service', serviceId)
        )
          .filter((a) => a.team_id === teamId)
          .sort((a, b) => a.funcion_musical.localeCompare(b.funcion_musical, 'es'));

        const assignments: AssignmentWithHistory[] = [];
        for (const assignment of rawAssignments) {
          const membership = await db.get('memberships', assignment.membership_id);
          if (!membership) continue;
          const member = await loadMemberDetailsFromDb(membership);
          if (!member) continue;
          const participations = (
            await db.getAllFromIndex('participations', 'by-assignment', assignment.id)
          ).sort((a, b) => b.respondida_en.localeCompare(a.respondida_en));
          const vigente = participations.find((p) => p.es_respuesta_vigente);
          assignments.push({ assignment, member, participations, vigente });
        }

        return { service, responsable, assignments };
      } catch (err) {
        throw mapStorageError(err, 'Error al cargar el detalle del servicio.');
      }
    },

    async saveService(service, pendingOp, auditLog, notification) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'teams',
            'memberships',
            'setlists',
            'setlist_versions',
            'services',
            'pending_sync_operations',
            'audit_logs',
            'notifications',
          ],
          'readwrite',
        );

        const team = await tx.objectStore('teams').get(service.team_id);
        if (!team) {
          throw new PersistenceError('INTEGRITY_ERROR', 'El equipo indicado no existe.');
        }

        const existing = await tx.objectStore('services').get(service.id);
        if (existing && existing.team_id !== service.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede transferir un servicio a otro equipo.',
          );
        }

        if (service.responsable_membership_id) {
          const resp = await tx.objectStore('memberships').get(service.responsable_membership_id);
          if (!resp || resp.team_id !== service.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'El responsable del servicio debe pertenecer al equipo activo.',
            );
          }
        }

        if (service.setlist_id) {
          const setlist = await tx.objectStore('setlists').get(service.setlist_id);
          if (!setlist || setlist.team_id !== service.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'El setlist asociado no pertenece al equipo activo.',
            );
          }
        }

        if (service.setlist_version_id) {
          const version = await tx.objectStore('setlist_versions').get(service.setlist_version_id);
          if (
            !version ||
            version.team_id !== service.team_id ||
            (service.setlist_id && version.setlist_id !== service.setlist_id)
          ) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'La versión de setlist seleccionada no corresponde al setlist ni al equipo activo.',
            );
          }
        }

        await tx.objectStore('services').put(service);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        if (notification) {
          const notifStore = tx.objectStore('notifications');
          const matches = notification.clave_idempotencia
            ? await notifStore.index('by-idempotencia').getAll(notification.clave_idempotencia)
            : [];
          if (!matches.some((n) => n.team_id === notification.team_id)) {
            await notifStore.put(notification);
          }
        }
        await tx.done;
        return service;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el servicio en IndexedDB.');
      }
    },

    async cancelService(serviceId, teamId, motivo, pendingOp, auditLog, notification) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['services', 'pending_sync_operations', 'audit_logs', 'notifications'],
          'readwrite',
        );

        const existing = await tx.objectStore('services').get(serviceId);
        if (!existing || existing.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El servicio no existe o no pertenece al equipo activo.',
          );
        }

        if (existing.estado === 'cancelado') {
          await tx.done;
          return existing;
        }

        const now = new Date().toISOString();
        const canceled: Service = {
          ...existing,
          estado: 'cancelado',
          cancelado_por: null,
          cancelado_en: now,
          motivo_cancelacion: motivo?.trim() || undefined,
          revision: existing.revision + 1,
          updated_at: now,
        };

        await tx.objectStore('services').put(canceled);
        if (pendingOp) {
          await tx.objectStore('pending_sync_operations').put(pendingOp);
        }
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        if (notification) {
          const notifStore = tx.objectStore('notifications');
          const matches = notification.clave_idempotencia
            ? await notifStore.index('by-idempotencia').getAll(notification.clave_idempotencia)
            : [];
          if (!matches.some((n) => n.team_id === notification.team_id)) {
            await notifStore.put(notification);
          }
        }
        await tx.done;
        return canceled;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo cancelar el servicio.');
      }
    },
  };

  const assignmentRepo: AssignmentRepository = {
    async getById(assignmentId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const existing = await db.get('assignments', assignmentId);
        return existing && existing.team_id === teamId ? existing : undefined;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la asignación.');
      }
    },

    async listByMembership(membershipId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const membership = await db.get('memberships', membershipId);
        if (!membership || membership.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El integrante no pertenece al equipo activo.',
          );
        }

        const assignments = (
          await db.getAllFromIndex('assignments', 'by-membership', membershipId)
        ).filter((a) => a.team_id === teamId);

        const result: MemberAssignmentSummary[] = [];
        for (const assignment of assignments) {
          const service = await db.get('services', assignment.service_id);
          if (!service || service.team_id !== teamId) continue;
          const participations = (
            await db.getAllFromIndex('participations', 'by-assignment', assignment.id)
          ).sort((a, b) => b.respondida_en.localeCompare(a.respondida_en));
          const vigente = participations.find((p) => p.es_respuesta_vigente);
          result.push({ assignment, service, participations, vigente });
        }

        return result.sort((a, b) => a.service.fecha.localeCompare(b.service.fecha));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar las asignaciones del integrante.');
      }
    },

    async saveAssignment(assignment, pendingOp, auditLog, notification) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'services',
            'memberships',
            'assignments',
            'pending_sync_operations',
            'audit_logs',
            'notifications',
          ],
          'readwrite',
        );

        const service = await tx.objectStore('services').get(assignment.service_id);
        if (!service || service.team_id !== assignment.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La asignación debe pertenecer a un servicio del mismo equipo.',
          );
        }
        if (service.estado === 'cancelado') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se pueden crear nuevas asignaciones en un servicio cancelado.',
          );
        }

        const membership = await tx.objectStore('memberships').get(assignment.membership_id);
        if (!membership || membership.team_id !== assignment.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El integrante asignado debe pertenecer al mismo equipo.',
          );
        }
        if (membership.estado === 'retirada' || membership.estado === 'revocada') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede convocar a un integrante archivado o revocado.',
          );
        }

        await tx.objectStore('assignments').put(assignment);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        if (notification) {
          const notifStore = tx.objectStore('notifications');
          const matches = notification.clave_idempotencia
            ? await notifStore.index('by-idempotencia').getAll(notification.clave_idempotencia)
            : [];
          if (!matches.some((n) => n.team_id === notification.team_id)) {
            await notifStore.put(notification);
          }
        }
        await tx.done;
        return assignment;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar la asignación.');
      }
    },

    async updateAssignmentStatus(assignmentId, teamId, estado, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['assignments', 'pending_sync_operations', 'audit_logs'],
          'readwrite',
        );
        const existing = await tx.objectStore('assignments').get(assignmentId);
        if (!existing || existing.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La asignación no existe o pertenece a otro equipo.',
          );
        }
        const updated: Assignment = {
          ...existing,
          estado,
          revision: existing.revision + 1,
          updated_at: new Date().toISOString(),
        };
        await tx.objectStore('assignments').put(updated);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;
        return updated;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar el estado de la asignación.');
      }
    },

    async registerParticipation(
      participation,
      nextAssignmentStatus,
      pendingOp,
      auditLog,
      notification,
    ) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'services',
            'memberships',
            'assignments',
            'participations',
            'pending_sync_operations',
            'audit_logs',
            'notifications',
          ],
          'readwrite',
        );

        const assignment = await tx.objectStore('assignments').get(participation.assignment_id);
        if (!assignment) {
          throw new PersistenceError('NOT_FOUND', 'La asignación indicada no existe.');
        }

        // Regla crítica verificable de MODELO_DATOS.md v0.2
        if (
          participation.membership_id !== assignment.membership_id ||
          participation.service_id !== assignment.service_id ||
          participation.team_id !== assignment.team_id
        ) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La participación debe pertenecer exactamente a la misma membresía, servicio y equipo que la asignación.',
          );
        }

        const service = await tx.objectStore('services').get(assignment.service_id);
        if (!service || service.team_id !== assignment.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El servicio asociado no coincide con el equipo de la asignación.',
          );
        }
        if (service.estado === 'cancelado') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El servicio está cancelado; sus convocatorias ya no constituyen compromisos vigentes.',
          );
        }
        if (assignment.estado === 'cancelada_admin') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Esta asignación fue cancelada administrativamente y no admite respuestas.',
          );
        }

        if (assignment.estado === nextAssignmentStatus) {
          const previousRows = await tx
            .objectStore('participations')
            .index('by-assignment')
            .getAll(assignment.id);
          const vigenteActual = previousRows.find((prev) => prev.es_respuesta_vigente);
          await tx.done;
          return { assignment, participation: vigenteActual ?? participation };
        }

        const partStore = tx.objectStore('participations');
        const previousRows = await partStore.index('by-assignment').getAll(assignment.id);
        for (const prev of previousRows) {
          if (prev.es_respuesta_vigente) {
            await partStore.put({ ...prev, es_respuesta_vigente: false });
          }
        }

        await partStore.put(participation);

        const updatedAssignment: Assignment = {
          ...assignment,
          estado: nextAssignmentStatus,
          revision: assignment.revision + 1,
          updated_at: participation.respondida_en,
        };
        await tx.objectStore('assignments').put(updatedAssignment);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        if (notification) {
          const notifStore = tx.objectStore('notifications');
          const matches = notification.clave_idempotencia
            ? await notifStore.index('by-idempotencia').getAll(notification.clave_idempotencia)
            : [];
          if (!matches.some((n) => n.team_id === notification.team_id)) {
            await notifStore.put(notification);
          }
        }
        await tx.done;

        return { assignment: updatedAssignment, participation };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo registrar la respuesta de participación.');
      }
    },
  };

  return { memberRepo, serviceRepo, assignmentRepo };
}
