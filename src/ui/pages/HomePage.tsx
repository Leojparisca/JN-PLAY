import { FormEvent, useState } from 'react';
import { AnnouncementView } from '../../application/communicationsService';
import { WorkspaceSnapshot } from '../../application/workspaceService';
import {
  AppSyncStatus,
  getHumanRoleLabel,
  getHumanSyncStatusCopy,
} from '../../domain/labels';
import { Membership, Service, Song } from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import {
  MyJoinRequestSummary,
  RemoteTeamMembershipSummary,
} from '../../infrastructure/remote/backendGateway';
import {
  AppIcon,
  Button,
  Chip,
  InlineNotice,
  SectionHeader,
  SelectField,
  StatusIndicator,
  Surface,
  TextField,
} from '../design-system';
import { AdminSectionTab } from './AdminPage';
import { MemberAssignmentSummary } from '../../infrastructure/idb/teamAndServiceRepository';

interface HomePageProps {
  workspace: WorkspaceSnapshot;
  isOnline: boolean;
  onCreateTeam: (nombre: string, descripcion?: string) => Promise<void>;
  onSelectTeam: (teamId: string) => Promise<void>;
  onNavigateToSongs: () => void;
  onNavigateToSetlists?: () => void;
  onNavigateToAgenda?: () => void;
  onNavigateToTeam?: () => void;
  upcomingService?: Service | null;
  nextRehearsal?: Service | null;
  recentSongs?: Song[];
  myAssignments?: MemberAssignmentSummary[];
  practiceSongs?: Array<{ id: string; title: string; key: string }>;
  activeRemoteMembership?: Membership | null;
  sessionEmail?: string | null;
  onOpenSong?: (songId: string) => void;
  onOpenStageMode?: (versionId: string) => void;
  unreadNotificationsCount?: number;
  visibleAnnouncements?: AnnouncementView[];
  syncStatus?: AppSyncStatus;
  remoteSyncLabel?: string;
  myJoinRequests?: MyJoinRequestSummary[];
  remoteTeams?: RemoteTeamMembershipSummary[];
  onOpenCommunications?: () => void;
  onOpenAdmin?: (tab?: AdminSectionTab) => void;
  onOpenAccountAndSync?: () => void;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return 'No disponible';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatServiceStatus(estado: Service['estado']): string {
  switch (estado) {
    case 'planificado':
      return 'Programado';
    case 'confirmado':
      return 'Confirmado';
    case 'en_curso':
      return 'En curso';
    case 'finalizado':
      return 'Finalizado';
    case 'cancelado':
      return 'Cancelado';
  }
}

function formatEventType(tipo: Service['tipo_evento']): string {
  switch (tipo) {
    case 'servicio':
      return 'Servicio';
    case 'ensayo':
      return 'Ensayo';
    case 'evento_especial':
      return 'Evento especial';
  }
}

export const HomePage = ({
  workspace,
  isOnline,
  onCreateTeam,
  onSelectTeam,
  onNavigateToSongs,
  onNavigateToSetlists,
  onNavigateToAgenda,
  onNavigateToTeam,
  upcomingService: teamUpcomingService = null,
  nextRehearsal = null,
  recentSongs = [],
  myAssignments = [],
  practiceSongs = [],
  activeRemoteMembership = null,
  sessionEmail = null,
  onOpenSong,
  onOpenStageMode,
  unreadNotificationsCount = 0,
  visibleAnnouncements = [],
  syncStatus = 'solo_local',
  remoteSyncLabel,
  myJoinRequests = [],
  remoteTeams = [],
  onOpenCommunications,
  onOpenAdmin,
  onOpenAccountAndSync,
}: HomePageProps) => {
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [showNewTeamForm, setShowNewTeamForm] = useState(workspace.teams.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const upcomingService = activeRemoteMembership?.rol === 'integrante'
    ? myAssignments[0]?.service ?? null : teamUpcomingService;

  const canManageDirection = activeRemoteMembership
    ? canPerformPermissionAction('song:write', { membership: activeRemoteMembership }) ||
      canPerformPermissionAction('setlist:edit_draft', { membership: activeRemoteMembership }) ||
      canPerformPermissionAction('service:write', { membership: activeRemoteMembership }) ||
      canPerformPermissionAction('team:admin_config', { membership: activeRemoteMembership })
    : true;

  const canEditSongs = activeRemoteMembership
    ? canPerformPermissionAction('song:write', { membership: activeRemoteMembership })
    : true;

  const canEditSetlists = activeRemoteMembership
    ? canPerformPermissionAction('setlist:edit_draft', { membership: activeRemoteMembership })
    : true;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!teamName.trim()) {
      setError('El nombre del equipo local es obligatorio.');
      return;
    }
    try {
      setSaving(true);
      await onCreateTeam(teamName, teamDesc);
      setTeamName('');
      setTeamDesc('');
      setShowNewTeamForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el equipo local.');
    } finally {
      setSaving(false);
    }
  };

