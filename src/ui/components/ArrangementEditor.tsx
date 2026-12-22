import { FormEvent, useState } from 'react';
import { SectionDraftInput } from '../../application/songService';
import { formatChordSymbol } from '../../domain/chords';
import { formatLineWithBrackets, parseBracketLine } from '../../domain/lineNotation';
import {
  AccidentalPreference,
  ArrangementWithStructure,
  KEY_MODES,
  KeyMode,
  LineType,
  LINE_TYPES,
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
  FormField,
  FormSection,
  InlineNotice,
  MusicalKeyPicker,
  SectionHeader,
  SegmentedControl,
  StepperNumber,
  Surface,
  SwitchControl,
  TextAreaField,
  TextField,
} from '../design-system';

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
  const [editorTab, setEditorTab] = useState<'contenido' | 'detalles' | 'estructura'>('contenido');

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

  return (
    <Surface variant="elevated" className="mmw-form-surface">
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <SectionHeader
          title={initialArrangement ? 'Editar arreglo' : 'Nuevo arreglo'}
          subtitle="Configura tonalidad base, alteraciones y estructura armónica por secciones."
        />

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

        <div className="onstage-editor-summary" aria-label="Resumen del arreglo">
          <strong>{nombreArreglo.trim() || 'Arreglo sin nombre'}</strong>
          <span>·</span>
          <span className="st-mono">
            {tonalidadBase}
            {modoBase === 'menor' ? 'm' : ''}
          </span>
          {bpmText.trim() && (
            <>
              <span>·</span>
              <span className="st-mono">{bpmText.trim()} BPM</span>
            </>
          )}
          {compas.trim() && (
            <>
              <span>·</span>
              <span className="st-mono">{compas.trim()}</span>
            </>
          )}
          <span>·</span>
          <span>
            {sections.length} {sections.length === 1 ? 'sección' : 'secciones'}
          </span>
        </div>

        <SegmentedControl<'contenido' | 'detalles' | 'estructura'>
          label="Secciones del editor de arreglo"
          value={editorTab}
          onChange={setEditorTab}
          options={[
            { value: 'contenido', label: 'Contenido' },
            { value: 'detalles', label: 'Detalles' },
            { value: 'estructura', label: `Estructura (${sections.length})` },
          ]}
        />

        {editorTab === 'detalles' && (
        <FormSection title="Identidad del arreglo">
          <div className="form-grid-2">
            <TextField
              id="arr-name"
              label="Nombre del arreglo"
              required
              type="text"
              value={nombreArreglo}
              onChange={(e) => setNombreArreglo(e.target.value)}
              placeholder="Ej. Banda completa / Acústico"
            />
            <div className="mmw-field-align-end">
              <SwitchControl
                id="arr-default-switch"
                label="Arreglo predeterminado"
                description="Se selecciona por defecto al añadir esta canción a un setlist."
                checked={esPredeterminado}
                onChange={setEsPredeterminado}
              />
            </div>
          </div>

          <div className="mmw-key-mode-grid">
            <MusicalKeyPicker
              selectId="arr-key-root"
              label="Tonalidad base"
              required
              value={tonalidadBase}
              onChange={(next) => setTonalidadBase((next || 'C') as NoteRoot)}
            />

            <div className="mmw-side-stack">
              <FormField label="Modo base">
                <SegmentedControl
                  label="Modo base"
                  value={modoBase}
                  onChange={setModoBase}
                  options={KEY_MODES.map((m) => ({
                    value: m,
                    label: m === 'mayor' ? 'Mayor' : 'Menor',
                  }))}
                />
              </FormField>

              <FormField label="Alteraciones">
                <SegmentedControl<AccidentalPreference>
                  label="Alteraciones"
                  value={preferencia}
                  onChange={setPreferencia}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'sostenidos', label: 'Sostenidos #' },
                    { value: 'bemoles', label: 'Bemoles b' },
                  ]}
                />
              </FormField>
            </div>
          </div>

          <div className="form-grid-2">
            <StepperNumber
              id="arr-bpm"
              label="BPM de referencia"
              valueText={bpmText}
              onChangeText={setBpmText}
              min={20}
              max={350}
              unit="BPM"
            />
            <TextField
              id="arr-compas"
              label="Compás"
              type="text"
              value={compas}
              onChange={(e) => setCompas(e.target.value)}
              placeholder="Ej. 4/4"
            />
          </div>

          <TextAreaField
            id="arr-notes"
            label="Notas musicales del arreglo"
            rows={2}
            value={notasMusicales}
            onChange={(e) => setNotasMusicales(e.target.value)}
          />
        </FormSection>
        )}

        {editorTab === 'contenido' && (
        <FormSection
          title="Secciones, letras y acordes"
          description="Escribe acordes entre corchetes junto a la letra, p. ej. [G]Sublime [D/F#]gracia del Se[Em7]ñor."
        >
          <div className="sections-editor">
            <div className="panel-header">
              <span className="mmw-section-sub">
                {sections.length} {sections.length === 1 ? 'sección' : 'secciones'}
              </span>
              <Button type="button" variant="secondary" size="sm" onClick={addSection}>
                + Añadir sección
              </Button>
            </div>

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

                    <TextField
                      id={`sec-label-${sIdx}`}
                      label="Etiqueta"
                      required
                      type="text"
                      value={sec.etiqueta_seccion}
                      onChange={(e) => updateSection(sIdx, { etiqueta_seccion: e.target.value })}
                      placeholder="Ej. Coro, Estrofa 1"
                    />
                  </div>

                  <div className="section-controls">
                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label="Subir"
                      title="Subir sección"
                      onClick={() => moveSection(sIdx, -1)}
                      disabled={sIdx === 0}
                    >
                      <AppIcon name="arrow_upward" size={18} />
                    </button>
                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label="Bajar"
                      title="Bajar sección"
                      onClick={() => moveSection(sIdx, 1)}
                      disabled={sIdx === sections.length - 1}
                    >
                      <AppIcon name="arrow_downward" size={18} />
                    </button>
                    <button
                      type="button"
                      className="jn-icon-bare jn-icon-bare--danger"
                      aria-label="Quitar"
                      title="Quitar sección"
                      onClick={() => removeSection(sIdx)}
                      disabled={sections.length <= 1}
                    >
                      <AppIcon name="trash" size={18} />
                    </button>
                  </div>
                </div>

                <TextField
                  id={`sec-ind-${sIdx}`}
                  label="Indicaciones de sección"
                  type="text"
                  value={sec.indicaciones_seccion}
                  onChange={(e) => updateSection(sIdx, { indicaciones_seccion: e.target.value })}
                  placeholder="Ej. Solo piano y voz"
                />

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

                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={() => removeLine(sIdx, lIdx)}
                            disabled={sec.lineas.length <= 1}
                            aria-label={`Eliminar línea ${lIdx + 1}`}
                          >
                            ×
                          </Button>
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
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => addLine(sIdx)}
                  >
                    + Añadir línea
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </FormSection>
        )}

        {editorTab === 'estructura' && (
          <FormSection
            title="Estructura de secciones"
            description="Reordena rápidamente el flujo de la canción o añade nuevas secciones."
          >
            <div className="sections-editor">
              <div className="panel-header">
                <span className="mmw-section-sub">
                  {sections.length} {sections.length === 1 ? 'sección' : 'secciones'} en orden
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={addSection}>
                  + Añadir sección
                </Button>
              </div>
              <ol className="onstage-structure-list" aria-label="Orden de secciones">
                {sections.map((sec, sIdx) => (
                  <li key={sec.id ?? `struct-${sIdx}`} className="onstage-structure-row">
                    <div className="onstage-structure-main">
                      <span className="onstage-structure-index st-mono">{sIdx + 1}</span>
                      <div>
                        <div className="onstage-structure-title">
                          {sec.etiqueta_seccion.trim() || `Sección ${sIdx + 1}`}
                        </div>
                        <div className="onstage-structure-meta">
                          {sec.tipo_seccion} · {sec.lineas.length}{' '}
                          {sec.lineas.length === 1 ? 'línea' : 'líneas'}
                          {sec.indicaciones_seccion.trim()
                            ? ` · ${sec.indicaciones_seccion.trim()}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <div className="section-controls">
                      <button
                        type="button"
                        className="jn-icon-bare"
                        aria-label="Subir"
                        title="Subir sección"
                        onClick={() => moveSection(sIdx, -1)}
                        disabled={sIdx === 0}
                      >
                        <AppIcon name="arrow_upward" size={18} />
                      </button>
                      <button
                        type="button"
                        className="jn-icon-bare"
                        aria-label="Bajar"
                        title="Bajar sección"
                        onClick={() => moveSection(sIdx, 1)}
                        disabled={sIdx === sections.length - 1}
                      >
                        <AppIcon name="arrow_downward" size={18} />
                      </button>
                      <button
                        type="button"
                        className="jn-icon-bare"
                        aria-label="Editar"
                        title="Editar contenido"
                        onClick={() => setEditorTab('contenido')}
                      >
                        <AppIcon name="edit" size={18} />
                      </button>
                      <button
                        type="button"
                        className="jn-icon-bare jn-icon-bare--danger"
                        aria-label="Quitar"
                        title="Quitar sección"
                        onClick={() => removeSection(sIdx)}
                        disabled={sections.length <= 1}
                      >
                        <AppIcon name="trash" size={18} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </FormSection>
        )}

        <div className="form-actions">
          <Button type="submit" variant="primary" loading={saving}>
            {saving ? 'Guardando...' : 'Guardar arreglo'}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
        </div>
      </form>
    </Surface>
  );
};
