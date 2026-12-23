import { FormEvent, Fragment, useMemo, useRef, useState } from 'react';
import { SectionDraftInput } from '../../application/songService';
import { formatChordSymbol, transposeNoteRoot } from '../../domain/chords';
import { formatLineWithBrackets, parseBracketLine } from '../../domain/lineNotation';
import {
  AccidentalPreference,
  ArrangementWithStructure,
  KeyMode,
  LineType,
  NoteRoot,
  SECTION_TYPES,
  SectionType,
} from '../../domain/models';
import {
  ArrangementInput,
  validateArrangementInput,
  validateSectionInput,
} from '../../domain/songValidation';
import {
  AppIcon,
  Button,
  InlineNotice,
  OverlayDialog,
  SwitchControl,
} from '../design-system';

type EditorTab = 'detalles' | 'contenido' | 'estructura';

interface LineMeta {
  id?: string;
  tipo_linea: LineType;
  compases_texto: string;
}

interface EditableSection {
  uid: string;
  id?: string;
  tipo_seccion: SectionType;
  etiqueta_seccion: string;
  indicaciones_seccion: string;
  texto: string;
  lineMeta: LineMeta[];
}

interface ArrangementEditorProps {
  songId: string;
  teamId: string;
  defaultKeyRoot?: NoteRoot;
  defaultKeyMode?: KeyMode;
  defaultBpm?: number;
  initialArrangement?: ArrangementWithStructure;
  onSave: (
    input: ArrangementInput,
    sections: SectionDraftInput[],
    arrangementId?: string,
  ) => Promise<void>;
  onCancel: () => void;
}

interface SectionPreset {
  type: SectionType;
  badge: string;
  label: string;
  color: string;
}

const SECTION_PRESETS: SectionPreset[] = [
  { type: 'introduccion', badge: 'IN', label: 'Intro', color: '#5B7699' },
  { type: 'estrofa', badge: 'V', label: 'Estrofa', color: '#2E8B6E' },
  { type: 'preestribillo', badge: 'PC', label: 'Pre-coro', color: '#7261A3' },
  { type: 'coro', badge: 'C', label: 'Coro', color: '#004DA8' },
  { type: 'puente', badge: 'P', label: 'Puente', color: '#B8843B' },
  { type: 'instrumental', badge: 'I', label: 'Instrumental', color: '#2D7D8C' },
  { type: 'solo', badge: 'S', label: 'Solo', color: '#A85478' },
  { type: 'final', badge: 'F', label: 'Final', color: '#5A6577' },
  { type: 'otro', badge: 'O', label: 'Otro', color: '#6B7280' },
];

const PRESET_BY_TYPE: Record<SectionType, SectionPreset> = SECTION_PRESETS.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<SectionType, SectionPreset>,
);

