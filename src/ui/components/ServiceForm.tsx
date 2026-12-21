import { FormEvent, useEffect, useState } from 'react';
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
  members: TeamMemberDetails[];
  setlists: SetlistListSummary[];
  setlistService: SetlistService;
  onSubmit: (input: Omit<ServiceInput, 'team_id'>) => Promise<void>;
  onCancel: () => void;
}

const EVENT_TYPE_LABELS: Record<ServiceEventType, string> = {
  servicio: 'Servicio',
  ensayo: 'Ensayo',
  evento_especial: 'Evento especial',
};

const EDITABLE_STATUS_OPTIONS: { value: ServiceStatus; label: string }[] = [
  { value: 'planificado', label: 'Programado' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'finalizado', label: 'Completado' },
];

export const ServiceForm = ({
  teamId,
  initialService,
  members,
  setlists,
  setlistService,
  onSubmit,
  onCancel,
}: ServiceFormProps) => {
  const [titulo, setTitulo] = useState(initialService?.titulo ?? '');
  const [tipoEvento, setTipoEvento] = useState<ServiceEventType>(
    initialService?.tipo_evento ?? 'servicio',
  );
  const [estado, setEstado] = useState<ServiceStatus>(
    initialService?.estado ?? 'planificado',
  );
  const [fecha, setFecha] = useState(
    initialService?.fecha ?? formatLocalIsoDate(new Date()),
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

  useEffect(() => {
    let active = true;
    if (!setlistId) {
      setAvailableVersions([]);
      setSetlistVersionId('');
      return;
    }
    void (async () => {
      const vers = await setlistService.listVersions(setlistId, teamId);
      if (active) {
        setAvailableVersions(vers);
        if (!vers.some((v) => v.id === setlistVersionId)) {
          setSetlistVersionId('');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [setlistId, setlistService, setlistVersionId, teamId]);

  const addSlot = () => {
    const fn = newSlotName.trim();
    const qty = Number(newSlotQty);
    if (!fn || !Number.isInteger(qty) || qty < 1) return;
    setSlots((prev) => [...prev, { id: generateId(), funcion: fn, cantidad: qty }]);
    setNewSlotName('');
    setNewSlotQty('1');
  };

  const removeSlot = (id: string) => {
    setSlots((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]);

    const payload: Omit<ServiceInput, 'team_id'> = {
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
    <Surface variant="elevated" className="mmw-form-surface">
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <SectionHeader
            title={initialService ? 'Editar servicio' : 'Nuevo servicio o evento'}
            subtitle="Define horario, repertorio congelado y funciones musicales requeridas."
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

          <FormSection title="Identidad y tipo de evento">
            <TextField
              id="svc-titulo"
              label="Título"
              required
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej. Culto Dominical 10am"
            />

            <div className="form-grid-2">
              <FormField label="Tipo de evento" required>
                <SegmentedControl<ServiceEventType>
                  label="Tipo de evento"
                  value={tipoEvento}
                  onChange={setTipoEvento}
                  options={SERVICE_EVENT_TYPES.map((t) => ({
                    value: t,
                    label: EVENT_TYPE_LABELS[t],
                  }))}
                />
              </FormField>

              <FormField label="Estado">
                <SegmentedControl<ServiceStatus>
                  label="Estado"
                  value={estado}
                  onChange={setEstado}
                  options={EDITABLE_STATUS_OPTIONS}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection title="Horario, lugar y responsable">
            <div className="form-grid-3">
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
              <TextField
                id="svc-hora-fin"
                label="Hora fin"
                type="time"
                value={horaFin}
                onChange={(e) => setHoraFin(e.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <TextField
                id="svc-ubicacion"
                label="Ubicación"
                type="text"
                value={ubicacion}
                onChange={(e) => setUbicacion(e.target.value)}
                placeholder="Ej. Templo principal"
              />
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
            </div>
          </FormSection>

          <FormSection
            title="Planificación musical vinculada"
            description="Asocia un setlist y, si ya está congelada, una versión exacta para ensayo y escenario."
          >
            <div className="form-grid-2">
              <SelectField
                id="svc-setlist"
                label="Setlist asociado (opcional)"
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

              <SelectField
                id="svc-setlist-version"
                label="Versión concreta del setlist"
                value={setlistVersionId}
                onChange={(e) => setSetlistVersionId(e.target.value)}
                disabled={!setlistId || availableVersions.length === 0}
              >
                <option value="">
                  {!setlistId
                    ? 'Selecciona primero un setlist'
                    : availableVersions.length === 0
                      ? 'Sin instantáneas congeladas'
                      : 'Sin versión fijada'}
                </option>
                {availableVersions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.numero_version} ·{' '}
                    {v.estado_publicacion === 'instantanea_local'
                      ? 'Instantánea local'
                      : 'Publicada oficialmente'}
                  </option>
                ))}
              </SelectField>
            </div>
          </FormSection>

          <FormSection title="Funciones musicales requeridas">
            <div className="jn-preset-chips" aria-label="Funciones musicales rápidas">
              {MUSICAL_FUNCTION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={`jn-preset-chip ${
                    newSlotName.trim().toLowerCase() === preset.label.toLowerCase()
                      ? 'jn-preset-chip--active'
                      : ''
                  }`}
                  onClick={() => setNewSlotName(preset.label)}
                >
                  <AppIcon name={preset.icon} size={14} />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>

            <div className="line-editor-inputs">
              <input
                aria-label="Nueva función requerida"
                type="text"
                className="mmw-input"
                value={newSlotName}
                onChange={(e) => setNewSlotName(e.target.value)}
                placeholder="Ej. Voz principal, Piano, Guitarra, Batería"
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
              <Button type="button" variant="secondary" size="sm" onClick={addSlot}>
                + Añadir función
              </Button>
            </div>

            {slots.length > 0 && (
              <ul className="tag-list" aria-label="Funciones requeridas configuradas">
                {slots.map((slot) => (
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

          <FormSection title="Notas de coordinación">
            <div className="form-grid-2">
              <TextAreaField
                id="svc-desc"
                label="Descripción"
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
          </FormSection>

          <div className="form-actions">
            <Button type="submit" variant="primary" loading={saving}>
              {saving ? 'Guardando...' : 'Guardar servicio'}
            </Button>
            <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
              Cancelar
            </Button>
          </div>
        </form>
      </Surface>
  );
};
