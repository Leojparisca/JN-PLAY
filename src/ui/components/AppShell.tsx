import { registerParticipationFromUI } from '../../application/participationActions';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { publishTeamInsightAlerts } from '../../application/teamInsightNotifications';
import { WorkspaceSnapshot, createWorkspaceService } from '../../application/workspaceService';
import {
  AppSyncStatus,
  getHumanRoleLabel,
  getHumanSyncStatusCopy,
} from '../../domain/labels';
import { Service, Song, ServiceWithDetails, SyncConflict, TeamMemberDetails, User } from '../../domain/models';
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
import { AppIcon, IconName, LoadingState, TextField } from '../design-system';
import { UserAvatarMenu } from './UserAvatarMenu';
import { formatLocalIsoDate } from '../../domain/agendaDates';
import type { AdminSectionTab } from '../pages/AdminPage';
import { AgendaPage } from '../pages/AgendaPage';
import { HomePage } from '../pages/HomePage';
import { SetlistsPage } from '../pages/SetlistsPage';
import { SongsPage } from '../pages/SongsPage';
import { TeamPage } from '../pages/TeamPage';
import { ProfilePage } from '../pages/ProfilePage';
import { NotificationPage } from '../pages/NotificationPage';
import { CommunicationsPanel } from './CommunicationsPanel';

