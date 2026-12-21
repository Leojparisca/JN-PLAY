import { isValidIsoDate, isValidTime24 } from './agendaDates';
import {
  Assignment,
  AssignmentStatus,
  PARTICIPATION_RESPONSES,
  ParticipationResponse,
  RequiredFunctionSlot,
  SERVICE_EVENT_TYPES,
  SERVICE_STATUSES,
  SKILL_LEVELS,
  Service,
  ServiceEventType,
  ServiceStatus,
  ServiceVestimenta,
  SkillLevel,
} from './models';
import { ValidationResult } from './songValidation';

export interface MemberInput {
  team_id: string;
  nombre: string;
  email?: string;
  telefono?: string;
}

export interface PerfilMusicalInput {
  membership_id: string;
  instrumento: string;
  habilidad_nivel?: SkillLevel;
  funcion?: string;
  es_principal?: boolean;
  notas?: string;
}

export interface ServiceInput {
  estado_planificacion?: 'propuesta' | 'confirmado';
  team_id: string;
  tipo_evento: ServiceEventType;
  titulo: string;
  fecha: string;
  hora_inicio: string;
  hora_fin?: string;
  ubicacion?: string;
  responsable_membership_id: string | null;
  setlist_id?: string | null;
  setlist_version_id?: string | null;
  funciones_requeridas: RequiredFunctionSlot[];
  vestimenta?: ServiceVestimenta | null;
  estado: ServiceStatus;
  descripcion?: string;
  notas?: string;
}

