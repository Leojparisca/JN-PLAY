import { FormEvent, useState } from 'react';
import { SectionDraftInput } from '../../application/songService';
import { formatChordSymbol } from '../../domain/chords';
import { formatLineWithBrackets, parseBracketLine } from '../../domain/lineNotation';
import {
  ACCIDENTAL_PREFERENCES,
  AccidentalPreference,
  ArrangementWithStructure,
  KEY_MODES,
  KeyMode,
  LINE_TYPES,
  LineType,
  NOTE_ROOTS,
  NoteRoot,
  SECTION_TYPES,
  SectionType,
} from '../../domain/models';
import {
  ArrangementInput,
  validateArrangementInput,
  validateSectionInput,
} from '../../domain/songValidation';

interface EditableLine {
  id?: string;
  tipo_linea: LineType;
  contenido: string;
  compases_texto: string;
}

interface EditableSection {
  id?: string;
  tipo_seccion: SectionType;
  etiqueta_seccion: string;
  indicaciones_seccion: string;
  lineas: EditableLine[];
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

function toEditableSections(arrangement?: ArrangementWithStructure): EditableSection[] {
  if (!arrangement || arrangement.secciones.length === 0) {
    return [
      {
        tipo_seccion: 'estrofa',
        etiqueta_seccion: 'Estrofa 1',
        indicaciones_seccion: '',
        lineas: [{ tipo_linea: 'letra', contenido: '', compases_texto: '' }],
      },
    ];
  }

  return arrangement.secciones.map((sec) => ({
    id: sec.id,
    tipo_seccion: sec.tipo_seccion,
    etiqueta_seccion: sec.etiqueta_seccion,
    indicaciones_seccion: sec.indicaciones_seccion ?? '',
    lineas:
      sec.lineas.length > 0
        ? sec.lineas.map((line) => ({
            id: line.id,
            tipo_linea: line.tipo_linea,
            contenido: formatLineWithBrackets(line.texto_letra ?? '', line.acordes),
            compases_texto: line.compases_texto ?? '',
          }))
        : [{ tipo_linea: 'letra', contenido: '', compases_texto: '' }],
  }));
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

  const addSection = () => {
    setSections((prev) => [
      ...prev,
      {
        tipo_seccion: 'coro',
        etiqueta_seccion: `Sección ${prev.length + 1}`,
        indicaciones_seccion: '',
        lineas: [{ tipo_linea: 'letra', contenido: '', compases_texto: '' }],
      },
    ]);
  };

  const removeSection = (idx: number) => {
    setSections((prev) => prev.filter((_, i) => i !== idx));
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

  const addLine = (sectionIdx: number) => {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === sectionIdx
          ? {
              ...sec,
              lineas: [
                ...sec.lineas,
                { tipo_linea: 'letra', contenido: '', compases_texto: '' },
              ],
            }
          : sec,
      ),
    );
  };

