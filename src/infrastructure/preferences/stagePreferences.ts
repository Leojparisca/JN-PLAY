import { ACCIDENTAL_PREFERENCES, AccidentalPreference } from '../../domain/models';

const STAGE_PREFS_STORAGE_KEY = 'jn-play:stage-preferences';

export type ScrollSpeedLevel = 1 | 2 | 3 | 4 | 5;

export const SCROLL_SPEED_LABELS: Record<ScrollSpeedLevel, string> = {
  1: 'Muy lenta',
  2: 'Lenta',
  3: 'Media',
  4: 'Rápida',
  5: 'Muy rápida',
};

export interface StagePreferences {
  fontSizePx: number;
  scrollSpeed: ScrollSpeedLevel;
  accidentalPreference: AccidentalPreference;
  controlsVisible: boolean;
  showChords?: boolean;
  columns?: 1 | 2;
  theme?: 'dark' | 'light';
}

export const DEFAULT_STAGE_PREFERENCES: StagePreferences = {
  fontSizePx: 20,
  scrollSpeed: 2,
  accidentalPreference: 'auto',
  controlsVisible: true,
};

export function clampStageFontSize(size: number): number {
  return Math.max(14, Math.min(32, Math.round(size)));
}

export function loadStagePreferences(): StagePreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_STAGE_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(STAGE_PREFS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_STAGE_PREFERENCES };
    }
    const parsed = JSON.parse(raw) as Partial<StagePreferences>;
    const fontSizePx =
      typeof parsed.fontSizePx === 'number' && Number.isFinite(parsed.fontSizePx)
        ? clampStageFontSize(parsed.fontSizePx)
        : DEFAULT_STAGE_PREFERENCES.fontSizePx;
    const scrollSpeed: ScrollSpeedLevel =
      typeof parsed.scrollSpeed === 'number' &&
      [1, 2, 3, 4, 5].includes(parsed.scrollSpeed)
        ? (parsed.scrollSpeed as ScrollSpeedLevel)
        : DEFAULT_STAGE_PREFERENCES.scrollSpeed;
    const accidentalPreference: AccidentalPreference =
      typeof parsed.accidentalPreference === 'string' &&
      ACCIDENTAL_PREFERENCES.includes(parsed.accidentalPreference as AccidentalPreference)
        ? (parsed.accidentalPreference as AccidentalPreference)
        : DEFAULT_STAGE_PREFERENCES.accidentalPreference;
    const controlsVisible =
      typeof parsed.controlsVisible === 'boolean'
        ? parsed.controlsVisible
        : DEFAULT_STAGE_PREFERENCES.controlsVisible;

    return { fontSizePx, scrollSpeed, accidentalPreference, controlsVisible,
      showChords: typeof parsed.showChords === 'boolean' ? parsed.showChords : undefined,
      columns: parsed.columns === 2 ? 2 : 1,
      theme: parsed.theme === 'light' ? 'light' : 'dark' };
  } catch {
    return { ...DEFAULT_STAGE_PREFERENCES };
  }
}

export function saveStagePreferences(prefs: StagePreferences): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(STAGE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignora errores de almacenamiento restringido en modo privado sin afectar la lectura en escenario
  }
}
