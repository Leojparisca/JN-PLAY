import { describe, expect, it } from 'vitest';
import {
  calculateSemitones,
  formatChordSymbol,
  parseChordSymbol,
  transposeChordPlacement,
  transposeChordSymbol,
} from '../src/domain/chords';
import { formatLineWithBrackets, parseBracketLine } from '../src/domain/lineNotation';
import { ChordPlacement } from '../src/domain/models';

describe('Dominio musical - Reconocimiento y transposición de acordes', () => {
  it('reconoce acordes estándar con calidad, extensiones, alteraciones y bajo invertido', () => {
    const cases = [
      { input: 'C', expected: { raiz: 'C', calidad: 'maj' } },
      { input: 'Am', expected: { raiz: 'A', calidad: 'min' } },
      { input: 'G7', expected: { raiz: 'G', calidad: 'dom', extensiones: '7' } },
      { input: 'Fmaj7', expected: { raiz: 'F', calidad: 'maj', extensiones: 'maj7' } },
      { input: 'D/F#', expected: { raiz: 'D', calidad: 'maj', bajo_raiz: 'F#' } },
      {
        input: 'F#m7b5/C#',
        expected: {
          raiz: 'F#',
          calidad: 'min',
          extensiones: '7',
          alteraciones: 'b5',
          bajo_raiz: 'C#',
        },
      },
      {
        input: 'Cadd9',
        expected: { raiz: 'C', calidad: 'maj', alteraciones: 'add9' },
      },
      {
        input: 'G7sus4',
        expected: { raiz: 'G', calidad: 'dom', extensiones: '7', alteraciones: 'sus4' },
      },
    ] as const;

    for (const c of cases) {
      const parsed = parseChordSymbol(c.input);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.chord).toMatchObject(c.expected);
        expect(formatChordSymbol(parsed.chord)).toBe(c.input);
      }
    }
  });

  it('transpone raíces, sostenidos, bemoles y acordes con bajo conservando extensiones y alteraciones', () => {
    // D -> F (3 semitonos) en tonalidad de F mayor (usa bemoles)
    const semitonesToF = calculateSemitones('D', 'F');
    expect(semitonesToF).toBe(3);

    const slashRes = transposeChordSymbol('D/F#', semitonesToF, 'auto', 'F', 'mayor');
    expect(slashRes).toEqual({ symbol: 'F/A', supported: true });

    const minor7Res = transposeChordSymbol('Em7', semitonesToF, 'auto', 'F', 'mayor');
    expect(minor7Res).toEqual({ symbol: 'Gm7', supported: true });

    const flatRes = transposeChordSymbol('Aadd9/C#', 1, 'bemoles');
    expect(flatRes).toEqual({ symbol: 'Bbadd9/D', supported: true });

    const sharpRes = transposeChordSymbol('Bb7b9/D', 2, 'sostenidos');
    expect(sharpRes).toEqual({ symbol: 'C7b9/E', supported: true });
  });

  it('conserva representaciones no compatibles sin modificarlas silenciosamente', () => {
    const unsupported = ['N.C.', 'Do#m', 'H7', '??'];
    for (const raw of unsupported) {
      const parsed = parseChordSymbol(raw);
      expect(parsed.ok).toBe(false);
      const res = transposeChordSymbol(raw, 4, 'sostenidos');
      expect(res).toEqual({ symbol: raw, supported: false });
    }
  });

  it('no muta los datos originales del ChordPlacement al transponer', () => {
    const original: ChordPlacement = {
      id: 'chord-1',
      line_id: 'line-1',
      posicion_caracter: 4,
      orden_en_linea: 0,
      raiz: 'G',
      calidad: 'dom',
      extensiones: '7',
      alteraciones: 'b9',
      bajo_raiz: 'B',
      created_at: '2026-12-16T00:00:00.000Z',
    };

    const transposed = transposeChordPlacement(original, 2, 'sostenidos');
    expect(transposed.raiz).toBe('A');
    expect(transposed.bajo_raiz).toBe('C#');
    expect(transposed.extensiones).toBe('7');
    expect(transposed.alteraciones).toBe('b9');
    // Original intacto
    expect(original.raiz).toBe('G');
    expect(original.bajo_raiz).toBe('B');
  });

  it('parsea y reconstruye líneas con marcadores [Acorde] preservando posiciones y tokens no soportados', () => {
    const raw = '[G]Sublime [D/F#]gracia del Se[Em7]ñor [N.C.]';
    const parsed = parseBracketLine(raw);

    expect(parsed.textoLetra).toBe('Sublime gracia del Señor [N.C.]');
    expect(parsed.unsupportedTokens).toEqual(['N.C.']);
    expect(parsed.chords).toHaveLength(3);
    expect(parsed.chords[0]).toMatchObject({ raiz: 'G', posicion_caracter: 0 });
    expect(parsed.chords[1]).toMatchObject({ raiz: 'D', bajo_raiz: 'F#', posicion_caracter: 8 });
    expect(parsed.chords[2]).toMatchObject({
      raiz: 'E',
      calidad: 'min',
      extensiones: '7',
      posicion_caracter: 21,
    });

    const rebuilt = formatLineWithBrackets(parsed.textoLetra, parsed.chords);
    expect(rebuilt).toBe(raw);
  });
});
