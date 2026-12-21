export interface VestimentaColorSwatch {
  label: string;
  hex: string;
}

const COLOR_DICTIONARY: Array<{ pattern: RegExp; label: string; hex: string }> = [
  { pattern: /\bblanc[oa]s?\b/i, label: 'Blanco', hex: '#FFFFFF' },
  { pattern: /\bnegr[oa]s?\b/i, label: 'Negro', hex: '#141518' },
  { pattern: /\b(?:azul\s+marino|azul\s+oscuro|navy)\b/i, label: 'Azul marino', hex: '#102A5C' },
  { pattern: /\b(?:azul(?:es)?|celeste)\b/i, label: 'Azul', hex: '#004DA8' },
  { pattern: /\b(?:jeans?|mezclilla|denim)\b/i, label: 'Jean', hex: '#3B6496' },
  { pattern: /\b(?:vino\s*tinto|vino|borgoña|burgundy)\b/i, label: 'Vino', hex: '#6B1328' },
  { pattern: /\brojo(?:s|a|as)?\b/i, label: 'Rojo', hex: '#AA0E1B' },
  { pattern: /\bbeige\b/i, label: 'Beige', hex: '#D8C7A8' },
  { pattern: /\bcrema\b/i, label: 'Crema', hex: '#F3EAD3' },
  { pattern: /\bgris(?:es)?\b/i, label: 'Gris', hex: '#7A7D85' },
  { pattern: /\bverde(?:s)?\b/i, label: 'Verde', hex: '#1E6B43' },
  { pattern: /\bamarill[oa]s?\b/i, label: 'Amarillo', hex: '#E3B23C' },
  { pattern: /\b(?:marr[oó]n(?:es)?|caf[eé]s?)\b/i, label: 'Marrón', hex: '#6E472B' },
  { pattern: /\brosad[oa]s?|\brosa\b/i, label: 'Rosado', hex: '#E58AA7' },
  { pattern: /\b(?:morad[oa]s?|lila|p[uú]rpura)\b/i, label: 'Morado', hex: '#6D3B94' },
];

export function detectVestimentaColors(text?: string | null): VestimentaColorSwatch[] {
  const raw = (text ?? '').trim();
  if (!raw) return [];

  const found: VestimentaColorSwatch[] = [];
  const seenHex = new Set<string>();
  let working = raw;

  for (const entry of COLOR_DICTIONARY) {
    if (entry.pattern.test(working)) {
      if (!seenHex.has(entry.hex)) {
        seenHex.add(entry.hex);
        found.push({ label: entry.label, hex: entry.hex });
      }
      // Consume frases compuestas ("azul marino") antes de reglas genéricas ("azul").
      working = working.replace(entry.pattern, ' ');
    }
  }
  return found;
}
