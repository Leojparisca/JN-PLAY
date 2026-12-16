import {
  AccidentalPreference,
  ChordPlacement,
  ChordQuality,
  KeyMode,
  NoteRoot,
} from './models';

const SHARP_SCALE: readonly NoteRoot[] = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

const FLAT_SCALE: readonly NoteRoot[] = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
];

const PITCH_CLASS_BY_ROOT: Record<NoteRoot, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const FLAT_MAJOR_KEYS = new Set<NoteRoot>(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);
const FLAT_MINOR_KEYS = new Set<NoteRoot>(['D', 'G', 'C', 'F', 'Bb', 'Eb']);

export interface StructuredChord {
  raiz: NoteRoot;
  calidad: ChordQuality;
  extensiones?: string;
  alteraciones?: string;
  bajo_raiz?: NoteRoot;
}

export type ChordParseResult =
  | { ok: true; chord: StructuredChord }
  | { ok: false; raw: string };

/**
 * Formatos soportados: notación americana estándar (C..B con # o b opcional),
 * calidad (maj, m/min, dim/°, aug/+, sus2, sus4, 5, dominante implícito por extensión),
 * extensiones (7, maj7, 9, 11, 13, 6, 6/9), alteraciones (b5, #5, b9, #9, #11, b13, add2, add9, add11)
 * y bajo invertido opcional (/NoteRoot).
 */
const CHORD_REGEX =
  /^([A-G](?:#|b)?)(maj(?=\d|$|\/)|min|m(?!aj)|dim|°|aug|\+|sus2|sus4|sus|5)?(maj7|maj9|maj11|maj13|6\/9|7|9|11|13|6)?((?:(?:add|no)?(?:b5|#5|b9|#9|#11|b13|add2|add9|add11|add4|sus2|sus4|2|4|9|11|13))*)(?:\/([A-G](?:#|b)?))?$/;

export function parseChordSymbol(input: string): ChordParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, raw: input };
  }

  const match = CHORD_REGEX.exec(trimmed);
  if (!match) {
    return { ok: false, raw: input };
  }

  const [, rawRoot, rawQuality, rawExt, rawAlt, rawBass] = match;
  if (!(rawRoot in PITCH_CLASS_BY_ROOT)) {
    return { ok: false, raw: input };
  }
  if (rawBass && !(rawBass in PITCH_CLASS_BY_ROOT)) {
    return { ok: false, raw: input };
  }

  const raiz = rawRoot as NoteRoot;
  const bajo_raiz = rawBass ? (rawBass as NoteRoot) : undefined;

  let calidad: ChordQuality = 'maj';
  let extensiones = rawExt || undefined;
  const alteraciones = rawAlt || undefined;

  if (rawQuality === 'm' || rawQuality === 'min') {
    calidad = 'min';
  } else if (rawQuality === 'dim' || rawQuality === '°') {
    calidad = 'dim';
  } else if (rawQuality === 'aug' || rawQuality === '+') {
    calidad = 'aug';
  } else if (rawQuality === 'sus2') {
    calidad = 'sus2';
  } else if (rawQuality === 'sus4' || rawQuality === 'sus') {
    calidad = 'sus4';
  } else if (rawQuality === '5') {
    calidad = '5';
  } else if (!rawQuality && extensiones && !extensiones.startsWith('maj') && extensiones !== '6' && extensiones !== '6/9') {
    calidad = 'dom';
  }

  // Asegura que C7/C9 no se confunda con mayor puro y que Cmaj7 mantenga calidad 'maj'
  if (rawQuality === 'maj' && extensiones && !extensiones.startsWith('maj')) {
    extensiones = `maj${extensiones}`;
  }

  return {
    ok: true,
    chord: {
      raiz,
      calidad,
      extensiones,
      alteraciones,
      bajo_raiz,
    },
  };
}

