import { registerParticipationFromUI } from '../../application/participationActions';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAgendaService } from '../../application/agendaService';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { createSetlistService } from '../../application/setlistService';
import { createTeamService } from '../../application/teamService';
import {
  buildMonthGrid,
  formatDisplayDate,
  formatLocalIsoDate,
  getMonthLabel,
  shiftMonth,
} from '../../domain/agendaDates';
import {
  getMondayOfWeekIso,
  getSundayOfWeekIso,
  shiftWeekIso,
} from '../../domain/homeInsights';
import {
  MUSICAL_FUNCTION_PRESETS,
  getMusicalFunctionIcon,
} from '../../domain/musicalFunctions';
import {
  WeeklyScheduleExportItem,
  formatWeeklyScheduleWhatsApp,
  getServicesInWeek,
} from '../../domain/weeklyScheduleExport';
import {
  AssignmentStatus,
  Membership,
  ParticipationResponse,
  SERVICE_EVENT_TYPES,
  SERVICE_STATUSES,
  Service,
  ServiceEventType,
  ServiceStatus,
  ServiceWithDetails,
  SetlistVersion,
  Team,
  TeamMemberDetails,
} from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import {
  ServiceInput,
  computeServiceFunctionCoverage,
} from '../../domain/teamAndServiceValidation';
import { SetlistListSummary } from '../../infrastructure/idb/setlistRepository';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { ServiceForm } from '../components/ServiceForm';
import { TeamActivityPanel } from '../components/TeamActivityPanel';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';
import { VestimentaBlock } from '../components/VestimentaBlock';
import { SkeletonList } from '../components/SkeletonList';
import { EventShowcaseCard } from '../components/EventShowcaseCard';
import { downloadOrShareWeeklyScheduleImage } from '../utils/weeklyScheduleImage';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  InlineNotice,
  OverlayDialog,
  PageHeader,
  SectionHeader,
  SelectField,
  Surface,
  TextField,
  UnderlineTabs,
  UserAvatar,
} from '../design-system';

type ParticipantAreaKey = 'voces' | 'banda' | 'equipo';

const PARTICIPANT_AREA_LABELS: Record<ParticipantAreaKey, string> = {
  voces: 'Voces',
  banda: 'Banda',
  equipo: 'Dirección y Equipo',
};

function classifyParticipantArea(funcionMusical: string, rol?: string | null): ParticipantAreaKey {
  const fn = funcionMusical.toLowerCase();
  if (
    /voz|vocal|coro|cantante|soprano|contralto|alto|tenor|bar[ií]tono|adoraci[oó]n|alabanza/.test(
      fn,
    )
  ) {
    return 'voces';
  }
  if (
    /piano|teclado|guitarra|bajo|bater[ií]a|percusi[oó]n|viol[ií]n|saxo|trompeta|caj[oó]n|synth|sintetizador|secuencia|track|pad|ac[uú]stic|el[eé]ctric|m[uú]sico/.test(
      fn,
    )
  ) {
    return 'banda';
  }
  if (rol === 'cantante') return 'voces';
  if (rol === 'musico') return 'banda';
  return 'equipo';
}

type AgendaService = ReturnType<typeof createAgendaService>;
type TeamService = ReturnType<typeof createTeamService>;
type SetlistService = ReturnType<typeof createSetlistService>;

type AgendaViewMode =
  | { mode: 'agenda' }
  | { mode: 'create' }
  | { mode: 'edit'; serviceId: string }
  | { mode: 'detail'; serviceId: string };

interface AgendaPageProps {
  monthRequest?: number;
  dbName?: string;
  requestedServiceId?: string | null;
  onServiceOpened?: () => void;
  activeTeam: Team | null;
  agendaService: AgendaService;
  teamService: TeamService;
  setlistService: SetlistService;
  authService?: ReturnType<typeof createAuthAndGovernanceService>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  activeRemoteMembership?: Membership | null;
  onPendingChange: () => Promise<void>;
  onOpenStageMode: (versionId: string) => void;
  onGoHome: () => void;
}

const EVENT_LABELS: Record<ServiceEventType, string> = {
  servicio: 'Servicio',
  ensayo: 'Ensayo',
  evento_especial: 'Evento especial',
};

const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  planificado: 'Programado',
  confirmado: 'Confirmado',
  en_curso: 'En curso',
  finalizado: 'Completado',
  cancelado: 'Cancelado',
};

const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  pendiente: 'Pendiente de respuesta',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
  tentativa: 'Disponibilidad tentativa',
  cancelada_admin: 'Cancelada',
};

const RESPONSE_LABELS: Record<ParticipationResponse, string> = {
  aceptado: 'Aceptado',
  rechazado: 'Rechazado',
  disponible_tentativa: 'Disponible tentativa',
};

