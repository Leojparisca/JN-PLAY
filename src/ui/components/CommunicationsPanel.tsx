import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { requireRateLimit } from '../../domain/rateLimit';
import {
  AnnouncementView,
  createCommunicationsService,
} from '../../application/communicationsService';
import { DomainValidationError } from '../../application/workspaceService';
import { AnnouncementCard } from './AnnouncementCard';
import { Membership } from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import {
  ANNOUNCEMENT_PRIORITIES,
  Announcement,
  AnnouncementPriority,
  AnnouncementState,
  Notification,
  Service,
} from '../../domain/models';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  FormSection,
  InlineNotice,
  ListRow,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  SelectField,
  Surface,
  TextAreaField,
  TextField,
} from '../design-system';

interface CommunicationsPanelProps {
  membership?: Membership | null;
  gateway?: RemoteBackendGateway | null;
  memberCount?: number;
  authors?: Record<string, string>;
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
  membership = null, gateway = null, memberCount = 0, authors = {},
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
  const [categoria, setCategoria] = useState<NonNullable<Announcement['categoria']>>('general');
  const [visibleDesde, setVisibleDesde] = useState(() => toLocalDateTimeInput());
  const [visibleHasta, setVisibleHasta] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const hasLoadedRef = useRef(false);

  const loadData = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      await communicationsService.syncScheduledVisibleNotifications(teamId);
      const [annList, notifList] = await Promise.all([
        communicationsService.listAnnouncements(teamId),
        communicationsService.listNotifications(teamId),
      ]);
      setAnnouncements(annList);
      setNotifications(notifList);
      hasLoadedRef.current = true;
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
    setCategoria('general');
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
    setCategoria(item.categoria ?? 'general');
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
    if (saving) return;
    setSaving(true);
    setFormErrors([]);
    setFeedback(null);

    const payload = {
      categoria,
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
        requireRateLimit('announcement', teamId, 10000);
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
    return <LoadingState label="Cargando comunicaciones locales…" />;
  }

  return (
    <div className="page-stack">
      <Surface variant="elevated" className="form-stack">
        <SectionHeader
          title="Anuncios locales del equipo"
          subtitle="Alcance: dispositivo local. Al conectar cuenta remota se sincronizan los cambios permitidos."
          action={
            !showForm ? (
              <Button variant="primary" size="sm" onClick={openNewForm}>
                Nuevo anuncio
              </Button>
            ) : undefined
          }
        />

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}
        {feedback && (
          <InlineNotice tone="info" role="status">
            {feedback}
          </InlineNotice>
        )}

        {showForm && (
          <form className="form-stack sub-form" onSubmit={handleSubmit} noValidate>
            <FormSection title={editing ? 'Editar anuncio local' : 'Crear anuncio local'}>
              {formErrors.length > 0 && (
                <InlineNotice tone="danger" role="alert">
                  <ul className="mmw-error-list">
                    {formErrors.map((msg) => (
                      <li key={msg}>{msg}</li>
                    ))}
                  </ul>
                </InlineNotice>
              )}

              <TextField
                id="ann-titulo"
                label="Título"
                required
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                maxLength={150}
              />

              <TextAreaField
                id="ann-contenido"
                label="Contenido"
                required
                rows={4}
                value={contenido}
                onChange={(e) => setContenido(e.target.value)}
              />

              <div className="form-grid-3">
                <SelectField id="ann-categoria" label="Categoría" value={categoria} onChange={e => setCategoria(e.target.value as typeof categoria)}>
                  {['general','ensayo','uniforme','urgente'].map(c => <option key={c} value={c}>{c}</option>)}
                </SelectField>
                <SelectField
                  id="ann-prioridad"
                  label="Prioridad"
                  value={prioridad}
                  onChange={(e) => setPrioridad(e.target.value as AnnouncementPriority)}
                >
                  {ANNOUNCEMENT_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </SelectField>

                <SelectField
                  id="ann-estado"
                  label="Estado"
                  value={estado}
                  onChange={(e) => setEstado(e.target.value as AnnouncementState)}
                >
                  <option value="activo">Visible según fechas</option>
                  <option value="borrador">En preparación (borrador)</option>
                </SelectField>

                <SelectField
                  id="ann-servicio"
                  label="Servicio relacionado (opcional)"
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                >
                  <option value="">Sin servicio vinculado</option>
                  {services.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.titulo} ({svc.fecha})
                    </option>
                  ))}
                </SelectField>
              </div>

              <div className="form-grid-2">
                <TextField
                  id="ann-desde"
                  label="Visible desde"
                  required
                  type="datetime-local"
                  value={visibleDesde}
                  onChange={(e) => setVisibleDesde(e.target.value)}
                />

                <TextField
                  id="ann-hasta"
                  label="Expira en (opcional)"
                  type="datetime-local"
                  value={visibleHasta}
                  onChange={(e) => setVisibleHasta(e.target.value)}
                />
              </div>