const SHARP_NOTES: NoteRoot[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NOTES: NoteRoot[] = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const ENHARMONIC_TO_FLAT: Partial<Record<NoteRoot, NoteRoot>> = {
  'C#': 'Db',
  'D#': 'Eb',
  'F#': 'Gb',
  'G#': 'Ab',
  'A#': 'Bb',
};
const ENHARMONIC_TO_SHARP: Partial<Record<NoteRoot, NoteRoot>> = {
  Db: 'C#',
  Eb: 'D#',
  Gb: 'F#',
  Ab: 'G#',
  Bb: 'A#',
};

const COMPAS_PRESETS = ['4/4', '6/8', '3/4', '2/4'] as const;

const MAJOR_INTERVALS: Array<{ semitones: number; suffix: string }> = [
  { semitones: 0, suffix: '' },
  { semitones: 2, suffix: 'm' },
  { semitones: 4, suffix: 'm' },
  { semitones: 5, suffix: '' },
  { semitones: 7, suffix: '' },
  { semitones: 9, suffix: 'm' },
  { semitones: 11, suffix: 'dim' },
];

const MINOR_INTERVALS: Array<{ semitones: number; suffix: string }> = [
  { semitones: 0, suffix: 'm' },
  { semitones: 2, suffix: 'dim' },
  { semitones: 3, suffix: '' },
  { semitones: 5, suffix: 'm' },
  { semitones: 7, suffix: 'm' },
  { semitones: 8, suffix: '' },
  { semitones: 10, suffix: '' },
];

let uidCounter = 1;
function nextUid(): string {
  uidCounter += 1;
  return `sec-uid-${uidCounter}`;
}

function getDefaultLineType(type: SectionType): LineType {
  if (type === 'introduccion' || type === 'instrumental' || type === 'solo') {
    return 'instrumental';
  }
  return 'letra';
}

function toEditableSections(arrangement?: ArrangementWithStructure): EditableSection[] {
  if (!arrangement || arrangement.secciones.length === 0) {
    return [
      {
        uid: nextUid(),
        tipo_seccion: 'estrofa',
        etiqueta_seccion: 'Estrofa 1',
        indicaciones_seccion: '',
        texto: '',
        lineMeta: [{ tipo_linea: 'letra', compases_texto: '' }],
      },
    ];
  }

  return arrangement.secciones.map((sec) => {
    const hasLines = sec.lineas.length > 0;
    const texto = hasLines
      ? sec.lineas.map((line) => formatLineWithBrackets(line.texto_letra ?? '', line.acordes)).join('\n')
      : '';
    const lineMeta: LineMeta[] = hasLines
      ? sec.lineas.map((line) => ({
          id: line.id,
          tipo_linea: line.tipo_linea,
          compases_texto: line.compases_texto ?? '',
        }))
      : [{ tipo_linea: getDefaultLineType(sec.tipo_seccion), compases_texto: '' }];

    return {
      uid: sec.id || nextUid(),
      id: sec.id,
      tipo_seccion: sec.tipo_seccion,
      etiqueta_seccion: sec.etiqueta_seccion,
      indicaciones_seccion: sec.indicaciones_seccion ?? '',
      texto,
      lineMeta,
    };
  });
}

function getRepeatCount(indicaciones: string): number {
  const match = indicaciones.match(/(?:^|\s)[x×](\d+)(?=\s|$)/i);
  if (!match) return 1;
  const num = Number(match[1]);
  return Number.isInteger(num) && num >= 1 && num <= 16 ? num : 1;
}

function setRepeatCount(indicaciones: string, nextCount: number): string {
  const cleaned = indicaciones.replace(/(?:^|\s)[x×]\d+(?=\s|$)/gi, ' ').trim().replace(/\s{2,}/g, ' ');
  if (nextCount <= 1) return cleaned;
  return cleaned ? `${cleaned} x${nextCount}` : `x${nextCount}`;
}

function countLines(texto: string): number {
  if (!texto.trim()) return 0;
  return texto.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
}

function renderChordProPreview(texto: string) {
  const lines = texto.split(/\r?\n/);
  if (lines.every((l) => !l.trim())) {
    return <p className="jn-onstage-preview-empty">Sin letra ni acordes aún.</p>;
  }

  return (
    <div className="jn-onstage-preview">
      {lines.map((rawLine, lineIdx) => {
        if (!rawLine.trim()) {
          return <div key={lineIdx} className="jn-onstage-preview-spacer" />;
        }
        const parsed = parseBracketLine(rawLine);
        if (parsed.chords.length === 0) {
          return (
            <div key={lineIdx} className="jn-onstage-preview-line">
              <span className="jn-onstage-preview-lyric">{parsed.textoLetra}</span>
            </div>
          );
        }

        const sorted = [...parsed.chords].sort((a, b) => a.posicion_caracter - b.posicion_caracter);
        const segments: Array<{ chord?: string; lyric: string }> = [];
        let cursor = 0;

        if (sorted[0].posicion_caracter > 0) {
          segments.push({ lyric: parsed.textoLetra.slice(0, sorted[0].posicion_caracter) });
          cursor = sorted[0].posicion_caracter;
        }

        sorted.forEach((chord, cIdx) => {
          const start = Math.max(cursor, chord.posicion_caracter);
          const nextStart =
            cIdx < sorted.length - 1
              ? Math.max(start, sorted[cIdx + 1].posicion_caracter)
              : parsed.textoLetra.length;
          segments.push({
            chord: formatChordSymbol(chord),
            lyric: parsed.textoLetra.slice(start, nextStart),
          });
          cursor = nextStart;
        });

        return (
          <div key={lineIdx} className="jn-onstage-preview-line jn-onstage-preview-line--chords">
            {segments.map((seg, segIdx) => (
              <span key={segIdx} className="jn-onstage-seg">
                <span className="jn-onstage-seg-chord st-mono">{seg.chord ?? '\u00A0'}</span>
                <span className="jn-onstage-seg-lyric">{seg.lyric || '\u00A0'}</span>
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export const ArrangementEditor = ({
  songId,
  teamId,
  defaultKeyRoot = 'C',
  defaultKeyMode = 'mayor',
  defaultBpm,
  initialArrangement,
  onSave,
  onCancel,
}: ArrangementEditorProps) => {
  const [nombreArreglo, setNombreArreglo] = useState(
    initialArrangement?.nombre_arreglo ?? 'Arreglo principal',
  );
  const [tonalidadBase, setTonalidadBase] = useState<NoteRoot>(
    initialArrangement?.tonalidad_base_raiz ?? defaultKeyRoot,
  );
  const [modoBase, setModoBase] = useState<KeyMode>(
    initialArrangement?.tonalidad_base_modo ?? defaultKeyMode,
  );
  const [preferencia, setPreferencia] = useState<AccidentalPreference>(
    initialArrangement?.preferencia_alteraciones ?? 'auto',
  );
  const [bpmText, setBpmText] = useState(
    initialArrangement?.bpm_referencia !== undefined
      ? String(initialArrangement.bpm_referencia)
      : defaultBpm !== undefined
        ? String(defaultBpm)
        : '',
  );
  const [compas, setCompas] = useState(initialArrangement?.compas ?? '');
  const [notasMusicales, setNotasMusicales] = useState(initialArrangement?.notas_musicales ?? '');
  const [esPredeterminado, setEsPredeterminado] = useState(
    initialArrangement?.es_predeterminado ?? true,
  );
  const [sections, setSections] = useState<EditableSection[]>(() =>
    toEditableSections(initialArrangement),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [editorTab, setEditorTab] = useState<EditorTab>('contenido');
  const [previewMode, setPreviewMode] = useState(false);
  const [activeSectionIdx, setActiveSectionIdx] = useState<number>(0);

  // Bottom sheet para añadir secciones
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetSearch, setSheetSearch] = useState('');
  const [selectedPresets, setSelectedPresets] = useState<SectionType[]>([]);

  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const noteButtons = useMemo(() => {
    const useFlats =
      preferencia === 'bemoles' ||
      (preferencia === 'auto' && tonalidadBase.includes('b'));
    return useFlats ? FLAT_NOTES : SHARP_NOTES;
  }, [preferencia, tonalidadBase]);

  const handlePreferenciaChange = (nextPref: AccidentalPreference) => {
    setPreferencia(nextPref);
    if (nextPref === 'bemoles' && ENHARMONIC_TO_FLAT[tonalidadBase]) {
      setTonalidadBase(ENHARMONIC_TO_FLAT[tonalidadBase]!);
    } else if (nextPref === 'sostenidos' && ENHARMONIC_TO_SHARP[tonalidadBase]) {
      setTonalidadBase(ENHARMONIC_TO_SHARP[tonalidadBase]!);
    }
  };

  const adjustBpm = (delta: number) => {
    const current = Number(bpmText.trim());
    const base = Number.isFinite(current) && current > 0 ? Math.round(current) : 120;
    const next = Math.max(20, Math.min(350, base + delta));
    setBpmText(String(next));
  };

  const diatonicChords = useMemo(() => {
    const intervals = modoBase === 'menor' ? MINOR_INTERVALS : MAJOR_INTERVALS;
    return intervals.map(({ semitones, suffix }) => {
      const root = transposeNoteRoot(tonalidadBase, semitones, preferencia, tonalidadBase, modoBase);
      return `${root}${suffix}`;
    });
  }, [tonalidadBase, modoBase, preferencia]);

  const filteredPresets = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return SECTION_PRESETS;
    return SECTION_PRESETS.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        p.badge.toLowerCase().includes(q),
    );
  }, [sheetSearch]);

  const openSectionSheet = () => {
    setSheetSearch('');
    setSelectedPresets([]);
    setSheetOpen(true);
  };

  const togglePreset = (type: SectionType) => {
    setSelectedPresets((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const confirmAddSelectedSections = () => {
    if (selectedPresets.length === 0) {
      setSheetOpen(false);
      return;
    }

    setSections((prev) => {
      const counts = new Map<SectionType, number>();
      prev.forEach((sec) => {
        counts.set(sec.tipo_seccion, (counts.get(sec.tipo_seccion) ?? 0) + 1);
      });

      const additions: EditableSection[] = selectedPresets.map((type) => {
        const nextNum = (counts.get(type) ?? 0) + 1;
        counts.set(type, nextNum);
        const preset = PRESET_BY_TYPE[type];
        const autoLabel =
          type === 'introduccion' || type === 'final'
            ? nextNum === 1
              ? preset.label
              : `${preset.label} ${nextNum}`
            : `${preset.label} ${nextNum}`;
        return {
          uid: nextUid(),
          tipo_seccion: type,
          etiqueta_seccion: autoLabel,
          indicaciones_seccion: '',
          texto: '',
          lineMeta: [{ tipo_linea: getDefaultLineType(type), compases_texto: '' }],
        };
      });

      const nextList = [...prev, ...additions];
      setActiveSectionIdx(prev.length);
      return nextList;
    });

    setSheetOpen(false);
    setSelectedPresets([]);
    if (editorTab === 'detalles') {
      setEditorTab('contenido');
    }
  };

  const removeSection = (idx: number) => {
    setSections((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, i) => i !== idx);
    });
    setActiveSectionIdx((prev) => Math.max(0, Math.min(prev, sections.length - 2)));
  };

  const moveSection = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const updateSection = (idx: number, patch: Partial<EditableSection>) => {
    setSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, ...patch } : sec)));
  };

  const insertChordAtCursor = (chord: string) => {
    const targetIdx = sections[activeSectionIdx] ? activeSectionIdx : 0;
    const sec = sections[targetIdx];
    if (!sec) return;
    const token = `[${chord}]`;
    const textarea = textareaRefs.current[sec.uid];

    if (!textarea) {
      updateSection(targetIdx, {
        texto: sec.texto ? `${sec.texto} ${token}` : token,
      });
      return;
    }

    const start = textarea.selectionStart ?? sec.texto.length;
    const end = textarea.selectionEnd ?? sec.texto.length;
    const nextText = `${sec.texto.slice(0, start)}${token}${sec.texto.slice(end)}`;
    updateSection(targetIdx, { texto: nextText });

    const nextCaret = start + token.length;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const jumpToEditSection = (idx: number) => {
    setActiveSectionIdx(idx);
    setPreviewMode(false);
    setEditorTab('contenido');
    const sec = sections[idx];
    if (sec) {
      requestAnimationFrame(() => {
        textareaRefs.current[sec.uid]?.focus();
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setWarnings([]);

    let bpmRef: number | undefined;
    if (bpmText.trim() !== '') {
      const parsedBpm = Number(bpmText.trim());
      if (!Number.isInteger(parsedBpm)) {
        setErrors(['El BPM de referencia debe ser un número entero.']);
        setEditorTab('detalles');
        return;
      }
      bpmRef = parsedBpm;
    }

    const input: ArrangementInput = {
      song_id: songId,
      team_id: teamId,
      nombre_arreglo: nombreArreglo,
      tonalidad_base_raiz: tonalidadBase,
      tonalidad_base_modo: modoBase,
      preferencia_alteraciones: preferencia,
      bpm_referencia: bpmRef,
      compas: compas || undefined,
      notas_musicales: notasMusicales || undefined,
      es_predeterminado: esPredeterminado,
    };

    const validation = validateArrangementInput(input);
    const collectedErrors = [...validation.errors];
    const unsupportedFound: string[] = [];

    const structuredSections: SectionDraftInput[] = sections.map((sec) => {
      const secVal = validateSectionInput(sec.tipo_seccion, sec.etiqueta_seccion);
      collectedErrors.push(...secVal.errors);

      const rawLines = sec.texto.length > 0 ? sec.texto.split(/\r?\n/) : [''];
      const fallbackType = getDefaultLineType(sec.tipo_seccion);

      return {
        id: sec.id,
        tipo_seccion: sec.tipo_seccion,
        etiqueta_seccion: sec.etiqueta_seccion,
        indicaciones_seccion: sec.indicaciones_seccion.trim() || undefined,
        lineas: rawLines.map((lineText, lIdx) => {
          const meta = sec.lineMeta[lIdx];
          const lineType = meta?.tipo_linea ?? fallbackType;
          if (lineType === 'indicacion') {
            return {
              id: meta?.id,
              tipo_linea: lineType,
              texto_letra: lineText,
              acordes: [],
            };
          }
          const parsed = parseBracketLine(lineText);
          unsupportedFound.push(...parsed.unsupportedTokens);
          return {
            id: meta?.id,
            tipo_linea: lineType,
            texto_letra: parsed.textoLetra,
            compases_texto: meta?.compases_texto || undefined,
            acordes: parsed.chords,
          };
        }),
      };
    });

    if (collectedErrors.length > 0) {
      setErrors(collectedErrors);
      if (validation.errors.length > 0) {
        setEditorTab('detalles');
      }
      return;
    }

    if (unsupportedFound.length > 0) {
      setWarnings([
        `Se conservaron sin modificar marcadores no compatibles para transposición: ${unsupportedFound.join(', ')}`,
      ]);
    }

    try {
      setSaving(true);
      await onSave(input, structuredSections, initialArrangement?.id);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Error al guardar el arreglo.']);
    } finally {
      setSaving(false);
    }
  };

  const keyLabel = `${tonalidadBase}${modoBase === 'menor' ? 'm' : ''}`;
  const displayName = nombreArreglo.trim() || 'Arreglo';
  const primaryChord = diatonicChords[0] ?? keyLabel;
  const secondaryChord = diatonicChords[3] ?? keyLabel;

  return (
    <form className="jn-onstage-editor" onSubmit={handleSubmit} noValidate>
      {/* Top Bar integrado al lienzo */}
      <header className="jn-onstage-topbar">
        <button
          type="button"
          className="jn-onstage-back-btn"
          aria-label="Volver"
          onClick={onCancel}
          disabled={saving}
        >
          <AppIcon name="arrow_back" size={20} />
        </button>

        <div className="jn-onstage-topbar-title">
          <h2>{initialArrangement ? 'Editar arreglo' : 'Nuevo arreglo'}</h2>
          <p>
            <span className="jn-onstage-status-dot" aria-hidden="true" />
            <span>{displayName}</span>
            <span>·</span>
            <span className="st-mono">{keyLabel}</span>
          </p>
        </div>

        <div className="jn-onstage-topbar-actions">
          {editorTab === 'contenido' && (
            <button
              type="button"
              className={`jn-onstage-eye-btn ${previewMode ? 'is-active' : ''}`}
              aria-label={previewMode ? 'Volver a editar' : 'Vista previa de acordes'}
              title={previewMode ? 'Volver a editar' : 'Vista previa de acordes'}
              onClick={() => setPreviewMode((prev) => !prev)}
            >
              <AppIcon name={previewMode ? 'visibility_off' : 'visibility'} size={18} />
            </button>
          )}

          <button
            type="submit"
            className="jn-onstage-save-pill"
            aria-label="Guardar arreglo"
            disabled={saving}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </header>

      {/* Segmented Control 3 tabs */}
      <div className="jn-seg-tabs" role="tablist" aria-label="Secciones del editor de arreglo">
        <button
          type="button"
          role="tab"
          aria-selected={editorTab === 'detalles'}
          className={`jn-seg-tab ${editorTab === 'detalles' ? 'jn-seg-tab--active' : ''}`}
          onClick={() => setEditorTab('detalles')}
        >
          Detalles
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={editorTab === 'contenido'}
          className={`jn-seg-tab ${editorTab === 'contenido' ? 'jn-seg-tab--active' : ''}`}
          onClick={() => setEditorTab('contenido')}
        >
          Contenido
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={editorTab === 'estructura'}
          className={`jn-seg-tab ${editorTab === 'estructura' ? 'jn-seg-tab--active' : ''}`}
          onClick={() => setEditorTab('estructura')}
        >
          Estructura
          <span className="jn-seg-tab-count">{sections.length}</span>
        </button>
      </div>

      {errors.length > 0 && (
        <InlineNotice tone="danger" role="alert">
          <ul className="mmw-error-list">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </InlineNotice>
      )}

      {warnings.length > 0 && (
        <InlineNotice tone="info" role="status">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </InlineNotice>
      )}

      {/* TAB: DETALLES */}
      {editorTab === 'detalles' && (
        <div className="jn-onstage-panel">
          {/* Consola Hero Nocturna JN PLAY */}
          <section className="jn-onstage-hero" aria-label="Resumen del arreglo">
            <div className="jn-onstage-hero-top">
              <span className="jn-onstage-hero-kicker">JN PLAY · ARREGLO</span>
              {esPredeterminado && (
                <span className="jn-onstage-hero-tag">Predeterminado</span>
              )}
            </div>
            <div className="jn-onstage-hero-name">{displayName}</div>
            <div className="jn-onstage-hero-metrics">
              <div className="jn-onstage-hero-metric">
                <strong className="st-mono">{keyLabel}</strong>
                <span>TONALIDAD</span>
              </div>
              <div className="jn-onstage-hero-metric">
                <strong className="st-mono">{bpmText.trim() || '—'}</strong>
                <span>BPM</span>
              </div>
              <div className="jn-onstage-hero-metric">
                <strong className="st-mono">{compas.trim() || '4/4'}</strong>
                <span>COMPÁS</span>
              </div>
            </div>
          </section>

          {/* Tarjeta 1: Tonalidad (12 notas limpias sin dropdown redundante) */}
          <section className="jn-onstage-group-card">
            <div className="jn-onstage-group-kicker">TONALIDAD</div>
            <div className="jn-onstage-key-grid" role="group" aria-label="Tonalidad base">
              {noteButtons.map((note) => {
                const isSelected = tonalidadBase === note;
                return (
                  <button
                    key={note}
                    type="button"
                    className={`jn-onstage-key-pill st-mono ${isSelected ? 'is-active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => setTonalidadBase(note)}
                  >
                    {note}
                  </button>
                );
              })}
            </div>

            <div className="jn-onstage-divider" />

            <div className="jn-onstage-pills-row">
              <div className="jn-onstage-mini-seg" role="group" aria-label="Modo base">
                <button
                  type="button"
                  className={modoBase === 'mayor' ? 'is-active' : ''}
                  aria-pressed={modoBase === 'mayor'}
                  onClick={() => setModoBase('mayor')}
                >
                  Mayor
                </button>
                <button
                  type="button"
                  className={modoBase === 'menor' ? 'is-active' : ''}
                  aria-pressed={modoBase === 'menor'}
                  onClick={() => setModoBase('menor')}
                >
                  Menor
                </button>
              </div>

              <div className="jn-onstage-mini-seg" role="group" aria-label="Alteraciones">
                <button
                  type="button"
                  className={preferencia === 'auto' ? 'is-active' : ''}
                  aria-pressed={preferencia === 'auto'}
                  onClick={() => handlePreferenciaChange('auto')}
                >
                  Auto
                </button>
                <button
                  type="button"
                  className={preferencia === 'sostenidos' ? 'is-active' : ''}
                  aria-pressed={preferencia === 'sostenidos'}
                  onClick={() => handlePreferenciaChange('sostenidos')}
                >
                  #
                </button>
                <button
                  type="button"
                  className={preferencia === 'bemoles' ? 'is-active' : ''}
                  aria-pressed={preferencia === 'bemoles'}
                  onClick={() => handlePreferenciaChange('bemoles')}
                >
                  ♭
                </button>
              </div>
            </div>
          </section>

          {/* Tarjeta 2: Tempo y Métrica */}
          <section className="jn-onstage-group-card">
            <div className="jn-onstage-group-kicker">TEMPO Y MÉTRICA</div>

            <div className="jn-onstage-setting-row">
              <label htmlFor="arr-bpm" className="jn-onstage-setting-label">
                Tempo
              </label>
              <div className="jn-onstage-bpm-stepper">
                <button
                  type="button"
                  aria-label="Reducir BPM"
                  onClick={() => adjustBpm(-1)}
                >
                  −
                </button>
                <input
                  id="arr-bpm"
                  type="number"
                  inputMode="numeric"
                  min={20}
                  max={350}
                  className="st-mono"
                  value={bpmText}
                  onChange={(e) => setBpmText(e.target.value)}
                  placeholder="120"
                  aria-label="BPM de referencia"
                />
                <button
                  type="button"
                  aria-label="Aumentar BPM"
                  onClick={() => adjustBpm(1)}
                >
                  +
                </button>
              </div>
            </div>

            <div className="jn-onstage-divider" />

            <div className="jn-onstage-setting-row jn-onstage-setting-row--wrap">
              <label htmlFor="arr-compas" className="jn-onstage-setting-label">
                Compás
              </label>
              <div className="jn-onstage-compas-pills">
                {COMPAS_PRESETS.map((preset) => {
                  const active = compas.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      className={`jn-onstage-compas-pill st-mono ${active ? 'is-active' : ''}`}
                      onClick={() => setCompas(active ? '' : preset)}
                    >
                      {preset}
                    </button>
                  );
                })}
                <input
                  id="arr-compas"
                  type="text"
                  className="jn-onstage-compas-input st-mono"
                  value={compas}
                  onChange={(e) => setCompas(e.target.value)}
                  placeholder="Otro"
                  aria-label="Compás"
                />
              </div>
            </div>
          </section>

          {/* Tarjeta 3: Configuración */}
          <section className="jn-onstage-group-card">
            <div className="jn-onstage-group-kicker">CONFIGURACIÓN</div>

            <div className="jn-onstage-field-row">
              <label htmlFor="arr-name" className="jn-onstage-setting-label">
                Nombre del arreglo
              </label>
              <input
                id="arr-name"
                type="text"
                required
                className="jn-onstage-inline-input"
                value={nombreArreglo}
                onChange={(e) => setNombreArreglo(e.target.value)}
                placeholder="Ej. Live / Acústico"
              />
            </div>

            <div className="jn-onstage-divider" />

            <div className="jn-onstage-field-row">
              <label htmlFor="arr-notes" className="jn-onstage-setting-label">
                Notas musicales
              </label>
              <textarea
                id="arr-notes"
                rows={2}
                className="jn-onstage-inline-textarea"
                value={notasMusicales}
                onChange={(e) => setNotasMusicales(e.target.value)}
                placeholder="Ej. Inicio suave con piano y pad..."
              />
            </div>

            <div className="jn-onstage-divider" />

            <SwitchControl
              id="arr-default-switch"
              label="Arreglo predeterminado"
              description="Se selecciona por defecto al añadir esta canción a un setlist."
              checked={esPredeterminado}
              onChange={setEsPredeterminado}
            />
          </section>
        </div>
      )}

      {/* TAB: CONTENIDO */}
      {editorTab === 'contenido' && (
        <div className="jn-onstage-content-wrap">
          <div className="jn-onstage-sheet-paper">
            {sections.map((sec, sIdx) => {
              const preset = PRESET_BY_TYPE[sec.tipo_seccion] ?? PRESET_BY_TYPE.otro;
              const isFocused = activeSectionIdx === sIdx;
              const parsedUnsupported = previewMode
                ? []
                : sec.texto
                    .split(/\r?\n/)
                    .flatMap((line) => parseBracketLine(line).unsupportedTokens);

              return (
                <article
                  key={sec.uid}
                  className={`jn-onstage-sheet-section ${isFocused && !previewMode ? 'is-focused' : ''}`}
                  onClick={() => setActiveSectionIdx(sIdx)}
                >
                  <div className="jn-onstage-section-head">
                    <span
                      className="jn-onstage-badge"
                      style={{ backgroundColor: preset.color }}
                      aria-hidden="true"
                    >
                      {preset.badge}
                    </span>

                    <div className="jn-onstage-section-title-group">
                      <input
                        type="text"
                        className="jn-onstage-section-label-input"
                        aria-label={`Etiqueta sección ${sIdx + 1}`}
                        value={sec.etiqueta_seccion}
                        onChange={(e) =>
                          updateSection(sIdx, { etiqueta_seccion: e.target.value })
                        }
                        placeholder={preset.label}
                      />
                      <select
                        className="jn-onstage-section-type-select"
                        aria-label={`Tipo sección ${sIdx + 1}`}
                        value={sec.tipo_seccion}
                        onChange={(e) =>
                          updateSection(sIdx, { tipo_seccion: e.target.value as SectionType })
                        }
                      >
                        {SECTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {PRESET_BY_TYPE[t]?.label ?? t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      className="jn-icon-bare jn-icon-bare--danger"
                      aria-label={`Quitar ${sec.etiqueta_seccion || `sección ${sIdx + 1}`}`}
                      title="Quitar sección"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeSection(sIdx);
                      }}
                      disabled={sections.length <= 1}
                    >
                      <AppIcon name="trash" size={18} />
                    </button>
                  </div>

                  {previewMode ? (
                    <>
                      {renderChordProPreview(sec.texto)}
                      {sec.indicaciones_seccion.trim() && (
                        <p className="jn-onstage-ind-preview">
                          ♪ {sec.indicaciones_seccion.trim()}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <textarea
                        ref={(el) => {
                          textareaRefs.current[sec.uid] = el;
                        }}
                        className="jn-onstage-textarea"
                        aria-label={
                          sIdx === 0
                            ? 'Contenido línea 1'
                            : `Contenido ${sec.etiqueta_seccion.trim() || `sección ${sIdx + 1}`}`
                        }
                        rows={Math.max(3, sec.texto.split(/\r?\n/).length)}
                        value={sec.texto}
                        onFocus={() => setActiveSectionIdx(sIdx)}
                        onChange={(e) => updateSection(sIdx, { texto: e.target.value })}
                        placeholder={
                          sec.tipo_seccion === 'instrumental' || sec.tipo_seccion === 'introduccion'
                            ? `[${primaryChord}]  [${secondaryChord}]  [${diatonicChords[4] ?? primaryChord}]`
                            : `[${primaryChord}]Escribe la letra y toca un acorde abajo...`
                        }
                      />
                      <div className="jn-onstage-ind-wrap">
                        <span className="jn-onstage-ind-icon" aria-hidden="true">♪</span>
                        <input
                          type="text"
                          className="jn-onstage-ind-input"
                          aria-label={`Indicaciones ${sec.etiqueta_seccion.trim() || `sección ${sIdx + 1}`}`}
                          value={sec.indicaciones_seccion}
                          onChange={(e) =>
                            updateSection(sIdx, { indicaciones_seccion: e.target.value })
                          }
                          placeholder="Indicación opcional (ej. Solo piano y pad)"
                        />
                      </div>
                    </>
                  )}

                  {parsedUnsupported.length > 0 && (
                    <p className="field-warning">
                      Marcador no reconocido: {Array.from(new Set(parsedUnsupported)).join(', ')}
                    </p>
                  )}
                </article>
              );
            })}

            <button
              type="button"
              className="jn-onstage-add-inline"
              onClick={openSectionSheet}
            >
              <AppIcon name="add" size={18} />
              Añadir sección
            </button>
          </div>

          {/* Dock flotante oscuro de acordes diatónicos (sticky seguro sin bug de transform) */}
          {!previewMode && (
            <div className="jn-onstage-chordbar" role="toolbar" aria-label={`Acordes de ${keyLabel}`}>
              <span className="jn-onstage-chordbar-key st-mono">{keyLabel}</span>
              <div className="jn-onstage-chordbar-scroll">
                {diatonicChords.map((chord) => (
                  <button
                    key={chord}
                    type="button"
                    className="jn-onstage-chord-chip st-mono"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertChordAtCursor(chord)}
                  >
                    {chord}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: ESTRUCTURA */}
      {editorTab === 'estructura' && (
        <div className="jn-onstage-panel">
          {/* Roadmap visual nocturno */}
          <section className="jn-onstage-roadmap" aria-label="Mapa de estructura">
            <div className="jn-onstage-roadmap-kicker">ROADMAP · FLUJO</div>
            <div className="jn-onstage-roadmap-track">
              {sections.map((sec, sIdx) => {
                const preset = PRESET_BY_TYPE[sec.tipo_seccion] ?? PRESET_BY_TYPE.otro;
                const rep = getRepeatCount(sec.indicaciones_seccion);
                return (
                  <Fragment key={sec.uid}>
                    {sIdx > 0 && (
                      <span className="jn-onstage-roadmap-arrow" aria-hidden="true">→</span>
                    )}
                    <button
                      type="button"
                      className="jn-onstage-roadmap-pill st-mono"
                      style={{ backgroundColor: preset.color }}
                      onClick={() => jumpToEditSection(sIdx)}
                      title={`Ir a ${sec.etiqueta_seccion || preset.label}`}
                    >
                      {preset.badge}
                      {rep > 1 ? ` x${rep}` : ''}
                    </button>
                  </Fragment>
                );
              })}
            </div>
          </section>

          {/* Lista unificada con divisores hairline */}
          <ol className="jn-onstage-struct-card" aria-label="Orden de secciones">
            {sections.map((sec, sIdx) => {
              const preset = PRESET_BY_TYPE[sec.tipo_seccion] ?? PRESET_BY_TYPE.otro;
              const repeatCount = getRepeatCount(sec.indicaciones_seccion);
              const linesCount = countLines(sec.texto);
              const cleanNote = sec.indicaciones_seccion
                .replace(/(?:^|\s)[x×]\d+(?=\s|$)/gi, ' ')
                .trim();

              return (
                <li key={sec.uid} className="jn-onstage-struct-row">
                  <div className="jn-onstage-struct-main">
                    <span
                      className="jn-onstage-badge jn-onstage-badge--sm"
                      style={{ backgroundColor: preset.color }}
                      aria-hidden="true"
                    >
                      {preset.badge}
                    </span>
                    <div className="jn-onstage-struct-info">
                      <div className="jn-onstage-struct-title">
                        {sec.etiqueta_seccion.trim() || preset.label}
                      </div>
                      <div className="jn-onstage-struct-meta">
                        {linesCount} {linesCount === 1 ? 'línea' : 'líneas'}
                        {cleanNote ? ` · ${cleanNote}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="jn-onstage-struct-actions">
                    <div
                      className={`jn-onstage-repeat-stepper ${repeatCount > 1 ? 'is-repeated' : ''}`}
                      aria-label="Repeticiones"
                    >
                      <button
                        type="button"
                        aria-label="Reducir repeticiones"
                        onClick={() =>
                          updateSection(sIdx, {
                            indicaciones_seccion: setRepeatCount(
                              sec.indicaciones_seccion,
                              Math.max(1, repeatCount - 1),
                            ),
                          })
                        }
                        disabled={repeatCount <= 1}
                      >
                        −
                      </button>
                      <span className="st-mono">x{repeatCount}</span>
                      <button
                        type="button"
                        aria-label="Aumentar repeticiones"
                        onClick={() =>
                          updateSection(sIdx, {
                            indicaciones_seccion: setRepeatCount(
                              sec.indicaciones_seccion,
                              Math.min(16, repeatCount + 1),
                            ),
                          })
                        }
                      >
                        +
                      </button>
                    </div>

                    {sections.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="jn-icon-bare"
                          aria-label="Subir"
                          onClick={() => moveSection(sIdx, -1)}
                          disabled={sIdx === 0}
                        >
                          <AppIcon name="arrow_upward" size={16} />
                        </button>
                        <button
                          type="button"
                          className="jn-icon-bare"
                          aria-label="Bajar"
                          onClick={() => moveSection(sIdx, 1)}
                          disabled={sIdx === sections.length - 1}
                        >
                          <AppIcon name="arrow_downward" size={16} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label="Editar"
                      onClick={() => jumpToEditSection(sIdx)}
                    >
                      <AppIcon name="edit" size={16} />
                    </button>

                    {sections.length > 1 && (
                      <button
                        type="button"
                        className="jn-icon-bare jn-icon-bare--danger"
                        aria-label="Quitar"
                        onClick={() => removeSection(sIdx)}
                      >
                        <AppIcon name="trash" size={16} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          <button
            type="button"
            className="jn-onstage-add-full"
            onClick={openSectionSheet}
          >
            <AppIcon name="add" size={18} />
            Añadir secciones
          </button>
        </div>
      )}

      {/* Bottom Sheet: Añadir nuevas secciones */}
      <OverlayDialog
        open={sheetOpen}
        title="Añadir secciones"
        variant="sheet"
        onClose={() => setSheetOpen(false)}
      >
        <div className="jn-onstage-sheet">
          <div className="jn-onstage-sheet-search">
            <AppIcon name="search" size={18} />
            <input
              type="search"
              aria-label="Buscar sección"
              value={sheetSearch}
              onChange={(e) => setSheetSearch(e.target.value)}
              placeholder="Buscar sección..."
            />
          </div>

          <ul className="jn-onstage-sheet-list" aria-label="Tipos de sección disponibles">
            {filteredPresets.map((preset) => {
              const checked = selectedPresets.includes(preset.type);
              return (
                <li key={preset.type}>
                  <button
                    type="button"
                    className={`jn-onstage-sheet-item ${checked ? 'is-selected' : ''}`}
                    aria-pressed={checked}
                    onClick={() => togglePreset(preset.type)}
                  >
                    <span
                      className="jn-onstage-badge jn-onstage-badge--sm"
                      style={{ backgroundColor: preset.color }}
                      aria-hidden="true"
                    >
                      {preset.badge}
                    </span>
                    <span className="jn-onstage-sheet-item-label">{preset.label}</span>
                    <span className="jn-onstage-sheet-check" aria-hidden="true">
                      {checked && <AppIcon name="check" size={15} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="jn-onstage-sheet-footer">
            <Button
              type="button"
              variant="primary"
              onClick={confirmAddSelectedSections}
              disabled={selectedPresets.length === 0}
            >
              {selectedPresets.length > 0
                ? `Agregar (${selectedPresets.length})`
                : 'Agregar'}
            </Button>
          </div>
        </div>
      </OverlayDialog>
    </form>
  );
};
