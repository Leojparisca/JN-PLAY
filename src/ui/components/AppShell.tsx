import { useCallback, useEffect, useMemo, useState } from 'react';
import { createAdminAndBackupService } from '../../application/adminAndBackupService';
import { createAgendaService } from '../../application/agendaService';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import {
  AnnouncementView,
  createCommunicationsService,
} from '../../application/communicationsService';
import { createSetlistService } from '../../application/setlistService';
import { createSongResourceService } from '../../application/songResourceService';
import { createSongService } from '../../application/songService';
import { createSyncEngineService } from '../../application/syncEngineService';
import { createTeamService } from '../../application/teamService';
import { WorkspaceSnapshot, createWorkspaceService } from '../../application/workspaceService';
import { Service } from '../../domain/models';
import { createCommunicationsAndAuditRepositories } from '../../infrastructure/idb/communicationsAndAuditRepository';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';
import { createIndexedDbRepositories } from '../../infrastructure/idb/repositories';
import { createSetlistRepositories } from '../../infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../../infrastructure/idb/teamAndServiceRepository';
import {
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
} from '../../infrastructure/remote/backendGateway';
import { createConfiguredRemoteGateway } from '../../infrastructure/remote/supabaseGateway';
import {
  NAV_ITEMS,
  NavSection,
  readSectionFromHash,
  writeSectionToHash,
} from '../navigation';
import { AccountAndSyncPanel } from '../components/AccountAndSyncPanel';
import { AdminPage, AdminSectionTab } from '../pages/AdminPage';
import { AgendaPage } from '../pages/AgendaPage';
import { HomePage } from '../pages/HomePage';
import { SetlistsPage } from '../pages/SetlistsPage';
import { SongsPage } from '../pages/SongsPage';
import { StageModeView } from '../pages/StageModeView';
import { TeamPage } from '../pages/TeamPage';

interface AppShellProps {
  dbName?: string;
  remoteGateway?: RemoteBackendGateway | null;
}