const AccountAndSyncPanel = lazy(() =>
  import('./AccountAndSyncPanel').then((m) => ({ default: m.AccountAndSyncPanel })),
);
const AdminPage = lazy(() =>
  import('../pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);
const StageModeView = lazy(() =>
  import('../pages/StageModeView').then((m) => ({ default: m.StageModeView })),
);
import { useNotificationInbox } from '../hooks/useNotificationInbox';
import { retryFailedProfilePhotos } from '../hooks/useProfilePhoto';
import { canPerformPermissionAction } from '../../domain/permissions';

interface AppShellProps {
  dbName?: string;
  remoteGateway?: RemoteBackendGateway | null;
}

export const AppShell = ({ dbName = DEFAULT_DB_NAME, remoteGateway }: AppShellProps) => {
  const configuredRemote = useMemo(() => {
    if (remoteGateway !== undefined) {
      return { gateway: remoteGateway, configurationError: undefined };
    }
    if (import.meta.env.MODE === 'test') {
      return { gateway: null, configurationError: undefined };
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
    () => createWorkspaceService(repos.teamRepo, repos.syncQueueRepo, dbName),
    [repos, dbName],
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
  const [showInbox, setShowInbox] = useState(() => typeof window !== 'undefined' && window.location.hash === '#notificaciones');
  const [showProfile, setShowProfile] = useState(false);
  const [showCommunications, setShowCommunications] = useState(false);
  const [onboardingTeamName, setOnboardingTeamName] = useState('');
  const [onboardingTeamDesc, setOnboardingTeamDesc] = useState('');
  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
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
  const [remoteAuthChecked, setRemoteAuthChecked] = useState(() => !configuredRemote.gateway);
  const [accountUser, setAccountUser] = useState<User | null>(null);
  const [remoteTeams, setRemoteTeams] = useState<RemoteTeamMembershipSummary[]>([]);
  const [myJoinRequests, setMyJoinRequests] = useState<MyJoinRequestSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [visibleAnnouncements, setVisibleAnnouncements] = useState<AnnouncementView[]>([]);
  const [teamServices, setTeamServices] = useState<Service[]>([]);
  const [teamSongs, setTeamSongs] = useState<Song[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberDetails[]>([]);
  const [teamSetlistsCount, setTeamSetlistsCount] = useState(0);
  const [publishedVersionsCount, setPublishedVersionsCount] = useState(0);
  const [pendingConflicts, setPendingConflicts] = useState<SyncConflict[]>([]);
  const [hasOpenedStageMode, setHasOpenedStageMode] = useState(() =>
    typeof window !== 'undefined' ? Boolean(window.localStorage.getItem('jnplay_stage_mode_opened')) : false,
  );
  const [myAssignments, setMyAssignments] = useState<MemberAssignmentSummary[]>([]);
  const [upcomingServiceDetails, setUpcomingServiceDetails] = useState<ServiceWithDetails | null>(null);
  const [practiceSongs, setPracticeSongs] = useState<Array<{ id: string; title: string; key: string; bpm?: number | null }>>([]);
  const [selectedSetlistId, setSelectedSetlistId] = useState<string | null>(null);
  const [requestedSetlistVersionId, setRequestedSetlistVersionId] = useState<string | null>(null);
  const [requestedSongId, setRequestedSongId] = useState<string | null>(null);
  const [requestedServiceId, setRequestedServiceId] = useState<string | null>(null);
  const [agendaMonthRequest, setAgendaMonthRequest] = useState(0);
  useEffect(() => {
    const openMonth = () => {
      setAgendaMonthRequest(n => n + 1);
      setAdminTab(null);
      setShowInbox(false);
      setShowProfile(false);
      setShowCommunications(false);
      setShowAccountAndSync(false);
      setActiveSection('agenda');
      writeSectionToHash('agenda');
    };
    window.addEventListener('jnplay:open-agenda-month', openMonth);
    return () => window.removeEventListener('jnplay:open-agenda-month', openMonth);
  }, []);
  const [stageVersionId, setStageVersionId] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [teamNotice, setTeamNotice] = useState('');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const syncInFlightRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const overlayHistoryPushedRef = useRef(false);
  const lastInsightCheck = useRef<{ key: string; at: number } | null>(null);
  const lastFailedSyncKeyRef = useRef<string | null>(null);

  const loadCommunicationsSummary = useCallback(async (teamId: string | null) => {
    if (!teamId) {
      setVisibleAnnouncements([]);
      setPendingConflicts([]);
      return;
    }
    try {
      const [announcements, conflicts] = await Promise.all([
        communicationsService.listAnnouncements(teamId),
        syncAndResourceRepos.listConflictsByTeam(teamId).catch(() => []),
      ]);
      setVisibleAnnouncements(
        announcements.filter((entry) => entry.lifecycle === 'visible'),
      );
      setPendingConflicts(conflicts);
    } catch {
      // Silencioso en barra superior; los errores detallados se muestran en Comunicaciones.
    }
  }, [communicationsService, syncAndResourceRepos]);

  const refreshWorkspace = useCallback(async (forceNewTeamRef = false) => {
    try {
      setInitError(null);
      const snapshot = await workspaceService.getSnapshot();
      setWorkspace((prev) => {
        // Conserva la referencia de activeTeam si no cambió para evitar parpadeos de carga en listas
        if (
          !forceNewTeamRef &&
          prev?.activeTeam &&
          snapshot.activeTeam &&
          prev.activeTeam.id === snapshot.activeTeam.id &&
          prev.activeTeam.updated_at === snapshot.activeTeam.updated_at &&
          prev.activeTeam.nombre === snapshot.activeTeam.nombre
        ) {
          return { ...snapshot, activeTeam: prev.activeTeam };
        }
        return snapshot;
      });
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
        window.dispatchEvent(new Event('jnplay:data-updated'));
      } else {
        setAccountUser(null);
        setRemoteTeams([]);
        setMyJoinRequests([]);
      }
    } catch {
      // A failed network request must not discard the locally cached session.
    } finally {
      setRemoteAuthChecked(true);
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
  const openConflictsCount = useMemo(() => {
    const activeMembershipId = activeRemoteMembership?.id ?? null;
    return pendingConflicts.filter(
      (c) =>
        c.estado === 'pendiente' &&
        (!c.actor_membership_id || c.actor_membership_id === activeMembershipId),
    ).length;
  }, [pendingConflicts, activeRemoteMembership?.id]);
  const inbox = useNotificationInbox(communicationsService, activeRemoteMembership, configuredRemote.gateway, isOnline);
  useEffect(() => {
    if (isOnline) retryFailedProfilePhotos();
  }, [isOnline, remoteSession?.authUserId, workspace?.activeTeam?.id]);
  useEffect(() => {
    const gateway = configuredRemote.gateway;
    if (!isOnline || !activeRemoteMembership || !gateway?.acknowledgeAnnouncement) return;
    const retry = async () => {
      const prefix = 'jnplay:announcement:' + activeRemoteMembership.id + ':';
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix) || localStorage.getItem(key) !== 'pending') continue;
        const [id, revision] = key.slice(prefix.length).split(':');
        try {
          await gateway.acknowledgeAnnouncement!(activeRemoteMembership.team_id, id, Number(revision));
          localStorage.setItem(key, 'synced');
        } catch { /* Keep pending until the next connection. */ }
      }
    };
    void retry();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [isOnline, activeRemoteMembership?.id, configuredRemote.gateway]);
  const unreadNotificationsCount = inbox.unread;
  const prevUnreadRef = useRef(unreadNotificationsCount);
  const [bellRinging, setBellRinging] = useState(false);

  useEffect(() => {
    const prev = prevUnreadRef.current;
    prevUnreadRef.current = unreadNotificationsCount;
    if (unreadNotificationsCount > prev) {
      setBellRinging(true);
      const t = window.setTimeout(() => setBellRinging(false), 500);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [unreadNotificationsCount]);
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
        bpm: item.bpm ?? null,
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
        const insightKey = `${activeTeamId}:${activeRemoteMembership.id}`;
        if (lastInsightCheck.current?.key !== insightKey || Date.now() - lastInsightCheck.current.at > 900000) {
          try {
            await publishTeamInsightAlerts(dbName, activeRemoteMembership, gw);
            lastInsightCheck.current = { key: insightKey, at: Date.now() };
          } catch { /* Insight delivery can retry on the next sync without blocking data sync. */ }
        }
        lastFailedSyncKeyRef.current = null;
        lastSyncAtRef.current = Date.now();
        setLastSyncedAt(new Date().toISOString());
        const hasChanges =
          report.pulledApplied > 0 ||
          report.pushedApplied > 0 ||
          report.pushedConflicts > 0 ||
          report.pushedRejectedAuth > 0;
        if (hasChanges) {
          await refreshWorkspace(true);
          window.dispatchEvent(new Event('jnplay:data-updated'));
        }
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
      dbName,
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
    const refreshOnFocus = () => {
      if (document.hidden || Date.now() - lastSyncAtRef.current < 5000) return;
      void runTeamSyncNow();
    };
    window.addEventListener('focus', refreshOnFocus);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void runTeamSyncNow();
    }, 15000);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refreshOnFocus); };
  }, [isOnline, remoteSession, activeRemoteMembership, runTeamSyncNow]);

  const hasOverlayView = Boolean(
    stageVersionId || showAccountAndSync || showProfile || showCommunications || showInbox || adminTab,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (hasOverlayView && !overlayHistoryPushedRef.current) {
      try {
        window.history.pushState({ jnOverlay: true }, '');
        overlayHistoryPushedRef.current = true;
      } catch {
        // Ignorar en entornos restringidos
      }
    } else if (!hasOverlayView) {
      overlayHistoryPushedRef.current = false;
    }
  }, [hasOverlayView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (!overlayHistoryPushedRef.current) return;
      overlayHistoryPushedRef.current = false;
      setStageVersionId(null);
      setShowAccountAndSync(false);
      setShowProfile(false);
      setShowCommunications(false);
      setShowInbox(false);
      setAdminTab(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!metaTheme) return;
    if (stageVersionId) {
      metaTheme.content = '#06090F';
      return () => {
        metaTheme.content = document.documentElement.dataset.theme === 'dark' ? '#0B0D11' : '#FFFFFF';
      };
    }
  }, [stageVersionId]);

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
      setTeamMembers([]);
      setTeamSetlistsCount(0);
      setPublishedVersionsCount(0);
      setUpcomingServiceDetails(null);
      return;
    }
    let cancelled = false;
    const teamId = workspace.activeTeam.id;
    void agendaService
      .listServices(teamId)
      .then((list) => {
        if (!cancelled) setTeamServices(list);
      })
      .catch(() => {
        if (!cancelled) setTeamServices([]);
      });
    if (activeSection === 'inicio' && !adminTab && !showAccountAndSync && !showProfile) {
      void songService
        .listSongs(teamId, { includeArchived: false })
        .then((list) => {
          if (!cancelled) setTeamSongs(list.map((item) => item.song));
        })
        .catch(() => {
          if (!cancelled) setTeamSongs([]);
        });
      void teamService
        .listMembers(teamId)
        .then((members) => {
          if (!cancelled) setTeamMembers(members);
        })
        .catch(() => {
          if (!cancelled) setTeamMembers([]);
        });
      void setlistService
        .listSetlists(teamId, { includeArchived: false })
        .then((lists) => {
          if (!cancelled) {
            setTeamSetlistsCount(lists.length);
            setPublishedVersionsCount(
              lists.reduce((acc, s) => acc + s.versionsCount, 0),
            );
          }
        })
        .catch(() => {
          if (!cancelled) {
            setTeamSetlistsCount(0);
            setPublishedVersionsCount(0);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [
    adminTab,
    activeSection,
    agendaService,
    setlistService,
    showAccountAndSync,
    showProfile,
    songService,
    teamService,
    workspace?.activeTeam,
    workspace?.pendingSyncCount,
    lastSyncedAt,
  ]);

  const upcomingService = useMemo(() => {
    const todayIso = formatLocalIsoDate(new Date());
    const active = teamServices
      .filter((svc) => svc.estado !== 'cancelado' && svc.estado !== 'finalizado')
      .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
    return active.find((svc) => svc.fecha >= todayIso) ?? active[0] ?? null;
  }, [teamServices]);

  useEffect(() => {
    if (!upcomingService || !workspace?.activeTeam || activeSection !== 'inicio') {
      setUpcomingServiceDetails(null);
      return;
    }
    let cancelled = false;
    void agendaService
      .getServiceDetails(upcomingService.id, workspace.activeTeam.id)
      .then((details) => {
        if (!cancelled) setUpcomingServiceDetails(details ?? null);
      })
      .catch(() => {
        if (!cancelled) setUpcomingServiceDetails(null);
      });
    return () => {
      cancelled = true;
    };
  }, [agendaService, activeSection, upcomingService, workspace?.activeTeam, lastSyncedAt, workspace?.pendingSyncCount]);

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
    setAgendaMonthRequest(0);
    setAdminTab(null);
    setShowInbox(false);
    setShowProfile(false);
    setShowCommunications(false);
    setShowAccountAndSync(false);
    setActiveSection(section);
    writeSectionToHash(section);
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  };

  const openStageMode = (versionId: string) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('jnplay_stage_mode_opened', '1');
      } catch {
        // Ignorar si localStorage no está disponible
      }
    }
    setHasOpenedStageMode(true);
    setStageVersionId(versionId);
  };

  const handleOnboardingCreateTeam = async (event: React.FormEvent) => {
    event.preventDefault();
    setOnboardingError(null);
    if (!onboardingTeamName.trim()) {
      setOnboardingError('Escribe un nombre para tu equipo de alabanza.');
      return;
    }
    try {
      setOnboardingSaving(true);
      setSelectedSetlistId(null);
      setStageVersionId(null);
      if (remoteSession && configuredRemote.gateway) {
        await authAndGovernanceService.createRemoteTeamAndSelect(
          configuredRemote.gateway,
          isOnline,
          { nombre: onboardingTeamName, descripcion: onboardingTeamDesc },
        );
        await refreshRemoteSession();
      } else {
        await workspaceService.createLocalTeam(onboardingTeamName, onboardingTeamDesc);
      }
      setOnboardingTeamName('');
      setOnboardingTeamDesc('');
      await refreshWorkspace();
    } catch (err) {
      setOnboardingError(
        err instanceof Error ? err.message : 'No se pudo crear el equipo.',
      );
    } finally {
      setOnboardingSaving(false);
    }
  };

  if (stageVersionId && workspace?.activeTeam) {
    return (
      <Suspense fallback={<div className="stage-shell stage-loading"><LoadingState label="Cargando Modo escenario…" /></div>}>
        <StageModeView
          versionId={stageVersionId}
          teamId={workspace.activeTeam.id}
          setlistService={setlistService}
          isOnline={isOnline}
          userRole={activeRemoteMembership?.rol ?? null}
          onExit={() => setStageVersionId(null)}
        />
      </Suspense>
    );
  }

  const hasActiveTeam = Boolean(workspace?.activeTeam);
  const syncNeedsAttention =
    hasActiveTeam &&
    (!isOnline ||
      isSyncing ||
      (workspace?.pendingSyncCount ?? 0) > 0 ||
      Boolean(lastSyncError) ||
      openConflictsCount > 0);
  const isSilentSyncing =
    isSyncing && isOnline && !lastSyncError && openConflictsCount === 0;
  const discreteSyncLabel = !isOnline
    ? 'Sin conexión'
    : openConflictsCount > 0
      ? `${openConflictsCount} conflicto${openConflictsCount === 1 ? '' : 's'}`
      : lastSyncError
        ? 'Revisar sincronización'
        : isSyncing
          ? 'Sincronizando'
          : `${workspace?.pendingSyncCount ?? 0} pendiente${(workspace?.pendingSyncCount ?? 0) === 1 ? '' : 's'}`;
  const avatarDisplayName =
    profileUser?.nombre?.trim() ||
    remoteSession?.email?.split('@')[0] ||
    workspace?.activeTeam?.nombre ||
    'JN PLAY';

  return (
    <div className="app-shell">
      {hasActiveTeam && (
        <aside className="app-nav-desktop" aria-label="Navegación principal">
          <div className="brand-wordmark">
            <span className="brand-badge-jn" aria-hidden="true">
              <img src="./icons/icon-192x192.png" alt="" width={32} height={32} />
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
                adminTab === null &&
                !showAccountAndSync &&
                !showProfile &&
                !showInbox &&
                !showCommunications &&
                activeSection === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={isCurrent ? 'nav-btn nav-btn-active' : 'nav-btn'}
                    aria-current={isCurrent ? 'page' : undefined}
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
            {syncNeedsAttention &&
              (isSilentSyncing ? (
                <button
                  type="button"
                  className="jn-sync-icon-btn"
                  aria-label="Sincronizando"
                  title="Sincronizando"
                  onClick={() => {
                    setAdminTab(null);
                    setShowProfile(false);
                    setShowAccountAndSync(true);
                  }}
                >
                  <span className="jn-led-matrix" aria-hidden="true">
                    <span /><span /><span /><span /><span /><span /><span /><span /><span />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="mmw-btn mmw-btn--secondary mmw-btn--sm"
                  onClick={() => {
                    setAdminTab(null);
                    setShowProfile(false);
                    setShowAccountAndSync(true);
                  }}
                >
                  <span
                    className={`mmw-chip ${
                      lastSyncError || openConflictsCount > 0 || !isOnline
                        ? 'mmw-chip--danger'
                        : 'mmw-chip--warning'
                    }`}
                  >
                    {discreteSyncLabel}
                  </span>
                </button>
              ))}
            <UserAvatarMenu
              variant="sidebar"
              userName={avatarDisplayName}
              userEmail={remoteSession?.email ?? profileUser?.email ?? undefined}
              avatarUrl={profileUser?.avatar_url ?? profileUser?.imagen_perfil ?? undefined}
              gateway={configuredRemote.gateway}
              online={isOnline}
              activeTeam={workspace?.activeTeam}
              teams={workspace?.teams ?? []}
              canAdminTeam={canAdminTeam}
              unreadNotificationsCount={unreadNotificationsCount}
              syncNeedsAttention={syncNeedsAttention}
              syncLabel={syncNeedsAttention ? discreteSyncLabel : syncCopy.label}
              syncTone={
                syncCopy.tone === 'danger' || openConflictsCount > 0
                  ? 'danger'
                  : syncCopy.tone === 'warning'
                    ? 'warning'
                    : syncCopy.tone === 'success'
                      ? 'success'
                      : 'neutral'
              }
              authenticated={Boolean(remoteSession)}
              onOpenProfile={() => {
                setAdminTab(null);
                setShowAccountAndSync(false);
                setShowInbox(false);
                setShowCommunications(false);
                setShowProfile(true);
              }}
              onOpenAccountAndSync={() => {
                setAdminTab(null);
                setShowProfile(false);
                setShowInbox(false);
                setShowCommunications(false);
                setShowAccountAndSync(true);
              }}
              onOpenNotifications={() => {
                setAdminTab(null);
                setShowProfile(false);
                setShowAccountAndSync(false);
                setShowCommunications(false);
                setShowInbox(true);
              }}
              onOpenAdmin={() => {
                setShowProfile(false);
                setShowAccountAndSync(false);
                setShowInbox(false);
                setShowCommunications(false);
                setAdminTab('resumen');
              }}
              onSelectTeam={async (teamId) => {
                setSelectedSetlistId(null);
                setStageVersionId(null);
                await workspaceService.selectActiveTeam(teamId);
                await refreshWorkspace();
              }}
            />
          </div>
        </aside>
      )}

      <div className="app-content-wrap">
        {hasActiveTeam && (
          <header className="mobile-topbar">
            {workspace?.activeTeam && (
              <span className="mobile-topbar-team">{workspace.activeTeam.nombre}</span>
            )}
            <div className="jn-mobile-topbar-right">
              {syncNeedsAttention &&
                (isSilentSyncing ? (
                  <button
                    type="button"
                    className="jn-sync-icon-btn"
                    aria-label="Sincronizando"
                    title="Sincronizando"
                    onClick={() => {
                      setAdminTab(null);
                      setShowProfile(false);
                      setShowAccountAndSync(true);
                    }}
                  >
                    <span className="jn-led-matrix" aria-hidden="true">
                      <span /><span /><span /><span /><span /><span /><span /><span /><span />
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`mmw-chip ${
                      lastSyncError || openConflictsCount > 0 || !isOnline
                        ? 'mmw-chip--danger'
                        : 'mmw-chip--warning'
                    }`}
                    style={{ border: 'none', cursor: 'pointer' }}
                    onClick={() => {
                      setAdminTab(null);
                      setShowProfile(false);
                      setShowAccountAndSync(true);
                    }}
                  >
                    {discreteSyncLabel}
                  </button>
                ))}
              <button
                type="button"
                className={`notification-bell${bellRinging ? ' is-ringing' : ''}`}
                aria-label={`Notificaciones sin leer: ${unreadNotificationsCount}`}
                onClick={() => {
                  setShowAccountAndSync(false);
                  setShowProfile(false);
                  setAdminTab(null);
                  setShowInbox(true);
                  setShowCommunications(false);
                }}
              >
                <AppIcon name="bell" size={19} />
                {unreadNotificationsCount > 0 && (
                  <span className="notif-badge">{unreadNotificationsCount}</span>
                )}
              </button>
              <UserAvatarMenu
                variant="compact"
                userName={avatarDisplayName}
                userEmail={remoteSession?.email ?? profileUser?.email ?? undefined}
                avatarUrl={profileUser?.avatar_url ?? profileUser?.imagen_perfil ?? undefined}
                gateway={configuredRemote.gateway}
                online={isOnline}
                activeTeam={workspace?.activeTeam}
                teams={workspace?.teams ?? []}
                canAdminTeam={canAdminTeam}
                unreadNotificationsCount={unreadNotificationsCount}
                syncNeedsAttention={syncNeedsAttention}
                syncLabel={syncNeedsAttention ? discreteSyncLabel : syncCopy.label}
                syncTone={
                  syncCopy.tone === 'danger' || openConflictsCount > 0
                    ? 'danger'
                    : syncCopy.tone === 'warning'
                      ? 'warning'
                      : syncCopy.tone === 'success'
                        ? 'success'
                        : 'neutral'
                }
                authenticated={Boolean(remoteSession)}
                onOpenProfile={() => {
                  setAdminTab(null);
                  setShowAccountAndSync(false);
                  setShowInbox(false);
                  setShowCommunications(false);
                  setShowProfile(true);
                }}
                onOpenAccountAndSync={() => {
                  setAdminTab(null);
                  setShowProfile(false);
                  setShowInbox(false);
                  setShowCommunications(false);
                  setShowAccountAndSync(true);
                }}
                onOpenNotifications={() => {
                  setAdminTab(null);
                  setShowProfile(false);
                  setShowAccountAndSync(false);
                  setShowCommunications(false);
                  setShowInbox(true);
                }}
                onOpenAdmin={() => {
                  setShowProfile(false);
                  setShowAccountAndSync(false);
                  setShowInbox(false);
                  setShowCommunications(false);
                  setAdminTab('resumen');
                }}
                onSelectTeam={async (teamId) => {
                  setSelectedSetlistId(null);
                  setStageVersionId(null);
                  await workspaceService.selectActiveTeam(teamId);
                  await refreshWorkspace();
                }}
              />
            </div>
          </header>
        )}

        <main className="app-main">
          {teamNotice && <div className="mmw-notice mmw-notice--info" role="status">
            {teamNotice} <button type="button" onClick={() => setTeamNotice('')}>Cerrar</button>
          </div>}
          {initError && (
            <div className="alert-rojo form-alert" role="alert">
              {initError}
            </div>
          )}

          {(!workspace || (Boolean(configuredRemote.gateway) && !workspace.activeTeam && !remoteAuthChecked)) && !initError ? (
            <div className="surface-well" role="status">
              Cargando tu espacio musical…
            </div>
          ) : workspace && !workspace.activeTeam && !showAccountAndSync && !configuredRemote.gateway ? (
            <section className="jn-auth-shell" aria-label="Bienvenida a JN PLAY">
              <div className="jn-auth-hero">
                <div className="jn-auth-mark" aria-hidden="true">
                  <AppIcon name="play_arrow" size={28} />
                </div>
                <h1 className="jn-auth-brand">JN PLAY</h1>
                <p className="jn-auth-tagline">
                  Organiza tu equipo de alabanza en un solo lugar.
                </p>
              </div>

              <div className="jn-auth-sheet">
                {myJoinRequests.some((r) => r.request.estado === 'pendiente') && (
                  <div className="mmw-notice mmw-notice--info" role="status">
                    <strong>
                      Solicitud enviada a{' '}
                      {myJoinRequests.find((r) => r.request.estado === 'pendiente')?.team_nombre}.
                    </strong>{' '}
                    Un administrador debe aprobarla para darte acceso.
                  </div>
                )}

                <form onSubmit={handleOnboardingCreateTeam} className="jn-auth-form">
                  <div className="stack-xs">
                    <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Crear mi equipo de alabanza</h2>
                    <p className="empty-hint" style={{ margin: 0 }}>
                      Empieza hoy con tus canciones, setlists y agenda sin conexión.
                    </p>
                  </div>
                  {onboardingError && (
                    <div className="mmw-notice mmw-notice--danger" role="alert">
                      {onboardingError}
                    </div>
                  )}
                  <TextField
                    id="onboarding-team-name"
                    label="Nombre del equipo"
                    placeholder="Ej. Ministerio de Alabanza"
                    value={onboardingTeamName}
                    onChange={(e) => setOnboardingTeamName(e.target.value)}
                  />
                  <TextField
                    id="onboarding-team-desc"
                    label="Descripción (opcional)"
                    placeholder="Ej. Cultos dominicales y ensayos"
                    value={onboardingTeamDesc}
                    onChange={(e) => setOnboardingTeamDesc(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="jn-auth-submit-pill"
                    disabled={onboardingSaving}
                  >
                    {onboardingSaving ? 'Creando equipo…' : 'Crear equipo'}
                  </button>
                </form>

                <div className="jn-auth-or" aria-hidden="true">
                  <span>o</span>
                </div>

                <button
                  type="button"
                  className="jn-auth-offline-pill"
                  onClick={() => {
                    setAdminTab(null);
                    setShowProfile(false);
                    setShowAccountAndSync(true);
                  }}
                >
                  Tengo una invitación o cuenta
                </button>
              </div>
            </section>
          ) : workspace ? (
            <div
              key={
                showAccountAndSync || (!workspace.activeTeam && Boolean(configuredRemote.gateway))
                  ? 'acc'
                  : showProfile
                    ? 'prof'
                    : showCommunications
                      ? 'comm'
                      : showInbox
                        ? 'inbox'
                        : adminTab ?? activeSection
              }
              className="jn-view-enter"
            >
              <Suspense fallback={<LoadingState label="Cargando módulo…" />}>
                {showAccountAndSync || (!workspace.activeTeam && Boolean(configuredRemote.gateway)) ? (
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
                onPendingChange={refreshWorkspace}
                onOpenTeamPage={() => {
                  setShowAccountAndSync(false);
                  navigate('equipo');
                }}
                onBackHome={() => {
                  setShowAccountAndSync(false);
                  navigate('inicio');
                }}
              />
            ) : showProfile && workspace.activeTeam ? (
              <>
                <button
                  type="button"
                  className="st-back-link"
                  onClick={() => setShowProfile(false)}
                >
                  <AppIcon name="arrow_back" /> Volver
                </button>
                <ProfilePage
                  dbName={dbName}
                  services={teamServices}
                  team={workspace.activeTeam}
                  membership={activeRemoteMembership}
                  user={profileUser}
                  teams={remoteTeams}
                  service={teamService}
                  gateway={configuredRemote.gateway}
                  online={isOnline}
                  authenticated={Boolean(remoteSession)}
                  onDataChanged={refreshWorkspace}
                  onUpdated={updateProfileUser}
                  onAdmin={() => {
                    setShowProfile(false);
                    navigate('equipo');
                  }}
                  onAccount={() => {
                    setShowProfile(false);
                    setShowAccountAndSync(true);
                  }}
                  onSelectTeam={async (id) => {
                    await workspaceService.selectActiveTeam(id);
                    await refreshWorkspace();
                  }}
                />
              </>
            ) : showCommunications && workspace.activeTeam && canPerformPermissionAction('announcement:write', { membership: activeRemoteMembership }) ? (
              <CommunicationsPanel teamId={workspace.activeTeam.id} services={teamServices}
                membership={activeRemoteMembership} gateway={configuredRemote.gateway} memberCount={teamMembers.filter(m => m.membership.estado === 'activa').length}
                authors={Object.fromEntries(teamMembers.map(m => [m.user.id, m.user.nombre]))}
                communicationsService={communicationsService}
                onDataChanged={refreshWorkspace}
                onNavigateToService={() => navigate('agenda')} />
            ) : showInbox ? (
              <NotificationPage dbName={dbName} agenda={agendaService} onOpenService={id => { setRequestedServiceId(id); navigate('agenda'); }}
                membership={activeRemoteMembership} gateway={configuredRemote.gateway} online={isOnline} items={inbox.items} reads={inbox.reads} onRead={inbox.markRead} onMarkAllRead={inbox.markAllRead} onOpen={n => {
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
                onDeleteTeam={async (name) => {
                  const teamId = workspace.activeTeam?.id;
                  if (!teamId) return;
                  await workspaceService.deleteTeam(teamId, name, {
                    membership: activeRemoteMembership, synced: Boolean(activeRemoteMembership),
                    online: isOnline, gateway: configuredRemote.gateway,
                  });
                  setRemoteTeams(list => list.filter(entry => entry.team.id !== teamId));
                  setSelectedSetlistId(null);
                  setStageVersionId(null);
                  setAdminTab(null);
                  navigate('inicio');
                  setTeamNotice('Equipo eliminado permanentemente.');
                  await refreshWorkspace();
                  await refreshRemoteSession();
                }}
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
                    dbName={dbName}
                    agenda={agendaService}
                    onActivityChanged={refreshWorkspace}
                    workspace={workspace}
                    isOnline={isOnline}
                    gateway={configuredRemote.gateway}
                    syncStatus={appSyncStatus}
                    myJoinRequests={myJoinRequests}
                    onSelectTeam={async (teamId) => {
                      setSelectedSetlistId(null);
                      setStageVersionId(null);
                      await workspaceService.selectActiveTeam(teamId);
                      await refreshWorkspace();
                    }}
                    onNavigateToSongs={() => navigate('canciones')}
                    onNavigateToSetlists={() => navigate('setlists')}
                    onNavigateToAgenda={() => navigate('agenda')}
                    onOpenServiceInAgenda={(serviceId) => {
                      setRequestedServiceId(serviceId);
                      navigate('agenda');
                    }}
                    onPrepareSetlist={() => navigate('setlists')}
                    upcomingService={upcomingService}
                    upcomingServiceDetails={upcomingServiceDetails}
                    teamServices={teamServices}
                    teamMembers={teamMembers}
                    teamSongsCount={teamSongs.length}
                    teamSetlistsCount={teamSetlistsCount}
                    publishedVersionsCount={publishedVersionsCount}
                    hasOpenedStageMode={hasOpenedStageMode}
                    recentSongs={teamSongs.slice(0, 4)}
                    myAssignments={myAssignments}
                    practiceSongs={practiceSongs}
                    profileDisplayName={profileUser?.nombre ?? remoteSession?.email?.split('@')[0] ?? null}
                    activeRemoteMembership={activeRemoteMembership}
                    onOpenSong={(songId) => {
                      setRequestedSongId(songId);
                      navigate('canciones');
                    }}
                    onOpenStageMode={openStageMode}
                    onRespondToAssignment={async ({ assignmentId, serviceId, membershipId, respuesta }) => {
                      if (!workspace.activeTeam) return;
                      await registerParticipationFromUI(agendaService, {
                        assignmentId,
                        serviceId,
                        teamId: workspace.activeTeam.id,
                        membershipId,
                        respuesta,
                      });
                      await refreshWorkspace();
                      const refreshedDetails = await agendaService.getServiceDetails(
                        serviceId,
                        workspace.activeTeam.id,
                      );
                      setUpcomingServiceDetails(refreshedDetails ?? null);
                    }}
                    visibleAnnouncements={visibleAnnouncements}
                    onOpenCommunications={() => setShowInbox(true)}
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
                  onOpenStageMode={openStageMode}
                  onGoHome={() => navigate('inicio')}
                />
              )}

              {activeSection === 'agenda' && (
                <AgendaPage
                  dbName={dbName}
                  monthRequest={agendaMonthRequest}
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
                  onOpenStageMode={openStageMode}
                  onGoHome={() => navigate('inicio')}
                />
              )}

              {activeSection === 'equipo' && (
                <TeamPage
                  dbName={dbName}
                  services={teamServices}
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
                    setShowProfile(false);
                    setShowAccountAndSync(true);
                  }}
                  onPendingChange={refreshWorkspace}
                  onGoHome={() => navigate('inicio')}
                />
              )}
              </>
            )}
              </Suspense>
            </div>
          ) : null}
        </main>
      </div>

      {hasActiveTeam && (
        <nav className="app-nav-mobile" aria-label="Navegación inferior">
          {NAV_ITEMS.map((item) => {
            const isCurrent =
              adminTab === null &&
              !showAccountAndSync &&
              !showProfile &&
              !showInbox &&
              !showCommunications &&
              activeSection === item.id;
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
      )}
    </div>
  );
};
