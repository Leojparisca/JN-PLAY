import {
  ACCIDENTAL_PREFERENCES,
  KEY_MODES,
  NOTE_ROOTS,
  SECTION_TYPES,
  AccidentalPreference,
  KeyMode,
  NoteRoot,
  SectionType,
} from './models';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SongInput {
  team_id: string;
  titulo: string;
  artista?: string;
  autores?: string;
  tonalidad_original_raiz?: NoteRoot;
  tonalidad_original_modo?: KeyMode;
  bpm_original?: number;
  compas_original?: string;
  notas_generales?: string;
}

export interface ArrangementInput {
  song_id: string;
  team_id: string;
  nombre_arreglo: string;
  descripcion?: string;
  tonalidad_base_raiz: NoteRoot;
  tonalidad_base_modo: KeyMode;
  preferencia_alteraciones: AccidentalPreference;
  bpm_referencia?: number;
  compas?: string;
  notas_musicales?: string;
  es_predeterminado?: boolean;
}

export function validateTeamName(nombre: string): ValidationResult {
  const errors: string[] = [];
  const trimmed = nombre.trim();
  if (!trimmed) {
    errors.push('El nombre del equipo es obligatorio.');
  } else if (trimmed.length > 100) {
    errors.push('El nombre del equipo no puede superar los 100 caracteres.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateSongInput(input: SongInput): ValidationResult {
  const errors: string[] = [];

  if (!input.team_id.trim()) {
    errors.push('Toda canción debe pertenecer a un equipo válido.');
  }

  const titulo = input.titulo.trim();
  if (!titulo) {
    errors.push('El título de la canción es obligatorio.');
  } else if (titulo.length > 150) {
    errors.push('El título no puede superar los 150 caracteres.');
  }

  if (input.artista && input.artista.trim().length > 100) {
    errors.push('El artista no puede superar los 100 caracteres.');
  }

  if (input.autores && input.autores.trim().length > 200) {
    errors.push('Los autores no pueden superar los 200 caracteres.');
  }

  if (input.tonalidad_original_raiz && !NOTE_ROOTS.includes(input.tonalidad_original_raiz)) {
    errors.push('La tonalidad original debe usar una raíz soportada.');
  }

  if (input.tonalidad_original_modo && !KEY_MODES.includes(input.tonalidad_original_modo)) {
    errors.push('El modo de la tonalidad debe ser mayor o menor.');
  }

  if (input.bpm_original !== undefined) {
    if (!Number.isInteger(input.bpm_original) || input.bpm_original < 20 || input.bpm_original > 350) {
      errors.push('El BPM original debe ser un entero entre 20 y 350.');
    }
  }

  if (input.compas_original && input.compas_original.trim().length > 10) {
    errors.push('El compás no puede superar los 10 caracteres.');
  }

  return { valid: errors.length === 0, errors };
}

export function validateArrangementInput(input: ArrangementInput): ValidationResult {
  const errors: string[] = [];

  if (!input.song_id.trim() || !input.team_id.trim()) {
    errors.push('El arreglo debe asociarse a una canción y un equipo válidos.');
  }

  const nombre = input.nombre_arreglo.trim();
  if (!nombre) {
    errors.push('El nombre del arreglo es obligatorio.');
  } else if (nombre.length > 100) {
    errors.push('El nombre del arreglo no puede superar los 100 caracteres.');
  }

  if (!NOTE_ROOTS.includes(input.tonalidad_base_raiz)) {
    errors.push('La tonalidad base del arreglo es obligatoria y debe ser válida.');
  }

  if (!KEY_MODES.includes(input.tonalidad_base_modo)) {
    errors.push('El modo de la tonalidad base del arreglo debe ser mayor o menor.');
  }

  if (!ACCIDENTAL_PREFERENCES.includes(input.preferencia_alteraciones)) {
    errors.push('La preferencia de alteraciones no es válida.');
  }

  if (input.bpm_referencia !== undefined) {
    if (!Number.isInteger(input.bpm_referencia) || input.bpm_referencia < 20 || input.bpm_referencia > 350) {
      errors.push('El BPM de referencia debe ser un entero entre 20 y 350.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateSectionInput(tipo: SectionType, etiqueta: string): ValidationResult {
  const errors: string[] = [];
  if (!SECTION_TYPES.includes(tipo)) {
    errors.push('El tipo de sección no es válido.');
  }
  const trimmed = etiqueta.trim();
  if (!trimmed) {
    errors.push('La etiqueta de la sección es obligatoria.');
  } else if (trimmed.length > 50) {
    errors.push('La etiqueta de la sección no puede superar los 50 caracteres.');
  }
  return { valid: errors.length === 0, errors };
}
