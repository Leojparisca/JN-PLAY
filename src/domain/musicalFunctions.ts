import type { IconName } from '../ui/design-system/Icons';

export interface MusicalFunctionPreset {
  label: string;
  icon: IconName;
}

export const MUSICAL_FUNCTION_PRESETS: readonly MusicalFunctionPreset[] = [
  { label: 'Director de Talkback', icon: 'headphones' },
  { label: 'Dirige', icon: 'flame' },
  { label: 'Coro', icon: 'mic' },
  { label: 'Teclado', icon: 'piano' },
  { label: 'Guitarra', icon: 'guitar' },
  { label: 'Bajo', icon: 'guitar' },
  { label: 'Batería', icon: 'drum' },
];

export function getMusicalFunctionIcon(funcion?: string | null): IconName {
  const lower = (funcion ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!lower) return 'music_note';
  if (lower.includes('talkback')) return 'headphones';
  if (lower === 'dirige' || lower.startsWith('dirige ') || lower.includes('director') || lower.includes('direccion')) {
    return 'flame';
  }
  if (lower.includes('coro') || lower.includes('voz') || lower.includes('vocal')) return 'mic';
  if (lower.includes('piano') || lower.includes('teclado') || lower.includes('synth')) return 'piano';
  if (lower.includes('bater') || lower.includes('percus')) return 'drum';
  if (lower.includes('guitarr') || lower.includes('bajo')) return 'guitar';
  return 'music_note';
}
