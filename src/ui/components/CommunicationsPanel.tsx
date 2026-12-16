import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AnnouncementView,
  createCommunicationsService,
} from '../../application/communicationsService';
import { DomainValidationError } from '../../application/workspaceService';
import {
  ANNOUNCEMENT_PRIORITIES,
  Announcement,
  AnnouncementPriority,
  AnnouncementState,
  Notification,
  Service,
} from '../../domain/models';

interface CommunicationsPanelProps {
  teamId: string;
  services: Service[];
  communicationsService: ReturnType<typeof createCommunicationsService>;
  onNavigateToService?: (serviceId: string) => void;
  onDataChanged?: () => Promise<void> | void;
}

const PRIORITY_LABELS: Record<AnnouncementPriority, string> = {
  normal: 'Normal',
  importante: 'Importante',
  urgente: 'Urgente',
};

const LIFECYCLE_LABELS: Record<AnnouncementView['lifecycle'], string> = {
  borrador: 'En preparación (borrador)',
  programado: 'Programado localmente',
  visible: 'Visible localmente',
  vencido: 'Vencido',
  archivado: 'Archivado',
};

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 16);
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

function fromLocalDateTimeInput(value: string): string {
  if (!value.trim()) return '';
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return value;
  return new Date(ms).toISOString();
}