  const greetingTitle = workspace.activeTeam
    ? workspace.activeTeam.nombre
    : 'Inicio';

  const pendingRequestBanner = myJoinRequests.find((r) => r.request.estado === 'pendiente') ?? null;

  const syncSummaryCopy = getHumanSyncStatusCopy(syncStatus, workspace.pendingSyncCount);

  const roleSubtitle = activeRemoteMembership
    ? activeRemoteMembership.estado === 'activa'
      ? `Tu rol: ${getHumanRoleLabel(activeRemoteMembership.rol)}`
      : activeRemoteMembership.estado === 'pendiente'
        ? 'Solicitud enviada · Pendiente de aprobación'
        : `Membresía: ${activeRemoteMembership.estado}`
    : sessionEmail
      ? `Sesión: ${sessionEmail}`
      : 'Tu espacio musical';

  return (
    <div className="page-stack">
      <header className="page-header">
        <div className="mmw-page-header-copy">
          <span className="mmw-field-hint">
            {workspace.activeTeam ? roleSubtitle : 'JN PLAY · Espacio musical'}
          </span>
          <h1>{greetingTitle}</h1>
          <p className="page-subtitle">
            {workspace.activeTeam?.descripcion ||
              'Canciones, setlists y agenda disponibles aunque trabajes sin conexión.'}
          </p>
        </div>
        <div className="mmw-page-header-action" style={{ alignItems: 'center' }}>
          <StatusIndicator
            tone={syncSummaryCopy.tone === 'danger' ? 'danger' : isOnline ? 'success' : 'neutral'}
            label={remoteSyncLabel ?? syncSummaryCopy.label}
            pulse={syncStatus === 'sincronizando' || (isOnline && workspace.pendingSyncCount > 0)}
          />
          {upcomingService?.setlist_version_id && onOpenStageMode && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => onOpenStageMode(upcomingService.setlist_version_id!)}
            >
              <AppIcon name="fullscreen" size={18} />
              <span>Abrir Modo Escenario</span>
            </Button>
          )}
        </div>
      </header>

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
                Ver estado en Mi cuenta
              </Button>
            )}
          </div>
        </InlineNotice>
      )}

      {!workspace.activeTeam && remoteTeams.length > 0 && (
        <InlineNotice tone="info" role="status">
          Tienes {remoteTeams.length} {remoteTeams.length === 1 ? 'equipo vinculado' : 'equipos vinculados'} en tu cuenta.
        </InlineNotice>
      )}

      <div className="st-desktop-home-grid">
        {/* Columna principal (7 cols en escritorio): Servicio focal + Repertorio + Equipo local */}
        <div className="page-stack">
          <Surface variant="spotlight">
            {workspace.activeTeam ? (
              <div className="team-context-box">
                <div className="panel-header">
                  <div>
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontWeight: 600,
                        color: 'var(--accent-primary)',
                      }}
                    >
                      Próximo servicio o ensayo
                    </span>
                    <h2 style={{ marginTop: 2 }}>
                      {upcomingService ? upcomingService.titulo : 'Sin servicio programado aún'}
                    </h2>
                    <p className="mmw-section-sub">
                      {upcomingService
                        ? `${upcomingService.fecha} · ${upcomingService.hora_inicio}${
                            upcomingService.ubicacion ? ` · ${upcomingService.ubicacion}` : ''
                          }`
                        : 'Programa un ensayo o servicio en Agenda para verlo aquí.'}
                    </p>
                  </div>
                  {upcomingService ? (
                    <Chip tone={upcomingService.setlist_version_id ? 'success' : 'neutral'}>
                      {upcomingService.setlist_version_id
                        ? 'Setlist vinculado'
                        : formatServiceStatus(upcomingService.estado)}
                    </Chip>
                  ) : (
                    workspace.teams.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowNewTeamForm((v) => !v)}
                      >
                        {showNewTeamForm ? 'Cerrar' : '+ Nuevo equipo'}
                      </Button>
                    )
                  )}
                </div>

                {upcomingService && (
                  <dl className="home-service-facts">
                    <div>
                      <dt>Tipo de actividad</dt>
                      <dd>{formatEventType(upcomingService.tipo_evento)}</dd>
                    </div>
                    <div>
                      <dt>Estado</dt>
                      <dd>{formatServiceStatus(upcomingService.estado)}</dd>
                    </div>
                  </dl>
                )}

                <div className="form-actions">
                  <Button variant="primary" onClick={onNavigateToSongs}>
                    Abrir biblioteca de canciones
                  </Button>
                  {upcomingService?.setlist_version_id && onOpenStageMode && (
                    <Button
                      variant="secondary"
                      aria-label="Abrir modo escenario del próximo servicio"
                      onClick={() => onOpenStageMode(upcomingService.setlist_version_id!)}
                    >
                      <AppIcon name="play_arrow" size={18} />
                      <span>Modo escenario</span>
                    </Button>
                  )}
                  {onNavigateToSetlists && (
                    <Button variant="secondary" onClick={onNavigateToSetlists}>
                      Setlists
                    </Button>
                  )}
                  {onNavigateToAgenda && (
                    <Button variant="secondary" onClick={onNavigateToAgenda}>
                      Ver en agenda
                    </Button>
                  )}
                </div>

                <div
                  className="badge-row"
                  style={{
                    paddingTop: 'var(--space-2)',
                    borderTop: '1px solid var(--border-subtle)',
                    justifyContent: 'space-between',
                  }}
                >
                  <div className="badge-row">
                    {onOpenCommunications && (
                      <Button variant="ghost" size="sm" onClick={onOpenCommunications}>
                        <span>Comunicaciones</span>
                        {unreadNotificationsCount > 0 && (
                          <span className="notif-badge">{unreadNotificationsCount}</span>
                        )}
                      </Button>
                    )}
                    {onOpenAccountAndSync && (
                      <Button variant="ghost" size="sm" onClick={onOpenAccountAndSync}>
                        Mi cuenta
                      </Button>
                    )}
                    {onOpenAdmin && (
                      <Button variant="ghost" size="sm" onClick={() => onOpenAdmin('resumen')}>
                        Administración y respaldos
                      </Button>
                    )}
                  </div>
                  {workspace.teams.length > 0 && upcomingService && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowNewTeamForm((v) => !v)}
                    >
                      {showNewTeamForm ? 'Cerrar' : '+ Nuevo equipo'}
                    </Button>
                  )}
                </div>

                {workspace.teams.length > 1 && (
                  <SelectField
                    id="active-team-select"
                    label="Cambiar equipo"
                    value={workspace.activeTeam.id}
                    onChange={(e) => onSelectTeam(e.target.value)}
                  >
                    {workspace.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre}
                      </option>
                    ))}
                  </SelectField>
                )}
              </div>
            ) : (
              <div className="team-context-box">
                <SectionHeader
                  title="Crear equipo"
                  subtitle="Organiza el repertorio y los servicios de tu equipo."
                />
                <p className="empty-hint">
                  Aún no hay un equipo configurado en este dispositivo. Crea uno aquí para empezar
                  sin conexión o inicia sesión en Mi cuenta para unirte a tu equipo.
                </p>
              </div>
            )}

            {(showNewTeamForm || !workspace.activeTeam) && (
              <form className="form-stack sub-form" onSubmit={handleCreate} noValidate>
                {error && (
                  <InlineNotice tone="danger" role="alert">
                    {error}
                  </InlineNotice>
                )}
                <div className="form-grid-2">
                  <TextField
                    id="new-team-name"
                    label="Nombre del equipo"
                    required
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Ej. Alabanza Iglesia Central"
                  />
                  <TextField
                    id="new-team-desc"
                    label="Descripción (opcional)"
                    type="text"
                    value={teamDesc}
                    onChange={(e) => setTeamDesc(e.target.value)}
                    placeholder="Contexto local sin cuentas ni autenticación"
                  />
                </div>
                <div className="form-actions">
                  <Button type="submit" variant="primary" loading={saving}>
                    {saving ? 'Creando…' : 'Crear equipo'}
                  </Button>
                </div>
              </form>
            )}
          </Surface>

          {activeRemoteMembership && myAssignments.length > 0 && (
            <section className="field-band"><h2>Mis próximas asignaciones</h2>
              <ul className="mmw-list">{myAssignments.slice(0, 5).map(a => <li className="mmw-list-row" key={a.assignment.id}>
                <div><strong>{a.service.titulo}</strong><p>{a.service.fecha} · {a.assignment.funcion_musical}</p></div>
                {onNavigateToAgenda && <Button variant="ghost" onClick={onNavigateToAgenda}>Ver agenda</Button>}
              </li>)}</ul>
            </section>
          )}
          {activeRemoteMembership && practiceSongs.length > 0 && (
            <section className="field-band"><h2>Canciones del próximo servicio</h2>
              <ul className="mmw-list">{practiceSongs.map(s => <li className="mmw-list-row" key={s.id}>
                <button className="mmw-list-row-trigger" onClick={() => onOpenSong ? onOpenSong(s.id) : onNavigateToSongs()}>
                  <strong>{s.title}</strong><span className="st-mono">{s.key}</span>
                </button>
              </li>)}</ul>
            </section>
          )}
          {/* Repertorio de la biblioteca */}
          {workspace.activeTeam && !activeRemoteMembership && (
            <section className="field-band">
              <div className="panel-header">
                <h2>Repertorio para practicar</h2>
                <button
                  type="button"
                  className="st-link-action"
                  onClick={onNavigateToSongs}
                >
                  Explorar biblioteca
                </button>
              </div>

              {recentSongs.length > 0 ? (
                <ul className="mmw-list" aria-label="Repertorio para practicar">
                  {recentSongs.map((song, index) => (
                    <li key={song.id} className="mmw-list-row">
                      <button
                        type="button"
                        className="mmw-list-row-trigger"
                        onClick={() => (onOpenSong ? onOpenSong(song.id) : onNavigateToSongs())}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', minWidth: 0, flex: '1 1 200px' }}>
                          <span className="st-index-num" style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <div className="mmw-list-row-main">
                            <span className="mmw-list-row-title">{song.titulo}</span>
                            <span className="mmw-list-row-sub">
                              {song.artista || 'Autor no especificado'}
                            </span>
                          </div>
                        </div>
                        <span
                          className="st-mono"
                          style={{ color: 'var(--accent-primary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}
                        >
                          {song.tonalidad_original_raiz
                            ? `${song.tonalidad_original_raiz}${song.tonalidad_original_modo === 'menor' ? 'm' : ''}`
                            : 'Sin tono'}
                          {song.bpm_original ? ` · ${song.bpm_original} BPM` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-hint">
                  Todavía no hay canciones en este equipo. Agrega la primera desde Canciones.
                </p>
              )}
            </section>
          )}
        </div>

        {/* Columna derecha (5 cols en escritorio): Ensayo, Avisos y Dirección */}
        <div className="page-stack">
          {workspace.activeTeam && nextRehearsal && (
            <section className="field-band">
              <h2>Próximo ensayo</h2>
              <Surface variant="elevated">
                <strong style={{ fontSize: 'var(--text-md)' }}>{nextRehearsal.titulo}</strong>
                <span className="mmw-field-hint">
                  {nextRehearsal.fecha} · {nextRehearsal.hora_inicio}
                </span>
                {nextRehearsal.ubicacion && (
                  <span className="mmw-field-hint">{nextRehearsal.ubicacion}</span>
                )}
              </Surface>
            </section>
          )}

          {workspace.activeTeam && (
            <section className="field-band">
              <div className="panel-header" style={{ flexWrap: 'nowrap' }}>
                <h2 style={{ fontSize: 'var(--text-lg)' }}>
                  Anuncios vigentes ({visibleAnnouncements.length})
                </h2>
                {onOpenCommunications && (
                  <button
                    type="button"
                    className="st-link-action"
                    style={{ flexShrink: 0 }}
                    onClick={onOpenCommunications}
                  >
                    Ver todos
                  </button>
                )}
              </div>

              {visibleAnnouncements.length > 0 ? (
                <ul className="mmw-list">
                  {visibleAnnouncements.slice(0, 3).map(({ announcement, expiringSoon }) => (
                    <li key={announcement.id} className="mmw-list-row">
                      <div className="mmw-list-row-static">
                        <div className="mmw-list-row-main">
                          <div className="mmw-list-row-title">{announcement.titulo}</div>
                          <div className="mmw-list-row-sub">{announcement.contenido}</div>
                        </div>
                        <div className="badge-row">
                          <Chip>{announcement.prioridad}</Chip>
                          {expiringSoon && <Chip tone="danger">Próximo a vencer</Chip>}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-hint">No hay avisos activos para el equipo en este momento.</p>
              )}
            </section>
          )}

          {workspace.activeTeam && canManageDirection && (
            <section className="field-band">
              <h2>Acciones rápidas</h2>
              <div className="st-actions-grid-2">
                {canEditSongs && (
                  <button
                    type="button"
                    className="st-action-tile"
                    onClick={onNavigateToSongs}
                  >
                    <AppIcon name="library_music" size={20} />
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      Gestionar repertorio
                    </span>
                  </button>
                )}
                {canEditSetlists && onNavigateToSetlists && (
                  <button
                    type="button"
                    className="st-action-tile"
                    onClick={onNavigateToSetlists}
                  >
                    <AppIcon name="queue_music" size={20} />
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      Preparar setlists
                    </span>
                  </button>
                )}
                {onNavigateToTeam && (
                  <button
                    type="button"
                    className="st-action-tile"
                    onClick={onNavigateToTeam}
                  >
                    <AppIcon name="group" size={20} />
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      Equipo e integrantes
                    </span>
                  </button>
                )}
                {onOpenAdmin && (
                  <button
                    type="button"
                    className="st-action-tile"
                    onClick={() => onOpenAdmin('respaldos')}
                  >
                    <AppIcon name="settings" size={20} />
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      Respaldos y ajustes
                    </span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      <Surface variant="subtle">
        <div className="panel-header"><strong>Estado de la aplicación</strong>
          <StatusIndicator tone={syncSummaryCopy.tone} label={remoteSyncLabel ?? syncSummaryCopy.label} />
        </div>
        <details>
        <summary>Ver detalles</summary>
        <dl className="status-grid">
          <div className="status-metric">
            <dt>Estado</dt>
            <dd>{remoteSyncLabel ?? syncSummaryCopy.label}</dd>
          </div>
          <div className="status-metric">
            <dt>Conexión</dt>
            <dd>{isOnline ? 'En línea' : 'Sin conexión (guardado en este dispositivo)'}</dd>
          </div>
          <div className="status-metric">
            <dt>Cambios por enviar</dt>
            <dd className="num">
              {workspace.pendingSyncCount === 0
                ? 'Todo al día'
                : workspace.pendingSyncCount === 1
                  ? '1 cambio pendiente'
                  : `${workspace.pendingSyncCount} cambios pendientes`}
            </dd>
          </div>
          {workspace.storageInfo.supported && (
            <div className="status-metric">
              <dt>Espacio usado en este dispositivo</dt>
              <dd className="num">
                {formatBytes(workspace.storageInfo.usageBytes)} /{' '}
                {formatBytes(workspace.storageInfo.quotaBytes)}
              </dd>
            </div>
          )}
        </dl>
        <p className="field-help">
          Tus canciones, setlists y agenda quedan guardados en este dispositivo para usarlos en el
          ensayo o en el escenario aunque no tengas internet.
        </p>
        </details>
        <div className="form-actions">
          {onOpenAccountAndSync && (
            <Button variant="secondary" size="sm" onClick={onOpenAccountAndSync}>
              Ver Mi cuenta y sincronización
            </Button>
          )}
          {onOpenAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenAdmin('respaldos')}
            >
              Exportar o restaurar respaldo
            </Button>
          )}
        </div>
      </Surface>
    </div>
  );
};
