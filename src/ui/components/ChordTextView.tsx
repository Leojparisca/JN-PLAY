import { useMemo, useState } from 'react';
import {
  calculateSemitones,
  formatChordSymbol,
  transposeChordPlacement,
} from '../../domain/chords';
import {
  AccidentalPreference,
  ArrangementWithStructure,
  ChordPlacement,
  KeyMode,
  NOTE_ROOTS,
  NoteRoot,
  SectionLineWithChords,
  SongSectionWithLines,
} from '../../domain/models';
import { AppIcon, SegmentedControl } from '../design-system';

interface ChordTextViewProps {
  arrangement: ArrangementWithStructure;
  initialTargetRoot?: NoteRoot;
  showChords?: boolean;
}

export interface SongSheetProps {
  secciones: readonly SongSectionWithLines[];
  baseRoot: NoteRoot;
  baseMode: KeyMode;
  targetRoot: NoteRoot;
  preference: AccidentalPreference;
  fontSizePx: number;
  variant?: 'default' | 'stage';
  showChords?: boolean;
  columns?: 1 | 2;
}

interface ChordSlice {
  chordLabels: string[];
  text: string;
}

interface WordGroup {
  slices: ChordSlice[];
}

/**
 * Agrupa letra y acordes por palabra para permitir ajuste de línea fluido
 * sin scroll horizontal y manteniendo cada acorde sobre su sílaba/posición exacta.
 */
function buildWordGroups(texto: string, chords: readonly ChordPlacement[]): WordGroup[] {
  const sorted = [...chords].sort(
    (a, b) => a.posicion_caracter - b.posicion_caracter || a.orden_en_linea - b.orden_en_linea,
  );

  const chordsByPos = new Map<number, string[]>();
  const trailingChords: string[] = [];

  for (const chord of sorted) {
    const label = formatChordSymbol(chord);
    const pos = Math.max(0, chord.posicion_caracter);
    if (pos >= texto.length) {
      trailingChords.push(label);
    } else {
      const existing = chordsByPos.get(pos) ?? [];
      existing.push(label);
      chordsByPos.set(pos, existing);
    }
  }

  const groups: WordGroup[] = [];
  const tokenRegex = /\S+\s*|\s+/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(texto)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const cutPoints = new Set<number>([start, end]);
    for (const pos of chordsByPos.keys()) {
      if (pos > start && pos < end) {
        cutPoints.add(pos);
      }
    }
    const orderedCuts = Array.from(cutPoints).sort((a, b) => a - b);
    const slices: ChordSlice[] = [];
    for (let i = 0; i < orderedCuts.length - 1; i += 1) {
      const from = orderedCuts[i];
      const to = orderedCuts[i + 1];
      slices.push({
        chordLabels: chordsByPos.get(from) ?? [],
        text: texto.slice(from, to),
      });
    }
    groups.push({ slices });
  }

  if (trailingChords.length > 0) {
    groups.push({
      slices: [{ chordLabels: trailingChords, text: '' }],
    });
  }

  return groups;
}