export function CommunicationsPanel({
  teamId,
  services,
  communicationsService,
  onNavigateToService,
  onDataChanged,
}: CommunicationsPanelProps) {
  const [announcements, setAnnouncements] = useState<AnnouncementView[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<'vigentes' | 'borradores' | 'historial'>('vigentes');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);

  const [titulo, setTitulo] = useState('');
  const [contenido, setContenido] = useState('');
  const [prioridad, setPrioridad] = useState<AnnouncementPriority>('normal');
  const [estado, setEstado] = useState<AnnouncementState>('activo');
  const [visibleDesde, setVisibleDesde] = useState(() => toLocalDateTimeInput());
  const [visibleHasta, setVisibleHasta] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await communicationsService.syncScheduledVisibleNotifications(teamId);
      const [annList, notifList] = await Promise.all([
        communicationsService.listAnnouncements(teamId),
        communicationsService.listNotifications(teamId),
      ]);
      setAnnouncements(annList);
      setNotifications(notifList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las comunicaciones.');
    } finally {
      setLoading(false);
    }
  }, [communicationsService, teamId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openNewForm() {
    setEditing(null);
    setTitulo('');
    setContenido('');
    setPrioridad('normal');
    setEstado('activo');
    setVisibleDesde(toLocalDateTimeInput());
    setVisibleHasta('');
    setServiceId('');
    setFormErrors([]);
    setShowForm(true);
  }

  function openEditForm(item: Announcement) {
    setEditing(item);
    setTitulo(item.titulo);
    setContenido(item.contenido);
    setPrioridad(item.prioridad);
    setEstado(item.estado === 'borrador' ? 'borrador' : 'activo');
    setVisibleDesde(toLocalDateTimeInput(item.visible_desde));
    setVisibleHasta(item.visible_hasta ? toLocalDateTimeInput(item.visible_hasta) : '');
    setServiceId(item.service_id ?? '');
    setFormErrors([]);
    setShowForm(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormErrors([]);
    setFeedback(null);

    const payload = {
      titulo,
      contenido,
      prioridad,
      estado,
      visible_desde: fromLocalDateTimeInput(visibleDesde),
      visible_hasta: visibleHasta ? fromLocalDateTimeInput(visibleHasta) : undefined,
      service_id: serviceId || null,
    };

    try {
      if (editing) {
        await communicationsService.updateAnnouncement(editing.id, teamId, payload);
        setFeedback('Anuncio actualizado localmente.');
      } else {
        await communicationsService.createAnnouncement({ team_id: teamId, ...payload });
        setFeedback('Anuncio guardado localmente.');
      }
      setShowForm(false);
      setEditing(null);
      await loadData();
      await onDataChanged?.();
    } catch (err) {
      if (err instanceof DomainValidationError) {
        setFormErrors(err.errors);
      } else {
        setFormErrors([err instanceof Error ? err.message : 'No se pudo guardar el anuncio.']);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(item: Announcement, archived: boolean) {
    setError(null);
    setFeedback(null);
    try {
      await communicationsService.archiveAnnouncement(item.id, teamId, archived);
      setFeedback(
        archived
          ? 'Anuncio archivado en historial local.'
          : 'Anuncio restaurado a borrador local.',
      );
      await loadData();
      await onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado del anuncio.');
    }
  }

  async function handleMarkRead(notificationId: string) {
    try {
      await communicationsService.markNotificationAsRead(notificationId, teamId);
      await loadData();
      await onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar notificación.');
    }
  }

  async function handleMarkAllRead() {
    try {
      await communicationsService.markAllNotificationsAsRead(teamId);
      await loadData();
      await onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al marcar notificaciones.');
    }
  }

  const unreadCount = notifications.filter((n) => !n.leida).length;
  const filteredAnnouncements = announcements.filter((entry) => {
    if (filterTab === 'vigentes') {
      return entry.lifecycle === 'visible';
    }
    if (filterTab === 'borradores') {
      return entry.lifecycle === 'borrador' || entry.lifecycle === 'programado';
    }
    return entry.lifecycle === 'vencido' || entry.lifecycle === 'archivado';
  });

  if (loading) {
    return (
      <section className="panel-card" aria-busy="true">
        <p className="empty-hint">Cargando comunicaciones locales…</p>
      </section>
    );
  }

  return (
    <div className="page-stack">
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Anuncios locales del equipo</h2>
            <p className="label-muted">
              Alcance: dispositivo local. No se distribuye a cuentas externas ni push hasta Fase 4.
            </p>
          </div>
          {!showForm && (
            <button type="button" className="btn-primario" onClick={openNewForm}>
              Nuevo anuncio
            </button>
          )}
        </div>

        {error && (
          <div className="form-alert alert-error" role="alert">
            {error}
          </div>
        )}
        {feedback && (
          <div className="form-alert alert-info" role="status">
            {feedback}
          </div>
        )}

        {showForm && (
          <form className="form-stack sub-form" onSubmit={handleSubmit} noValidate>
            <h3>{editing ? 'Editar anuncio local' : 'Crear anuncio local'}</h3>

            {formErrors.length > 0 && (
              <div className="form-alert alert-error" role="alert">
                <ul>
                  {formErrors.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="ann-titulo">Título *</label>
              <input
                id="ann-titulo"
                className="input-control"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                maxLength={150}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="ann-contenido">Contenido *</label>
              <textarea
                id="ann-contenido"
                className="input-control"
                rows={4}
                value={contenido}
                onChange={(e) => setContenido(e.target.value)}
                required
              />
            </div>

            <div className="form-grid-3">
              <div className="form-field">
                <label htmlFor="ann-prioridad">Prioridad</label>
                <select
                  id="ann-prioridad"
                  className="input-control"
                  value={prioridad}
                  onChange={(e) => setPrioridad(e.target.value as AnnouncementPriority)}
                >
                  {ANNOUNCEMENT_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="ann-estado">Estado</label>
                <select
                  id="ann-estado"
                  className="input-control"
                  value={estado}
                  onChange={(e) => setEstado(e.target.value as AnnouncementState)}
                >
                  <option value="activo">Visible según fechas</option>
                  <option value="borrador">En preparación (borrador)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="ann-servicio">Servicio relacionado (opcional)</label>
                <select
                  id="ann-servicio"
                  className="input-control"
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                >
                  <option value="">Sin servicio vinculado</option>
                  {services.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.titulo} ({svc.fecha})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="ann-desde">Visible desde *</label>
                <input
                  id="ann-desde"
                  type="datetime-local"
                  className="input-control"
                  value={visibleDesde}
                  onChange={(e) => setVisibleDesde(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="ann-hasta">Expira en (opcional)</label>
                <input
                  id="ann-hasta"
                  type="datetime-local"
                  className="input-control"
                  value={visibleHasta}
                  onChange={(e) => setVisibleHasta(e.target.value)}
                />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn-primario" disabled={saving}>
                {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar anuncio'}
              </button>
              <button
                type="button"
                className="btn-secundario"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        <div className="badge-row" role="tablist" aria-label="Filtro de anuncios">
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'vigentes'}
            className={filterTab === 'vigentes' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
            onClick={() => setFilterTab('vigentes')}
          >
            Vigentes (
            {announcements.filter((a) => a.lifecycle === 'visible').length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'borradores'}
            className={filterTab === 'borradores' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
            onClick={() => setFilterTab('borradores')}
          >
            Borradores / programados (
            {announcements.filter(
              (a) => a.lifecycle === 'borrador' || a.lifecycle === 'programado',
            ).length}
            )
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'historial'}
            className={filterTab === 'historial' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
            onClick={() => setFilterTab('historial')}
          >
            Vencidos / archivados (
            {announcements.filter(
              (a) => a.lifecycle === 'vencido' || a.lifecycle === 'archivado',
            ).length}
            )
          </button>
        </div>

        {filteredAnnouncements.length === 0 ? (
          <p className="empty-hint">No hay anuncios en esta categoría.</p>
        ) : (
          <ul className="song-list">
            {filteredAnnouncements.map(({ announcement, lifecycle, expiringSoon, serviceTitle }) => (
              <li key={announcement.id} className="panel-card">
                <div className="panel-header">
                  <div>
                    <h3>{announcement.titulo}</h3>
                    <div className="badge-row">
                      <span
                        className={
                          announcement.prioridad === 'urgente'
                            ? 'badge-rojo'
                            : announcement.prioridad === 'importante'
                              ? 'badge-local'
                              : 'meta-pill'
                        }
                      >
                        {PRIORITY_LABELS[announcement.prioridad]}
                      </span>
                      <span className="meta-pill">{LIFECYCLE_LABELS[lifecycle]}</span>
                      {expiringSoon && <span className="badge-rojo">Próximo a vencer</span>}
                    </div>
                  </div>
                  <div className="form-actions">
                    {lifecycle !== 'archivado' ? (
                      <>
                        <button
                          type="button"
                          className="btn-secundario btn-compact"
                          onClick={() => openEditForm(announcement)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn-peligro btn-compact"
                          onClick={() => void handleArchive(announcement, true)}
                        >
                          Archivar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-secundario btn-compact"
                        onClick={() => void handleArchive(announcement, false)}
                      >
                        Restaurar a borrador
                      </button>
                    )}
                  </div>
                </div>

                <p>{announcement.contenido}</p>

                <div className="label-muted">
                  <span>
                    Visible desde {new Date(announcement.visible_desde).toLocaleString('es')}
                  </span>
                  {announcement.visible_hasta && (
                    <span>
                      {' · '}Expira {new Date(announcement.visible_hasta).toLocaleString('es')}
                    </span>
                  )}
                  {announcement.service_id && (
                    <span>
                      {' · '}Servicio: {serviceTitle ?? 'Servicio histórico'}
                    </span>
                  )}
                </div>

                {announcement.service_id && onNavigateToService && (
                  <div>
                    <button
                      type="button"
                      className="btn-secundario btn-compact"
                      onClick={() => onNavigateToService(announcement.service_id!)}
                    >
                      Ver servicio relacionado
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel-card" aria-labelledby="notif-heading">
        <div className="panel-header">
          <div>
            <h2 id="notif-heading">
              Bandeja de notificaciones locales ({unreadCount} sin leer)
            </h2>
            <p className="label-muted">
              Notificaciones internas del equipo local en este dispositivo. No sustituyen avisos
              push ni entrega remota por integrante.
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => void handleMarkAllRead()}
            >
              Marcar todas como leídas
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <p className="empty-hint">
            Todavía no hay notificaciones locales registradas para este equipo.
          </p>
        ) : (
          <ul className="song-list">
            {notifications.map((notif) => (
              <li
                key={notif.id}
                className={notif.leida ? 'panel-card' : 'panel-card notif-unread'}
              >
                <div className="panel-header">
                  <div>
                    <strong>{notif.titulo}</strong>
                    <p className="label-muted">{notif.mensaje}</p>
                    <span className="label-muted">
                      {new Date(notif.created_at).toLocaleString('es')} ·{' '}
                      {notif.leida ? 'Leída' : 'Sin leer'}
                    </span>
                  </div>
                  <div className="form-actions">
                    {notif.referencia_tipo === 'service' &&
                      notif.referencia_id &&
                      onNavigateToService && (
                        <button
                          type="button"
                          className="btn-secundario btn-compact"
                          onClick={() => onNavigateToService(notif.referencia_id!)}
                        >
                          Ir al servicio
                        </button>
                      )}
                    {!notif.leida && (
                      <button
                        type="button"
                        className="btn-primario btn-compact"
                        onClick={() => void handleMarkRead(notif.id)}
                      >
                        Marcar como leída
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
