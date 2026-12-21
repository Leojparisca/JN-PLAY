import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createSetlistService } from '../../application/setlistService';
import { formatLocalIsoDate } from '../../domain/agendaDates';
import {
  RequiredFunctionSlot,
  SERVICE_EVENT_TYPES,
  Service,
  ServiceEventType,
  ServiceStatus,
  SetlistVersion,
  TeamMemberDetails,
} from '../../domain/models';
import { MUSICAL_FUNCTION_PRESETS } from '../../domain/musicalFunctions';
import { ServiceInput, validateServiceInput } from '../../domain/teamAndServiceValidation';
import { generateId } from '../../infrastructure/idb/db';
import { SetlistListSummary } from '../../infrastructure/idb/setlistRepository';
import { VestimentaBlock } from './VestimentaBlock';
import {
  AppIcon,
  Button,
  FormField,
  FormSection,
  IconName,
  InlineNotice,
  SectionHeader,
  SegmentedControl,
  SelectField,
  Surface,
  TextAreaField,
  TextField,
} from '../design-system';

type SetlistService = ReturnType<typeof createSetlistService>;

interface ServiceFormProps {
  teamId: string;
  initialService?: Service;
  initialDate?: string;
  members: TeamMemberDetails[];
  setlists: SetlistListSummary[];
  setlistService: SetlistService;
  onSubmit: (input: Omit<ServiceInput, 'team_id'>) => Promise<void>;
  onCancel: () => void;
}

const EVENT_TYPE_META: Record<
  ServiceEventType,
  { label: string; icon: IconName }
> = {
  servicio: { label: 'Servicio', icon: 'calendar_month' },
  ensayo: { label: 'Ensayo', icon: 'music_note' },
  evento_especial: { label: 'Evento', icon: 'flame' },
};

const QUICK_TITLE_SUGGESTIONS = [
  'Culto Dominical',
  'Viernes de Avivamiento',
  'Ensayo General',
] as const;

const EDITABLE_STATUS_OPTIONS: { value: ServiceStatus; label: string }[] = [
  { value: 'planificado', label: 'Programado' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'finalizado', label: 'Completado' },
];

function pickPreferredVersion(versions: SetlistVersion[]): SetlistVersion | undefined {
  if (versions.length === 0) return undefined;
  const sorted = [...versions].sort((a, b) => b.numero_version - a.numero_version);
  return sorted.find((v) => v.estado_publicacion === 'publicada_oficial') ?? sorted[0];
}

