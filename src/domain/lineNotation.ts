import { formatChordSymbol, parseChordSymbol } from './chords';
import { ChordPlacement } from './models';

export interface ParsedBracketLine {
  textoLetra: string;
  chords: Omit<ChordPlacement, 'id' | 'line_id' | 'created_at'>[];
  unsupportedTokens: string[];
}

/**
 * Convierte una línea con marcadores [Acorde] en texto de letra limpio más
 * ubicaciones estructuradas ChordPlacement. Si un token entre corchetes no
 * coincide con un acorde soportado, conserva el texto original intacto y lo
 * reporta en `unsupportedTokens` sin modificarlo silenciosamente.
 */
export function parseBracketLine(rawLine: string): ParsedBracketLine {
  let textoLetra = '';
  const chords: Omit<ChordPlacement, 'id' | 'line_id' | 'created_at'>[] = [];
  const unsupportedTokens: string[] = [];

  let i = 0;
  while (i < rawLine.length) {
    if (rawLine[i] === '[') {
      const closeIdx = rawLine.indexOf(']', i + 1);
      if (closeIdx !== -1) {
        const token = rawLine.slice(i + 1, closeIdx);
        const parsed = parseChordSymbol(token);
        if (parsed.ok) {
          chords.push({
            posicion_caracter: textoLetra.length,
            orden_en_linea: chords.length,
            raiz: parsed.chord.raiz,
            calidad: parsed.chord.calidad,
            extensiones: parsed.chord.extensiones,
            alteraciones: parsed.chord.alteraciones,
            bajo_raiz: parsed.chord.bajo_raiz,
          });
          i = closeIdx + 1;
          continue;
        }
        unsupportedTokens.push(token);
      }
    }
    textoLetra += rawLine[i];
    i += 1;
  }

  return { textoLetra, chords, unsupportedTokens };
}

/**
 * Reconstruye la representación editable [Acorde] desde SectionLine + ChordPlacement[]
 * manteniendo la posición exacta de cada acorde.
 */
export function formatLineWithBrackets(
  textoLetra: string,
  chords: readonly Pick<
    ChordPlacement,
    | 'posicion_caracter'
    | 'orden_en_linea'
    | 'raiz'
    | 'calidad'
    | 'extensiones'
    | 'alteraciones'
    | 'bajo_raiz'
  >[],
): string {
  if (chords.length === 0) {
    return textoLetra;
  }

  const sorted = [...chords].sort(
    (a, b) => a.posicion_caracter - b.posicion_caracter || a.orden_en_linea - b.orden_en_linea,
  );

  let result = '';
  let cursor = 0;
  for (const chord of sorted) {
    const pos = Math.max(0, Math.min(chord.posicion_caracter, textoLetra.length));
    if (pos > cursor) {
      result += textoLetra.slice(cursor, pos);
      cursor = pos;
    }
    result += `[${formatChordSymbol(chord)}]`;
  }
  if (cursor < textoLetra.length) {
    result += textoLetra.slice(cursor);
  }
  return result;
}
