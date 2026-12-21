import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  AppSyncStatus,
  getHumanRoleLabel,
  getHumanSyncStatusCopy,
} from '../../domain/labels';
import { Service, Song } from '../../domain/models';
import { createCommunicationsAndAuditRepositories } from '../../infrastructure/idb/communicationsAndAuditRepository';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';
import { createIndexedDbRepositories } from '../../infrastructure/idb/repositories';
import { createSetlistRepositories } from '../../infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../../infrastructure/idb/teamAndServiceRepository';
import { MemberAssignmentSummary } from '../../infrastructure/idb/teamAndServiceRepository';
import {
  clearPendingInviteToken,
  readPendingInviteToken,
  savePendingInviteToken,
} from '../../infrastructure/preferences/pendingInvite';
import {
  MyJoinRequestSummary,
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
import { AppIcon, IconName } from '../design-system';
import { AdminPage, AdminSectionTab } from '../pages/AdminPage';
import { AgendaPage } from '../pages/AgendaPage';
import { HomePage } from '../pages/HomePage';
import { SetlistsPage } from '../pages/SetlistsPage';
import { SongsPage } from '../pages/SongsPage';
import { StageModeView } from '../pages/StageModeView';
import { TeamPage } from '../pages/TeamPage';
import { ProfilePage } from '../pages/ProfilePage';
import { NotificationPage } from '../pages/NotificationPage';
import { CommunicationsPanel } from './CommunicationsPanel';
import { useNotificationInbox } from '../hooks/useNotificationInbox';
import { canPerformPermissionAction } from '../../domain/permissions';
import { User } from '../../domain/models';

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
  const [showInbox, setShowInbox] = useState(false);
  const [showCommunications, setShowCommunications] = useState(false);
  const [showTeamAdmin, setShowTeamAdmin] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const fromSearch = new URLSearchParams(window.location.search).get('invite');
    if (fromSearch) {
      return savePendingInviteToken(fromSearch) || null;
    }
    const hashQueryIdx = window.location.hash.indexOf('?');
    if (hashQueryIdx >= 0) {
      const fromHash = new URLSearchParams(window.location.hash.slice(hashQueryIdx + 1)).get('invite');
      if (fromHash) {
        return savePendingInviteToken(fromHash) || null;
      }
    }
    return readPendingInviteToken();
  });
  const [showAccountAndSync, setShowAccountAndSync] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      new URLSearchParams(window.location.search).has('invite') ||
      window.location.hash.includes('invite=') ||
      Boolean(readPendingInviteToken())
    );
  });
  const [remoteSession, setRemoteSession] = useState<RemoteSessionInfo | null>(null);
  const [accountUser, setAccountUser] = useState<User | null>(null);
  const [remoteTeams, setRemoteTeams] = useState<RemoteTeamMembershipSummary[]>([]);
  const [myJoinRequests, setMyJoinRequests] = useState<MyJoinRequestSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [visibleAnnouncements, setVisibleAnnouncements] = useState<AnnouncementView[]>([]);
  const [teamServices, setTeamServices] = useState<Service[]>([]);
  const [teamSongs, setTeamSongs] = useState<Song[]>([]);
  const [myAssignments, setMyAssignments] = useState<MemberAssignmentSummary[]>([]);
  const [practiceSongs, setPracticeSongs] = useState<Array<{ id: string; title: string; key: string }>>([]);
  const [selectedSetlistId, setSelectedSetlistId] = useState<string | null>(null);
  const [requestedSetlistVersionId, setRequestedSetlistVersionId] = useState<string | null>(null);
  const [requestedSongId, setRequestedSongId] = useState<string | null>(null);
  const [requestedServiceId, setRequestedServiceId] = useState<string | null>(null);
  const [stageVersionId, setStageVersionId] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const syncInFlightRef = useRef(false);
  const lastFailedSyncKeyRef = useRef<string | null>(null);

  const loadCommunicationsSummary = useCallback(async (teamId: string | null) => {
    if (!teamId) {
      setVisibleAnnouncements([]);
      return;
    }
    try {
      const announcements = await communicationsService.listAnnouncements(teamId);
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

  const clearPendingInvite = useCallback(() => {
    clearPendingInviteToken();
    setPendingInviteToken(null);
    if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('invite');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } catch {
        // Ignorar si history.replaceState falla en entornos restringidos
      }
    }
  }, []);

  const refreshRemoteSession = useCallback(async () => {
    const gw = configuredRemote.gateway;
    if (!gw) {
      setRemoteSession(null);
      setRemoteTeams([]);
      setMyJoinRequests([]);
      return;
    }
    try {
      const session = await gw.getSession();
      setRemoteSession(session);
      if (session) {
        const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!onlineNow) {
          const cached = await syncAndResourceRepos.getCachedTeamsForEmail(session.email);
          setRemoteTeams(cached);
          setAccountUser(cached[0]?.appUser ?? null);
          return;
        }
        const [list, requests] = await Promise.all([
          gw.listMyTeamsAndMemberships(),
          authAndGovernanceService.loadMyJoinRequests(gw, onlineNow).catch(() => []),
        ]);
        setAccountUser(list[0]?.appUser ?? await gw.ensureAppUser());
        setRemoteTeams(list);
        setMyJoinRequests(requests);
        await syncAndResourceRepos.upsertRemoteTeamMembershipCache(list);
        const currentActiveId = await repos.teamRepo.getActiveTeamId();
        const firstActiveRemote =
          list.find((entry) => entry.membership.estado === 'activa') ?? list[0];
        if (!currentActiveId && firstActiveRemote) {
          await workspaceService.selectActiveTeam(firstActiveRemote.team.id);
        } else if (
          currentActiveId &&
          firstActiveRemote &&
          !list.some((entry) => entry.team.id === currentActiveId) &&
          firstActiveRemote.membership.estado === 'activa'
        ) {
          // Si estaba en un equipo local vacío diferente al equipo activo remoto recién aprobado
          const activeLocal = await repos.teamRepo.getTeamById(currentActiveId);
          if (!activeLocal) {
            await workspaceService.selectActiveTeam(firstActiveRemote.team.id);
          }
        }
        await refreshWorkspace();
      } else {
        setAccountUser(null);
        setRemoteTeams([]);
        setMyJoinRequests([]);
      }
    } catch {
      // A failed network request must not discard the locally cached session.
    }
  }, [
    authAndGovernanceService,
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
  const inbox = useNotificationInbox(communicationsService, activeRemoteMembership, configuredRemote.gateway, isOnline);
  const unreadNotificationsCount = inbox.unread;
  const canAdminTeam = canPerformPermissionAction('team:admin_config', { membership: activeRemoteMembership });
  const profileUser = remoteTeams.find(t => t.membership.id === activeRemoteMembership?.id)?.appUser ?? accountUser;
  const updateProfileUser = (user: User) => {
    setAccountUser(user);
    setRemoteTeams(teams => teams.map(t => t.appUser.id === user.id ? { ...t, appUser: user } : t));
    void syncAndResourceRepos.upsertRemoteTeamMembershipCache(
      remoteTeams.filter(t => t.appUser.id === user.id).map(t => ({ ...t, appUser: user })),
    );
  };
  useEffect(() => {
    let cancelled = false;
    setMyAssignments([]); setPracticeSongs([]);
    if (activeRemoteMembership?.estado !== 'activa') return;
    const m = activeRemoteMembership;
    void teamService.getMemberAssignments(m.id, m.team_id).then(async list => {
      const upcoming = list.filter(a => a.assignment.estado !== 'cancelada_admin' &&
        a.service.estado !== 'cancelado' && a.service.fecha >= new Date().toLocaleDateString('sv-SE'));
      if (cancelled) return;
      setMyAssignments(upcoming);
      const versionId = upcoming[0]?.service.setlist_version_id;
      if (!versionId) return;
      const version = await setlistService.getVersionDetails(versionId, m.team_id);
      if (!cancelled) setPracticeSongs((version?.items ?? []).map(item => ({
        id: item.song_id, title: item.snapshot_contenido_musical.song_titulo,
        key: item.tonalidad_raiz + (item.tonalidad_modo === 'menor' ? 'm' : ''),
      })));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeRemoteMembership, teamService, setlistService, lastSyncedAt, workspace?.pendingSyncCount]);

  useEffect(() => {
    const onOnline = () => {
      lastFailedSyncKeyRef.current = null;
      setIsOnline(true);
      void refreshRemoteSession();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshRemoteSession]);

  const runTeamSyncNow = useCallback(async () => {
      const gw = configuredRemote.gateway;
      const activeTeamId = workspace?.activeTeam?.id;
      if (
        !gw ||
        !remoteSession ||
        !isOnline ||
        !activeTeamId ||
        activeRemoteMembership?.estado !== 'activa' ||
        syncInFlightRef.current
      ) {
        return null;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setLastSyncError(null);
      try {
        const report = await syncEngineService.synchronizeTeam(gw, activeTeamId, { isOnline });
        lastFailedSyncKeyRef.current = null;
        setLastSyncedAt(new Date().toISOString());
        await refreshWorkspace();
        await inbox.refresh();
        if (report.recoverableErrors > 0) {
          setLastSyncError(
            'Algunos cambios no pudieron enviarse todavía. Se reintentará automáticamente al estabilizarse la conexión.',
          );
        }
        return report;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'No se pudo sincronizar con tu equipo.';
        setLastSyncError(message);
        const failKey = `${activeTeamId}:${workspace?.pendingSyncCount ?? 0}`;
        lastFailedSyncKeyRef.current = failKey;
        return null;
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [
      activeRemoteMembership,
      configuredRemote.gateway,
      isOnline,
      refreshWorkspace,
    inbox.refresh,
      remoteSession,
      syncEngineService,
      workspace?.activeTeam?.id,
      workspace?.pendingSyncCount,
    ],
  );

  // Sincronización automática transparente: al iniciar sesión activa, volver en línea o guardar cambios locales
  useEffect(() => {
    const activeTeamId = workspace?.activeTeam?.id;
    const pendingCount = workspace?.pendingSyncCount ?? 0;
    if (
      !configuredRemote.gateway ||
      !remoteSession ||
      !isOnline ||
      !activeTeamId ||
      activeRemoteMembership?.estado !== 'activa'
    ) {
      return;
    }

    const syncKey = `${activeTeamId}:${pendingCount}`;
    if (lastFailedSyncKeyRef.current === syncKey) {
      return;
    }

    const timer = setTimeout(() => {
      void runTeamSyncNow();
    }, pendingCount > 0 ? 450 : 120);

    return () => clearTimeout(timer);
  }, [
    activeRemoteMembership?.estado,
    configuredRemote.gateway,
    isOnline,
    remoteSession,
    runTeamSyncNow,
    workspace?.activeTeam?.id,
    workspace?.pendingSyncCount,
  ]);

  useEffect(() => {
    if (!isOnline || !remoteSession || !activeRemoteMembership) return;
    const refreshOnFocus = () => { void runTeamSyncNow(); };
    window.addEventListener('focus', refreshOnFocus);
    const timer = window.setInterval(() => {
      void runTeamSyncNow().then(() => inbox.refresh());
    }, 60000);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refreshOnFocus); };
  }, [isOnline, remoteSession, activeRemoteMembership, runTeamSyncNow, inbox.refresh]);

  const appSyncStatus: AppSyncStatus = useMemo(() => {
    if (!configuredRemote.gateway || !remoteSession) {
      return 'solo_local';
    }
    if (!isOnline) {
      return 'sin_conexion';
    }
    if (isSyncing) {
      return 'sincronizando';
    }
    if (lastSyncError) {
      return 'error';
    }
    if ((workspace?.pendingSyncCount ?? 0) > 0) {
      return 'pendientes';
    }
    return 'al_dia';
  }, [
    configuredRemote.gateway,
    isOnline,
    isSyncing,
    lastSyncError,
    remoteSession,
    workspace?.pendingSyncCount,
  ]);

  const syncCopy = useMemo(
    () => getHumanSyncStatusCopy(appSyncStatus, workspace?.pendingSyncCount ?? 0),
    [appSyncStatus, workspace?.pendingSyncCount],
  );

  useEffect(() => {
    if (!workspace?.activeTeam) {
      setTeamServices([]);
      setTeamSongs([]);
      return;
    }
    let cancelled = false;
    void agendaService
      .listServices(workspace.activeTeam.id)
      .then((list) => {
        if (!cancelled) setTeamServices(list);
      })
      .catch(() => {
        if (!cancelled) setTeamServices([]);
      });
    if (activeSection === 'inicio' && !adminTab && !showAccountAndSync) {
      void songService
        .listSongs(workspace.activeTeam.id, { includeArchived: false })
        .then((list) => {
          if (!cancelled) setTeamSongs(list.map((item) => item.song));
        })
        .catch(() => {
          if (!cancelled) setTeamSongs([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [adminTab, activeSection, agendaService, showAccountAndSync, songService, workspace?.activeTeam]);

  const upcomingService = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const active = teamServices
      .filter((svc) => svc.estado !== 'cancelado' && svc.estado !== 'finalizado')
      .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
    return active.find((svc) => svc.fecha >= todayIso) ?? active[0] ?? null;
  }, [teamServices]);

  const nextRehearsal = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rehearsals = teamServices
      .filter(
        (svc) =>
          svc.tipo_evento === 'ensayo' &&
          svc.estado !== 'cancelado' &&
          svc.estado !== 'finalizado',
      )
      .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
    return rehearsals.find((svc) => svc.fecha >= todayIso) ?? rehearsals[0] ?? null;
  }, [teamServices]);

  const navIconFor = (id: NavSection): IconName => {
    switch (id) {
      case 'inicio':
        return 'home';
      case 'canciones':
        return 'library_music';
      case 'setlists':
        return 'queue_music';
      case 'agenda':
        return 'calendar_month';
      case 'equipo':
        return 'group';
    }
  };

  const navigate = (section: NavSection) => {
    setAdminTab(null);
    setShowInbox(false);
    setShowCommunications(false);
    setShowTeamAdmin(false);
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
          <span className="brand-badge-jn" aria-hidden="true">
            JN
          </span>
          <div>
            <span className="brand-mark">JN PLAY</span>
            {workspace?.activeTeam && (
              <span className="brand-sub">
                {workspace.activeTeam.nombre}
                {activeRemoteMembership
                  ? ` · ${
                      activeRemoteMembership.estado === 'activa'
                        ? getHumanRoleLabel(activeRemoteMembership.rol)
                        : 'Pendiente'
                    }`
                  : ''}
              </span>
            )}
          </div>
        </div>

        <ul className="nav-list">
          {NAV_ITEMS.map((item) => {
            const isCurrent =
              adminTab === null && !showAccountAndSync && activeSection === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={isCurrent ? 'nav-btn nav-btn-active' : 'nav-btn'}
                  aria-current={isCurrent && !showInbox ? 'page' : undefined}
                  onClick={() => navigate(item.id)}
                >
                  <AppIcon name={navIconFor(item.id)} size={20} filled={isCurrent} />
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="nav-status-box">
          {workspace?.activeTeam && (
            <button
              type="button"
              className="mmw-btn mmw-btn--secondary mmw-btn--sm"
              onClick={() => {
                setShowAccountAndSync(false);
                setAdminTab(null);
                setShowInbox(true);
                setShowCommunications(false);
              }}
            >
              <AppIcon name="bell" size={18} /><span>Notificaciones</span>
              {unreadNotificationsCount > 0 && <span className="notif-badge">{unreadNotificationsCount}</span>}
            </button>
          )}
          {canAdminTeam && <button
            type="button"
            className="mmw-btn mmw-btn--secondary mmw-btn--sm"
            onClick={() => {
              setShowAccountAndSync(false);
              setAdminTab('resumen');
            }}
          >
            <AppIcon name="settings" size={16} />
            <span>Administración y respaldos</span>
          </button>}
          <button
            type="button"
            className="mmw-btn mmw-btn--secondary mmw-btn--sm"
            onClick={() => {
              setAdminTab(null);
              setShowAccountAndSync(true);
            }}
          >
            <AppIcon name="person" size={16} />
            <span>Mi cuenta</span>
          </button>
          <div>
            <p
              className={
                appSyncStatus === 'error'
                  ? 'status-dot status-offline'
                  : isOnline
                    ? 'status-dot status-online'
                    : 'status-dot status-offline'
              }
            >
              {syncCopy.label}
            </p>
            <p className="status-caption">
              {remoteSession
                ? `${remoteSession.email} · ${syncCopy.caption}`
                : syncCopy.caption}
            </p>
          </div>
        </div>
      </aside>

      <div className="app-content-wrap">
        <header className="mobile-topbar">
          <div className="brand-wordmark">
            <span className="brand-badge-jn" aria-hidden="true">
              JN
            </span>
            <div>
              <span className="brand-mark">JN PLAY</span>
              {workspace?.activeTeam && (
                <span className="brand-sub">{workspace.activeTeam.nombre}</span>
              )}
            </div>
          </div>
          <div className="mobile-topbar-actions">
            {workspace?.activeTeam && (
              <button
                type="button"
                className="notification-bell"
                aria-label={`Notificaciones sin leer: ${unreadNotificationsCount}`}
                onClick={() => {
                  setShowAccountAndSync(false);
                  setAdminTab(null);
                  setShowInbox(true);
                  setShowCommunications(false);
                }}
              >
                <AppIcon name="bell" />{unreadNotificationsCount > 0 && <span className="notif-badge">{unreadNotificationsCount}</span>}
              </button>
            )}
            <button
              type="button"
              className="mmw-btn mmw-btn--secondary mmw-btn--sm"
              onClick={() => {
                setAdminTab(null);
                setShowAccountAndSync(true);
              }}
            >
              {remoteSession ? 'Mi cuenta' : 'Entrar'}
            </button>
            <span
              className={`mmw-chip ${
                syncCopy.tone === 'success'
                  ? 'mmw-chip--success'
                  : syncCopy.tone === 'danger'
                    ? 'mmw-chip--danger'
                    : 'mmw-chip--warning'
              }`}
            >
              {syncCopy.label}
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
              Cargando tu espacio musical…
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
                myJoinRequests={myJoinRequests}
                pendingInviteToken={pendingInviteToken}
                onSetPendingInviteToken={(token) => {
                  const clean = token ? savePendingInviteToken(token) : '';
                  setPendingInviteToken(clean || null);
                }}
                onClearPendingInvite={clearPendingInvite}
                syncStatus={appSyncStatus}
                syncStatusLabel={syncCopy.label}
                syncStatusCaption={syncCopy.caption}
                lastSyncError={lastSyncError}
                lastSyncedAt={lastSyncedAt}
                onRunManualSync={() => runTeamSyncNow()}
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
                onOpenTeamPage={() => {
                  setShowAccountAndSync(false);
                  navigate('equipo');
                }}
                onBackHome={() => {
                  setShowAccountAndSync(false);
                  navigate('inicio');
                }}
              />
            ) : showCommunications && workspace.activeTeam && canPerformPermissionAction('announcement:write', { membership: activeRemoteMembership }) ? (
              <CommunicationsPanel teamId={workspace.activeTeam.id} services={teamServices}
                communicationsService={communicationsService}
                onDataChanged={refreshWorkspace}
                onNavigateToService={() => navigate('agenda')} />
            ) : showInbox ? (
              <NotificationPage items={inbox.items} reads={inbox.reads} onRead={inbox.markRead} onOpen={n => {
                if (n.referencia_tipo === 'service' || n.referencia_tipo === 'service_assignment') {
                  if (n.referencia_id && n.referencia_tipo === 'service') setRequestedServiceId(n.referencia_id);
                  navigate('agenda');
                }
                else if (n.referencia_tipo === 'setlist' || n.referencia_tipo === 'setlist_version') {
                  setSelectedSetlistId(null);
                  setRequestedSetlistVersionId(n.referencia_id ?? null);
                  navigate('setlists');
                }
                else navigate('inicio');
              }} onManage={canPerformPermissionAction('announcement:write', { membership: activeRemoteMembership })
                ? () => { setShowInbox(false); setShowCommunications(true); } : undefined} />
            ) : adminTab && canAdminTeam ? (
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
                    syncStatus={appSyncStatus}
                    remoteSyncLabel={syncCopy.label}
                    myJoinRequests={myJoinRequests}
                    remoteTeams={remoteTeams}
                    onCreateTeam={async (nombre, desc) => {
                      setSelectedSetlistId(null);
                      setStageVersionId(null);
                      if (remoteSession && configuredRemote.gateway) {
                        await authAndGovernanceService.createRemoteTeamAndSelect(configuredRemote.gateway, isOnline, { nombre, descripcion: desc });
                        await refreshRemoteSession();
                      } else {
                        await workspaceService.createLocalTeam(nombre, desc);
                      }
                      await refreshWorkspace();
                    }}
                    onSelectTeam={async (teamId) => {
                      setSelectedSetlistId(null);
                      setStageVersionId(null);
                      await workspaceService.selectActiveTeam(teamId);
                      await refreshWorkspace();
                    }}
                    onNavigateToSongs={() => navigate('canciones')}
                    onNavigateToSetlists={() => navigate('setlists')}
                    onNavigateToAgenda={() => navigate('agenda')}
                    onNavigateToTeam={() => navigate('equipo')}
                    upcomingService={upcomingService}
                    nextRehearsal={nextRehearsal}
                    recentSongs={teamSongs.slice(0, 3)}
                    myAssignments={myAssignments}
                    practiceSongs={practiceSongs}
                    activeRemoteMembership={activeRemoteMembership}
                    sessionEmail={remoteSession?.email ?? null}
                    onOpenSong={(songId) => {
                      setRequestedSongId(songId);
                      navigate('canciones');
                    }}
                    onOpenStageMode={(versionId) => setStageVersionId(versionId)}
                    unreadNotificationsCount={unreadNotificationsCount}
                    visibleAnnouncements={visibleAnnouncements}
                    onOpenCommunications={() => setShowInbox(true)}
                    onOpenAdmin={canAdminTeam ? (tab = 'resumen') => setAdminTab(tab) : undefined}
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
                  agendaService={agendaService}
                  authService={authAndGovernanceService}
                  syncRepo={syncAndResourceRepos}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  activeRemoteMembership={activeRemoteMembership}
                  selectedSetlistId={selectedSetlistId}
                  onSelectSetlistId={setSelectedSetlistId}
                  requestedVersionId={requestedSetlistVersionId}
                  dataUpdatedAt={lastSyncedAt}
                  onClearRequestedVersion={() => setRequestedSetlistVersionId(null)}
                  onSyncBeforePublish={async () => {
                    for (let attempt = 0; syncInFlightRef.current && attempt < 150; attempt++) {
                      await new Promise(resolve => window.setTimeout(resolve, 100));
                    }
                    const report = await runTeamSyncNow();
                    return Boolean(report && !report.pushedConflicts && !report.pushedRejectedAuth &&
                      !report.pushedUnsupported && !report.recoverableErrors && !report.blockedByDependencies);
                  }}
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
                  requestedServiceId={requestedServiceId}
                  onServiceOpened={() => setRequestedServiceId(null)}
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

              {activeSection === 'equipo' && !showTeamAdmin && (
                <ProfilePage team={workspace.activeTeam} membership={activeRemoteMembership} user={profileUser}
                  teams={remoteTeams} service={teamService} gateway={configuredRemote.gateway} online={isOnline}
                  authenticated={Boolean(remoteSession)}
                  onDataChanged={refreshWorkspace}
                  onUpdated={updateProfileUser}
                  onAdmin={() => { if (canAdminTeam) setShowTeamAdmin(true); }}
                  onAccount={() => setShowAccountAndSync(true)}
                  onSelectTeam={async id => { await workspaceService.selectActiveTeam(id); await refreshWorkspace(); }} />
              )}
              {activeSection === 'equipo' && showTeamAdmin && canAdminTeam && (
                <><button type="button" className="st-back-link" onClick={() => setShowTeamAdmin(false)}>
                  <AppIcon name="arrow_back" /> Volver a mi perfil
                </button><TeamPage
                  activeTeam={workspace.activeTeam}
                  teamService={teamService}
                  authService={authAndGovernanceService}
                  gateway={configuredRemote.gateway}
                  isOnline={isOnline}
                  session={remoteSession}
                  activeRemoteMembership={activeRemoteMembership}
                  remoteTeams={remoteTeams}
                  onSelectTeam={async (teamId) => {
                    setSelectedSetlistId(null);
                    setStageVersionId(null);
                    await workspaceService.selectActiveTeam(teamId);
                    await refreshWorkspace();
                  }}
                  onTeamGovernanceUpdated={refreshRemoteSession}
                  onOpenAccount={() => {
                    setAdminTab(null);
                    setShowAccountAndSync(true);
                  }}
                  onPendingChange={refreshWorkspace}
                  onGoHome={() => navigate('inicio')}
                /></>
              )}
              </>
            )
          ) : null}
        </main>
      </div>

      <nav className="app-nav-mobile" aria-label="Navegación inferior">
        {NAV_ITEMS.map((item) => {
          const isCurrent =
            adminTab === null && !showAccountAndSync && activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={isCurrent ? 'nav-tab nav-tab-active' : 'nav-tab'}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              <AppIcon name={navIconFor(item.id)} size={20} filled={isCurrent} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