export const ServiceForm = ({
  teamId,
  initialService,
  initialDate,
  members,
  setlists,
  setlistService,
  onSubmit,
  onCancel,
}: ServiceFormProps) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [titulo, setTitulo] = useState(initialService?.titulo ?? '');
  const [tipoEvento, setTipoEvento] = useState<ServiceEventType>(
    initialService?.tipo_evento ?? 'servicio',
  );
  const [estado, setEstado] = useState<ServiceStatus>(
    initialService?.estado ?? 'planificado',
  );
  const [planning, setPlanning] = useState<'propuesta' | 'confirmado'>(initialService?.estado_planificacion ?? 'confirmado');
  const [fecha, setFecha] = useState(
    initialService?.fecha ?? initialDate ?? formatLocalIsoDate(new Date()),
  );
  const [horaInicio, setHoraInicio] = useState(initialService?.hora_inicio ?? '10:00');
  const [horaFin, setHoraFin] = useState(initialService?.hora_fin ?? '');
  const [ubicacion, setUbicacion] = useState(initialService?.ubicacion ?? '');
  const [responsableId, setResponsableId] = useState<string>(
    initialService?.responsable_membership_id ?? '',
  );
  const [setlistId, setSetlistId] = useState<string>(initialService?.setlist_id ?? '');
  const [setlistVersionId, setSetlistVersionId] = useState<string>(
    initialService?.setlist_version_id ?? '',
  );
  const [availableVersions, setAvailableVersions] = useState<SetlistVersion[]>([]);
  const [showVersionPicker, setShowVersionPicker] = useState(false);

  const [slots, setSlots] = useState<RequiredFunctionSlot[]>(
    initialService?.funciones_requeridas ?? [],
  );
  const [newSlotName, setNewSlotName] = useState('');
  const [newSlotQty, setNewSlotQty] = useState('1');
  const [descripcion, setDescripcion] = useState(initialService?.descripcion ?? '');
  const [notas, setNotas] = useState(initialService?.notas ?? '');
  const [vestMujeres, setVestMujeres] = useState(initialService?.vestimenta?.mujeres ?? '');
  const [vestHombres, setVestHombres] = useState(initialService?.vestimenta?.hombres ?? '');
  const [vestNota, setVestNota] = useState(initialService?.vestimenta?.nota ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const initialSetlistIdRef = useRef<string>(initialService?.setlist_id ?? '');
  const initialVersionIdRef = useRef<string>(initialService?.setlist_version_id ?? '');

  useEffect(() => {
    let active = true;
    if (!setlistId) {
      setAvailableVersions([]);
      setSetlistVersionId('');
      setShowVersionPicker(false);
      return;
    }
    void (async () => {
      const vers = await setlistService.listVersions(setlistId, teamId);
      if (!active) return;
      const ordered = [...vers].sort((a, b) => b.numero_version - a.numero_version);
      setAvailableVersions(ordered);
      setShowVersionPicker(false);

      const isInitialSetlist =
        Boolean(initialSetlistIdRef.current) &&
        setlistId === initialSetlistIdRef.current &&
        Boolean(initialVersionIdRef.current) &&
        ordered.some((v) => v.id === initialVersionIdRef.current);

      if (isInitialSetlist) {
        setSetlistVersionId(initialVersionIdRef.current);
        return;
      }

      const preferred = pickPreferredVersion(ordered);
      setSetlistVersionId(preferred ? preferred.id : '');
    })();
    return () => {
      active = false;
    };
  }, [setlistId, setlistService, teamId]);

  const selectedVersion = useMemo(
    () => availableVersions.find((v) => v.id === setlistVersionId) ?? null,
    [availableVersions, setlistVersionId],
  );

  const toggleOrIncrementPreset = (label: string) => {
    setSlots((prev) => {
      const existing = prev.find(
        (s) => s.funcion.trim().toLowerCase() === label.trim().toLowerCase(),
      );
      if (existing) return prev;
      return [...prev, { id: generateId(), funcion: label, cantidad: 1 }];
    });
  };

  const adjustSlotQuantity = (slotId: string, delta: number) => {
    setSlots((prev) =>
      prev.flatMap((slot) => {
        if (slot.id !== slotId) return [slot];
        const nextQty = slot.cantidad + delta;
        if (nextQty <= 0) return [];
        if (nextQty > 20) return [slot];
        return [{ ...slot, cantidad: nextQty }];
      }),
    );
  };

  const addCustomSlot = () => {
    const fn = newSlotName.trim();
    const qty = Number(newSlotQty);
    if (!fn || !Number.isInteger(qty) || qty < 1) return;
    setSlots((prev) => {
      const idx = prev.findIndex((s) => s.funcion.trim().toLowerCase() === fn.toLowerCase());
      if (idx >= 0) {
        return prev.map((s, i) =>
          i === idx ? { ...s, cantidad: Math.min(20, s.cantidad + qty) } : s,
        );
      }
      return [...prev, { id: generateId(), funcion: fn, cantidad: Math.min(20, qty) }];
    });
    setNewSlotName('');
    setNewSlotQty('1');
  };

  const removeSlot = (id: string) => {
    setSlots((prev) => prev.filter((s) => s.id !== id));
  };

  const presetLabelsLower = useMemo(
    () => new Set(MUSICAL_FUNCTION_PRESETS.map((p) => p.label.toLowerCase())),
    [],
  );

  const customSlots = useMemo(
    () => slots.filter((s) => !presetLabelsLower.has(s.funcion.trim().toLowerCase())),
    [presetLabelsLower, slots],
  );

  const hasOptionalDetails = Boolean(
    horaFin ||
      ubicacion.trim() ||
      descripcion.trim() ||
      responsableId ||
      notas.trim() ||
      estado !== 'planificado',
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]);

    const payload: Omit<ServiceInput, 'team_id'> = {
      estado_planificacion: planning,
      tipo_evento: tipoEvento,
      titulo,
      fecha,
      hora_inicio: horaInicio,
      hora_fin: horaFin || undefined,
      ubicacion: ubicacion || undefined,
      responsable_membership_id: responsableId || null,
      setlist_id: setlistId || null,
      setlist_version_id: setlistVersionId || null,
      funciones_requeridas: slots,
      estado,
      descripcion: descripcion || undefined,
      notas: notas || undefined,
      vestimenta:
        vestMujeres.trim() || vestHombres.trim() || vestNota.trim()
          ? {
              mujeres: vestMujeres.trim() || undefined,
              hombres: vestHombres.trim() || undefined,
              nota: vestNota.trim() || undefined,
            }
          : undefined,
    };

    const validation = validateServiceInput({ ...payload, team_id: teamId });
    if (!validation.valid) {
      setErrors(validation.errors);
      const hasStep1Error =
        !titulo.trim() ||
        !fecha.trim() ||
        !horaInicio.trim() ||
        validation.errors.some(
          (msg) =>
            /título|fecha|hora/i.test(msg) && !/fin/i.test(msg),
        );
      if (hasStep1Error) {
        setStep(1);
      }
      return;
    }

    try {
      setSaving(true);
      await onSubmit(payload);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'No se pudo guardar el servicio.']);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Surface variant="elevated" className="mmw-form-surface jn-service-form-surface">
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <SectionHeader
          title={initialService ? 'Editar servicio' : 'Nuevo servicio o evento'}
          subtitle={`Paso ${step} de 2 · ${
            step === 1 ? 'Lo esencial del encuentro' : 'Equipo, uniforme y detalles'
          }`}
        />

        <nav className="jn-stepper-bar" aria-label="Pasos del formulario de servicio">
          <button
            type="button"
            className={`jn-step-tab ${step === 1 ? 'jn-step-tab--active' : ''}`}
            aria-current={step === 1 ? 'step' : undefined}
            onClick={() => setStep(1)}
          >
            <span className="jn-step-num">1</span>
            <span>Lo esencial</span>
          </button>
          <button
            type="button"
            className={`jn-step-tab ${step === 2 ? 'jn-step-tab--active' : ''}`}
            aria-current={step === 2 ? 'step' : undefined}
            onClick={() => setStep(2)}
          >
            <span className="jn-step-num">2</span>
            <span>
              Equipo y uniforme{slots.length > 0 ? ` (${slots.length})` : ''}
            </span>
          </button>
        </nav>

        {errors.length > 0 && (
          <InlineNotice tone="danger" role="alert">
            <ul className="mmw-error-list">
              {errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </InlineNotice>
        )}

        {step === 1 ? (
          <div className="form-stack">
            <FormField label="Planificación">
              <select value={planning} onChange={e => setPlanning(e.target.value as typeof planning)}>
                <option value="confirmado">Confirmado</option>
                <option value="propuesta">Propuesta para el equipo</option>
              </select>
            </FormField>
            <FormField label="Tipo de evento" required>
              <div className="jn-event-type-grid" role="group" aria-label="Tipo de evento">
                {SERVICE_EVENT_TYPES.map((typeKey) => {
                  const meta = EVENT_TYPE_META[typeKey];
                  const isActive = tipoEvento === typeKey;
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      className={`jn-event-type-chip ${
                        isActive ? 'jn-event-type-chip--active' : ''
                      }`}
                      aria-pressed={isActive}
                      onClick={() => setTipoEvento(typeKey)}
                    >
                      <AppIcon name={meta.icon} size={18} />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </FormField>

            <div className="stack-sm">
              <TextField
                id="svc-titulo"
                label="Título"
                required
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. Culto Dominical 10am"
              />
              <div className="jn-preset-chips" aria-label="Sugerencias rápidas de título">
                {QUICK_TITLE_SUGGESTIONS.map((suggestion) => {
                  const active = titulo.trim().toLowerCase() === suggestion.toLowerCase();
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      className={`jn-preset-chip ${active ? 'jn-preset-chip--active' : ''}`}
                      onClick={() => setTitulo(suggestion)}
                    >
                      <span>{suggestion}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="jn-date-time-row">
              <TextField
                id="svc-fecha"
                label="Fecha"
                required
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
              />
              <TextField
                id="svc-hora-inicio"
                label="Hora inicio"
                required
                type="time"
                value={horaInicio}
                onChange={(e) => setHoraInicio(e.target.value)}
              />
            </div>

            <FormSection
              title="Setlist asociado (opcional)"
              description="Al elegir un setlist se selecciona su versión más reciente."
            >
              <SelectField
                id="svc-setlist"
                label="Setlist asociado"
                value={setlistId}
                onChange={(e) => setSetlistId(e.target.value)}
              >
                <option value="">Ninguno</option>
                {setlists.map((s) => (
                  <option key={s.setlist.id} value={s.setlist.id}>
                    {s.setlist.nombre}
                  </option>
                ))}
              </SelectField>

              {setlistId && (
                <div className="jn-version-box">
                  <div className="jn-version-summary">
                    <div>
                      <span className="mmw-field-hint">
                        {availableVersions.length === 0
                          ? 'Este setlist aún no tiene instantáneas congeladas.'
                          : selectedVersion
                            ? `Versión seleccionada: v${selectedVersion.numero_version} · ${
                                selectedVersion.estado_publicacion === 'instantanea_local'
                                  ? 'Instantánea local'
                                  : 'Publicada oficialmente'
                              }`
                            : 'Sin versión fijada'}
                      </span>
                    </div>
                    {availableVersions.length > 1 && (
                      <button
                        type="button"
                        className="st-back-link"
                        onClick={() => setShowVersionPicker((prev) => !prev)}
                      >
                        {showVersionPicker ? 'Ocultar versiones' : 'Cambiar versión'}
                      </button>
                    )}
                  </div>

                  {showVersionPicker && availableVersions.length > 1 && (
                    <SelectField
                      id="svc-setlist-version"
                      label="Versión concreta del setlist"
                      value={setlistVersionId}
                      onChange={(e) => setSetlistVersionId(e.target.value)}
                    >
                      <option value="">Sin versión fijada</option>
                      {availableVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          v{v.numero_version} ·{' '}
                          {v.estado_publicacion === 'instantanea_local'
                            ? 'Instantánea local'
                            : 'Publicada oficialmente'}
                        </option>
                      ))}
                    </SelectField>
                  )}
                </div>
              )}
            </FormSection>

            <div className="jn-form-sticky-bar">
              <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => setStep(2)}
              >
                Siguiente: equipo →
              </Button>
            </div>
          </div>
        ) : (
          <div className="form-stack">
            <FormSection
              title="Funciones musicales requeridas"
              description="Toca una función para añadirla y ajusta la cantidad con − / +."
            >
              <div className="jn-preset-chips" aria-label="Funciones musicales rápidas">
                {MUSICAL_FUNCTION_PRESETS.map((preset) => {
                  const matched = slots.find(
                    (s) => s.funcion.trim().toLowerCase() === preset.label.toLowerCase(),
                  );
                  if (!matched) {
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className="jn-preset-chip"
                        onClick={() => toggleOrIncrementPreset(preset.label)}
                      >
                        <AppIcon name={preset.icon} size={15} />
                        <span>+ {preset.label}</span>
                      </button>
                    );
                  }
                  return (
                    <div
                      key={preset.label}
                      className="jn-preset-chip jn-preset-chip--active jn-preset-chip--stepper"
                    >
                      <AppIcon name={preset.icon} size={15} />
                      <span>{preset.label}</span>
                      <div className="jn-chip-stepper">
                        <button
                          type="button"
                          className="jn-chip-stepper-btn"
                          aria-label={`Disminuir ${preset.label}`}
                          onClick={() => adjustSlotQuantity(matched.id, -1)}
                        >
                          −
                        </button>
                        <span className="jn-chip-stepper-val num">{matched.cantidad}</span>
                        <button
                          type="button"
                          className="jn-chip-stepper-btn"
                          aria-label={`Aumentar ${preset.label}`}
                          onClick={() => adjustSlotQuantity(matched.id, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="line-editor-inputs">
                <input
                  aria-label="Nueva función requerida"
                  type="text"
                  className="mmw-input"
                  value={newSlotName}
                  onChange={(e) => setNewSlotName(e.target.value)}
                  placeholder="Otra función (ej. Violín, Proyección)"
                />
                <input
                  aria-label="Cantidad requerida"
                  type="number"
                  min={1}
                  max={20}
                  className="mmw-input input-compact num"
                  value={newSlotQty}
                  onChange={(e) => setNewSlotQty(e.target.value)}
                />
                <Button type="button" variant="secondary" size="sm" onClick={addCustomSlot}>
                  + Añadir función
                </Button>
              </div>

              {customSlots.length > 0 && (
                <ul className="tag-list" aria-label="Funciones requeridas configuradas">
                  {customSlots.map((slot) => (
                    <li key={slot.id} className="meta-pill">
                      <span>
                        {slot.funcion} ({slot.cantidad})
                      </span>
                      <button
                        type="button"
                        className="mmw-chip-remove"
                        onClick={() => removeSlot(slot.id)}
                        aria-label={`Quitar función ${slot.funcion}`}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FormSection>

            <FormSection title="Uniforme / Vestimenta (opcional)">
              <div className="form-grid-3">
                <TextField
                  id="svc-vest-mujeres"
                  label="Mujeres"
                  type="text"
                  value={vestMujeres}
                  onChange={(e) => setVestMujeres(e.target.value)}
                  placeholder="Ej. Azul marino + blanco"
                />
                <TextField
                  id="svc-vest-hombres"
                  label="Hombres"
                  type="text"
                  value={vestHombres}
                  onChange={(e) => setVestHombres(e.target.value)}
                  placeholder="Ej. Negro + beige"
                />
                <TextField
                  id="svc-vest-nota"
                  label="Nota de uniforme"
                  type="text"
                  value={vestNota}
                  onChange={(e) => setVestNota(e.target.value)}
                  placeholder="Ej. Calzado formal"
                />
              </div>
              {(vestMujeres.trim() || vestHombres.trim() || vestNota.trim()) && (
                <VestimentaBlock
                  vestimenta={{
                    mujeres: vestMujeres.trim() || undefined,
                    hombres: vestHombres.trim() || undefined,
                    nota: vestNota.trim() || undefined,
                  }}
                />
              )}
            </FormSection>

            <details className="jn-optional-details">
              <summary className="jn-optional-summary">
                <span>Detalles opcionales (hora fin, lugar, responsable, notas)</span>
                {hasOptionalDetails && <span className="mmw-field-hint">· Configurados</span>}
              </summary>
              <div className="form-stack jn-optional-body">
                <div className="form-grid-2">
                  <TextField
                    id="svc-hora-fin"
                    label="Hora fin"
                    type="time"
                    value={horaFin}
                    onChange={(e) => setHoraFin(e.target.value)}
                  />
                  <TextField
                    id="svc-ubicacion"
                    label="Ubicación"
                    type="text"
                    value={ubicacion}
                    onChange={(e) => setUbicacion(e.target.value)}
                    placeholder="Ej. Templo principal"
                  />
                </div>

                <div className="form-grid-2">
                  <SelectField
                    id="svc-responsable"
                    label="Responsable local"
                    value={responsableId}
                    onChange={(e) => setResponsableId(e.target.value)}
                  >
                    <option value="">Sin asignar</option>
                    {members.map((m) => (
                      <option key={m.membership.id} value={m.membership.id}>
                        {m.user.nombre}
                      </option>
                    ))}
                  </SelectField>

                  <FormField label="Estado">
                    <SegmentedControl<ServiceStatus>
                      label="Estado"
                      value={estado}
                      onChange={setEstado}
                      options={EDITABLE_STATUS_OPTIONS}
                    />
                  </FormField>
                </div>

                <div className="form-grid-2">
                  <TextAreaField
                    id="svc-desc"
                    label="Lema / Descripción"
                    rows={2}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                  />
                  <TextAreaField
                    id="svc-notas"
                    label="Notas"
                    rows={2}
                    value={notas}
                    onChange={(e) => setNotas(e.target.value)}
                  />
                </div>
              </div>
            </details>

            <div className="jn-form-sticky-bar">
              <Button type="button" variant="secondary" onClick={() => setStep(1)} disabled={saving}>
                ← Atrás
              </Button>
              <div className="button-row">
                <Button type="submit" variant="primary" loading={saving}>
                  {saving ? 'Guardando...' : 'Guardar servicio'}
                </Button>
              </div>
            </div>
            <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>Cancelar</Button>
          </div>
        )}
      </form>
    </Surface>
  );
};
