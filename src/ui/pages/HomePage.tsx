import { useState } from 'react';
import { useMorphFeedback } from '../hooks/useMorphFeedback';
import { AnnouncementView } from '../../application/communicationsService';
import { WorkspaceSnapshot } from '../../application/workspaceService';
import { formatDisplayDate, formatLocalIsoDate } from '../../domain/agendaDates';
import {
  buildPersonalGreeting,
  buildWeekStrip,
  computeCountdownLabel,
  isConfirmedAssignment,
} from '../../domain/homeInsights';
import { AppSyncStatus, getHumanRoleLabel } from '../../domain/labels';
import {
  Membership,
  ParticipationResponse,
  Service,
  ServiceWithDetails,
  Song,
  TeamMemberDetails,
} from '../../domain/models';
import { MemberAssignmentSummary } from '../../infrastructure/idb/teamAndServiceRepository';
import {
  MyJoinRequestSummary,
  RemoteBackendGateway,
} from '../../infrastructure/remote/backendGateway';
import { AppIcon, Button, Chip, InlineNotice, SectionHeader, Surface, UserAvatar } from '../design-system';
import { TeamActivityPanel } from '../components/TeamActivityPanel';
import { EventShowcaseCard } from '../components/EventShowcaseCard';
import { StageLaunchButton } from '../components/StageLaunchButton';
import { AnnouncementCard } from '../components/AnnouncementCard';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';

export interface HomePageProps {
  dbName?: string;
  onActivityChanged?: () => Promise<void>;
  agenda?: ReturnType<typeof import('../../application/agendaService').createAgendaService>;
  workspace: WorkspaceSnapshot;
  isOnline: boolean;
  gateway?: RemoteBackendGateway | null;
  syncStatus?: AppSyncStatus;
  onSelectTeam?: (teamId: string) => Promise<void>;
  onNavigateToSongs: () => void;
  onNavigateToSetlists?: () => void;
  onNavigateToAgenda?: () => void;
  onOpenServiceInAgenda?: (serviceId: string) => void;
  onPrepareSetlist?: () => void;
  upcomingService?: Service | null;
  upcomingServiceDetails?: ServiceWithDetails | null;
  teamServices?: Service[];
  teamMembers?: TeamMemberDetails[];
  teamSongsCount?: number;
  teamSetlistsCount?: number;
  publishedVersionsCount?: number;
  hasOpenedStageMode?: boolean;
  recentSongs?: Song[];
  myAssignments?: MemberAssignmentSummary[];
  practiceSongs?: Array<{ id: string; title: string; key: string; bpm?: number | null }>;
  profileDisplayName?: string | null;
  activeRemoteMembership?: Membership | null;
  myJoinRequests?: MyJoinRequestSummary[];
  visibleAnnouncements?: AnnouncementView[];
  onOpenSong?: (songId: string) => void;
  onOpenStageMode?: (versionId: string) => void;
  onRespondToAssignment?: (input: {
    assignmentId: string;
    serviceId: string;
    membershipId: string;
    respuesta: Extract<ParticipationResponse, 'aceptado' | 'rechazado'>;
  }) => Promise<void>;
  onOpenCommunications?: () => void;
  onOpenAccountAndSync?: () => void;
}

function getCoverEnergyClass(bpm?: number | null): string {
  if (!bpm) return 'jn-song-cover--neutral';
  return bpm <= 85 ? 'jn-song-cover--worship' : 'jn-song-cover--praise';
}