  const removeLine = (sectionIdx: number, lineIdx: number) => {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === sectionIdx
          ? { ...sec, lineas: sec.lineas.filter((_, l) => l !== lineIdx) }
          : sec,
      ),
    );
  };

  const updateLine = (sectionIdx: number, lineIdx: number, patch: Partial<EditableLine>) => {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === sectionIdx
          ? {
              ...sec,
              lineas: sec.lineas.map((line, l) => (l === lineIdx ? { ...line, ...patch } : line)),
            }
          : sec,
      ),
    );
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

      return {
        id: sec.id,
        tipo_seccion: sec.tipo_seccion,
        etiqueta_seccion: sec.etiqueta_seccion,
        indicaciones_seccion: sec.indicaciones_seccion || undefined,
        lineas: sec.lineas.map((line) => {
          if (line.tipo_linea === 'indicacion') {
            return {
              id: line.id,
              tipo_linea: line.tipo_linea,
              texto_letra: line.contenido,
              acordes: [],
            };
          }
          const parsed = parseBracketLine(line.contenido);
          unsupportedFound.push(...parsed.unsupportedTokens);
          return {
            id: line.id,
            tipo_linea: line.tipo_linea,
            texto_letra: parsed.textoLetra,
            compases_texto: line.compases_texto || undefined,
            acordes: parsed.chords,
          };
        }),
      };
    });

    if (collectedErrors.length > 0) {
      setErrors(collectedErrors);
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

  return (
    <form className="panel-card form-stack" onSubmit={handleSubmit} noValidate>
      <div className="panel-header">
        <h2>{initialArrangement ? 'Editar arreglo' : 'Nuevo arreglo'}</h2>
      </div>

      {errors.length > 0 && (
        <div className="alert-rojo form-alert" role="alert">
          <ul>
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="alert-azul form-alert" role="status">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="arr-name">Nombre del arreglo *</label>
          <input
            id="arr-name"
            type="text"
            className="input-control"
            value={nombreArreglo}
            onChange={(e) => setNombreArreglo(e.target.value)}
            placeholder="Ej. Banda completa / Acústico"
            required
          />
        </div>

        <div className="form-field">
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={esPredeterminado}
              onChange={(e) => setEsPredeterminado(e.target.checked)}
            />
            Arreglo predeterminado de la canción
          </label>
        </div>
      </div>

      <div className="form-grid-3">
        <div className="form-field">
          <label htmlFor="arr-key-root">Tonalidad base *</label>
          <select
            id="arr-key-root"
            className="input-control"
            value={tonalidadBase}
            onChange={(e) => setTonalidadBase(e.target.value as NoteRoot)}
          >
            {NOTE_ROOTS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="arr-key-mode">Modo base</label>
          <select
            id="arr-key-mode"
            className="input-control"
            value={modoBase}
            onChange={(e) => setModoBase(e.target.value as KeyMode)}
          >
            {KEY_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="arr-pref">Alteraciones</label>
          <select
            id="arr-pref"
            className="input-control"
            value={preferencia}
            onChange={(e) => setPreferencia(e.target.value as AccidentalPreference)}
          >
            {ACCIDENTAL_PREFERENCES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="arr-bpm">BPM de referencia</label>
          <input
            id="arr-bpm"
            type="number"
            min={20}
            max={350}
            className="input-control"
            value={bpmText}
            onChange={(e) => setBpmText(e.target.value)}
          />
        </div>

        <div className="form-field">
          <label htmlFor="arr-compas">Compás</label>
          <input
            id="arr-compas"
            type="text"
            className="input-control"
            value={compas}
            onChange={(e) => setCompas(e.target.value)}
            placeholder="Ej. 4/4"
          />
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="arr-notes">Notas musicales del arreglo</label>
        <textarea
          id="arr-notes"
          className="input-control"
          rows={2}
          value={notasMusicales}
          onChange={(e) => setNotasMusicales(e.target.value)}
        />
      </div>

      <div className="sections-editor">
        <div className="panel-header">
          <h3>Secciones, letras y acordes</h3>
          <button type="button" className="btn-secundario btn-compact" onClick={addSection}>
            + Añadir sección
          </button>
        </div>
        <p className="field-help">
          Escribe acordes entre corchetes junto a la letra, por ejemplo:{' '}
          <code>[G]Sublime [D/F#]gracia del Se[Em7]ñor</code>. Se guardan estructurados como
          secciones, líneas y ubicaciones de acordes transponibles.
        </p>

        {sections.map((sec, sIdx) => (
          <div key={sec.id ?? `sec-${sIdx}`} className="section-editor-card">
            <div className="section-editor-top">
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor={`sec-type-${sIdx}`}>Tipo</label>
                  <select
                    id={`sec-type-${sIdx}`}
                    className="input-control"
                    value={sec.tipo_seccion}
                    onChange={(e) =>
                      updateSection(sIdx, { tipo_seccion: e.target.value as SectionType })
                    }
                  >
                    {SECTION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor={`sec-label-${sIdx}`}>Etiqueta *</label>
                  <input
                    id={`sec-label-${sIdx}`}
                    type="text"
                    className="input-control"
                    value={sec.etiqueta_seccion}
                    onChange={(e) => updateSection(sIdx, { etiqueta_seccion: e.target.value })}
                    placeholder="Ej. Coro, Estrofa 1"
                  />
                </div>
              </div>

              <div className="section-controls">
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() => moveSection(sIdx, -1)}
                  disabled={sIdx === 0}
                >
                  Subir
                </button>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() => moveSection(sIdx, 1)}
                  disabled={sIdx === sections.length - 1}
                >
                  Bajar
                </button>
                <button
                  type="button"
                  className="btn-peligro btn-compact"
                  onClick={() => removeSection(sIdx)}
                  disabled={sections.length <= 1}
                >
                  Quitar
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor={`sec-ind-${sIdx}`}>Indicaciones de sección</label>
              <input
                id={`sec-ind-${sIdx}`}
                type="text"
                className="input-control"
                value={sec.indicaciones_seccion}
                onChange={(e) => updateSection(sIdx, { indicaciones_seccion: e.target.value })}
                placeholder="Ej. Solo piano y voz"
              />
            </div>

            <div className="lines-editor">
              {sec.lineas.map((line, lIdx) => {
                const preview =
                  line.tipo_linea === 'indicacion' ? null : parseBracketLine(line.contenido);
                return (
                  <div key={line.id ?? `line-${sIdx}-${lIdx}`} className="line-editor-row">
                    <div className="line-editor-inputs">
                      <select
                        aria-label={`Tipo de línea ${lIdx + 1}`}
                        className="input-control input-compact"
                        value={line.tipo_linea}
                        onChange={(e) =>
                          updateLine(sIdx, lIdx, { tipo_linea: e.target.value as LineType })
                        }
                      >
                        {LINE_TYPES.map((lt) => (
                          <option key={lt} value={lt}>
                            {lt}
                          </option>
                        ))}
                      </select>

                      <input
                        aria-label={`Contenido línea ${lIdx + 1}`}
                        type="text"
                        className="input-control"
                        value={line.contenido}
                        onChange={(e) => updateLine(sIdx, lIdx, { contenido: e.target.value })}
                        placeholder={
                          line.tipo_linea === 'instrumental'
                            ? '[G] [D/F#] [Em7] [Cadd9]'
                            : '[G]Sublime [D]gracia...'
                        }
                      />

                      <button
                        type="button"
                        className="btn-peligro btn-compact"
                        onClick={() => removeLine(sIdx, lIdx)}
                        disabled={sec.lineas.length <= 1}
                      >
                        ×
                      </button>
                    </div>

                    {preview && preview.chords.length > 0 && (
                      <div className="chord-chips">
                        {preview.chords.map((c, idx) => (
                          <span key={idx} className="chord-chip">
                            {formatChordSymbol(c)} @{c.posicion_caracter}
                          </span>
                        ))}
                      </div>
                    )}
                    {preview && preview.unsupportedTokens.length > 0 && (
                      <p className="field-warning">
                        Marcador no reconocido (se conserva como texto):{' '}
                        {preview.unsupportedTokens.join(', ')}
                      </p>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => addLine(sIdx)}
              >
                + Añadir línea
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="form-actions">
        <button type="submit" className="btn-primario" disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar arreglo'}
        </button>
        <button type="button" className="btn-secundario" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
      </div>
    </form>
  );
};
