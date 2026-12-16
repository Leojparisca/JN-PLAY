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
import { ServiceInput, validateServiceInput } from '../../domain/teamAndServiceValidation';
import { generateId } from '../../infrastructure/idb/db';
import { SetlistListSummary } from '../../infrastructure/idb/setlistRepository';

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
    <form className="panel-card form-stack" onSubmit={handleSubmit} noValidate>
      <div className="panel-header">
        <h2>{initialService ? 'Editar servicio o evento' : 'Nuevo servicio o evento'}</h2>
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

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="svc-titulo">Título *</label>
          <input
            id="svc-titulo"
            type="text"
            className="input-control"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Ej. Culto Dominical 10am"
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="svc-tipo">Tipo de evento *</label>
          <select
            id="svc-tipo"
            className="input-control"
            value={tipoEvento}
            onChange={(e) => setTipoEvento(e.target.value as ServiceEventType)}
          >
            {SERVICE_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-grid-3">
        <div className="form-field">
          <label htmlFor="svc-fecha">Fecha *</label>
          <input
            id="svc-fecha"
            type="date"
            className="input-control"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="svc-hora-inicio">Hora inicio *</label>
          <input
            id="svc-hora-inicio"
            type="time"
            className="input-control"
            value={horaInicio}
            onChange={(e) => setHoraInicio(e.target.value)}
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="svc-hora-fin">Hora fin</label>
          <input
            id="svc-hora-fin"
            type="time"
            className="input-control"
            value={horaFin}
            onChange={(e) => setHoraFin(e.target.value)}
          />
        </div>
      </div>

      <div className="form-grid-3">
        <div className="form-field">
          <label htmlFor="svc-estado">Estado</label>
          <select
            id="svc-estado"
            className="input-control"
            value={estado}
            onChange={(e) => setEstado(e.target.value as ServiceStatus)}
          >
            {EDITABLE_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="svc-ubicacion">Ubicación</label>
          <input
            id="svc-ubicacion"
            type="text"
            className="input-control"
            value={ubicacion}
            onChange={(e) => setUbicacion(e.target.value)}
            placeholder="Ej. Templo principal"
          />
        </div>

        <div className="form-field">
          <label htmlFor="svc-responsable">Responsable local</label>
          <select
            id="svc-responsable"
            className="input-control"
            value={responsableId}
            onChange={(e) => setResponsableId(e.target.value)}
          >
            <option value="">Sin asignar</option>
            {members.map((m) => (
              <option key={m.membership.id} value={m.membership.id}>
                {m.user.nombre}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="svc-setlist">Setlist asociado (opcional)</label>
          <select
            id="svc-setlist"
            className="input-control"
            value={setlistId}
            onChange={(e) => setSetlistId(e.target.value)}
          >
            <option value="">Ninguno</option>
            {setlists.map((s) => (
              <option key={s.setlist.id} value={s.setlist.id}>
                {s.setlist.nombre}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="svc-setlist-version">Versión concreta del setlist</label>
          <select
            id="svc-setlist-version"
            className="input-control"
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
          </select>
        </div>
      </div>

      <div className="sub-form form-stack">
        <h3>Funciones musicales requeridas</h3>
        <div className="line-editor-inputs">
          <input
            aria-label="Nueva función requerida"
            type="text"
            className="input-control"
            value={newSlotName}
            onChange={(e) => setNewSlotName(e.target.value)}
            placeholder="Ej. Voz principal, Piano, Guitarra, Batería"
          />
          <input
            aria-label="Cantidad requerida"
            type="number"
            min={1}
            max={20}
            className="input-control input-compact"
            value={newSlotQty}
            onChange={(e) => setNewSlotQty(e.target.value)}
          />
          <button type="button" className="btn-secundario btn-compact" onClick={addSlot}>
            + Añadir función
          </button>
        </div>

        {slots.length > 0 && (
          <ul className="tag-list" aria-label="Funciones requeridas configuradas">
            {slots.map((slot) => (
              <li key={slot.id} className="meta-pill">
                {slot.funcion} ({slot.cantidad})
                <button
                  type="button"
                  className="btn-peligro btn-compact"
                  style={{ marginLeft: '0.4rem', minHeight: '24px', padding: '0 0.4rem' }}
                  onClick={() => removeSlot(slot.id)}
                  aria-label={`Quitar función ${slot.funcion}`}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="svc-desc">Descripción</label>
          <textarea
            id="svc-desc"
            className="input-control"
            rows={2}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </div>

        <div className="form-field">
          <label htmlFor="svc-notas">Notas</label>
          <textarea
            id="svc-notas"
            className="input-control"
            rows={2}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
          />
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn-primario" disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar servicio'}
        </button>
        <button type="button" className="btn-secundario" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
      </div>
    </form>
  );
};