export const SongSheet = ({
  secciones,
  baseRoot,
  baseMode,
  targetRoot,
  preference,
  fontSizePx,
  variant = 'default',
  showChords = true,
  columns = 1,
}: SongSheetProps) => {
  const semitones = useMemo(
    () => calculateSemitones(baseRoot, targetRoot),
    [baseRoot, targetRoot],
  );

  const renderLine = (line: SectionLineWithChords) => {
    const transposedChords = (showChords ? line.acordes : []).map((chord) =>
      transposeChordPlacement(chord, semitones, preference, targetRoot, baseMode),
    );

    if (line.tipo_linea === 'indicacion') {
      return (
        <p key={line.id} className="song-line-indication">
          {line.texto_letra ?? ''}
        </p>
      );
    }

    if (line.tipo_linea === 'instrumental') {
      return (
        <div
          key={line.id}
          className="song-line-instrumental"
          aria-label={transposedChords.length > 0 ? 'Acordes' : undefined}
        >
          {showChords && <span className="chord-inline-row">
            {transposedChords.map((c) => formatChordSymbol(c)).join('   ')}
          </span>}
          {line.compases_texto && <span className="compases-badge">{line.compases_texto}</span>}
        </div>
      );
    }

    const texto = line.texto_letra ?? '';
    if (texto.length === 0 && transposedChords.length === 0) {
      return (
        <div key={line.id} className="song-line-empty" aria-hidden="true">
          &nbsp;
        </div>
      );
    }

    const wordGroups = buildWordGroups(texto, transposedChords);
    const hasAnyChord = transposedChords.length > 0;

    return (
      <div
        key={line.id}
        className="song-line-wrap"
        aria-label={hasAnyChord ? 'Acordes' : undefined}
      >
        {wordGroups.map((group, gIdx) => (
          <span key={gIdx} className="chord-word-group">
            {group.slices.map((slice, sIdx) => (
              <span key={sIdx} className="chord-syllable-col">
                {hasAnyChord && (
                  <span className="chord-cell">
                    {slice.chordLabels.length > 0 ? slice.chordLabels.join(' ') : '\u00A0'}
                  </span>
                )}
                <span className="lyric-cell">{slice.text || '\u00A0'}</span>
              </span>
            ))}
          </span>
        ))}
      </div>
    );
  };

  if (secciones.length === 0) {
    return (
      <div
        className={variant === 'stage' ? 'sections-sheet sections-sheet-stage' : 'sections-sheet'}
        style={{ fontSize: `${fontSizePx}px` }}
      >
        <p className="empty-hint">
          Este arreglo aún no tiene secciones registradas. Edita el arreglo para añadir letras y
          acordes.
        </p>
      </div>
    );
  }

  return (
    <div
      className={variant === 'stage' ? 'sections-sheet sections-sheet-stage' + (columns === 2 ? ' sections-sheet-two-columns' : '') : 'sections-sheet'}
      style={{ fontSize: `${fontSizePx}px` }}
    >
      {secciones.map((section) => {
        const isCoroHighlight =
          variant === 'default' &&
          (section.tipo_seccion === 'coro' || section.tipo_seccion === 'preestribillo');
        return (
          <section
            key={section.id}
            id={`song-section-${section.id}`}
            data-section-type={section.tipo_seccion}
            className={`song-section-card ${isCoroHighlight ? 'song-section-card--coro' : ''}`.trim()}
          >
            <header className="song-section-header">
              {variant !== 'stage' && (
                <span className="section-type-badge">{section.tipo_seccion}</span>
              )}
              <h4>{section.etiqueta_seccion}</h4>
            </header>
            {section.indicaciones_seccion && (
              <p className="section-indications">{section.indicaciones_seccion}</p>
            )}
            <div className="section-lines">{section.lineas.map(renderLine)}</div>
          </section>
        );
      })}
    </div>
  );
};

