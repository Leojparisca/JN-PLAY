import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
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

type AgendaService = ReturnType<typeof createAgendaService>;
type TeamService = ReturnType<typeof createTeamService>;
type SetlistService = ReturnType<typeof createSetlistService>;

type AgendaViewMode =
  | { mode: 'agenda' }
  | { mode: 'create' }
  | { mode: 'edit'; serviceId: string }
  | { mode: 'detail'; serviceId: string };

interface AgendaPageProps {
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
  const [view, setView] = useState<AgendaViewMode>({ mode: 'agenda' });
  const [agendaTab, setAgendaTab] = useState<'calendario' | 'cronologica'>('calendario');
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
    if (view.mode === 'agenda' || view.mode === 'create' || view.mode === 'edit') {
      void loadAgendaData();
    }
  }, [loadAgendaData, view.mode]);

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
      await agendaService.registerParticipation({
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
          <div className="panel-card" role="status">
            Cargando detalle del servicio…
          </div>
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
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => setView({ mode: 'agenda' })}
          >
            ← Volver a la agenda
          </button>
          {!isCanceled && canManageServices && (
            <div className="detail-actions">
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => setView({ mode: 'edit', serviceId: svc.id })}
              >
                Editar servicio
              </button>
              <button
                type="button"
                className="btn-peligro btn-compact"
                disabled={Boolean(activeRemoteMembership && !isOnline)}
                title={
                  activeRemoteMembership && !isOnline
                    ? 'La cancelación oficial exige conexión a Internet.'
                    : undefined
                }
                onClick={() => setConfirmCancel(true)}
              >
                {activeRemoteMembership ? 'Cancelar servicio (en línea)' : 'Cancelar servicio'}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="alert-rojo form-alert" role="alert">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="alert-azul form-alert" role="status">
            {statusMessage}
          </div>
        )}

        {isCanceled && (
          <div className="alert-rojo form-alert" role="status">
            <strong>Servicio cancelado · Historial conservado</strong>
            <p>
              Las convocatorias y respuestas permanecen visibles como registro histórico, pero ya no
              constituyen compromisos vigentes. El setlist y su versión asociada no fueron alterados.
            </p>
            {svc.motivo_cancelacion && <p>Motivo: {svc.motivo_cancelacion}</p>}
          </div>
        )}

        {confirmCancel && (
          <div className="panel-card" role="dialog" aria-label="Confirmar cancelación">
            <p>
              <strong>¿Cancelar "{svc.titulo}"?</strong> Se conservarán sus asignaciones y
              respuestas y no se modificará el setlist asociado.
            </p>
            <div className="form-field">
              <label htmlFor="cancel-reason">Motivo de cancelación (opcional)</label>
              <input
                id="cancel-reason"
                type="text"
                className="input-control"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn-peligro"
                onClick={() => void handleCancelService()}
              >
                Confirmar cancelación
              </button>
              <button
                type="button"
                className="btn-secundario"
                onClick={() => setConfirmCancel(false)}
              >
                Volver
              </button>
            </div>
          </div>
        )}

        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h1>{svc.titulo}</h1>
              <p className="page-subtitle">{EVENT_LABELS[svc.tipo_evento]} · Registro local</p>
            </div>
            <span className={isCanceled ? 'badge-rojo' : 'badge-local'}>
              {SERVICE_STATUS_LABELS[svc.estado]}
            </span>
          </div>

          <dl className="meta-strip">
            <div>
              <dt>Fecha</dt>
              <dd>{formatDisplayDate(svc.fecha)}</dd>
            </div>
            <div>
              <dt>Horario</dt>
              <dd>
                {svc.hora_inicio}
                {svc.hora_fin ? ` – ${svc.hora_fin}` : ''}
              </dd>
            </div>
            <div>
              <dt>Ubicación</dt>
              <dd>{svc.ubicacion || 'Sin especificar'}</dd>
            </div>
            <div>
              <dt>Responsable</dt>
              <dd>{activeService.responsable?.user.nombre ?? 'Sin asignar'}</dd>
            </div>
            <div>
              <dt>Setlist asociado</dt>
              <dd>{linkedSetlistName || 'Ninguno'}</dd>
            </div>
            <div>
              <dt>Versión concreta</dt>
              <dd>
                {linkedVersion
                  ? `v${linkedVersion.numero_version} (${
                      linkedVersion.estado_publicacion === 'instantanea_local'
                        ? 'Instantánea local'
                        : 'Publicada oficialmente'
                    })`
                  : 'Sin versión fijada'}
              </dd>
            </div>
          </dl>

          {linkedVersion && (
            <div className="form-actions">
              <button
                type="button"
                className="btn-primario btn-compact"
                onClick={() => onOpenStageMode(linkedVersion.id)}
              >
                Abrir versión v{linkedVersion.numero_version} en Modo escenario
              </button>
            </div>
          )}

          {svc.descripcion && <p>{svc.descripcion}</p>}
          {svc.notas && <p className="arrangement-notes">{svc.notas}</p>}
        </section>

        <section className="panel-card">
          <h2>Funciones requeridas y cobertura</h2>
          {coverage.length === 0 ? (
            <p className="empty-hint">
              No hay funciones requeridas definidas para este servicio. Edita el servicio para
              agregar puestos necesarios.
            </p>
          ) : (
            <ul className="song-list" aria-label="Cobertura de funciones requeridas">
              {coverage.map((c) => (
                <li key={c.slotId} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>{c.funcion}</strong>
                      <div className="badge-row">
                        <span className="label-muted">
                          Confirmados: {c.confirmados} / {c.requeridos}
                        </span>
                        <span className="label-muted">
                          Pendientes/tentativos: {c.pendientesOTentativos}
                        </span>
                        <span className="label-muted">Sin asignar: {c.sinAsignar}</span>
                      </div>
                    </div>
                    <span
                      className={
                        c.sinConfirmar === 0 && !isCanceled
                          ? 'badge-local'
                          : c.sinAsignar > 0 || isCanceled
                            ? 'badge-rojo'
                            : 'meta-pill'
                      }
                    >
                      {isCanceled
                        ? 'Servicio cancelado'
                        : c.sinConfirmar === 0
                          ? 'Cubierta'
                          : c.sinAsignar > 0
                            ? `Faltan ${c.sinAsignar} por asignar`
                            : `Faltan ${c.sinConfirmar} por confirmar`}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel-card">
          <h2>Asignaciones y participación ({activeService.assignments.length})</h2>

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
                  <div className="form-grid-3">
                    <div className="form-field">
                      <label htmlFor="assign-member">Integrante *</label>
                      <select
                        id="assign-member"
                        className="input-control"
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
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="assign-function">Función musical *</label>
                      <input
                        id="assign-function"
                        type="text"
                        list="required-functions-list"
                        className="input-control"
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

                    <div className="form-field">
                      <label htmlFor="assign-notes">Notas</label>
                      <input
                        id="assign-notes"
                        type="text"
                        className="input-control"
                        value={assignNotes}
                        onChange={(e) => setAssignNotes(e.target.value)}
                        placeholder="Indicaciones..."
                      />
                    </div>
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="btn-primario btn-compact">
                      Asignar integrante
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {activeService.assignments.length === 0 ? (
            <p className="empty-hint">Aún no hay integrantes asignados a este servicio.</p>
          ) : (
            <>
              <p className="field-help">
                Modo local sin cuentas autenticadas: las respuestas se registran localmente a
                nombre de la membresía asignada conservando el historial completo.
              </p>
              <ul className="song-list" aria-label="Listado de asignaciones">
                {activeService.assignments.map(({ assignment, member, participations, vigente }) => {
                  const historyOpen = expandedHistoryId === assignment.id;
                  return (
                    <li key={assignment.id} className="surface-well">
                      <div className="panel-header">
                        <div>
                          <strong>
                            {member.user.nombre} · {assignment.funcion_musical}
                          </strong>
                          <p className="field-help">
                            Estado:{' '}
                            <strong>
                              {isCanceled
                                ? 'Sin compromiso vigente (servicio cancelado)'
                                : ASSIGNMENT_STATUS_LABELS[assignment.estado]}
                            </strong>
                            {vigente ? ` · Respuesta actual: ${RESPONSE_LABELS[vigente.respuesta]}` : ''}
                          </p>
                          {assignment.notas && <p className="arrangement-notes">{assignment.notas}</p>}
                        </div>

                        <span
                          className={
                            isCanceled || assignment.estado === 'rechazada'
                              ? 'badge-rojo'
                              : 'badge-local'
                          }
                        >
                          {isCanceled ? 'No vigente' : ASSIGNMENT_STATUS_LABELS[assignment.estado]}
                        </span>
                      </div>

                      {!isCanceled &&
                        assignment.estado !== 'cancelada_admin' &&
                        (!activeRemoteMembership ||
                          assignment.membership_id === activeRemoteMembership.id) && (
                        <div className="sub-form form-stack">
                          <div className="form-field">
                            <label htmlFor={`resp-comment-${assignment.id}`}>
                              Comentario de respuesta (opcional)
                            </label>
                            <input
                              id={`resp-comment-${assignment.id}`}
                              type="text"
                              className="input-control"
                              value={responseCommentByAssignment[assignment.id] ?? ''}
                              onChange={(e) =>
                                setResponseCommentByAssignment((prev) => ({
                                  ...prev,
                                  [assignment.id]: e.target.value,
                                }))
                              }
                              placeholder="Ej. Llego 15 min antes"
                            />
                          </div>
                          <div className="detail-actions">
                            <button
                              type="button"
                              className="btn-primario btn-compact"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'aceptado',
                                )
                              }
                            >
                              Aceptar
                            </button>
                            <button
                              type="button"
                              className="btn-secundario btn-compact"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'disponible_tentativa',
                                )
                              }
                            >
                              Tentativa
                            </button>
                            <button
                              type="button"
                              className="btn-peligro btn-compact"
                              onClick={() =>
                                void handleRegisterParticipation(
                                  assignment.id,
                                  assignment.membership_id,
                                  'rechazado',
                                )
                              }
                            >
                              Rechazar
                            </button>
                          </div>
                        </div>
                      )}

                      {participations.length > 0 && (
                        <div>
                          <button
                            type="button"
                            className="btn-secundario btn-compact"
                            onClick={() =>
                              setExpandedHistoryId(historyOpen ? null : assignment.id)
                            }
                          >
                            {historyOpen
                              ? 'Ocultar historial'
                              : `Historial de respuestas (${participations.length})`}
                          </button>

                          {historyOpen && (
                            <ul className="song-list" style={{ marginTop: '0.5rem' }}>
                              {participations.map((p) => (
                                <li key={p.id} className="meta-pill">
                                  {RESPONSE_LABELS[p.respuesta]}
                                  {p.comentario ? ` — ${p.comentario}` : ''} (
                                  {p.es_respuesta_vigente ? 'Vigente' : 'Histórica'})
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
        </section>
      </div>
    );
  }

  const selectedDayServices = servicesByDate.get(selectedDate) ?? [];

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Agenda</h1>
          <p className="page-subtitle">Agenda local de {activeTeam.nombre}</p>
        </div>
        {canManageServices && (
          <button
            type="button"
            className="btn-primario"
            onClick={() => {
              setError(null);
              setStatusMessage(null);
              setView({ mode: 'create' });
            }}
          >
            + Nuevo servicio
          </button>
        )}
      </header>

      <div className="arrangement-tabs" role="tablist" aria-label="Vistas de agenda">
        <button
          type="button"
          role="tab"
          aria-selected={agendaTab === 'calendario'}
          className={agendaTab === 'calendario' ? 'tab-btn tab-btn-active' : 'tab-btn'}
          onClick={() => setAgendaTab('calendario')}
        >
          Calendario mensual
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={agendaTab === 'cronologica'}
          className={agendaTab === 'cronologica' ? 'tab-btn tab-btn-active' : 'tab-btn'}
          onClick={() => setAgendaTab('cronologica')}
        >
          Vista cronológica ({services.length})
        </button>
      </div>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="alert-azul form-alert" role="status">
          {statusMessage}
        </div>
      )}

      {agendaTab === 'calendario' ? (
        <div className="page-stack">
          <section className="panel-card">
            <div className="panel-header">
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => {
                  const next = shiftMonth(calYear, calMonth0, -1);
                  setCalYear(next.year);
                  setCalMonth0(next.monthIndex0);
                }}
              >
                ← Mes anterior
              </button>
              <h2 style={{ textTransform: 'capitalize' }}>
                {getMonthLabel(calYear, calMonth0)}
              </h2>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => {
                  const next = shiftMonth(calYear, calMonth0, 1);
                  setCalYear(next.year);
                  setCalMonth0(next.monthIndex0);
                }}
              >
                Mes siguiente
              </button>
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
                    aria-label={`${cell.isoDate} (${count} eventos)`}
                    aria-pressed={isSelected}
                    className={[
                      'calendar-day-btn',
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
          </section>

          <section className="panel-card">
            <h3>Eventos del {formatDisplayDate(selectedDate)}</h3>
            {selectedDayServices.length === 0 ? (
              <p className="empty-hint">No hay servicios ni ensayos programados en esta fecha.</p>
            ) : (
              <ul className="song-list" aria-label="Servicios de la fecha seleccionada">
                {selectedDayServices.map((svc) => (
                  <li key={svc.id} className="surface-well">
                    <button
                      type="button"
                      className="song-card-trigger"
                      onClick={() => void openDetail(svc.id)}
                    >
                      <div>
                        <strong>{svc.titulo}</strong>
                        <p className="field-help">
                          {EVENT_LABELS[svc.tipo_evento]}, {svc.hora_inicio}
                          {svc.ubicacion ? `, ${svc.ubicacion}` : ''}
                        </p>
                      </div>
                      <span className={svc.estado === 'cancelado' ? 'badge-rojo' : 'badge-local'}>
                        {SERVICE_STATUS_LABELS[svc.estado]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : (
        <div className="page-stack">
          <section className="panel-card search-bar-card">
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="agenda-filter-type">Tipo de evento</label>
                <select
                  id="agenda-filter-type"
                  className="input-control"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                >
                  <option value="">Todos</option>
                  {SERVICE_EVENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {EVENT_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="agenda-filter-status">Estado</label>
                <select
                  id="agenda-filter-status"
                  className="input-control"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">Todos</option>
                  {SERVICE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {SERVICE_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {loading ? (
            <div className="panel-card" role="status">
              Cargando servicios desde IndexedDB…
            </div>
          ) : services.length === 0 ? (
            <div className="panel-card empty-state">
              <h2>No hay servicios ni eventos registrados</h2>
              <p className="empty-hint">
                Crea el primer servicio o ensayo para asignar funciones y asociar una versión de
                setlist.
              </p>
            </div>
          ) : (
            <ul className="song-list" aria-label="Vista cronológica de servicios">
              {services.map((svc) => (
                <li key={svc.id} className="song-card">
                  <button
                    type="button"
                    className="song-card-trigger"
                    onClick={() => void openDetail(svc.id)}
                  >
                    <div>
                      <strong>{svc.titulo}</strong>
                      <p className="field-help">
                        {EVENT_LABELS[svc.tipo_evento]} · {formatDisplayDate(svc.fecha)} ·{' '}
                        {svc.hora_inicio}
                        {svc.ubicacion ? ` · ${svc.ubicacion}` : ''}
                      </p>
                      {svc.responsable_membership_id && (
                        <p className="field-help">
                          Responsable:{' '}
                          {memberNameById.get(svc.responsable_membership_id) ?? 'Integrante local'}
                        </p>
                      )}
                    </div>
                    <span className={svc.estado === 'cancelado' ? 'badge-rojo' : 'badge-local'}>
                      {SERVICE_STATUS_LABELS[svc.estado]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