export function formatChordSymbol(chord: StructuredChord): string {
  let qualityStr = '';
  if (chord.calidad === 'min') qualityStr = 'm';
  else if (chord.calidad === 'dim') qualityStr = 'dim';
  else if (chord.calidad === 'aug') qualityStr = 'aug';
  else if (chord.calidad === 'sus2') qualityStr = 'sus2';
  else if (chord.calidad === 'sus4') qualityStr = 'sus4';
  else if (chord.calidad === '5') qualityStr = '5';

  const extStr = chord.extensiones ?? '';
  const altStr = chord.alteraciones ?? '';
  const bassStr = chord.bajo_raiz ? `/${chord.bajo_raiz}` : '';

  return `${chord.raiz}${qualityStr}${extStr}${altStr}${bassStr}`;
}

export function calculateSemitones(fromRoot: NoteRoot, toRoot: NoteRoot): number {
  const diff = PITCH_CLASS_BY_ROOT[toRoot] - PITCH_CLASS_BY_ROOT[fromRoot];
  return ((diff % 12) + 12) % 12;
}

export function resolveAccidentalPreference(
  preference: AccidentalPreference,
  targetKeyRoot?: NoteRoot,
  targetKeyMode: KeyMode = 'mayor',
): 'sostenidos' | 'bemoles' {
  if (preference === 'sostenidos' || preference === 'bemoles') {
    return preference;
  }
  if (!targetKeyRoot) {
    return 'sostenidos';
  }
  if (targetKeyMode === 'menor') {
    return FLAT_MINOR_KEYS.has(targetKeyRoot) ? 'bemoles' : 'sostenidos';
  }
  return FLAT_MAJOR_KEYS.has(targetKeyRoot) ? 'bemoles' : 'sostenidos';
}

export function transposeNoteRoot(
  root: NoteRoot,
  semitones: number,
  preference: AccidentalPreference = 'auto',
  targetKeyRoot?: NoteRoot,
  targetKeyMode: KeyMode = 'mayor',
): NoteRoot {
  const normalizedShift = ((semitones % 12) + 12) % 12;
  if (normalizedShift === 0 && preference === 'auto') {
    return root;
  }
  const nextPitch = (PITCH_CLASS_BY_ROOT[root] + normalizedShift) % 12;
  const resolvedPref = resolveAccidentalPreference(preference, targetKeyRoot, targetKeyMode);
  return resolvedPref === 'bemoles' ? FLAT_SCALE[nextPitch] : SHARP_SCALE[nextPitch];
}

export function transposeStructuredChord<T extends StructuredChord>(
  chord: T,
  semitones: number,
  preference: AccidentalPreference = 'auto',
  targetKeyRoot?: NoteRoot,
  targetKeyMode: KeyMode = 'mayor',
): T {
  return {
    ...chord,
    raiz: transposeNoteRoot(chord.raiz, semitones, preference, targetKeyRoot, targetKeyMode),
    bajo_raiz: chord.bajo_raiz
      ? transposeNoteRoot(chord.bajo_raiz, semitones, preference, targetKeyRoot, targetKeyMode)
      : undefined,
  };
}

export function transposeChordPlacement(
  placement: ChordPlacement,
  semitones: number,
  preference: AccidentalPreference = 'auto',
  targetKeyRoot?: NoteRoot,
  targetKeyMode: KeyMode = 'mayor',
): ChordPlacement {
  return transposeStructuredChord(placement, semitones, preference, targetKeyRoot, targetKeyMode);
}

/**
 * Transpone un símbolo textual únicamente si cumple el formato soportado.
 * Si no es compatible, conserva el texto original intacto sin alterarlo silenciosamente.
 */
export function transposeChordSymbol(
  symbol: string,
  semitones: number,
  preference: AccidentalPreference = 'auto',
  targetKeyRoot?: NoteRoot,
  targetKeyMode: KeyMode = 'mayor',
): { symbol: string; supported: boolean } {
  const parsed = parseChordSymbol(symbol);
  if (!parsed.ok) {
    return { symbol: parsed.raw, supported: false };
  }
  const transposed = transposeStructuredChord(
    parsed.chord,
    semitones,
    preference,
    targetKeyRoot,
    targetKeyMode,
  );
  return { symbol: formatChordSymbol(transposed), supported: true };
}