export const ChordTextView = ({ arrangement, initialTargetRoot, showChords = true }: ChordTextViewProps) => {
  const [targetRoot, setTargetRoot] = useState<NoteRoot>(
    initialTargetRoot ?? arrangement.tonalidad_base_raiz,
  );
  const [transposeDir, setTransposeDir] = useState<'up' | 'down'>('up');
  const [transposeTick, setTransposeTick] = useState(0);
  const [preference, setPreference] = useState<AccidentalPreference>(
    arrangement.preferencia_alteraciones,
  );
  const [fontSizePx, setFontSizePx] = useState<number>(16);
  const [readingControlsOpen, setReadingControlsOpen] = useState(false);

  const semitones = useMemo(
    () => calculateSemitones(arrangement.tonalidad_base_raiz, targetRoot),
    [arrangement.tonalidad_base_raiz, targetRoot],
  );

  const shiftBySemitone = (delta: number) => {
    const chromatic: readonly NoteRoot[] = [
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
    const baseIdx = chromatic.findIndex((n) => calculateSemitones(n, targetRoot) === 0);
    const nextIdx = (((baseIdx >= 0 ? baseIdx : 0) + delta) % 12 + 12) % 12;
    setTransposeDir(delta >= 0 ? 'up' : 'down');
    setTransposeTick((prev) => prev + 1);
    setTargetRoot(chromatic[nextIdx]);
  };

  return (
    <div className="arrangement-viewer">
      <div className="jn-chord-bar-wrap" aria-label="Controles de transposición y lectura">
        <div className="jn-chord-bar">
          {showChords ? (
            <div className="jn-chord-key-group" role="group" aria-label="Semitonos">
              <button
                type="button"
                className="jn-icon-bare jn-chord-step"
                onClick={() => shiftBySemitone(-1)}
                aria-label="Bajar un semitono"
                title="Bajar un semitono"
              >
                −
              </button>

              <label
                key={transposeTick}
                className={`jn-chord-key-pill${
                  transposeTick > 0 ? ` jn-transpose-key jn-dir-${transposeDir}` : ''
                }`}
                htmlFor="transpose-key-select"
              >
                <span className="jn-chord-key-label">Tono</span>
                <select
                  id="transpose-key-select"
                  aria-label="Tonalidad vista"
                  className="jn-chord-key-select"
                  value={targetRoot}
                  onChange={(e) =>
                    setTargetRoot((e.target.value || arrangement.tonalidad_base_raiz) as NoteRoot)
                  }
                >
                  {NOTE_ROOTS.map((note) => (
                    <option key={note} value={note}>
                      {note}
                      {arrangement.tonalidad_base_modo === 'menor' ? 'm' : ''}
                    </option>
                  ))}
                </select>
                {semitones !== 0 && (
                  <span className="jn-chord-delta st-mono">
                    {semitones > 0 ? `+${semitones}` : `${semitones}`}
                  </span>
                )}
                <AppIcon name="chevron_down" size={14} className="jn-chord-key-caret" />
              </label>

              <button
                type="button"
                className="jn-icon-bare jn-chord-step"
                onClick={() => shiftBySemitone(1)}
                aria-label="Subir un semitono"
                title="Subir un semitono"
              >
                +
              </button>

              {semitones !== 0 && (
                <button
                  type="button"
                  className="jn-icon-bare"
                  onClick={() => setTargetRoot(arrangement.tonalidad_base_raiz)}
                  aria-label="Original"
                  title={`Volver a tono original (${arrangement.tonalidad_base_raiz})`}
                >
                  <AppIcon name="history" size={17} />
                </button>
              )}
            </div>
          ) : (
            <span className="jn-chord-mode-hint">Modo lectura</span>
          )}

          <div className="jn-chord-bar-right">
            <button
              type="button"
              className="jn-icon-bare jn-chord-font-btn"
              onClick={() => setFontSizePx((s) => Math.max(12, s - 2))}
              aria-label="Reducir tamaño de letra"
              title="Reducir tamaño de texto"
            >
              A−
            </button>
            <button
              type="button"
              className="jn-icon-bare jn-chord-font-btn"
              onClick={() => setFontSizePx((s) => Math.min(26, s + 2))}
              aria-label="Aumentar tamaño de letra"
              title="Aumentar tamaño de texto"
            >
              A+
            </button>
            {showChords && (
              <button
                type="button"
                className={`jn-icon-bare${readingControlsOpen ? ' jn-icon-bare--active' : ''}`}
                onClick={() => setReadingControlsOpen((v) => !v)}
                aria-label="Opciones de lectura y alteraciones"
                aria-expanded={readingControlsOpen}
                title="Alteraciones (# / b) y tonalidad base"
              >
                <AppIcon name="settings" size={18} />
              </button>
            )}
          </div>
        </div>

        {showChords && readingControlsOpen && (
          <div className="jn-chord-drawer">
            <span className="jn-chord-base-note">
              Base:{' '}
              <strong>
                {arrangement.tonalidad_base_raiz} {arrangement.tonalidad_base_modo}
              </strong>
            </span>
            <SegmentedControl<AccidentalPreference>
              label="Alteraciones"
              value={preference}
              onChange={setPreference}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'sostenidos', label: '#' },
                { value: 'bemoles', label: 'b' },
              ]}
            />
          </div>
        )}
      </div>


      {arrangement.notas_musicales && (
        <p className="arrangement-notes">{arrangement.notas_musicales}</p>
      )}

      <div className={transposeTick > 0 ? `jn-chords-dir-${transposeDir}` : undefined}>
        <SongSheet
          secciones={arrangement.secciones}
          baseRoot={arrangement.tonalidad_base_raiz}
          baseMode={arrangement.tonalidad_base_modo}
          targetRoot={targetRoot}
          preference={preference}
          fontSizePx={fontSizePx}
          showChords={showChords}
        />
      </div>
    </div>
  );
};
