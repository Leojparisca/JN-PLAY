import {
  Assignment,
  AuditLog,
  Notification,
  Participation,
  ParticipationResponse,
  PendingSyncOperation,
  Service,
  ServiceEventType,
  ServiceStatus,
  ServiceVestimenta,
  ServiceWithDetails,
} from '../domain/models';
import {
  AssignmentInput,
  ServiceInput,
  mapParticipationToAssignmentStatus,
  validateAssignmentInput,
  validateServiceInput,
} from '../domain/teamAndServiceValidation';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  AssignmentRepository,
  ServiceRepository,
} from '../infrastructure/idb/teamAndServiceRepository';
import { DomainValidationError } from './workspaceService';

export function createAgendaService(
  serviceRepo: ServiceRepository,
  assignmentRepo: AssignmentRepository,
) {
  function buildPendingOp(
    teamId: string,
    entidadTipo: PendingSyncOperation['entidad_tipo'],
    entidadId: string,
    operacion: PendingSyncOperation['operacion'],
    revisionBase: number,
    payload: Record<string, unknown>,
  ): PendingSyncOperation {
    return {
      id: generateId(),
      team_id: teamId,
      actor_membership_id: null,
      entidad_tipo: entidadTipo,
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

  function buildLocalNotification(
    teamId: string,
    tipo: Notification['tipo'],
    titulo: string,
    mensaje: string,
    referenciaTipo: string,
    referenciaId: string,
    claveIdempotencia: string,
  ): Notification {
    return {
      id: generateId(),
      team_id: teamId,
      membership_id: null,
      alcance: 'equipo_local',
      tipo,
      titulo,
      mensaje,
      referencia_tipo: referenciaTipo,
      referencia_id: referenciaId,
      clave_idempotencia: claveIdempotencia,
      leida: false,
      created_at: new Date().toISOString(),
    };
  }

  function normalizeVestimenta(
    raw?: ServiceVestimenta | null,
  ): ServiceVestimenta | undefined {
    if (!raw) return undefined;
    const mujeres = raw.mujeres?.trim() || undefined;
    const hombres = raw.hombres?.trim() || undefined;
    const nota = raw.nota?.trim() || undefined;
    if (!mujeres && !hombres && !nota) return undefined;
    return { mujeres, hombres, nota };
  }

  return {
    async listServices(
      teamId: string,
      filters?: {
        tipoEvento?: ServiceEventType;
        estado?: ServiceStatus;
        fecha?: string;
      },
    ): Promise<Service[]> {
      const list = await serviceRepo.listByTeam(teamId);
      return list.filter((s) => {
        if (filters?.tipoEvento && s.tipo_evento !== filters.tipoEvento) return false;
        if (filters?.estado && s.estado !== filters.estado) return false;
        if (filters?.fecha && s.fecha !== filters.fecha) return false;
        return true;
      });
    },

    getServiceDetails(serviceId: string, teamId: string): Promise<ServiceWithDetails | undefined> {
      return serviceRepo.getWithDetails(serviceId, teamId);
    },

    async createService(input: ServiceInput): Promise<Service> {
      const validation = validateServiceInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const service: Service = {
        id: generateId(),
        team_id: input.team_id,
        tipo_evento: input.tipo_evento,
        estado_planificacion: input.estado_planificacion ?? 'confirmado',
        titulo: input.titulo.trim(),
        fecha: input.fecha.trim(),
        hora_inicio: input.hora_inicio.trim(),
        hora_fin: input.hora_fin?.trim() || undefined,
        ubicacion: input.ubicacion?.trim() || undefined,
        responsable_membership_id: input.responsable_membership_id || null,
        setlist_id: input.setlist_id || null,
        setlist_version_id: input.setlist_version_id || null,
        funciones_requeridas: input.funciones_requeridas.map((slot) => ({
          id: slot.id || generateId(),
          funcion: slot.funcion.trim(),
          cantidad: slot.cantidad,
        })),
        vestimenta: normalizeVestimenta(input.vestimenta),
        estado: input.estado,
        descripcion: input.descripcion?.trim() || undefined,
        notas: input.notas?.trim() || undefined,
        revision: 1,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        service.team_id,
        'service',
        service.id,
        'create',
        0,
        { ...service },
      );
      const auditLog = buildAuditLog(
        service.team_id,
        'servicio_creado',
        'service',
        service.id,
        { titulo: service.titulo, fecha: service.fecha, tipo_evento: service.tipo_evento },
      );
      const notification = buildLocalNotification(
        service.team_id,
        'servicio',
        `Nuevo servicio: ${service.titulo}`,
        `Registrado localmente para ${service.fecha} (${service.hora_inicio}).`,
        'service',
        service.id,
        `service:create:${service.id}:r${service.revision}`,
      );
      return serviceRepo.saveService(service, pendingOp, auditLog, notification);
    },

    async updateService(
      serviceId: string,
      teamId: string,
      input: Omit<ServiceInput, 'team_id'>,
    ): Promise<Service> {
      const existingDetails = await serviceRepo.getWithDetails(serviceId, teamId);
      if (!existingDetails) {
        throw new PersistenceError('NOT_FOUND', 'El servicio no existe en el equipo activo.');
      }
      const existing = existingDetails.service;
      if (existing.estado === 'cancelado') {
        throw new DomainValidationError([
          'Un servicio cancelado conserva su historial en modo de solo lectura.',
        ]);
      }

      const validation = validateServiceInput({ ...input, team_id: teamId });
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      if (input.estado === 'cancelado') {
        return this.cancelService(serviceId, teamId);
      }

      const now = new Date().toISOString();
      const updated: Service = {
        ...existing,
        tipo_evento: input.tipo_evento,
        estado_planificacion: input.estado_planificacion ?? existing.estado_planificacion ?? 'confirmado',
        titulo: input.titulo.trim(),
        fecha: input.fecha.trim(),
        hora_inicio: input.hora_inicio.trim(),
        hora_fin: input.hora_fin?.trim() || undefined,
        ubicacion: input.ubicacion?.trim() || undefined,
        responsable_membership_id: input.responsable_membership_id || null,
        setlist_id: input.setlist_id || null,
        setlist_version_id: input.setlist_version_id || null,
        funciones_requeridas: input.funciones_requeridas.map((slot) => ({
          id: slot.id || generateId(),
          funcion: slot.funcion.trim(),
          cantidad: slot.cantidad,
        })),
        vestimenta: normalizeVestimenta(input.vestimenta),
        estado: input.estado,
        descripcion: input.descripcion?.trim() || undefined,
        notas: input.notas?.trim() || undefined,
        revision: existing.revision + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        'service',
        updated.id,
        'update',
        existing.revision,
        { ...updated },
      );
      const auditLog = buildAuditLog(
        teamId,
        'servicio_actualizado',
        'service',
        updated.id,
        { titulo: updated.titulo, fecha: updated.fecha, estado: updated.estado },
      );
      const notification = buildLocalNotification(
        teamId,
        'servicio',
        `Servicio actualizado: ${updated.titulo}`,
        `Cambios guardados localmente para ${updated.fecha}.`,
        'service',
        updated.id,
        `service:update:${updated.id}:r${updated.revision}`,
      );
      return serviceRepo.saveService(updated, pendingOp, auditLog, notification);
    },

    async deleteService(serviceId: string, teamId: string): Promise<void> {
      const details = await serviceRepo.getWithDetails(serviceId, teamId);
      if (!details) throw new PersistenceError('NOT_FOUND', 'El servicio no existe en el equipo activo.');
      const service = details.service;
      const op = buildPendingOp(teamId, 'service', serviceId, 'permanent_delete', service.revision,
        { id: serviceId, titulo: service.titulo, revision: service.revision });
      const audit = buildAuditLog(teamId, 'service_eliminado_permanente', 'service', serviceId, { titulo: service.titulo });
      return serviceRepo.deleteServicePermanently(serviceId, teamId, op, audit);
    },

    async cancelService(serviceId: string, teamId: string, motivo?: string): Promise<Service> {
      const existingDetails = await serviceRepo.getWithDetails(serviceId, teamId);
      if (!existingDetails) {
        throw new PersistenceError('NOT_FOUND', 'El servicio no existe en el equipo activo.');
      }
      const auditLog = buildAuditLog(
        teamId,
        'servicio_cancelado',
        'service',
        serviceId,
        {
          titulo: existingDetails.service.titulo,
          motivo_cancelacion: motivo?.trim() || undefined,
        },
      );
      const notification = buildLocalNotification(
        teamId,
        'servicio',
        `Servicio cancelado: ${existingDetails.service.titulo}`,
        motivo?.trim()
          ? `Cancelado localmente: ${motivo.trim()}`
          : 'El servicio fue cancelado manteniendo su historial.',
        'service',
        serviceId,
        `service:cancel:${serviceId}:r${existingDetails.service.revision + 1}`,
      );
      // La cancelación oficial pertenece a Categoría 3 (rpc_cancel_service_official en línea)
      // y no debe encolarse en pending_sync_operations.
      return serviceRepo.cancelService(serviceId, teamId, motivo, undefined, auditLog, notification);
    },

    async createAssignment(input: AssignmentInput): Promise<Assignment> {
      const validation = validateAssignmentInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const assignment: Assignment = {
        reemplaza_a_assignment_id: input.reemplaza_a_assignment_id,
        id: generateId(),
        service_id: input.service_id,
        team_id: input.team_id,
        membership_id: input.membership_id,
        funcion_musical: input.funcion_musical.trim(),
        estado: 'pendiente',
        notas: input.notas?.trim() || undefined,
        creado_por: null,
        revision: 1,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        assignment.team_id,
        'assignment',
        assignment.id,
        'create',
        0,
        { ...assignment },
      );
      const auditLog = buildAuditLog(
        assignment.team_id,
        'asignacion_creada',
        'assignment',
        assignment.id,
        {
          service_id: assignment.service_id,
          membership_id: assignment.membership_id,
          funcion_musical: assignment.funcion_musical,
        },
      );
      const notification = buildLocalNotification(
        assignment.team_id,
        'asignacion',
        `Nueva asignación: ${assignment.funcion_musical}`,
        'Se registró una convocatoria local en el servicio.',
        'service',
        assignment.service_id,
        `assignment:create:${assignment.id}:r1`,
      );
      return assignmentRepo.saveAssignment(assignment, pendingOp, auditLog, notification);
    },

    async cancelAssignmentAdmin(assignmentId: string, teamId: string): Promise<Assignment> {
      const existing = await assignmentRepo.getById(assignmentId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'La asignación no existe en el equipo activo.');
      }
      const pendingOp = buildPendingOp(
        teamId,
        'assignment',
        assignmentId,
        'update',
        existing.revision,
        { estado: 'cancelada_admin' },
      );
      const auditLog = buildAuditLog(
        teamId,
        'asignacion_cancelada_admin',
        'assignment',
        assignmentId,
        { estado: 'cancelada_admin' },
      );
      return assignmentRepo.updateAssignmentStatus(
        assignmentId,
        teamId,
        'cancelada_admin',
        pendingOp,
        auditLog,
      );
    },

    async registerParticipation(input: {
      assignmentId: string;
      serviceId: string;
      teamId: string;
      membershipId: string;
      respuesta: ParticipationResponse;
      comentario?: string;
    }): Promise<{ assignment: Assignment; participation: Participation }> {
      const now = new Date().toISOString();
      const participation: Participation = {
        id: generateId(),
        assignment_id: input.assignmentId,
        service_id: input.serviceId,
        team_id: input.teamId,
        membership_id: input.membershipId,
        respuesta: input.respuesta,
        comentario: input.comentario?.trim() || undefined,
        es_respuesta_vigente: true,
        respondida_en: now,
      };

      const nextStatus = mapParticipationToAssignmentStatus(input.respuesta);
      const pendingOp = buildPendingOp(
        input.teamId,
        'participation',
        participation.id,
        'create',
        0,
        { ...participation, next_assignment_status: nextStatus },
      );
      const auditLog = buildAuditLog(
        input.teamId,
        'participacion_registrada',
        'participation',
        participation.id,
        {
          assignment_id: input.assignmentId,
          service_id: input.serviceId,
          membership_id: input.membershipId,
          respuesta: input.respuesta,
        },
      );
      const notification = buildLocalNotification(
        input.teamId,
        'asignacion',
        `Respuesta de participación: ${input.respuesta}`,
        'Se registró una respuesta local a la asignación del servicio.',
        'service',
        input.serviceId,
        `participation:${participation.id}`,
      );

      return assignmentRepo.registerParticipation(
        participation,
        nextStatus,
        pendingOp,
        auditLog,
        notification,
      );
    },
  };
}