export const HomePage = ({
  dbName = DEFAULT_DB_NAME,
  onActivityChanged = async () => {},
  agenda,
  workspace,
  isOnline,
  gateway = null,
  onNavigateToSongs,
  onNavigateToSetlists,
  onNavigateToAgenda,
  onOpenServiceInAgenda,
  onPrepareSetlist,
  upcomingService = null,
  upcomingServiceDetails = null,
  teamServices = [],
  teamMembers = [],
  teamSongsCount,
  teamSetlistsCount = 0,
  publishedVersionsCount = 0,
  hasOpenedStageMode = false,
  recentSongs = [],
  myAssignments = [],
  practiceSongs = [],
  profileDisplayName = null,
  activeRemoteMembership = null,
  myJoinRequests = [],
  visibleAnnouncements = [],
  onOpenSong,
  onOpenStageMode,
  onRespondToAssignment,
  onOpenCommunications,
  onOpenAccountAndSync,
}: HomePageProps) => {
  const [respondingRsvp, setRespondingRsvp] = useState(false);
  const [rsvpError, setRsvpError] = useState<string | null>(null);
  const confirmMorph = useMorphFeedback();

  const todayIso = formatLocalIsoDate(new Date());
  const teamName = workspace.activeTeam?.nombre ?? '';

  const personalGreeting = buildPersonalGreeting({
    displayName: profileDisplayName,
    teamName,
    assignments: myAssignments.map((a) => ({
      service: a.service,
      funcion_musical: a.assignment.funcion_musical,
    })),
    referenceDateIso: todayIso,
  });

  const weekStrip = buildWeekStrip(
    todayIso,
    teamServices,
    myAssignments.map((a) => ({
      service: a.service,
      funcion_musical: a.assignment.funcion_musical,
    })),
  );

  const effectiveSongsCount = teamSongsCount ?? recentSongs.length;
  const step1Done = effectiveSongsCount > 0;
  const step2Done = teamSetlistsCount > 0;
  const step3Done = hasOpenedStageMode || publishedVersionsCount > 0;
  const showChecklist = !step1Done || !step2Done || !step3Done;

  const pendingRequestBanner =
    myJoinRequests.find((r) => r.request.estado === 'pendiente') ?? null;

  const roleEyebrow = activeRemoteMembership
    ? activeRemoteMembership.estado === 'activa'
      ? `${teamName} · ${getHumanRoleLabel(activeRemoteMembership.rol)}`
      : `${teamName} · Pendiente de aprobación`
    : teamName || 'JN PLAY';

  // Hero upcoming service calculations
  const activeAssignments = (upcomingServiceDetails?.assignments ?? []).filter(
    (entry) => entry.assignment.estado !== 'cancelada_admin',
  );
  const confirmedCount = activeAssignments.filter(
    (entry) => isConfirmedAssignment(entry.assignment, upcomingService),
  ).length;
  const totalAssigned = activeAssignments.length;
  const linkedSongsCount = practiceSongs.length;
  const prepPercent =
    totalAssigned > 0
      ? Math.round((confirmedCount / totalAssigned) * 100)
      : upcomingService?.setlist_version_id
        ? 100
        : 0;

  const myPendingUpcomingAssignment = activeRemoteMembership
    ? activeAssignments.find(
        (entry) =>
          entry.assignment.membership_id === activeRemoteMembership.id &&
          entry.assignment.estado === 'pendiente',
      ) ?? null
    : null;

  const myUpcomingAssignment = activeRemoteMembership
    ? myPendingUpcomingAssignment ??
      activeAssignments.find(
        (entry) => entry.assignment.membership_id === activeRemoteMembership.id,
      ) ??
      null
    : null;

  const memberById = new Map(teamMembers.map((m) => [m.membership.id, m]));
  const facepileMembers = activeAssignments.slice(0, 5).map((entry) => {
    const member = memberById.get(entry.assignment.membership_id);
    const name = member?.user.nombre || entry.assignment.funcion_musical;
    return {
      id: entry.assignment.id,
      name,
      avatarUrl: member?.user.avatar_url ?? member?.user.imagen_perfil ?? undefined,
      role: entry.assignment.funcion_musical,
    };
  });
  const extraFacepileCount = Math.max(0, activeAssignments.length - 5);

  const songsToShow: Array<{
    id: string;
    title: string;
    key: string;
    bpm?: number | null;
  }> =
    practiceSongs.length > 0
      ? practiceSongs
      : recentSongs.map((s) => ({
          id: s.id,
          title: s.titulo,
          key:
            (s.tonalidad_original_raiz ?? '') +
            (s.tonalidad_original_modo === 'menor' ? 'm' : ''),
          bpm: s.bpm_original ?? null,
        }));

  const handleRsvp = async (respuesta: 'aceptado' | 'rechazado') => {
    if (!onRespondToAssignment || !myPendingUpcomingAssignment || !upcomingService || !activeRemoteMembership) {
      return;
    }
    try {
      setRespondingRsvp(true);
      if (respuesta === 'aceptado') confirmMorph.startLoading();
      setRsvpError(null);
      await onRespondToAssignment({
        assignmentId: myPendingUpcomingAssignment.assignment.id,
        serviceId: upcomingService.id,
        membershipId: activeRemoteMembership.id,
        respuesta,
      });
      if (respuesta === 'aceptado') confirmMorph.triggerSuccess(900);
    } catch (err) {
      if (respuesta === 'aceptado') confirmMorph.triggerError(450);
      setRsvpError(
        err instanceof Error ? err.message : 'No se pudo registrar tu respuesta.',
      );
    } finally {
      setRespondingRsvp(false);
    }
  };

  return (
    <div className="jn-home-page">
      <header className="jn-home-topbar">
        <div className="jn-home-heading">
          <h1 className="jn-home-title">{personalGreeting.title}</h1>
          <span className="jn-home-subtitle">{roleEyebrow}</span>
        </div>
        {onOpenAccountAndSync && (
          <button
            type="button"
            className="jn-home-account-btn"
            aria-label="Cuenta y conexión"
            title="Cuenta y conexión"
            onClick={onOpenAccountAndSync}
          >
            <AppIcon name="person" size={19} />
          </button>
        )}
      </header>

      {/* Tira visual de la semana (L M X J V S D) */}
      <section className="jn-home-week-card" aria-label="Tu semana">
        <div className="jn-home-week-head">
          <span className="jn-micro-label">Tu semana</span>
          {onNavigateToAgenda && (
            <button type="button" className="jn-home-text-link" onClick={onNavigateToAgenda}>
              Ver agenda
            </button>
          )}
        </div>
        <div className="jn-week-strip jn-home-week-strip" role="list" aria-label="Resumen de la semana">
          {weekStrip.map((day) => {
            const classes = [
              'jn-week-day',
              day.firstServiceId ? 'jn-week-day--interactive' : '',
              day.isToday ? 'jn-week-day--today' : '',
              day.hasMyAssignment
                ? 'jn-week-day--assigned'
                : day.hasService
                  ? 'jn-week-day--service'
                  : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={day.isoDate}
                type="button"
                role="listitem"
                className={classes}
                disabled={!day.firstServiceId}
                aria-label={`${day.letter} ${day.dayNumber}${
                  day.hasMyAssignment
                    ? ', tienes asignación'
                    : day.hasService
                      ? ', hay servicio'
                      : ''
                }`}
                onClick={() => {
                  if (day.firstServiceId) {
                    if (onOpenServiceInAgenda) {
                      onOpenServiceInAgenda(day.firstServiceId);
                    } else if (onNavigateToAgenda) {
                      onNavigateToAgenda();
                    }
                  }
                }}
              >
                <span className="jn-week-day-letter">{day.letter}</span>
                <span className="jn-week-day-num">{day.dayNumber}</span>
                {(day.hasMyAssignment || day.hasService) && (
                  <span
                    className={`jn-week-day-dot ${
                      day.hasMyAssignment ? '' : 'jn-week-day-dot--muted'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Aviso destacado de responsabilidad semanal (imposible no verlo) */}
      {myUpcomingAssignment && upcomingService && (
        <section className="jn-home-duty-card" aria-label="Tu responsabilidad de la semana">
          <div className="jn-home-duty-bar" aria-hidden="true" />
          <div className="jn-home-duty-body">
            <div className="jn-home-duty-copy">
              <span className="jn-micro-label">Te toca servir esta semana</span>
              <strong className="jn-home-duty-title">
                {myUpcomingAssignment.assignment.funcion_musical} · {upcomingService.titulo}
              </strong>
              <span className="jn-home-duty-meta st-mono">
                {formatDisplayDate(upcomingService.fecha)} · {upcomingService.hora_inicio}
                {upcomingService.ubicacion ? ` · ${upcomingService.ubicacion}` : ''}
              </span>
              {rsvpError && <span className="empty-hint">{rsvpError}</span>}
            </div>
            <div className="jn-home-duty-actions">
              {myPendingUpcomingAssignment && onRespondToAssignment ? (
                <>
                  <button
                    type="button"
                    className={`jn-home-duty-btn-primary jn-morph-btn${
                      confirmMorph.feedback !== 'idle' ? ` is-${confirmMorph.feedback}` : ''
                    }`}
                    disabled={respondingRsvp}
                    onClick={() => void handleRsvp('aceptado')}
                  >
                    {confirmMorph.feedback === 'loading' && (
                      <span className="jn-btn-spinner" aria-hidden="true" />
                    )}
                    {confirmMorph.feedback === 'success' && (
                      <span aria-hidden="true">✓</span>
                    )}
                    <span>Confirmar</span>
                  </button>
                  <button
                    type="button"
                    className="jn-home-duty-btn-ghost"
                    disabled={respondingRsvp}
                    onClick={() => void handleRsvp('rechazado')}
                  >
                    No puedo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="jn-home-duty-btn-confirmed"
                  onClick={() =>
                    onOpenServiceInAgenda
                      ? onOpenServiceInAgenda(upcomingService.id)
                      : onNavigateToAgenda?.()
                  }
                >
                  Confirmado
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {visibleAnnouncements
        .filter((a) => a.lifecycle === 'visible')
        .sort(
          (a, b) =>
            Number(b.announcement.prioridad === 'urgente') -
              Number(a.announcement.prioridad === 'urgente') ||
            b.announcement.created_at.localeCompare(a.announcement.created_at),
        )
        .slice(0, 1)
        .map(({ announcement: a }) => (
          <AnnouncementCard
            key={a.id + ':' + a.revision}
            announcement={a}
            member={activeRemoteMembership}
            gateway={gateway}
            author={teamMembers.find((m) => m.user.id === a.creado_por)?.user.nombre}
            compact
          />
        ))}

      {pendingRequestBanner && activeRemoteMembership?.estado !== 'activa' && (
        <InlineNotice tone="info" role="status">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--space-3)',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>
                Tu solicitud para unirte a {pendingRequestBanner.team_nombre} fue enviada.
              </strong>{' '}
              Un administrador del equipo debe aprobarla para darte acceso.
            </div>
            {onOpenAccountAndSync && (
              <Button variant="secondary" size="sm" onClick={onOpenAccountAndSync}>
                Ver estado
              </Button>
            )}
          </div>
        </InlineNotice>
      )}

      {activeRemoteMembership && (
        <TeamActivityPanel
          dbName={dbName}
          member={activeRemoteMembership}
          services={teamServices}
          mode="responses"
          agenda={agenda}
          onChanged={onActivityChanged}
        />
      )}

      {activeRemoteMembership && upcomingService && (
        <TeamActivityPanel
          dbName={dbName}
          member={activeRemoteMembership}
          services={teamServices}
          serviceId={upcomingService.id}
          mode="practice"
          onChanged={onActivityChanged}
        />
      )}

      {/* Gamificación / Progreso del mes */}
      {activeRemoteMembership && (
        <section className="jn-home-progress-card" aria-label="Tu progreso este mes">
          <SectionHeader title="Tu progreso este mes" />
          <TeamActivityPanel
            dbName={dbName}
            member={activeRemoteMembership}
            services={teamServices}
            mode="progress"
            onChanged={onActivityChanged}
          />
        </section>
      )}

      {/* Guía de primeros pasos (desaparece al completar los 3 pasos) */}
      {showChecklist && (
        <Surface variant="elevated">
          <div className="stack-sm">
            <SectionHeader
              title="Primeros pasos"
              subtitle="Prepara tu repertorio y prueba el Modo Escenario en minutos."
            />
            <ul className="jn-checklist jn-stagger-group">
              <li className={`jn-checklist-item ${step1Done ? 'jn-checklist-item--done' : ''}`}>
                <span>1. Agrega tu primera canción</span>
                {step1Done ? (
                  <Chip tone="success">Listo</Chip>
                ) : (
                  <Button variant="secondary" size="sm" onClick={onNavigateToSongs}>
                    Ir a Canciones
                  </Button>
                )}
              </li>
              <li className={`jn-checklist-item ${step2Done ? 'jn-checklist-item--done' : ''}`}>
                <span>2. Arma tu primer setlist</span>
                {step2Done ? (
                  <Chip tone="success">Listo</Chip>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onNavigateToSetlists ?? onPrepareSetlist}
                  >
                    Ir a Setlists
                  </Button>
                )}
              </li>
              <li className={`jn-checklist-item ${step3Done ? 'jn-checklist-item--done' : ''}`}>
                <span>3. Prueba el Modo Escenario</span>
                {step3Done ? (
                  <Chip tone="success">Listo</Chip>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onNavigateToSetlists ?? onPrepareSetlist}
                  >
                    Abrir en Setlists
                  </Button>
                )}
              </li>
            </ul>
          </div>
        </Surface>
      )}

      <div className="st-desktop-home-grid">
        {/* Hero Próximo Servicio */}
        <section className="st-desktop-home-main jn-home-upcoming" aria-label="Próximo servicio">
          <SectionHeader title="Próximo servicio" />

          {upcomingService ? (
            <div className="jn-home-upcoming-card">
              <EventShowcaseCard
                eventType={upcomingService.tipo_evento}
                canceled={upcomingService.estado === 'cancelado'}
                size="hero"
                eyebrow={computeCountdownLabel(upcomingService.fecha, todayIso)}
                title={upcomingService.titulo}
                meta={
                  <span className="st-mono">
                    {formatDisplayDate(upcomingService.fecha)} · {upcomingService.hora_inicio}
                    {upcomingService.ubicacion ? ` · ${upcomingService.ubicacion}` : ''}
                  </span>
                }
                ctaLabel="Abrir servicio"
                onCtaClick={() =>
                  onOpenServiceInAgenda
                    ? onOpenServiceInAgenda(upcomingService.id)
                    : onNavigateToAgenda?.()
                }
                onCardClick={() =>
                  onOpenServiceInAgenda
                    ? onOpenServiceInAgenda(upcomingService.id)
                    : onNavigateToAgenda?.()
                }
              />

              <div className="jn-home-upcoming-footer">
                <div className="jn-home-upcoming-meta">
                  {facepileMembers.length > 0 && (
                    <div className="jn-home-upcoming-people">
                      <div className="jn-facepile" aria-label="Integrantes convocados">
                        {facepileMembers.map((m) => (
                          <span
                            key={m.id}
                            className="jn-facepile-item"
                            title={`${m.name} (${m.role})`}
                          >
                            <UserAvatar
                              name={m.name}
                              avatarUrl={m.avatarUrl}
                              gateway={gateway}
                              online={isOnline}
                              size="sm"
                            />
                          </span>
                        ))}
                      </div>
                      <span className="jn-home-upcoming-count">
                        {extraFacepileCount > 0
                          ? `+${extraFacepileCount} más`
                          : activeAssignments.length === 1
                            ? '1 asignado'
                            : `${activeAssignments.length} asignados`}
                      </span>
                    </div>
                  )}

                  <div className="jn-progress-wrap">
                    <div className="jn-home-upcoming-stats">
                      <span>
                        {confirmedCount}/{totalAssigned} confirmados · {linkedSongsCount}{' '}
                        {linkedSongsCount === 1 ? 'canción lista' : 'canciones listas'}
                      </span>
                      <span className="st-mono">{prepPercent}%</span>
                    </div>
                    <div className="jn-progress-track" aria-hidden="true">
                      <div
                        className="jn-progress-fill"
                        style={{ transform: `scaleX(${Math.max(0, Math.min(1, prepPercent / 100))})` }}
                      />
                    </div>
                  </div>
                </div>

                {myPendingUpcomingAssignment && onRespondToAssignment && (
                  <div className="mmw-notice mmw-notice--info" role="status">
                    <div className="stack-xs">
                      <strong>
                        Te toca: {myPendingUpcomingAssignment.assignment.funcion_musical}
                      </strong>
                      {rsvpError && <span className="empty-hint">{rsvpError}</span>}
                      <div className="button-row">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={respondingRsvp}
                          onClick={() => void handleRsvp('aceptado')}
                        >
                          Sí, asistiré
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={respondingRsvp}
                          onClick={() => void handleRsvp('rechazado')}
                        >
                          No puedo
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="jn-home-upcoming-cta">
                  <StageLaunchButton versionId={upcomingService.setlist_version_id} onOpen={onOpenStageMode} />
                  {(!upcomingService.setlist_version_id || !onOpenStageMode) && (
                    <Button
                      variant="primary"
                      onClick={onPrepareSetlist ?? onNavigateToSetlists}
                    >
                      <AppIcon name="queue_music" size={18} />
                      <span>Preparar setlist</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <Surface variant="elevated">
              <div className="stack-sm">
                <p className="empty-hint">
                  Todavía no hay un servicio programado para esta semana.
                </p>
                {onNavigateToAgenda && (
                  <div className="button-row">
                    <Button variant="primary" onClick={onNavigateToAgenda}>
                      Programar servicio
                    </Button>
                  </div>
                )}
              </div>
            </Surface>
          )}
        </section>

        {/* Columna secundaria: Canciones para repasar + Anuncios vigentes (si existen) */}
        <div className="st-desktop-home-side">
          <Surface variant="elevated">
            <div className="stack-sm">
              <SectionHeader
                title={practiceSongs.length > 0 ? 'Canciones para repasar' : 'Repertorio reciente'}
                action={
                  <button type="button" className="st-back-link" onClick={onNavigateToSongs}>
                    Ver todas
                  </button>
                }
              />
              {songsToShow.length > 0 ? (
                <ul className="mmw-list" aria-label="Canciones para repasar">
                  {songsToShow.map((song) => (
                    <li key={song.id} className="mmw-list-row mmw-list-row--interactive">
                      <button
                        type="button"
                        className="mmw-list-row-trigger"
                        onClick={() => (onOpenSong ? onOpenSong(song.id) : onNavigateToSongs())}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
                          <span
                            className={`jn-song-cover ${getCoverEnergyClass(song.bpm)}`}
                            aria-hidden="true"
                          >
                            <span className="jn-song-cover-key">{song.key || '—'}</span>
                            <span className="jn-song-cover-bpm">
                              {song.bpm ? `${song.bpm}` : 'BPM'}
                            </span>
                          </span>
                          <div className="mmw-list-row-main">
                            <div className="mmw-list-row-title">{song.title}</div>
                            <div className="mmw-list-row-sub">
                              Tono {song.key || '—'}
                              {song.bpm ? ` · ${song.bpm} BPM` : ''}
                            </div>
                          </div>
                        </div>
                        <AppIcon name="chevron_right" size={18} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-hint">
                  Agrega canciones para tener letras, acordes y transposición listos para el equipo.
                </p>
              )}
            </div>
          </Surface>

          {visibleAnnouncements.length > 0 && (
            <Surface variant="subtle">
              <div className="stack-sm">
                <SectionHeader
                  title="Anuncios vigentes"
                  action={
                    onOpenCommunications ? (
                      <button
                        type="button"
                        className="st-back-link"
                        onClick={onOpenCommunications}
                      >
                        Ver todo
                      </button>
                    ) : undefined
                  }
                />
                <ul className="mmw-list" aria-label="Anuncios vigentes">
                  {visibleAnnouncements.slice(0, 3).map((entry) => (
                    <li key={entry.announcement.id} className="mmw-list-row">
                      <div className="mmw-list-row-static">
                        <div className="mmw-list-row-main">
                          <div className="mmw-list-row-title">
                            {entry.announcement.titulo}
                          </div>
                          <div className="mmw-list-row-sub">
                            {entry.announcement.contenido}
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </Surface>
          )}
        </div>
      </div>
    </div>
  );
};
