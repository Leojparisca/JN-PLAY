import {
  AnnouncementInput,
  AnnouncementLifecycleStatus,
  computeAnnouncementLifecycleStatus,
  isExpiringSoon,
  validateAnnouncementInput,
} from '../domain/communicationsValidation';
import {
  Announcement,
  AuditLog,
  Notification,
  PendingSyncOperation,
} from '../domain/models';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  AnnouncementRepository,
  NotificationRepository,
} from '../infrastructure/idb/communicationsAndAuditRepository';
import { ServiceRepository } from '../infrastructure/idb/teamAndServiceRepository';
import { DomainValidationError } from './workspaceService';

export interface AnnouncementView {
  announcement: Announcement;
  lifecycle: AnnouncementLifecycleStatus;
  expiringSoon: boolean;
  serviceTitle?: string;
}

export function createCommunicationsService(
  announcementRepo: AnnouncementRepository,
  notificationRepo: NotificationRepository,
  serviceRepo: ServiceRepository,
) {
  function buildPendingOp(
    teamId: string,
    entidadId: string,
    operacion: PendingSyncOperation['operacion'],
    revisionBase: number,
    payload: Record<string, unknown>,
  ): PendingSyncOperation {
    return {
      id: generateId(),
      team_id: teamId,
      actor_membership_id: null,
      entidad_tipo: 'announcement',
      entidad_id: entidadId,
      operacion,
      revision_base: revisionBase,
      payload,
      estado: 'pendiente',
      created_at_local: new Date().toISOString(),
    };
  }

  function buildAuditLog(
    teamId: string,
    accion: string,
    entidadId: string,
    contexto: Record<string, unknown> = {},
  ): AuditLog {
    return {
      id: generateId(),
      team_id: teamId,
      actor_user_id: null,
      actor_membership_id: null,
      accion,
      entidad_tipo: 'announcement',
      entidad_id: entidadId,
      contexto,
      origen_evento: 'local',
      created_at: new Date().toISOString(),
    };
  }

  function buildVisibleAnnouncementNotification(
    announcement: Announcement,
    nowIso: string,
  ): Notification | undefined {
    if (computeAnnouncementLifecycleStatus(announcement, nowIso) !== 'visible') {
      return undefined;
    }
    return {
      id: generateId(),
      team_id: announcement.team_id,
      membership_id: null,
      alcance: 'equipo_local',
      tipo: 'anuncio',
      titulo: `Anuncio local: ${announcement.titulo}`,
      mensaje:
        announcement.prioridad === 'urgente'
          ? 'Aviso urgente disponible localmente en el equipo.'
          : 'Nuevo anuncio disponible localmente para el equipo.',
      referencia_tipo: 'announcement',
      referencia_id: announcement.id,
      clave_idempotencia: `announcement:visible:${announcement.id}:r${announcement.revision}`,
      leida: false,
      created_at: nowIso,
    };
  }

  async function validateServiceBelongsToTeam(
    serviceId: string | null | undefined,
    teamId: string,
  ): Promise<string | null> {
    const trimmed = serviceId?.trim();
    if (!trimmed) return null;
    const details = await serviceRepo.getWithDetails(trimmed, teamId);
    if (!details) {
      throw new DomainValidationError([
        'El servicio vinculado al anuncio no existe o pertenece a otro equipo.',
      ]);
    }
    return details.service.id;
  }

  return {
    async listAnnouncements(
      teamId: string,
      nowIso = new Date().toISOString(),
    ): Promise<AnnouncementView[]> {
      const [items, services] = await Promise.all([
        announcementRepo.listByTeam(teamId),
        serviceRepo.listByTeam(teamId),
      ]);
      const serviceTitles = new Map(services.map((s) => [s.id, s.titulo]));

      return items.map((announcement) => {
        const lifecycle = computeAnnouncementLifecycleStatus(announcement, nowIso);
        return {
          announcement,
          lifecycle,
          expiringSoon:
            lifecycle === 'visible' && isExpiringSoon(announcement, nowIso),
          serviceTitle: announcement.service_id
            ? serviceTitles.get(announcement.service_id)
            : undefined,
        };
      });
    },

    async createAnnouncement(input: AnnouncementInput): Promise<Announcement> {
      const validation = validateAnnouncementInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const verifiedServiceId = await validateServiceBelongsToTeam(
        input.service_id,
        input.team_id,
      );

      const now = new Date().toISOString();
      const announcement: Announcement = {
        categoria: input.categoria ?? 'general',
        id: generateId(),
        team_id: input.team_id,
        service_id: verifiedServiceId,
        titulo: input.titulo.trim(),
        contenido: input.contenido.trim(),
        prioridad: input.prioridad,
        estado: input.estado,
        activo: input.estado !== 'archivado',
        visible_desde: input.visible_desde,
        visible_hasta: input.visible_hasta?.trim() || undefined,
        creado_por: null,
        revision: 1,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        announcement.team_id,
        announcement.id,
        'create',
        0,
        { ...announcement },
      );
      const auditLog = buildAuditLog(
        announcement.team_id,
        'anuncio_creado',
        announcement.id,
        {
          titulo: announcement.titulo,
          prioridad: announcement.prioridad,
          estado: announcement.estado,
          service_id: announcement.service_id,
        },
      );
      const notification = buildVisibleAnnouncementNotification(announcement, now);

      return announcementRepo.saveAnnouncement(
        announcement,
        pendingOp,
        auditLog,
        notification,
      );
    },

    async updateAnnouncement(
      announcementId: string,
      teamId: string,
      input: Omit<AnnouncementInput, 'team_id'>,
    ): Promise<Announcement> {
      const existing = await announcementRepo.getById(announcementId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El anuncio no existe en el equipo activo.');
      }
      if (!existing.activo || existing.estado === 'archivado') {
        throw new DomainValidationError([
          'Un anuncio archivado está en modo histórico. Desarchívalo para editarlo.',
        ]);
      }

      const validation = validateAnnouncementInput({ ...input, team_id: teamId });
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const verifiedServiceId = await validateServiceBelongsToTeam(
        input.service_id,
        teamId,
      );

      const now = new Date().toISOString();
      const updated: Announcement = {
        ...existing,
        categoria: input.categoria ?? existing.categoria ?? 'general',
        service_id: verifiedServiceId,
        titulo: input.titulo.trim(),
        contenido: input.contenido.trim(),
        prioridad: input.prioridad,
        estado: input.estado,
        activo: input.estado !== 'archivado',
        visible_desde: input.visible_desde,
        visible_hasta: input.visible_hasta?.trim() || undefined,
        revision: existing.revision + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        updated.id,
        'update',
        existing.revision,
        { ...updated },
      );
      const auditLog = buildAuditLog(
        teamId,
        'anuncio_actualizado',
        updated.id,
        {
          titulo: updated.titulo,
          prioridad: updated.prioridad,
          estado: updated.estado,
          service_id: updated.service_id,
        },
      );
      const notification = buildVisibleAnnouncementNotification(updated, now);

      return announcementRepo.saveAnnouncement(
        updated,
        pendingOp,
        auditLog,
        notification,
      );
    },

    async archiveAnnouncement(
      announcementId: string,
      teamId: string,
      archived: boolean,
    ): Promise<Announcement> {
      const existing = await announcementRepo.getById(announcementId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El anuncio no existe en el equipo activo.');
      }

      const now = new Date().toISOString();
      const updated: Announcement = {
        ...existing,
        estado: archived ? 'archivado' : 'borrador',
        activo: !archived,
        revision: existing.revision + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        updated.id,
        archived ? 'soft_delete' : 'update',
        existing.revision,
        { estado: updated.estado, activo: updated.activo },
      );
      const auditLog = buildAuditLog(
        teamId,
        archived ? 'anuncio_archivado' : 'anuncio_restaurado_borrador',
        updated.id,
        { titulo: updated.titulo, estado: updated.estado },
      );

      return announcementRepo.saveAnnouncement(updated, pendingOp, auditLog);
    },

    async syncScheduledVisibleNotifications(
      teamId: string,
      nowIso = new Date().toISOString(),
    ): Promise<number> {
      const list = await announcementRepo.listByTeam(teamId);
      let created = 0;
      for (const item of list) {
        const notif = buildVisibleAnnouncementNotification(item, nowIso);
        if (notif) {
          const inserted = await notificationRepo.appendIdempotent(notif);
          if (inserted) created += 1;
        }
      }
      return created;
    },

    listNotifications(teamId: string): Promise<Notification[]> {
      return notificationRepo.listByTeam(teamId);
    },

    countUnreadNotifications(teamId: string): Promise<number> {
      return notificationRepo.countUnreadByTeam(teamId);
    },

    markNotificationAsRead(notificationId: string, teamId: string): Promise<void> {
      return notificationRepo.markAsRead(notificationId, teamId);
    },

    markAllNotificationsAsRead(teamId: string): Promise<void> {
      return notificationRepo.markAllAsRead(teamId);
    },
  };
}