export const AppShell = ({ dbName = DEFAULT_DB_NAME, remoteGateway }: AppShellProps) => {
  const configuredRemote = useMemo(() => {
    if (remoteGateway !== undefined) {
      return { gateway: remoteGateway, configurationError: undefined };
    }
    return createConfiguredRemoteGateway();
  }, [remoteGateway]);

  const repos = useMemo(() => createIndexedDbRepositories(dbName), [dbName]);
  const setlistRepos = useMemo(() => createSetlistRepositories(dbName), [dbName]);
  const teamAndServiceRepos = useMemo(() => createTeamAndServiceRepositories(dbName), [dbName]);
  const commAndAuditRepos = useMemo(
    () => createCommunicationsAndAuditRepositories(dbName),
    [dbName],
  );
  const syncAndResourceRepos = useMemo(
    () => createSyncAndResourceRepositories(dbName),
    [dbName],
  );
  const workspaceService = useMemo(
    () => createWorkspaceService(repos.teamRepo, repos.syncQueueRepo),
    [repos],
  );
  const songService = useMemo(
    () => createSongService(repos.songRepo, repos.arrangementRepo, repos.syncQueueRepo),
    [repos],
  );
  const setlistService = useMemo(
    () => createSetlistService(setlistRepos.setlistRepo, setlistRepos.setlistVersionRepo),
    [setlistRepos],
  );
  const teamService = useMemo(
    () =>
      createTeamService(teamAndServiceRepos.memberRepo, teamAndServiceRepos.assignmentRepo),
    [teamAndServiceRepos],
  );
  const agendaService = useMemo(
    () =>
      createAgendaService(
        teamAndServiceRepos.serviceRepo,
        teamAndServiceRepos.assignmentRepo,
      ),
    [teamAndServiceRepos],
  );
  const communicationsService = useMemo(
    () =>
      createCommunicationsService(
        commAndAuditRepos.announcementRepo,
        commAndAuditRepos.notificationRepo,
        teamAndServiceRepos.serviceRepo,
      ),
    [commAndAuditRepos, teamAndServiceRepos.serviceRepo],
  );
  const adminAndBackupService = useMemo(
    () =>
      createAdminAndBackupService(
        repos.teamRepo,
        commAndAuditRepos.backupRepo,
        commAndAuditRepos.auditRepo,
      ),
    [commAndAuditRepos, repos.teamRepo],
  );
  const syncEngineService = useMemo(
    () => createSyncEngineService(syncAndResourceRepos, commAndAuditRepos.auditRepo),
    [commAndAuditRepos.auditRepo, syncAndResourceRepos],
  );
  const songResourceService = useMemo(
    () => createSongResourceService(syncAndResourceRepos),
    [syncAndResourceRepos],
  );
  const authAndGovernanceService = useMemo(
    () =>
      createAuthAndGovernanceService({
        teamRepo: repos.teamRepo,
        setlistRepo: setlistRepos.setlistRepo,
        setlistVersionRepo: setlistRepos.setlistVersionRepo,
        syncRepo: syncAndResourceRepos,
        backupRepo: commAndAuditRepos.backupRepo,
        auditRepo: commAndAuditRepos.auditRepo,
      }),
    [commAndAuditRepos, repos.teamRepo, setlistRepos, syncAndResourceRepos],
  );

  const [activeSection, setActiveSection] = useState<NavSection>(() => readSectionFromHash());
  const [adminTab, setAdminTab] = useState<AdminSectionTab | null>(null);
  const [showAccountAndSync, setShowAccountAndSync] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).has('invite');
  });
  const [remoteSession, setRemoteSession] = useState<RemoteSessionInfo | null>(null);
  const [remoteTeams, setRemoteTeams] = useState<RemoteTeamMembershipSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [visibleAnnouncements, setVisibleAnnouncements] = useState<AnnouncementView[]>([]);
  const [teamServices, setTeamServices] = useState<Service[]>([]);
  const [selectedSetlistId, setSelectedSetlistId] = useState<string | null>(null);
  const [requestedSongId, setRequestedSongId] = useState<string | null>(null);
  const [stageVersionId, setStageVersionId] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const loadCommunicationsSummary = useCallback(async (teamId: string | null) => {
    if (!teamId) {
      setUnreadNotificationsCount(0);
      setVisibleAnnouncements([]);
      return;
    }
    try {
      const [unreadCount, announcements] = await Promise.all([
        communicationsService.countUnreadNotifications(teamId),
        communicationsService.listAnnouncements(teamId),
      ]);
      setUnreadNotificationsCount(unreadCount);
      setVisibleAnnouncements(
        announcements.filter((entry) => entry.lifecycle === 'visible'),
      );
    } catch {
      // Silencioso en barra superior; los errores detallados se muestran en Comunicaciones.
    }
  }, [communicationsService]);

  const refreshWorkspace = useCallback(async () => {
    try {
      setInitError(null);
      const snapshot = await workspaceService.getSnapshot();
      setWorkspace(snapshot);
      void loadCommunicationsSummary(snapshot.activeTeam?.id ?? null);
    } catch (err) {
      setInitError(
        err instanceof Error ? err.message : 'No se pudo inicializar el almacenamiento local.',
      );
    }
  }, [loadCommunicationsSummary, workspaceService]);

  const refreshRemoteSession = useCallback(async () => {
    const gw = configuredRemote.gateway;
    if (!gw) {
      setRemoteSession(null);
      setRemoteTeams([]);
      return;
    }
    try {
      const session = await gw.getSession();
      setRemoteSession(session);
      if (session) {
        const list = await gw.listMyTeamsAndMemberships();
        setRemoteTeams(list);
        await syncAndResourceRepos.upsertRemoteTeamMembershipCache(list);
        const currentActiveId = await repos.teamRepo.getActiveTeamId();
        const firstActiveRemote =
          list.find((entry) => entry.membership.estado === 'activa') ?? list[0];
        if (!currentActiveId && firstActiveRemote) {
          await workspaceService.selectActiveTeam(firstActiveRemote.team.id);
        }
        await refreshWorkspace();
      } else {
        setRemoteTeams([]);
      }
    } catch {
      setRemoteSession(null);
      setRemoteTeams([]);
    }
  }, [
    configuredRemote.gateway,
    refreshWorkspace,
    repos.teamRepo,
    syncAndResourceRepos,
    workspaceService,
  ]);

  useEffect(() => {
    const gw = configuredRemote.gateway;
    if (!gw) return;
    return gw.onAuthStateChange(() => {
      void refreshRemoteSession();
    });
  }, [configuredRemote.gateway, refreshRemoteSession]);

  useEffect(() => {
    void refreshWorkspace();
    void refreshRemoteSession();
  }, [refreshRemoteSession, refreshWorkspace]);

  const activeRemoteMembership = useMemo(() => {
    if (!workspace?.activeTeam) return null;
    return (
      remoteTeams.find((entry) => entry.team.id === workspace.activeTeam!.id)?.membership ?? null
    );
  }, [remoteTeams, workspace?.activeTeam]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!adminTab || !workspace?.activeTeam) return;
    let cancelled = false;
    void agendaService.listServices(workspace.activeTeam.id).then((list) => {
      if (!cancelled) setTeamServices(list);
    });
    return () => {
      cancelled = true;
    };
  }, [adminTab, agendaService, workspace?.activeTeam]);

  const navigate = (section: NavSection) => {
    setAdminTab(null);
    setShowAccountAndSync(false);
    setActiveSection(section);
    writeSectionToHash(section);
  };

  if (stageVersionId && workspace?.activeTeam) {
    return (
      <StageModeView
        versionId={stageVersionId}
        teamId={workspace.activeTeam.id}
        setlistService={setlistService}
        isOnline={isOnline}
        onExit={() => setStageVersionId(null)}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="app-nav-desktop" aria-label="Navegación principal">
        <div className="brand-wordmark">
          <span className="brand-wordmark-mark" aria-hidden="true" />
          <div>
            <span className="brand-mark">JN PLAY</span>
            <span className="brand-sub">Gestión de alabanza</span>
          </div>
        </div>

        <ul className="nav-list">
          {NAV_ITEMS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={
                  adminTab === null && !showAccountAndSync && activeSection === item.id
                    ? 'nav-btn nav-btn-active'
                    : 'nav-btn'
                }
                aria-current={
                  adminTab === null && !showAccountAndSync && activeSection === item.id
                    ? 'page'
                    : undefined
                }
                onClick={() => navigate(item.id)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>

        <div className="nav-status-box">
          {unreadNotificationsCount > 0 && (
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => setAdminTab('comunicaciones')}
            >
              Notificaciones <span className="notif-badge">{unreadNotificationsCount}</span>
            </button>
          )}
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => {
              setShowAccountAndSync(false);
              setAdminTab('resumen');
            }}
          >
            Administración y respaldos
          </button>
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => {
              setAdminTab(null);
              setShowAccountAndSync(true);
            }}
          >
            {remoteSession ? `Cuenta (${remoteSession.email})` : 'Cuenta y sincronización'}
          </button>
          <p className={isOnline ? 'status-dot status-online' : 'status-dot status-offline'}>
            {isOnline ? 'En línea' : 'Sin conexión'}
          </p>
          <p className="status-caption">
            {workspace
              ? `${workspace.pendingSyncCount} pendientes locales — ${
                  configuredRemote.gateway
                    ? remoteSession
                      ? 'Sesión conectada'
                      : 'Sin sesión iniciada'
                    : 'Backend sin configurar'
                }`
              : 'Cargando almacenamiento…'}
          </p>
        </div>
      </aside>

      <div className="app-content-wrap">
        <header className="mobile-topbar">
          <div className="brand-wordmark">
            <span className="brand-wordmark-mark" aria-hidden="true" />
            <span className="brand-mark">JN PLAY</span>
          </div>
          <div className="badge-row">
            {unreadNotificationsCount > 0 && (
              <button
                type="button"
                className="notif-badge"
                aria-label={`Notificaciones sin leer: ${unreadNotificationsCount}`}
                onClick={() => setAdminTab('comunicaciones')}
              >
                {unreadNotificationsCount}
              </button>
            )}
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => {
                setAdminTab(null);
                setShowAccountAndSync(true);
              }}
            >
              {remoteSession ? 'Cuenta' : 'Sync'}
            </button>
            <span className={isOnline ? 'badge-local' : 'badge-rojo'}>
              {isOnline ? 'Local · En línea' : 'Local · Offline'}
            </span>
          </div>
        </header>

        <main className="app-main">
          {initError && (
            <div className="alert-rojo form-alert" role="alert">
              {initError}
            </div>
          )}

          {!workspace && !initError ? (
            <div className="surface-well" role="status">
              Inicializando base local IndexedDB…
            </div>
          ) : workspace ? (
            showAccountAndSync ? (
              <AccountAndSyncPanel
                gateway={configuredRemote.gateway}
                configurationError={configuredRemote.configurationError}
                isOnline={isOnline}
                activeTeamId={workspace.activeTeam?.id ?? null}
                localTeams={workspace.teams}
                session={remoteSession}
                activeRemoteMembership={activeRemoteMembership}
                remoteTeams={remoteTeams}
                authService={authAndGovernanceService}
                syncService={syncEngineService}
                syncRepo={syncAndResourceRepos}
                onSelectTeam={async (teamId) => {
                  setSelectedSetlistId(null);
                  setStageVersionId(null);
                  await workspaceService.selectActiveTeam(teamId);
                  await refreshWorkspace();
                }}
                onSessionChanged={refreshRemoteSession}
                onDataSynced={refreshWorkspace}
                onBackHome={() => {
                  setShowAccountAndSync(false);
                  navigate('inicio');
                }}
              />
            ) : adminTab ? (
              <AdminPage
                teamId={workspace.activeTeam?.id ?? null}
                initialTab={adminTab}
                services={teamServices}
                adminService={adminAndBackupService}
                communicationsService={communicationsService}
                gateway={configuredRemote.gateway}
                isOnline={isOnline}
                activeRemoteMembership={activeRemoteMembership}
                authService={authAndGovernanceService}
                onNavigateMain={(section) => navigate(section)}
                onWorkspaceChanged={async () => {
                  setSelectedSetlistId(null);
                  setStageVersionId(null);
                  await refreshWorkspace();
                }}
                onBackHome={() => {
                  setAdminTab(null);
                  navigate('inicio');
                }}
              />
            ) : (
              <>
                {activeSection === 'inicio' && (
                  <HomePage
                    workspace={workspace}
                    isOnline={isOnline}
                    remoteSyncLabel={
                      configuredRemote.gateway
                        ? remoteSession
                          ? activeRemoteMembership
                            ? `Conectado (${activeRemoteMembership.rol ?? 'pendiente'})`
                            : `Sesión iniciada (${remoteSession.email})`
                          : 'Configurado (inicia sesión en Cuenta y sincronización)'
                        : 'No configurado (solo almacenamiento local)'
                    }
                    onCreateTeam={async (nombre, desc) => {
                      setSelectedSetlistId(null);
                      setStageVersionId(null);
                      await workspaceService.createLocalTeam(nombre, desc);
                      await refreshWorkspace();
                    }}
                    onSelectTeam={async (teamId) => {
                      setSelectedSetlistId(null);
                      setStageVersionId(null);
                      await workspaceService.selectActiveTeam(teamId);
                      await refreshWorkspace();
                    }}
                    onNavigateToSongs={() => navigate('canciones')}
                    unreadNotificationsCount={unreadNotificationsCount}
                    visibleAnnouncements={visibleAnnouncements}
                    onOpenCommunications={() => setAdminTab('comunicaciones')}
                    onOpenAdmin={(tab = 'resumen') => setAdminTab(tab)}
                    onOpenAccountAndSync={() => setShowAccountAndSync(true)}
                  />
                )}

              {activeSection === 'canciones' && (
                <SongsPage
                  activeTeam={workspace.activeTeam}
                  songService={songService}
                  resourceService={songResourceService}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  actorMembershipId={activeRemoteMembership?.id ?? null}
                  activeRemoteMembership={activeRemoteMembership}
                  initialSongId={requestedSongId}
                  onClearInitialSong={() => setRequestedSongId(null)}
                  onReturnToSetlist={
                    selectedSetlistId ? () => navigate('setlists') : undefined
                  }
                  onPendingChange={refreshWorkspace}
                  onGoHome={() => navigate('inicio')}
                />
              )}

              {activeSection === 'setlists' && (
                <SetlistsPage
                  activeTeam={workspace.activeTeam}
                  setlistService={setlistService}
                  songService={songService}
                  teamService={teamService}
                  authService={authAndGovernanceService}
                  syncRepo={syncAndResourceRepos}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  activeRemoteMembership={activeRemoteMembership}
                  selectedSetlistId={selectedSetlistId}
                  onSelectSetlistId={setSelectedSetlistId}
                  onPendingChange={refreshWorkspace}
                  onOpenSongInLibrary={(songId) => {
                    setRequestedSongId(songId);
                    navigate('canciones');
                  }}
                  onOpenStageMode={(versionId) => setStageVersionId(versionId)}
                  onGoHome={() => navigate('inicio')}
                />
              )}

              {activeSection === 'agenda' && (
                <AgendaPage
                  activeTeam={workspace.activeTeam}
                  agendaService={agendaService}
                  teamService={teamService}
                  setlistService={setlistService}
                  authService={authAndGovernanceService}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  activeRemoteMembership={activeRemoteMembership}
                  onPendingChange={refreshWorkspace}
                  onOpenStageMode={(versionId) => setStageVersionId(versionId)}
                  onGoHome={() => navigate('inicio')}
                />
              )}

              {activeSection === 'equipo' && (
                <TeamPage
                  activeTeam={workspace.activeTeam}
                  teamService={teamService}
                  authService={authAndGovernanceService}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  activeRemoteMembership={activeRemoteMembership}
                  onPendingChange={refreshWorkspace}
                  onGoHome={() => navigate('inicio')}
                />
              )}
              </>
            )
          ) : null}
        </main>
      </div>

      <nav className="app-nav-mobile" aria-label="Navegación inferior">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={
              adminTab === null && !showAccountAndSync && activeSection === item.id
                ? 'nav-tab nav-tab-active'
                : 'nav-tab'
            }
            aria-current={
              adminTab === null && !showAccountAndSync && activeSection === item.id
                ? 'page'
                : undefined
            }
            onClick={() => navigate(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  );
};