export const AgendaPage = ({
  monthRequest = 0,
  dbName = DEFAULT_DB_NAME,
  requestedServiceId,
  onServiceOpened,
  activeTeam,
  agendaService,
  teamService,
  setlistService,
  authService,
  gateway = null,
  isOnline = true,
  activeRemoteMembership = null,
  onPendingChange,
  onOpenStageMode,
  onGoHome,
}: AgendaPageProps) => {
  const canManageServices =
    !activeRemoteMembership ||
    canPerformPermissionAction('service:write', { membership: activeRemoteMembership });
  const canAssignServices =
    !activeRemoteMembership ||
    canPerformPermissionAction('service:assign', { membership: activeRemoteMembership });
  const canDeleteServices = canPerformPermissionAction('service:delete', { membership: activeRemoteMembership });
  const [view, setView] = useState<AgendaViewMode>({ mode: 'agenda' });
  const openedRequest = useRef<string | null>(null);
  const [agendaTab, setAgendaTab] = useState<'calendario' | 'cronologica' | 'semana'>('calendario');
  useEffect(() => {
    if (!monthRequest) return;
    setView({ mode: 'agenda' });
    setAgendaTab('calendario');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [monthRequest]);
  const [weekMondayIso, setWeekMondayIso] = useState<string>(() =>
    getMondayOfWeekIso(formatLocalIsoDate(new Date())),
  );
  const [weeklyMotto, setWeeklyMotto] = useState('');
  const [weeklyItems, setWeeklyItems] = useState<WeeklyScheduleExportItem[]>([]);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [copiedWhatsAppText, setCopiedWhatsAppText] = useState<string | null>(null);
  const [copiedWhatsAppRecently, setCopiedWhatsAppRecently] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [members, setMembers] = useState<TeamMemberDetails[]>([]);
  const [setlists, setSetlists] = useState<SetlistListSummary[]>([]);
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const today = useMemo(() => new Date(), []);
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth0, setCalMonth0] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(() => formatLocalIsoDate(today));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Detail state
  const [activeService, setActiveService] = useState<ServiceWithDetails | null>(null);
  const [linkedSetlistName, setLinkedSetlistName] = useState<string | null>(null);
  const [linkedVersion, setLinkedVersion] = useState<SetlistVersion | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // Assignment form state
  const [assignMemberId, setAssignMemberId] = useState('');
  const [assignFunction, setAssignFunction] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [responseCommentByAssignment, setResponseCommentByAssignment] = useState<
    Record<string, string>
  >({});
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const loadAgendaData = useCallback(async () => {
    if (!activeTeam) {
      setServices([]);
      setMembers([]);
      setSetlists([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const [svcList, memberList, setlistList] = await Promise.all([
        agendaService.listServices(activeTeam.id, {
          tipoEvento: typeFilter ? (typeFilter as ServiceEventType) : undefined,
          estado: statusFilter ? (statusFilter as ServiceStatus) : undefined,
        }),
        teamService.listMembers(activeTeam.id, { includeArchived: false }),
        setlistService.listSetlists(activeTeam.id, { includeArchived: true }),
      ]);
      setServices(svcList);
      setMembers(memberList);
      setSetlists(setlistList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar la agenda.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, agendaService, setlistService, statusFilter, teamService, typeFilter]);

  const loadServiceDetail = useCallback(
    async (serviceId: string) => {
      if (!activeTeam) return;
      try {
        setLoading(true);
        setError(null);
        const [details, memberList] = await Promise.all([
          agendaService.getServiceDetails(serviceId, activeTeam.id),
          teamService.listMembers(activeTeam.id, { includeArchived: false }),
        ]);
        if (!details) {
          setActiveService(null);
          setView({ mode: 'agenda' });
          return;
        }
        setActiveService(details);
        setMembers(memberList);
        if (memberList.length > 0 && !assignMemberId) {
          setAssignMemberId(memberList[0].membership.id);
        }
        if (
          details.service.funciones_requeridas.length > 0 &&
          !assignFunction
        ) {
          setAssignFunction(details.service.funciones_requeridas[0].funcion);
        }

        if (details.service.setlist_id) {
          const sDetails = await setlistService.getSetlistDetails(
            details.service.setlist_id,
            activeTeam.id,
          );
          setLinkedSetlistName(sDetails?.setlist.nombre ?? null);
        } else {
          setLinkedSetlistName(null);
        }

        if (details.service.setlist_version_id) {
          const vDetails = await setlistService.getVersionDetails(
            details.service.setlist_version_id,
            activeTeam.id,
          );
          setLinkedVersion(vDetails?.version ?? null);
        } else {
          setLinkedVersion(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al abrir el servicio.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, agendaService, assignFunction, assignMemberId, setlistService, teamService],
  );

  useEffect(() => {
    setView({ mode: 'agenda' });
    setActiveService(null);
  }, [activeTeam?.id]);

  useEffect(() => {
    if (!requestedServiceId) { openedRequest.current = null; return; }
    if (!activeTeam || openedRequest.current === requestedServiceId) return;
    openedRequest.current = requestedServiceId;
    setView({ mode: 'detail', serviceId: requestedServiceId });
    void loadServiceDetail(requestedServiceId);
    onServiceOpened?.();
  }, [requestedServiceId, activeTeam, loadServiceDetail, onServiceOpened]);

  useEffect(() => {
    if (view.mode === 'agenda' || view.mode === 'create' || view.mode === 'edit') {
      void loadAgendaData();
    }
  }, [loadAgendaData, view.mode]);

  useEffect(() => {
    if (!activeTeam || agendaTab !== 'semana' || view.mode !== 'agenda') {
      return;
    }
    let cancelled = false;
    const weekServices = getServicesInWeek(services, weekMondayIso);
    setWeeklyLoading(true);
    void (async () => {
      try {
        const items = await Promise.all(
          weekServices.map(async (svc) => {
            const details = await agendaService.getServiceDetails(svc.id, activeTeam.id);
            let songs: string[] = [];
            if (svc.setlist_version_id) {
              const vDetails = await setlistService.getVersionDetails(
                svc.setlist_version_id,
                activeTeam.id,
              );
              songs = (vDetails?.items ?? []).map(
                (it) => it.snapshot_contenido_musical.song_titulo,
              );
            }
            return {
              service: svc,
              assignments: details?.assignments ?? [],
              songs,
            } satisfies WeeklyScheduleExportItem;
          }),
        );
        if (!cancelled) {
          setWeeklyItems(items);
        }
      } catch {
        if (!cancelled) {
          setWeeklyItems([]);
        }
      } finally {
        if (!cancelled) {
          setWeeklyLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTeam, agendaService, agendaTab, services, setlistService, view.mode, weekMondayIso]);

  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.membership.id, m.user.nombre])),
    [members],
  );

  const monthCells = useMemo(() => buildMonthGrid(calYear, calMonth0), [calMonth0, calYear]);

  const servicesByDate = useMemo(() => {
    const map = new Map<string, Service[]>();
    for (const s of services) {
      const existing = map.get(s.fecha) ?? [];
      existing.push(s);
      map.set(s.fecha, existing);
    }
    return map;
  }, [services]);

  if (!activeTeam) {
    return (
      <div className="page-stack">
        <header className="page-header">
          <h1>Agenda</h1>
        </header>
        <section className="panel-card">
          <p className="empty-hint">
            Selecciona o crea un equipo local en Inicio para gestionar su agenda y servicios.
          </p>
          <button type="button" className="btn-primario" onClick={onGoHome}>
            Ir a Inicio
          </button>
        </section>
      </div>
    );
  }

  const openDetail = async (serviceId: string) => {
    setError(null);
    setStatusMessage(null);
    setConfirmCancel(false);
    setCancelReason('');
    await loadServiceDetail(serviceId);
    setView({ mode: 'detail', serviceId });
  };

  const handleCreateService = async (input: Omit<ServiceInput, 'team_id'>) => {
    const created = await agendaService.createService({ ...input, team_id: activeTeam.id });
    await Promise.all([loadAgendaData(), onPendingChange(), loadServiceDetail(created.id)]);
    setStatusMessage('Servicio guardado localmente en IndexedDB.');
    setView({ mode: 'detail', serviceId: created.id });
  };

  const handleUpdateService = async (
    serviceId: string,
    input: Omit<ServiceInput, 'team_id'>,
  ) => {
    await agendaService.updateService(serviceId, activeTeam.id, input);
    await Promise.all([loadAgendaData(), onPendingChange(), loadServiceDetail(serviceId)]);
    setStatusMessage('Cambios del servicio guardados en IndexedDB.');
    setView({ mode: 'detail', serviceId });
  };

  const handleDeleteService = async () => {
    if (!activeService || !canDeleteServices) return;
    try {
      await agendaService.deleteService(activeService.service.id, activeTeam.id);
      setConfirmDelete(false);
      setActiveService(null);
      setView({ mode: 'agenda' });
      await Promise.all([loadAgendaData(), onPendingChange()]);
      setStatusMessage('Servicio eliminado permanentemente.');
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo eliminar el servicio.'); }
  };

  const handleCancelService = async () => {
    if (!activeService) return;
    setError(null);
    try {
      if (activeRemoteMembership && authService) {
        await authService.cancelServiceOfficialRemote(gateway, isOnline, {
          serviceId: activeService.service.id,
          expectedRevision: activeService.service.revision,
          motivo: cancelReason,
          actorMembership: activeRemoteMembership,
        });
      } else {
        await agendaService.cancelService(activeService.service.id, activeTeam.id, cancelReason);
      }
      await Promise.all([
        loadServiceDetail(activeService.service.id),
        loadAgendaData(),
        onPendingChange(),
      ]);
      setConfirmCancel(false);
      setCancelReason('');
      setStatusMessage(
        'Servicio cancelado. Se conservó el historial de asignaciones/respuestas y no se alteró el setlist.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar el servicio.');
    }
  };

  const handleCreateAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeService) return;
    setError(null);
    try {
      await agendaService.createAssignment({
        service_id: activeService.service.id,
        team_id: activeTeam.id,
        membership_id: assignMemberId,
        funcion_musical: assignFunction,
        notas: assignNotes || undefined,
      });
      setAssignNotes('');
      await Promise.all([loadServiceDetail(activeService.service.id), onPendingChange()]);
      setStatusMessage('Asignación registrada en IndexedDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la asignación.');
    }
  };

  const handleRegisterParticipation = async (
    assignmentId: string,
    membershipId: string,
    respuesta: ParticipationResponse,
  ) => {
    if (!activeService) return;
    setError(null);
    try {
      await registerParticipationFromUI(agendaService, {
        assignmentId,
        serviceId: activeService.service.id,
        teamId: activeTeam.id,
        membershipId,
        respuesta,
        comentario: responseCommentByAssignment[assignmentId],
      });
      setResponseCommentByAssignment((prev) => ({ ...prev, [assignmentId]: '' }));
      await Promise.all([loadServiceDetail(activeService.service.id), onPendingChange()]);
      setStatusMessage('Respuesta registrada en el historial de participación.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la respuesta.');
    }
  };

  if (view.mode === 'create') {
    return (
      <div className="page-stack">
        <ServiceForm
          teamId={activeTeam.id}
          initialDate={selectedDate}
          members={members}
          setlists={setlists}
          setlistService={setlistService}
          onSubmit={handleCreateService}
          onCancel={() => setView({ mode: 'agenda' })}
        />
      </div>
    );
  }

  if (view.mode === 'edit' && activeService && activeService.service.id === view.serviceId) {
    return (
      <div className="page-stack">
        <ServiceForm
          teamId={activeTeam.id}
          initialService={activeService.service}
          members={members}
          setlists={setlists}
          setlistService={setlistService}
          onSubmit={(data) => handleUpdateService(activeService.service.id, data)}
          onCancel={() => setView({ mode: 'detail', serviceId: activeService.service.id })}
        />
      </div>
    );
  }

  if (view.mode === 'detail') {
    if (!activeService || activeService.service.id !== view.serviceId) {
      return (
        <div className="page-stack">
          <SkeletonList rows={4} label="Cargando detalle del servicio…" />
        </div>
      );
    }

    const svc = activeService.service;
    const isCanceled = svc.estado === 'cancelado';
    const coverage = computeServiceFunctionCoverage(
      svc,
      activeService.assignments.map((a) => a.assignment),
    );

    return (
      <div className="page-stack">
        <div className="st-sticky-detail-bar">
          <button
            type="button"
            className="st-back-link"
            aria-label="← Volver a la agenda"
            onClick={() => setView({ mode: 'agenda' })}
          >
            <AppIcon name="arrow_back" size={18} />
            <span>Volver a la agenda</span>
          </button>
          <div className="detail-actions" style={{ gap: 2 }}>
            {!isCanceled && canManageServices && (
              <>
                <button
                  type="button"
                  className="jn-icon-bare"
                  aria-label="Editar servicio"
                  title="Editar servicio"
                  onClick={() => setView({ mode: 'edit', serviceId: svc.id })}
                >
                  <AppIcon name="edit" size={20} />
                </button>
                <button
                  type="button"
                  className="jn-icon-bare jn-icon-bare--danger"
                  disabled={Boolean(activeRemoteMembership && !isOnline)}
                  aria-label={
                    activeRemoteMembership ? 'Cancelar servicio (en línea)' : 'Cancelar servicio'
                  }
                  title={
                    activeRemoteMembership && !isOnline
                      ? 'La cancelación oficial exige conexión a Internet.'
                      : activeRemoteMembership
                        ? 'Cancelar servicio (en línea)'
                        : 'Cancelar servicio'
                  }
                  onClick={() => setConfirmCancel(true)}
                >
                  <AppIcon name="close" size={20} />
                </button>
              </>
            )}
            {canDeleteServices && (
              <button
                type="button"
                className="jn-icon-bare jn-icon-bare--danger"
                aria-label="Eliminar servicio"
                title="Eliminar servicio"
                onClick={() => setConfirmDelete(true)}
              >
                <AppIcon name="trash" size={20} />
              </button>
            )}
          </div>
        </div>

        <OverlayDialog open={confirmDelete} title="Eliminar servicio" onClose={() => setConfirmDelete(false)}>
          <div className="form-stack">
            <p>Esta acción eliminará el servicio y sus asignaciones de forma permanente.</p>
            <div className="form-actions">
              <Button variant="danger" onClick={() => void handleDeleteService()}>Eliminar permanentemente</Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Volver</Button>
            </div>
          </div>
        </OverlayDialog>

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        {statusMessage && (
          <InlineNotice tone="info" role="status">
            {statusMessage}
          </InlineNotice>
        )}

        {isCanceled && (
          <InlineNotice tone="danger" title="Servicio cancelado · Historial conservado" role="status">
            <p>
              Las convocatorias y respuestas permanecen visibles como registro histórico, pero ya no
              constituyen compromisos vigentes. El setlist y su versión asociada no fueron alterados.
            </p>
            {svc.motivo_cancelacion && <p>Motivo: {svc.motivo_cancelacion}</p>}
          </InlineNotice>
        )}

        <OverlayDialog
          open={confirmCancel}
          title="Confirmar cancelación"
          onClose={() => setConfirmCancel(false)}
        >
          <div className="form-stack">
            <p>
              <strong>¿Cancelar "{svc.titulo}"?</strong> Se conservarán sus asignaciones y
              respuestas y no se modificará el setlist asociado.
            </p>
            <TextField
              id="cancel-reason"
              label="Motivo de cancelación (opcional)"
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            <div className="form-actions">
              <Button variant="danger" onClick={() => void handleCancelService()}>
                Confirmar cancelación
              </Button>
              <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
                Volver
              </Button>
            </div>
          </div>
        </OverlayDialog>

        <EventShowcaseCard
          eventType={svc.tipo_evento}
          canceled={isCanceled}
          size="hero"
          headingLevel="h2"
          eyebrow={EVENT_LABELS[svc.tipo_evento]}
          title={svc.titulo}
          ariaLabel="Resumen del servicio"
          badge={
            <Chip tone={isCanceled ? 'danger' : 'accent'}>
              {SERVICE_STATUS_LABELS[svc.estado]}
            </Chip>
          }
          meta={
            <span className="st-mono">
              {formatDisplayDate(svc.fecha)} · {svc.hora_inicio}
              {svc.hora_fin ? ` – ${svc.hora_fin}` : ''}
              {svc.ubicacion ? ` · ${svc.ubicacion}` : ''}
            </span>
          }
          ctaLabel={
            linkedVersion
              ? `Abrir versión v${linkedVersion.numero_version} en Modo escenario`
              : undefined
          }
          onCtaClick={linkedVersion ? () => onOpenStageMode(linkedVersion.id) : undefined}
          secondaryCtaLabel={
            linkedVersion ? `Ver equipo (${activeService.assignments.length})` : undefined
          }
          onSecondaryCtaClick={
            linkedVersion
              ? () => {
                  const el = document.getElementById('agenda-assignments-section');
                  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              : undefined
          }
        />

        <section className="jn-details-card" aria-label="Detalles del servicio">
          <span className="jn-details-heading">Detalles</span>
          <div className="jn-details-grid">
            <div className="jn-details-col">
              <span className="jn-micro-label">Responsable</span>
              <div className="jn-details-person">
                {activeService.responsable && (
                  <UserAvatar
                    name={activeService.responsable.user.nombre}
                    avatarUrl={
                      activeService.responsable.user.avatar_url ??
                      activeService.responsable.user.imagen_perfil
                    }
                    gateway={gateway}
                    online={isOnline}
                    size="sm"
                  />
                )}
                <span className="jn-details-value">
                  {activeService.responsable?.user.nombre ?? 'Sin asignar'}
                </span>
              </div>
            </div>
            <div className="jn-details-col jn-details-col--divided">
              <span className="jn-micro-label">Setlist</span>
              <span className="jn-details-value">{linkedSetlistName || 'Ninguno'}</span>
              {linkedVersion && (
                <span className="jn-version-dot">
                  <span className="jn-version-dot-mark" aria-hidden="true" />
                  <span>
                    v{linkedVersion.numero_version}{' '}
                    {linkedVersion.estado_publicacion === 'instantanea_local' ? 'Local' : 'Oficial'}
                  </span>
                </span>
              )}
            </div>
          </div>

          {svc.descripcion && <p className="jn-details-copy">{svc.descripcion}</p>}
          {svc.notas && <p className="jn-details-copy jn-details-copy--muted">{svc.notas}</p>}

          <VestimentaBlock vestimenta={svc.vestimenta} />
        </section>

        {activeRemoteMembership && (
          <TeamActivityPanel
            dbName={dbName}
            member={activeRemoteMembership}
            services={services}
            serviceId={svc.id}
            mode="attendance"
            onChanged={onPendingChange}
          />
        )}
        {activeRemoteMembership && (
          <TeamActivityPanel
            dbName={dbName}
            member={activeRemoteMembership}
            services={services}
            serviceId={svc.id}
            mode="practice"
            onChanged={onPendingChange}
          />
        )}

        <section className="jn-coverage-section">
          <div className="jn-coverage-head">
            <h2>Cobertura</h2>
            {coverage.length > 0 && (
              <span className="jn-coverage-count">
                {coverage.length} {coverage.length === 1 ? 'puesto' : 'puestos'}
              </span>
            )}
          </div>
          {coverage.length === 0 ? (
            <p className="empty-hint">
              No hay funciones requeridas definidas para este servicio. Edita el servicio para
              agregar puestos necesarios.
            </p>
          ) : (
            <ul className="jn-coverage-list" aria-label="Cobertura de funciones requeridas">
              {coverage.map((c) => {
                const statusTone =
                  c.sinConfirmar === 0 && !isCanceled
                    ? 'confirmed'
                    : c.sinAsignar > 0 || isCanceled
                      ? 'declined'
                      : 'pending';
                const statusText = isCanceled
                  ? 'Servicio cancelado'
                  : c.sinConfirmar === 0
                    ? 'Cubierta'
                    : c.sinAsignar > 0
                      ? `Faltan ${c.sinAsignar} por asignar`
                      : `Faltan ${c.sinConfirmar} por confirmar`;
                return (
                  <li key={c.slotId} className="jn-coverage-tile">
                    <div className="jn-coverage-left">
                      <span className="jn-coverage-icon" aria-hidden="true">
                        <AppIcon name={getMusicalFunctionIcon(c.funcion)} size={20} />
                      </span>
                      <div className="jn-coverage-info">
                        <span className="jn-coverage-role">{c.funcion}</span>
                        <span className="jn-coverage-sub">
                          {c.confirmados}/{c.requeridos} confirmados
                          {c.pendientesOTentativos > 0
                            ? ' · esperando respuesta'
                            : c.sinAsignar > 0
                              ? ` · ${c.sinAsignar} sin asignar`
                              : ''}
                        </span>
                      </div>
                    </div>
                    <span className="jn-coverage-status">
                      <span
                        className={`onstage-status-dot onstage-status-dot--${statusTone}`}
                        aria-hidden="true"
                      />
                      <span>{statusText}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title={`Asignaciones y participación (${activeService.assignments.length})`}
          />

          
          {activeService.assignments.length > 0 &&
            (() => {
                const activeList = activeService.assignments.filter(
                  (item) => item.assignment.estado !== 'cancelada_admin',
                );
                const confirmedCount = activeList.filter(
                  (item) => item.assignment.estado === 'aceptada',
                ).length;
                const allConfirmed =
                  !isCanceled && activeList.length > 0 && confirmedCount === activeList.length;
                const grouped: Record<ParticipantAreaKey, typeof activeService.assignments> = {
                  voces: [],
                  banda: [],
                  equipo: [],
                };
                for (const item of activeService.assignments) {
                  const area = classifyParticipantArea(
                    item.assignment.funcion_musical,
                    item.member.membership.rol,
                  );
                  grouped[area].push(item);
                }
                const visibleAreas = (['voces', 'banda', 'equipo'] as ParticipantAreaKey[]).filter(
                  (key) => grouped[key].length > 0,
                );
                return (
                  <div
                    id="agenda-assignments-section"
                    className="onstage-participants-block"
                    aria-label="Resumen de participantes por área"
                  >
                    <div className="onstage-participants-head">
                      <h3 className="onstage-participants-title">Participantes por área</h3>
                      <Chip tone={allConfirmed ? 'success' : 'accent'}>
                        {isCanceled
                          ? 'Servicio cancelado'
                          : allConfirmed
                            ? 'Todos confirmados'
                            : `${confirmedCount}/${activeList.length} confirmados`}
                      </Chip>
                    </div>
                    <div className="onstage-participants-carousel" role="list">
                      {visibleAreas.map((areaKey) => {
                        const areaItems = grouped[areaKey];
                        const areaConfirmed = areaItems.filter(
                          (i) => i.assignment.estado === 'aceptada',
                        ).length;
                        return (
                          <div
                            key={areaKey}
                            className="onstage-area-card"
                            role="listitem"
                            aria-label={`Área ${PARTICIPANT_AREA_LABELS[areaKey]}`}
                          >
                            <div className="onstage-area-card-head">
                              <span className="onstage-area-name">
                                {PARTICIPANT_AREA_LABELS[areaKey]}
                              </span>
                              <span className="mmw-section-sub st-mono">
                                {areaConfirmed}/{areaItems.length}
                              </span>
                            </div>
                            <ul className="onstage-area-list">
                              {areaItems.map(({ assignment, member }) => {
                                const dotClass =
                                  isCanceled || assignment.estado === 'cancelada_admin'
                                    ? 'onstage-status-dot--muted'
                                    : assignment.estado === 'aceptada'
                                      ? 'onstage-status-dot--confirmed'
                                      : assignment.estado === 'rechazada'
                                        ? 'onstage-status-dot--declined'
                                        : 'onstage-status-dot--pending';
                                return (
                                  <li key={assignment.id} className="onstage-area-member">
                                    <div className="onstage-area-member-left">
                                      <UserAvatar
                                        name={member.user.nombre}
                                        avatarUrl={
                                          member.user.avatar_url ?? member.user.imagen_perfil
                                        }
                                        gateway={gateway}
                                        online={isOnline}
                                        size="sm"
                                      />
                                      <div className="onstage-area-member-info">
                                        <span className="onstage-area-member-name">
                                          {member.user.nombre}
                                        </span>
                                        <span className="onstage-area-member-role">
                                          {assignment.funcion_musical}
                                        </span>
                                      </div>
                                    </div>
                                    <span
                                      className={`onstage-status-dot ${dotClass}`}
                                      title={
                                        isCanceled
                                          ? 'No vigente'
                                          : ASSIGNMENT_STATUS_LABELS[assignment.estado]
                                      }
                                      aria-label={
                                        isCanceled
                                          ? 'No vigente'
                                          : ASSIGNMENT_STATUS_LABELS[assignment.estado]
                                      }
                                    />
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
{activeService.assignments.length === 0 ? (
            <p className="empty-hint">Aún no hay integrantes asignados a este servicio.</p>
          ) : (
            <>
              
              {!activeRemoteMembership && (
                <p className="field-help">
                  Modo local sin cuentas autenticadas: las respuestas se registran localmente a
                  nombre de la membresía asignada conservando el historial completo.
                </p>
              )}
              <ul className="mmw-list" aria-label="Listado de asignaciones">
                {activeService.assignments.map(({ assignment, member, participations, vigente }) => {
                  const historyOpen = expandedHistoryId === assignment.id;
                  return (
                    <li key={assignment.id} className="mmw-list-row">
                      <div className="mmw-list-row-static">
                        <div className="mmw-list-row-main">
                          <div className="mmw-list-row-title">
                            {member.user.nombre} · {assignment.funcion_musical}
                          </div>
                          {(isCanceled || vigente) && (
                            <div className="mmw-list-row-meta">
                              {isCanceled
                                ? 'Sin compromiso vigente (servicio cancelado)'
                                : `Respuesta: ${RESPONSE_LABELS[vigente!.respuesta]}`}
                            </div>
                          )}
                          {assignment.notas && <p className="arrangement-notes">{assignment.notas}</p>}
                        </div>

                        <div className="mmw-list-row-trailing">
                          <Chip
                            tone={
                              isCanceled || assignment.estado === 'rechazada'
                                ? 'danger'
                                : 'accent'
                            }
                          >
                            {isCanceled ? 'No vigente' : ASSIGNMENT_STATUS_LABELS[assignment.estado]}
                          </Chip>
                        </div>
                      </div>

                      {!isCanceled &&
                        assignment.estado !== 'cancelada_admin' &&
                        (!activeRemoteMembership ||
                          assignment.membership_id === activeRemoteMembership.id) && (
                        <div className="sub-form form-stack mmw-row-expand">
                          <TextField
                            id={`resp-comment-${assignment.id}`}
                            label="Comentario de respuesta (opcional)"
                            type="text"
                            value={responseCommentByAssignment[assignment.id] ?? ''}
                            onChange={(e) =>
                              setResponseCommentByAssignment((prev) => ({
                                ...prev,
                                [assignment.id]: e.target.value,
                              }))
                            }
                            placeholder="Ej. Llego 15 min antes"
                          />
                          <div className="detail-actions">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'aceptado',
                                )
                              }
                            >
                              Aceptar
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'disponible_tentativa',
                                )
                              }
                            >
                              Tentativa
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'rechazado',
                                )
                              }
                            >
                              Rechazar
                            </Button>
                          </div>
                        </div>
                      )}

                      {participations.length > 0 && (
                        <div className="mmw-row-expand">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setExpandedHistoryId(historyOpen ? null : assignment.id)
                            }
                          >
                            {historyOpen
                              ? 'Ocultar historial'
                              : `Historial de respuestas (${participations.length})`}
                          </Button>

                          {historyOpen && (
                            <ul className="tag-list">
                              {participations.map((p) => (
                                <li key={p.id}>
                                  <Chip>
                                    {RESPONSE_LABELS[p.respuesta]}
                                    {p.comentario ? ` — ${p.comentario}` : ''} (
                                    {p.es_respuesta_vigente ? 'Vigente' : 'Histórica'})
                                  </Chip>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {!isCanceled && canAssignServices && (
            <form
              className="form-stack sub-form"
              onSubmit={handleCreateAssignment}
              noValidate
            >
              <h3>Nueva convocatoria local</h3>
              {members.length === 0 ? (
                <p className="empty-hint">
                  Registra integrantes en la pestaña Equipo para poder asignarlos a este servicio.
                </p>
              ) : (
                <>
                  <div className="jn-preset-chips" aria-label="Funciones rápidas para convocatoria">
                    {MUSICAL_FUNCTION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className={`jn-preset-chip ${
                          assignFunction.trim().toLowerCase() === preset.label.toLowerCase()
                            ? 'jn-preset-chip--active'
                            : ''
                        }`}
                        onClick={() => setAssignFunction(preset.label)}
                      >
                        <AppIcon name={preset.icon} size={14} />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="form-grid-3">
                    <SelectField
                      id="assign-member"
                      label="Integrante"
                      required
                      value={assignMemberId}
                      onChange={(e) => setAssignMemberId(e.target.value)}
                    >
                      {members.map((m) => (
                        <option key={m.membership.id} value={m.membership.id}>
                          {m.user.nombre}
                          {m.perfiles.length > 0
                            ? ` (${m.perfiles.map((p) => p.instrumento).join(', ')})`
                            : ''}
                        </option>
                      ))}
                    </SelectField>

                    <div className="mmw-field">
                      <label htmlFor="assign-function" className="mmw-label">
                        Función musical *
                      </label>
                      <input
                        id="assign-function"
                        type="text"
                        list="required-functions-list"
                        className="mmw-input"
                        value={assignFunction}
                        onChange={(e) => setAssignFunction(e.target.value)}
                        placeholder="Ej. Piano, Voz principal"
                        required
                      />
                      <datalist id="required-functions-list">
                        {svc.funciones_requeridas.map((slot) => (
                          <option key={slot.id} value={slot.funcion} />
                        ))}
                      </datalist>
                    </div>

                    <TextField
                      id="assign-notes"
                      label="Notas"
                      type="text"
                      value={assignNotes}
                      onChange={(e) => setAssignNotes(e.target.value)}
                      placeholder="Indicaciones..."
                    />
                  </div>
                  <div className="form-actions">
                    <Button type="submit" variant="primary" size="sm">
                      Asignar integrante
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}

        </Surface>
      </div>
    );
  }

  const selectedDayServices = servicesByDate.get(selectedDate) ?? [];
  const todayIso = formatLocalIsoDate(today);
  const featuredUpcoming =
    services
      .filter((s) => s.estado !== 'cancelado' && s.estado !== 'finalizado')
      .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`))
      .find((s) => s.fecha >= todayIso) ?? null;

  return (
    <div className="page-stack">
      <PageHeader
        title="Agenda"
        subtitle={`Agenda de ${activeTeam.nombre}`}
        action={
          canManageServices ? (
            <Button
              variant="primary"
              onClick={() => {
                setError(null);
                setStatusMessage(null);
                setView({ mode: 'create' });
              }}
            >
              + Nuevo servicio
            </Button>
          ) : undefined
        }
      />

      {featuredUpcoming ? (
        <EventShowcaseCard
          eventType={featuredUpcoming.tipo_evento}
          size="hero"
          headingLevel="h2"
          eyebrow={`Próxima actividad · ${EVENT_LABELS[featuredUpcoming.tipo_evento]}`}
          title={featuredUpcoming.titulo}
          ariaLabel="Próximo evento"
          badge={<Chip tone="success">{SERVICE_STATUS_LABELS[featuredUpcoming.estado]}</Chip>}
          meta={
            <span className="st-mono">
              {formatDisplayDate(featuredUpcoming.fecha)} · {featuredUpcoming.hora_inicio}
              {featuredUpcoming.ubicacion ? ` · ${featuredUpcoming.ubicacion}` : ''}
            </span>
          }
          ctaLabel="Ver servicio"
          onCtaClick={() => void openDetail(featuredUpcoming.id)}
          secondaryCtaLabel={featuredUpcoming.setlist_version_id ? 'Modo escenario' : undefined}
          onSecondaryCtaClick={
            featuredUpcoming.setlist_version_id
              ? () => onOpenStageMode(featuredUpcoming.setlist_version_id!)
              : undefined
          }
        />
      ) : !loading ? (
        <section
          className="onstage-event-hero onstage-event-hero--empty"
          aria-label="Sin próximo evento"
        >
          <span className="onstage-event-eyebrow">Próxima actividad</span>
          <p className="mmw-section-sub" style={{ margin: 0 }}>
            No hay próximos servicios o ensayos programados desde hoy.
          </p>
        </section>
      ) : null}

      <UnderlineTabs<'calendario' | 'cronologica' | 'semana'>
        label="Vistas de agenda"
        value={agendaTab}
        onChange={setAgendaTab}
        items={[
          { id: 'semana', label: 'Semana' },
          { id: 'calendario', label: 'Mes' },
          { id: 'cronologica', label: 'Lista' },
        ]}
      />

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}

      {statusMessage && (
        <InlineNotice tone="info" role="status">
          {statusMessage}
        </InlineNotice>
      )}

      {agendaTab === 'calendario' ? (
        <div className="page-stack">
          {activeRemoteMembership && <TeamActivityPanel dbName={dbName} member={activeRemoteMembership}
            services={services} mode="month" onChanged={onPendingChange} agenda={agendaService}
            monthIso={`${calYear}-${String(calMonth0 + 1).padStart(2, '0')}`} />}
          <Surface variant="elevated">
            <div className="mmw-calendar-nav">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next = shiftMonth(calYear, calMonth0, -1);
                  setCalYear(next.year);
                  setCalMonth0(next.monthIndex0);
                }}
              >
                ← Mes anterior
              </Button>
              <h2 className="mmw-capitalize">
                {getMonthLabel(calYear, calMonth0)}
              </h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next = shiftMonth(calYear, calMonth0, 1);
                  setCalYear(next.year);
                  setCalMonth0(next.monthIndex0);
                }}
              >
                Mes siguiente →
              </Button>
            </div>

            <div className="calendar-weekdays" aria-hidden="true">
              <span>Lun</span>
              <span>Mar</span>
              <span>Mié</span>
              <span>Jue</span>
              <span>Vie</span>
              <span>Sáb</span>
              <span>Dom</span>
            </div>

            <div className="calendar-grid" role="grid" aria-label="Calendario mensual">
              {monthCells.map((cell) => {
                const count = servicesByDate.get(cell.isoDate)?.length ?? 0;
                const isSelected = cell.isoDate === selectedDate;
                return (
                  <button
                    key={cell.isoDate}
                    type="button"
                    aria-label={`${cell.isoDate} (${count} ${count === 1 ? 'evento' : 'eventos'})`}
                    aria-pressed={isSelected}
                    className={[
                      'calendar-day-btn',
                      'num',
                      cell.inCurrentMonth ? '' : 'calendar-day-muted',
                      isSelected ? 'calendar-day-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => setSelectedDate(cell.isoDate)}
                  >
                    <span>{cell.dayNumber}</span>
                    {count > 0 && <span className="calendar-event-dot">{count}</span>}
                  </button>
                );
              })}
            </div>
          </Surface>

          <section className="field-band">
            <SectionHeader title={`Eventos del ${formatDisplayDate(selectedDate)}`} level="h3" />
            {selectedDayServices.length === 0 ? (
              <div className="form-stack"><p className="empty-hint">No hay actividades en esta fecha.</p>
                {canManageServices && <Button onClick={() => setView({ mode: 'create' })}>+ Programar este día</Button>}
                {services.filter(s => s.fecha > selectedDate && s.fecha.startsWith(selectedDate.slice(0, 7))).sort((a,b) => a.fecha.localeCompare(b.fecha)).slice(0,1).map(s =>
                  <Button key={s.id} variant="secondary" onClick={() => { setSelectedDate(s.fecha); void openDetail(s.id); }}>Ir al próximo evento ({formatDisplayDate(s.fecha)}) →</Button>)}
              </div>
            ) : (
              <div className="jn-event-bento-grid" aria-label="Servicios de la fecha seleccionada">
                {selectedDayServices.map((svc) => (
                  <EventShowcaseCard
                    key={svc.id}
                    eventType={svc.tipo_evento}
                    canceled={svc.estado === 'cancelado'}
                    size="compact"
                    eyebrow={EVENT_LABELS[svc.tipo_evento]}
                    title={svc.titulo}
                    badge={
                      <Chip tone={svc.estado === 'cancelado' ? 'danger' : 'accent'}>
                        {SERVICE_STATUS_LABELS[svc.estado]}
                      </Chip>
                    }
                    meta={
                      <span className="st-mono">
                        {svc.hora_inicio}
                        {svc.ubicacion ? ` · ${svc.ubicacion}` : ''}
                      </span>
                    }
                    ctaLabel="Abrir servicio"
                    onCtaClick={() => void openDetail(svc.id)}
                    onCardClick={() => void openDetail(svc.id)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : agendaTab === 'semana' ? (
        <div className="page-stack">
          <Surface variant="elevated" className="form-stack">
            <div className="mmw-calendar-nav">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setWeekMondayIso((w) => shiftWeekIso(w, -1))}
              >
                ← Semana anterior
              </Button>
              <h2>
                {formatDisplayDate(weekMondayIso)} –{' '}
                {formatDisplayDate(getSundayOfWeekIso(weekMondayIso))}
              </h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setWeekMondayIso((w) => shiftWeekIso(w, 1))}
              >
                Semana siguiente →
              </Button>
            </div>

            <div className="form-grid-2">
              <TextField
                id="weekly-motto"
                label="Lema de la semana (opcional)"
                type="text"
                value={weeklyMotto}
                onChange={(e) => setWeeklyMotto(e.target.value)}
                placeholder="Ej. Un corazón rendido en adoración"
              />
              <div className="form-actions mmw-field-align-end">
                <Button
                  variant="primary"
                  size="sm"
                  className={copiedWhatsAppRecently ? 'jn-copy-btn--copied' : undefined}
                  disabled={weeklyItems.length === 0}
                  onClick={async () => {
                    const text = formatWeeklyScheduleWhatsApp({
                      motto: weeklyMotto,
                      items: weeklyItems,
                    });
                    setCopiedWhatsAppText(text);
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(text);
                      }
                      setCopiedWhatsAppRecently(true);
                      window.setTimeout(() => setCopiedWhatsAppRecently(false), 1800);
                      setStatusMessage('Texto del cronograma copiado para WhatsApp.');
                    } catch {
                      setStatusMessage('Texto listo abajo para copiar manualmente.');
                    }
                  }}
                >
                  <AppIcon name={copiedWhatsAppRecently ? 'check' : 'content_copy'} size={16} />
                  <span>{copiedWhatsAppRecently ? 'Copiado' : 'Copiar texto para WhatsApp'}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={weeklyItems.length === 0}
                  onClick={async () => {
                    try {
                      const mode = await downloadOrShareWeeklyScheduleImage({
                        teamName: activeTeam.nombre,
                        weekRangeLabel: `${formatDisplayDate(weekMondayIso)} – ${formatDisplayDate(
                          getSundayOfWeekIso(weekMondayIso),
                        )}`,
                        motto: weeklyMotto,
                        items: weeklyItems,
                      });
                      setStatusMessage(
                        mode === 'shared'
                          ? 'Imagen del cronograma compartida.'
                          : 'Imagen PNG del cronograma descargada.',
                      );
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : 'No se pudo generar la imagen del cronograma.',
                      );
                    }
                  }}
                >
                  <AppIcon name="download" size={16} />
                  <span>Descargar imagen</span>
                </Button>
              </div>
            </div>

            {copiedWhatsAppText && (
              <details open>
                <summary className="mmw-field-hint" style={{ cursor: 'pointer' }}>
                  Vista previa de texto para WhatsApp
                </summary>
                <pre
                  style={{
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-xs)',
                    background: 'var(--surface-subtle)',
                    padding: 'var(--space-3)',
                    borderRadius: 'var(--radius-md)',
                    marginTop: 'var(--space-2)',
                  }}
                >
                  {copiedWhatsAppText}
                </pre>
              </details>
            )}
          </Surface>

          {weeklyLoading ? (
            <SkeletonList rows={4} label="Armando cronograma de la semana…" />
          ) : weeklyItems.length === 0 ? (
            <EmptyState
              title="Sin servicios en esta semana"
              description="Cambia de semana o programa un nuevo servicio para generar el cronograma semanal."
            />
          ) : (
            <div className="stack-md">
              {weeklyItems.map(({ service: svc, assignments, songs }) => {
                const activeAssigns = assignments.filter(
                  (a) =>
                    a.assignment.estado !== 'cancelada_admin' &&
                    a.assignment.estado !== 'rechazada',
                );
                return (
                  <article key={svc.id} className="jn-weekly-card">
                    <div
                      className={`jn-weekly-banner jn-weekly-banner--${
                        svc.estado === 'cancelado' ? 'cancelado' : svc.tipo_evento
                      }`}
                    >
                      <div>
                        <span className="jn-event-showcase-eyebrow" style={{ color: 'rgba(255,255,255,0.8)' }}>
                          {EVENT_LABELS[svc.tipo_evento]}
                        </span>
                        <div style={{ fontSize: 'var(--text-base)', fontWeight: 750 }}>
                          {svc.titulo.toUpperCase()}
                        </div>
                        <p style={{ margin: 0, fontSize: 'var(--text-xs)', opacity: 0.85 }} className="st-mono">
                          {formatDisplayDate(svc.fecha)} · {svc.hora_inicio}
                          {svc.ubicacion ? ` · ${svc.ubicacion}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="jn-event-showcase-link"
                        onClick={() => void openDetail(svc.id)}
                      >
                        <AppIcon name="arrow_outward" size={15} />
                        <span>Abrir servicio</span>
                      </button>
                    </div>

                    {activeAssigns.length > 0 && (
                      <div className="jn-preset-chips">
                        {activeAssigns.map((a) => (
                          <span key={a.assignment.id} className="jn-preset-chip" style={{ cursor: 'default' }}>
                            <UserAvatar
                              name={a.member.user.nombre}
                              avatarUrl={a.member.user.avatar_url ?? a.member.user.imagen_perfil}
                              gateway={gateway}
                              online={isOnline}
                              size="sm"
                            />
                            <AppIcon
                              name={getMusicalFunctionIcon(a.assignment.funcion_musical)}
                              size={14}
                            />
                            <span>
                              <strong>{a.assignment.funcion_musical}:</strong> {a.member.user.nombre}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {songs.length > 0 && (
                      <div className="stack-xs">
                        <span className="mmw-field-hint" style={{ fontWeight: 600 }}>
                          Canciones
                        </span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                          {songs.map((title, idx) => (
                            <Chip key={`${svc.id}-song-${idx}`} tone="accent">
                              {title}
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}

                    <VestimentaBlock vestimenta={svc.vestimenta} />
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="page-stack">
          <Surface variant="subtle" className="search-bar-card">
            <div className="form-grid-2">
              <SelectField
                id="agenda-filter-type"
                label="Tipo de evento"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {SERVICE_EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVENT_LABELS[t]}
                  </option>
                ))}
              </SelectField>

              <SelectField
                id="agenda-filter-status"
                label="Estado"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {SERVICE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {SERVICE_STATUS_LABELS[st]}
                  </option>
                ))}
              </SelectField>
            </div>
          </Surface>

          {loading ? (
            <SkeletonList rows={5} label="Cargando servicios desde IndexedDB…" />
          ) : services.length === 0 ? (
            <EmptyState
              title="No hay servicios ni eventos registrados"
              description="Crea el primer servicio o ensayo para asignar funciones y asociar una versión de setlist."
            />
          ) : (
            <div className="jn-event-bento-grid" aria-label="Vista cronológica de servicios">
              {services.map((svc) => (
                <EventShowcaseCard
                  key={svc.id}
                  eventType={svc.tipo_evento}
                  canceled={svc.estado === 'cancelado'}
                  size="compact"
                  eyebrow={EVENT_LABELS[svc.tipo_evento]}
                  title={svc.titulo}
                  subtitle={
                    svc.responsable_membership_id
                      ? `Responsable: ${memberNameById.get(svc.responsable_membership_id) ?? 'Integrante local'}`
                      : undefined
                  }
                  meta={
                    <span className="st-mono">
                      {formatDisplayDate(svc.fecha)} · {svc.hora_inicio}
                      {svc.ubicacion ? ` · ${svc.ubicacion}` : ''}
                    </span>
                  }
                  badge={
                    <Chip tone={svc.estado === 'cancelado' ? 'danger' : 'accent'}>
                      {SERVICE_STATUS_LABELS[svc.estado]}
                    </Chip>
                  }
                  ctaLabel="Ver servicio"
                  onCtaClick={() => void openDetail(svc.id)}
                  onCardClick={() => void openDetail(svc.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