              <div className="form-actions">
                <Button type="submit" variant="primary" loading={saving}>
                  {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar anuncio'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setShowForm(false);
                    setEditing(null);
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </FormSection>
          </form>
        )}

        <SegmentedControl<'vigentes' | 'borradores' | 'historial'>
          asTabs
          label="Filtro de anuncios"
          value={filterTab}
          onChange={setFilterTab}
          options={[
            {
              value: 'vigentes',
              label: `Vigentes (${announcements.filter((a) => a.lifecycle === 'visible').length})`,
            },
            {
              value: 'borradores',
              label: `Borradores / programados (${
                announcements.filter(
                  (a) => a.lifecycle === 'borrador' || a.lifecycle === 'programado',
                ).length
              })`,
            },
            {
              value: 'historial',
              label: `Vencidos / archivados (${
                announcements.filter(
                  (a) => a.lifecycle === 'vencido' || a.lifecycle === 'archivado',
                ).length
              })`,
            },
          ]}
        />

        {filteredAnnouncements.length === 0 ? (
          <EmptyState
            title="Sin anuncios en esta vista"
            description="No hay anuncios en esta categoría."
          />
        ) : (
          <ul className="mmw-list">
            {filteredAnnouncements.map(({ announcement, lifecycle, expiringSoon, serviceTitle }) => (
              <ListRow
                key={announcement.id}
                title={<AnnouncementCard announcement={announcement} member={membership} gateway={gateway} total={memberCount}
                  author={authors[announcement.creado_por ?? '']} />}
                meta={
                  <div className="form-stack">
                    <div className="badge-row">
                      <Chip
                        tone={
                          announcement.prioridad === 'urgente'
                            ? 'danger'
                            : announcement.prioridad === 'importante'
                              ? 'accent'
                              : 'neutral'
                        }
                      >
                        {PRIORITY_LABELS[announcement.prioridad]}
                      </Chip>
                      <Chip>{LIFECYCLE_LABELS[lifecycle]}</Chip>
                      {expiringSoon && <Chip tone="danger">Próximo a vencer</Chip>}
                    </div>
                    <span className="label-muted num">
                      Visible desde {new Date(announcement.visible_desde).toLocaleString('es')}
                      {announcement.visible_hasta &&
                        ` · Expira ${new Date(announcement.visible_hasta).toLocaleString('es')}`}
                      {announcement.service_id &&
                        ` · Servicio: ${serviceTitle ?? 'Servicio histórico'}`}
                    </span>
                  </div>
                }
                trailing={
                  <div className="detail-actions">
                    {announcement.service_id && onNavigateToService && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onNavigateToService(announcement.service_id!)}
                      >
                        Ver servicio relacionado
                      </Button>
                    )}
                    {lifecycle !== 'archivado' ? (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditForm(announcement)}
                        >
                          Editar
                        </Button>
                        <button
                          type="button"
                          className="jn-icon-bare jn-icon-bare--danger"
                          aria-label="Archivar"
                          title="Archivar anuncio"
                          onClick={() => void handleArchive(announcement, true)}
                        >
                          <AppIcon name="archive" size={18} />
                        </button>
                      </>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleArchive(announcement, false)}
                      >
                        Restaurar a borrador
                      </Button>
                    )}
                  </div>
                }
              />
            ))}
          </ul>
        )}
      </Surface>

      <Surface variant="elevated" className="form-stack">
        <section aria-labelledby="notif-heading" className="form-stack">
          <div className="panel-header">
            <div>
              <h2 id="notif-heading">
                Bandeja de notificaciones locales ({unreadCount} sin leer)
              </h2>
              <p className="label-muted">
                Notificaciones internas del equipo local en este dispositivo.
              </p>
            </div>
            {unreadCount > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleMarkAllRead()}
              >
                Marcar todas como leídas
              </Button>
            )}
          </div>

          {notifications.length === 0 ? (
            <EmptyState
              title="Bandeja vacía"
              description="Todavía no hay notificaciones locales registradas para este equipo."
            />
          ) : (
            <ul className="mmw-list">
              {notifications.map((notif) => (
                <ListRow
                  key={notif.id}
                  selected={!notif.leida}
                  title={notif.titulo}
                  subtitle={notif.mensaje}
                  meta={
                    <span className="num">
                      {new Date(notif.created_at).toLocaleString('es')} ·{' '}
                      {notif.leida ? 'Leída' : 'Sin leer'}
                    </span>
                  }
                  trailing={
                    <div className="detail-actions">
                      {notif.referencia_tipo === 'service' &&
                        notif.referencia_id &&
                        onNavigateToService && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onNavigateToService(notif.referencia_id!)}
                          >
                            Ir al servicio
                          </Button>
                        )}
                      {!notif.leida && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleMarkRead(notif.id)}
                        >
                          Marcar como leída
                        </Button>
                      )}
                    </div>
                  }
                />
              ))}
            </ul>
          )}
        </section>
      </Surface>
    </div>
  );
}