export interface AssignmentInput {
  reemplaza_a_assignment_id?: string;
  service_id: string;
  team_id: string;
  membership_id: string;
  funcion_musical: string;
  notas?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateMemberInput(input: MemberInput): ValidationResult {
  const errors: string[] = [];
  if (!input.team_id.trim()) {
    errors.push('El integrante debe pertenecer a un equipo local.');
  }
  const nombre = input.nombre.trim();
  if (!nombre) {
    errors.push('El nombre del integrante es obligatorio.');
  } else if (nombre.length > 100) {
    errors.push('El nombre del integrante no puede superar los 100 caracteres.');
  }
  if (input.email && input.email.trim()) {
    const email = input.email.trim();
    if (email.length > 150 || !EMAIL_REGEX.test(email)) {
      errors.push('El correo electrónico no tiene un formato válido.');
    }
  }
  if (input.telefono && input.telefono.trim().length > 20) {
    errors.push('El teléfono no puede superar los 20 caracteres.');
  }
  return { valid: errors.length === 0, errors };
}

export function validatePerfilMusicalInput(input: PerfilMusicalInput): ValidationResult {
  const errors: string[] = [];
  if (!input.membership_id.trim()) {
    errors.push('El perfil musical debe asociarse a una membresía válida.');
  }
  const instrumento = input.instrumento.trim();
  if (!instrumento) {
    errors.push('El instrumento o habilidad principal es obligatorio.');
  } else if (instrumento.length > 50) {
    errors.push('El nombre del instrumento no puede superar los 50 caracteres.');
  }
  if (input.funcion && input.funcion.trim().length > 50) {
    errors.push('La función musical no puede superar los 50 caracteres.');
  }
  if (input.habilidad_nivel && !SKILL_LEVELS.includes(input.habilidad_nivel)) {
    errors.push('El nivel de habilidad no es válido.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateServiceInput(input: ServiceInput): ValidationResult {
  const errors: string[] = [];
  if (!input.team_id.trim()) {
    errors.push('El servicio debe pertenecer a un equipo local.');
  }
  if (!SERVICE_EVENT_TYPES.includes(input.tipo_evento)) {
    errors.push('El tipo de evento no es válido.');
  }
  if (!SERVICE_STATUSES.includes(input.estado)) {
    errors.push('El estado del servicio no es válido.');
  }

  const titulo = input.titulo.trim();
  if (!titulo) {
    errors.push('El título del servicio o evento es obligatorio.');
  } else if (titulo.length > 150) {
    errors.push('El título no puede superar los 150 caracteres.');
  }

  if (!isValidIsoDate(input.fecha)) {
    errors.push('La fecha debe tener formato válido YYYY-MM-DD.');
  }

  if (!isValidTime24(input.hora_inicio)) {
    errors.push('La hora de inicio debe tener formato HH:mm.');
  }

  if (input.hora_fin && input.hora_fin.trim() !== '') {
    if (!isValidTime24(input.hora_fin)) {
      errors.push('La hora de finalización debe tener formato HH:mm.');
    } else if (isValidTime24(input.hora_inicio) && input.hora_fin <= input.hora_inicio) {
      errors.push('La hora de finalización debe ser posterior a la hora de inicio.');
    }
  }

  if (input.setlist_version_id && !input.setlist_id) {
    errors.push('Para asociar una versión de setlist debes indicar primero el setlist.');
  }

  for (const slot of input.funciones_requeridas) {
    if (!slot.funcion.trim()) {
      errors.push('Cada función requerida debe tener un nombre.');
    }
    if (!Number.isInteger(slot.cantidad) || slot.cantidad < 1 || slot.cantidad > 20) {
      errors.push('La cantidad por función requerida debe ser un entero entre 1 y 20.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateAssignmentInput(input: AssignmentInput): ValidationResult {
  const errors: string[] = [];
  if (!input.service_id.trim() || !input.team_id.trim() || !input.membership_id.trim()) {
    errors.push('La asignación requiere servicio, equipo e integrante válidos.');
  }
  const fn = input.funcion_musical.trim();
  if (!fn) {
    errors.push('La función musical de la asignación es obligatoria.');
  } else if (fn.length > 100) {
    errors.push('La función musical no puede superar los 100 caracteres.');
  }
  return { valid: errors.length === 0, errors };
}

export function mapParticipationToAssignmentStatus(
  respuesta: ParticipationResponse,
): AssignmentStatus {
  if (!PARTICIPATION_RESPONSES.includes(respuesta)) {
    return 'pendiente';
  }
  if (respuesta === 'aceptado') return 'aceptada';
  if (respuesta === 'rechazado') return 'rechazada';
  return 'tentativa';
}

export interface FunctionCoverageSummary {
  slotId: string;
  funcion: string;
  requeridos: number;
  asignadosVigentes: number;
  confirmados: number;
  pendientesOTentativos: number;
  rechazados: number;
  sinAsignar: number;
  sinConfirmar: number;
}

/**
 * Calcula la cobertura de funciones requeridas sin contar asignaciones rechazadas,
 * canceladas ni compromisos de servicios cancelados.
 */
export function computeServiceFunctionCoverage(
  service: Service,
  assignments: readonly Assignment[],
): FunctionCoverageSummary[] {
  const isCanceledService = service.estado === 'cancelado';

  return service.funciones_requeridas.map((slot) => {
    const key = slot.funcion.trim().toLowerCase();
    const matching = assignments.filter(
      (a) => a.funcion_musical.trim().toLowerCase() === key && a.estado !== 'cancelada_admin',
    );

    if (isCanceledService) {
      return {
        slotId: slot.id,
        funcion: slot.funcion,
        requeridos: slot.cantidad,
        asignadosVigentes: 0,
        confirmados: 0,
        pendientesOTentativos: 0,
        rechazados: matching.filter((a) => a.estado === 'rechazada').length,
        sinAsignar: slot.cantidad,
        sinConfirmar: slot.cantidad,
      };
    }

    const confirmados = matching.filter((a) => a.estado === 'aceptada').length;
    const pendientesOTentativos = matching.filter(
      (a) => a.estado === 'pendiente' || a.estado === 'tentativa',
    ).length;
    const rechazados = matching.filter((a) => a.estado === 'rechazada').length;
    const asignadosVigentes = confirmados + pendientesOTentativos;

    return {
      slotId: slot.id,
      funcion: slot.funcion,
      requeridos: slot.cantidad,
      asignadosVigentes,
      confirmados,
      pendientesOTentativos,
      rechazados,
      sinAsignar: Math.max(0, slot.cantidad - asignadosVigentes),
      sinConfirmar: Math.max(0, slot.cantidad - confirmados),
    };
  });
}
