import {
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_STATES,
  Announcement,
  AnnouncementPriority,
  AnnouncementState,
} from './models';
import { ValidationResult } from './songValidation';

export interface AnnouncementInput {
  categoria?: 'general' | 'ensayo' | 'uniforme' | 'urgente';
  team_id: string;
  service_id?: string | null;
  titulo: string;
  contenido: string;
  prioridad: AnnouncementPriority;
  estado: AnnouncementState;
  visible_desde: string;
  visible_hasta?: string;
}

export type AnnouncementLifecycleStatus =
  | 'borrador'
  | 'programado'
  | 'visible'
  | 'vencido'
  | 'archivado';

export function validateAnnouncementInput(input: AnnouncementInput): ValidationResult {
  const errors: string[] = [];

  if (!input.team_id.trim()) {
    errors.push('El anuncio debe pertenecer a un equipo local.');
  }

  const titulo = input.titulo.trim();
  if (!titulo) {
    errors.push('El título del anuncio es obligatorio.');
  } else if (titulo.length > 150) {
    errors.push('El título del anuncio no puede superar los 150 caracteres.');
  }

  if (!input.contenido.trim()) {
    errors.push('El contenido del anuncio es obligatorio.');
  }

  if (!ANNOUNCEMENT_PRIORITIES.includes(input.prioridad)) {
    errors.push('La prioridad del anuncio no es válida.');
  }

  if (!ANNOUNCEMENT_STATES.includes(input.estado)) {
    errors.push('El estado del anuncio no es válido.');
  }

  const startMs = Date.parse(input.visible_desde);
  if (Number.isNaN(startMs)) {
    errors.push('La fecha de inicio de visibilidad no es válida.');
  }

  if (input.visible_hasta && input.visible_hasta.trim() !== '') {
    const endMs = Date.parse(input.visible_hasta);
    if (Number.isNaN(endMs)) {
      errors.push('La fecha de expiración no es válida.');
    } else if (!Number.isNaN(startMs) && endMs <= startMs) {
      errors.push('La fecha de expiración debe ser posterior al inicio de visibilidad.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function computeAnnouncementLifecycleStatus(
  announcement: Pick<Announcement, 'estado' | 'activo' | 'visible_desde' | 'visible_hasta'>,
  nowIso = new Date().toISOString(),
): AnnouncementLifecycleStatus {
  if (!announcement.activo || announcement.estado === 'archivado') {
    return 'archivado';
  }
  if (announcement.estado === 'borrador') {
    return 'borrador';
  }

  const nowMs = Date.parse(nowIso);
  const startMs = Date.parse(announcement.visible_desde);
  const endMs = announcement.visible_hasta ? Date.parse(announcement.visible_hasta) : undefined;

  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return 'programado';
  }
  if (endMs !== undefined && !Number.isNaN(endMs) && nowMs > endMs) {
    return 'vencido';
  }
  return 'visible';
}

export function isExpiringSoon(
  announcement: Pick<Announcement, 'visible_hasta'>,
  nowIso = new Date().toISOString(),
  windowHours = 48,
): boolean {
  if (!announcement.visible_hasta) return false;
  const nowMs = Date.parse(nowIso);
  const endMs = Date.parse(announcement.visible_hasta);
  if (Number.isNaN(nowMs) || Number.isNaN(endMs)) return false;
  const diff = endMs - nowMs;
  return diff >= 0 && diff <= windowHours * 60 * 60 * 1000;
}

export interface TeamConfigInput {
  nombre: string;
  descripcion?: string;
  direccion?: string;
  telefono?: string;
}

export function validateTeamConfigInput(input: TeamConfigInput): ValidationResult {
  const errors: string[] = [];
  const nombre = input.nombre.trim();
  if (!nombre) {
    errors.push('El nombre del equipo es obligatorio.');
  } else if (nombre.length > 100) {
    errors.push('El nombre del equipo no puede superar los 100 caracteres.');
  }
  if (input.direccion && input.direccion.trim().length > 200) {
    errors.push('La dirección no puede superar los 200 caracteres.');
  }
  if (input.telefono && input.telefono.trim().length > 20) {
    errors.push('El teléfono no puede superar los 20 caracteres.');
  }
  return { valid: errors.length === 0, errors };
}
