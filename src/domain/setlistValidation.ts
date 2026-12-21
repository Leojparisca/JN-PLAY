import {
  ChangeProposal,
  KEY_MODES,
  KeyMode,
  NOTE_ROOTS,
  NoteRoot,
  Setlist,
  SetlistDraftItem,
  SetlistStatus,
  SetlistVersionWithItems,
} from './models';
import { ValidationResult } from './songValidation';

export interface SetlistInput {
  team_id: string;
  nombre: string;
  descripcion?: string;
}

export interface SetlistDraftItemInput {
  song_id: string;
  arrangement_id: string;
  tonalidad_raiz: NoteRoot;
  tonalidad_modo: KeyMode;
  bpm?: number;
  notas?: string;
}

export function validateSetlistInput(input: SetlistInput): ValidationResult {
  const errors: string[] = [];

  if (!input.team_id.trim()) {
    errors.push('Todo setlist debe pertenecer a un equipo local.');
  }

  const nombre = input.nombre.trim();
  if (!nombre) {
    errors.push('El nombre del setlist es obligatorio.');
  } else if (nombre.length > 150) {
    errors.push('El nombre del setlist no puede superar los 150 caracteres.');
  }

  return { valid: errors.length === 0, errors };
}

export function validateSetlistDraftItemInput(input: SetlistDraftItemInput): ValidationResult {
  const errors: string[] = [];

  if (!input.song_id.trim()) {
    errors.push('El elemento debe referenciar una canción válida.');
  }
  if (!input.arrangement_id.trim()) {
    errors.push('Debes seleccionar un arreglo válido para la canción.');
  }
  if (!NOTE_ROOTS.includes(input.tonalidad_raiz)) {
    errors.push('La tonalidad de interpretación debe ser válida.');
  }
  if (!KEY_MODES.includes(input.tonalidad_modo)) {
    errors.push('El modo de la tonalidad debe ser mayor o menor.');
  }
  if (input.bpm !== undefined) {
    if (!Number.isInteger(input.bpm) || input.bpm < 20 || input.bpm > 350) {
      errors.push('El BPM del elemento debe ser un entero entre 20 y 350.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function canEditSetlist(estado: SetlistStatus): boolean {
  return estado === 'borrador' || estado === 'publicado';
}

export function validateContiguousPositions(items: readonly Pick<SetlistDraftItem, 'id' | 'posicion'>[]): boolean {
  const seenIds = new Set<string>();
  const seenPos = new Set<number>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (seenIds.has(item.id) || seenPos.has(item.posicion)) {
      return false;
    }
    seenIds.add(item.id);
    seenPos.add(item.posicion);
  }
  for (let i = 0; i < items.length; i += 1) {
    if (!seenPos.has(i)) {
      return false;
    }
  }
  return true;
}

/**
 * Validación de dominio preparada para propuestas futuras (MODELO_DATOS.md v0.2).
 * En Fase 3.2 sin autenticación, toda aprobación o publicación oficial permanece bloqueada.
 */
export function evaluateProposalReviewReadiness(
  setlist: Setlist,
  proposal: ChangeProposal,
  reviewerMembershipId: string | null,
): { allowed: boolean; reason?: string } {
  if (!reviewerMembershipId) {
    return {
      allowed: false,
      reason: 'Requiere identidad y autorización de Director musical (pendiente de Fase 4).',
    };
  }
  if (setlist.estado === 'archivado') {
    return { allowed: false, reason: 'Un setlist archivado es de solo lectura.' };
  }
  if (proposal.estado !== 'pendiente') {
    return { allowed: false, reason: 'Solo pueden revisarse propuestas en estado pendiente.' };
  }
  if (proposal.revision_borrador_base !== setlist.revision_borrador) {
    return {
      allowed: false,
      reason: 'La revisión del borrador cambió desde que se formuló la propuesta.',
    };
  }
  if (proposal.autor_membership_id === reviewerMembershipId) {
    return {
      allowed: false,
      reason: 'Decisión pendiente: aún no se ha definido si el Director musical puede aprobar sus propias propuestas.',
    };
  }
  return { allowed: true };
}

/**
 * Verifica que una instantánea histórica esté íntegra para abrirse en Modo escenario
 * sin recurrir a canciones o arreglos mutables de la biblioteca.
 */
export function validateSetlistSnapshotIntegrity(
  data: SetlistVersionWithItems | undefined,
): ValidationResult {
  if (!data) {
    return { valid: false, errors: ['La instantánea solicitada no existe en IndexedDB.'] };
  }
  if (!data.version?.snapshot_completo?.nombre) {
    return { valid: false, errors: ['La instantánea está incompleta: falta la cabecera del setlist.'] };
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    return { valid: false, errors: ['La instantánea no contiene canciones para mostrar.'] };
  }
  for (let i = 0; i < data.items.length; i += 1) {
    const item = data.items[i];
    const snap = item.snapshot_contenido_musical;
    if (
      !snap ||
      !snap.song_titulo ||
      !snap.arrangement_tonalidad_base_raiz ||
      !snap.arrangement_tonalidad_base_modo ||
      !Array.isArray(snap.secciones)
    ) {
      return {
        valid: false,
        errors: [
          `El elemento #${i + 1} de la instantánea está dañado o incompleto y no puede reconstruirse.`,
        ],
      };
    }
  }
  return { valid: true, errors: [] };
}
