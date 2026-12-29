import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import {
  SyncCycleReport,
  createSyncEngineService,
} from '../../application/syncEngineService';
import { DomainValidationError } from '../../application/workspaceService';
import { formatDisplayDate } from '../../domain/agendaDates';
import {
  AppSyncStatus,
  getHumanMembershipStateLabel,
  getHumanRoleLabel,
} from '../../domain/labels';
import {
  Membership,
  PendingSyncOperation,
  SyncConflict,
  Team,
} from '../../domain/models';
import { canRemoveOrDemoteAdmin } from '../../domain/permissions';
import {
  classifyInvitationError,
  computeSyncConflictFieldDiffs,
  extractInvitationToken,
} from '../../domain/syncAndConflict';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import {
  InvitationPreviewResult,
  LocalWorkspaceMigrationPayload,
  MyJoinRequestSummary,
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
} from '../../infrastructure/remote/backendGateway';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  InlineNotice,
  ListRow,
  OverlayDialog,
  SectionHeader,
  SegmentedControl,
  SelectField,
  StatusIndicator,
  Surface,
  TextAreaField,
  TextField,
} from '../design-system';

interface AccountAndSyncPanelProps {
  gateway: RemoteBackendGateway | null;
  configurationError?: string;
  isOnline: boolean;
  activeTeamId: string | null;
  localTeams?: Team[];
  session: RemoteSessionInfo | null;
  activeRemoteMembership: Membership | null;
  remoteTeams: RemoteTeamMembershipSummary[];
  myJoinRequests?: MyJoinRequestSummary[];
  pendingInviteToken?: string | null;
  onSetPendingInviteToken?: (token: string | null) => void;
  onClearPendingInvite?: () => void;
  syncStatus?: AppSyncStatus;
  syncStatusLabel?: string;
  syncStatusCaption?: string;
  lastSyncError?: string | null;
  lastSyncedAt?: string | null;
  onRunManualSync?: () => Promise<SyncCycleReport | null>;
  authService: ReturnType<typeof createAuthAndGovernanceService>;
  syncService: ReturnType<typeof createSyncEngineService>;
  syncRepo?: ReturnType<typeof createSyncAndResourceRepositories>;
  onSelectTeam?: (teamId: string) => Promise<void>;
  onPendingChange?: () => Promise<void> | void;
  onSessionChanged: () => Promise<void>;
  onDataSynced: () => Promise<void>;
  onOpenTeamPage?: () => void;
  onBackHome: () => void;
}

const OP_STATE_LABELS: Record<PendingSyncOperation['estado'], string> = {
  pendiente: 'Pendiente',
  sincronizando: 'Sincronizando',
  enviando: 'Enviando',
  sincronizada: 'Sincronizada',
  conflicto: 'Requiere revisión',
  error_recuperable: 'Reintentando',
  rechazada_autorizacion: 'Sin permiso',
  no_soportada: 'No compatible',
  rechazada: 'Rechazada',
};

function renderPreviewCopy(preview: InvitationPreviewResult): {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  detail: string;
} {
  const teamLabel = preview.team_nombre ? `"${preview.team_nombre}"` : 'este equipo';
  switch (preview.status) {
    case 'valid':
      return {
        tone: 'info',
        title: `Te invitaron a unirte a ${teamLabel}`,
        detail: preview.rol_sugerido
          ? `Rol sugerido: ${getHumanRoleLabel(preview.rol_sugerido)}.${
              preview.requires_email_match
                ? ' Usa el correo electrónico al que enviaron esta invitación.'
                : ''
            }`
          : 'Al confirmar, enviaremos tu solicitud al administrador del equipo.',
      };
    case 'used_by_me':
      return {
        tone: 'info',
        title: `Tu solicitud para ${teamLabel} ya fue enviada`,
        detail:
          'Este enlace ya registró tu ingreso y está pendiente de aprobación por un administrador. Apenas te aprueben verás el equipo en tu cuenta.',
      };
    case 'already_active':
      return {
        tone: 'success',
        title: `Ya formas parte de ${teamLabel}`,
        detail: preview.rol_asignado
          ? `Tu acceso ya está activo como ${getHumanRoleLabel(preview.rol_asignado)}.`
          : 'Tu acceso a este equipo ya está activo.',
      };
    case 'request_rejected':
      return {
        tone: 'warning',
        title: `Solicitud no aprobada en ${teamLabel}`,
        detail:
          'La solicitud asociada a este enlace fue rechazada anteriormente. Habla con el administrador si necesitas una nueva invitación.',
      };
    case 'restricted_state':
      return {
        tone: 'warning',
        title: `Tu acceso en ${teamLabel} está restringido`,
        detail:
          'Tu historial en este equipo requiere revisión directa del administrador antes de volver a ingresar.',
      };
    case 'expired':
      return {
        tone: 'warning',
        title: `Esta invitación para ${teamLabel} venció`,
        detail:
          'Superó su fecha límite. Pídele al administrador del equipo que te comparta un enlace nuevo.',
      };
    case 'revoked':
      return {
        tone: 'danger',
        title: 'Invitación cancelada',
        detail:
          'El administrador canceló este enlace antes de que se utilizara. Pídele una invitación nueva.',
      };
    case 'used_by_other':
      return {
        tone: 'warning',
        title: 'Esta invitación ya se usó',
        detail:
          'Este enlace fue utilizado por otra cuenta. Solicita al administrador un enlace personal para ti.',
      };
    case 'not_found':
      return {
        tone: 'danger',
        title: 'No encontramos esa invitación',
        detail:
          'Revisa que hayas pegado el enlace completo sin cortar letras, o pide un enlace nuevo al administrador.',
      };
  }
}

export function AccountAndSyncPanel({
  gateway,
  configurationError,
  isOnline,
  activeTeamId,
  localTeams = [],
  session,
  activeRemoteMembership,
  remoteTeams,
  myJoinRequests = [],
  pendingInviteToken = null,
  onSetPendingInviteToken,
  onClearPendingInvite,
  syncStatus = 'solo_local',
  syncStatusLabel,
  syncStatusCaption,
  lastSyncError = null,
  lastSyncedAt = null,
  onRunManualSync,
  authService,
  syncService,
  onSelectTeam,
  onPendingChange,
  onSessionChanged,
  onDataSynced,
  onOpenTeamPage,
  onBackHome,
}: AccountAndSyncPanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [recoverySheetOpen, setRecoverySheetOpen] = useState(false);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [inviteInput, setInviteInput] = useState(() => pendingInviteToken ?? '');
  const [invitePreview, setInvitePreview] = useState<InvitationPreviewResult | null>(null);
  const [invitePreviewLoading, setInvitePreviewLoading] = useState(false);

  const [onboardingTab, setOnboardingTab] = useState<'create' | 'join'>(() =>
    pendingInviteToken ? 'join' : 'create',
  );
  const [newTeamName, setNewTeamName] = useState('');
  const [joinTeamIdInput, setJoinTeamIdInput] = useState('');
  const [joinMessageInput, setJoinMessageInput] = useState('');

  const [operations, setOperations] = useState<PendingSyncOperation[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [cursorSeq, setCursorSeq] = useState(0);
  const [syncReport, setSyncReport] = useState<SyncCycleReport | null>(null);
  const [selectedConflictId, setSelectedConflictId] = useState<string | null>(null);
  const [mergedJson, setMergedJson] = useState('');
  const [confirmingDiscardOpId, setConfirmingDiscardOpId] = useState<string | null>(null);

  const [sourceMigrationTeamId, setSourceMigrationTeamId] = useState<string>(activeTeamId ?? '');
  const [migrationPreview, setMigrationPreview] =
    useState<LocalWorkspaceMigrationPayload | null>(null);
  const [migrationBackupChecked, setMigrationBackupChecked] = useState(false);
  const [migrationResult, setMigrationResult] = useState<string | null>(null);

  const loadSyncState = useCallback(async () => {
    if (!activeTeamId) {
      setOperations([]);
      setConflicts([]);
      setCursorSeq(0);
      return;
    }
    const [ops, confs, cursor] = await Promise.all([
      syncService.listOperations(activeTeamId),
      syncService.listConflicts(activeTeamId),
      syncService.getCursorInfo(activeTeamId),
    ]);
    setOperations(ops);
    setConflicts(confs);
    setCursorSeq(cursor?.last_cursor_seq ?? 0);
  }, [activeTeamId, syncService]);

  useEffect(() => {
    if (pendingInviteToken) {
      setInviteInput(pendingInviteToken);
      setOnboardingTab('join');
    }
  }, [pendingInviteToken]);

  useEffect(() => {
    if (!sourceMigrationTeamId && activeTeamId) {
      setSourceMigrationTeamId(activeTeamId);
    }
  }, [activeTeamId, sourceMigrationTeamId]);

  useEffect(() => {
    void loadSyncState();
  }, [loadSyncState]);

  const refreshInvitePreview = useCallback(
    async (rawTokenOrUrl: string) => {
      const clean = extractInvitationToken(rawTokenOrUrl);
      if (!clean || !gateway || !isOnline) {
        setInvitePreview(null);
        return null;
      }
      setInvitePreviewLoading(true);
      try {
        const preview = await authService.previewInvitationByToken(gateway, isOnline, clean);
        setInvitePreview(preview);
        if (preview.status === 'already_active' && onClearPendingInvite) {
          onClearPendingInvite();
        }
        return preview;
      } catch {
        setInvitePreview(null);
        return null;
      } finally {
        setInvitePreviewLoading(false);
      }
    },
    [authService, gateway, isOnline, onClearPendingInvite],
  );

  useEffect(() => {
    if (pendingInviteToken) {
      void refreshInvitePreview(pendingInviteToken);
    } else {
      setInvitePreview(null);
    }
  }, [pendingInviteToken, refreshInvitePreview, session?.authUserId]);

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      if (authMode === 'login') {
        await authService.signIn(gateway, isOnline, { email, password });
        setPassword('');
        await onSessionChanged();
        setAuthMessage('Sesión iniciada correctamente.');
      } else {
        const res = await authService.signUp(gateway, isOnline, {
          nombre,
          email,
          password,
          pendingInviteToken,
        });
        setPassword('');
        await onSessionChanged();
        setAuthMessage(
          res.requiresEmailVerification
            ? pendingInviteToken
              ? 'Cuenta creada. Revisa tu correo para confirmar tu cuenta; el enlace de invitación seguirá guardado para completar tu ingreso.'
              : 'Cuenta creada. Revisa tu correo electrónico para confirmarla y luego inicia sesión.'
            : 'Cuenta creada y sesión iniciada.',
        );
      }
    } catch (err) {
      if (err instanceof DomainValidationError) {
        setAuthError(err.errors.join(' '));
      } else {
        setAuthError(err instanceof Error ? err.message : 'No se pudo completar el acceso.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinWithToken(tokenOrUrl: string) {
    const clean = extractInvitationToken(tokenOrUrl);
    if (!clean) {
      setAuthError('Pega el enlace completo o el código de invitación que te compartieron.');
      return;
    }
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      onSetPendingInviteToken?.(clean);
      const outcome = await authService.joinWithInvitationToken(gateway, isOnline, clean);
      setInvitePreview(outcome.preview);

      if (outcome.outcome === 'request_created') {
        setInviteInput('');
        onClearPendingInvite?.();
        await onSessionChanged();
        await onDataSynced();
        const teamLabel = outcome.preview.team_nombre ?? 'el equipo';
        setAuthMessage(
          `¡Solicitud enviada! Un administrador de "${teamLabel}" revisará tu ingreso y te dará acceso.`,
        );
        return;
      }

      if (outcome.outcome === 'already_pending') {
        onClearPendingInvite?.();
        await onSessionChanged();
        setAuthMessage(
          `Tu solicitud para "${outcome.preview.team_nombre ?? 'este equipo'}" ya fue enviada y está pendiente de aprobación.`,
        );
        return;
      }

      if (outcome.outcome === 'already_active') {
        onClearPendingInvite?.();
        await onSessionChanged();
        await onDataSynced();
        setAuthMessage(
          `Ya eres parte de "${outcome.preview.team_nombre ?? 'este equipo'}". Cambiamos tu vista a ese equipo.`,
        );
        return;
      }

      // Estados no aceptables: mostramos explicación exacta del estado
      const info = renderPreviewCopy(outcome.preview);
      setAuthError(`${info.title}. ${info.detail}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo procesar la invitación.';
      const classified = classifyInvitationError(msg);
      setAuthError(`${classified.title}. ${classified.detail}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRemoteTeam(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      const created = await authService.createRemoteTeamAndSelect(gateway, isOnline, {
        nombre: newTeamName,
      });
      setNewTeamName('');
      await onSessionChanged();
      await onDataSynced();
      setAuthMessage(`Equipo "${created.team.nombre}" creado. Ya eres su Administrador.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo crear el equipo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await authService.updatePassword(gateway, isOnline, newPassword);
      setNewPassword('');
      setAuthMessage('Contraseña actualizada.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await authService.signOut(gateway);
      setAuthMessage(
        'Sesión cerrada. Los datos ya guardados siguen disponibles en este dispositivo.',
      );
      await onSessionChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo cerrar la sesión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    if (!activeTeamId) return;
    setAuthError(null);
    setAuthMessage(null);
    setSyncReport(null);
    setBusy(true);
    try {
      const report = onRunManualSync
        ? await onRunManualSync()
        : await syncService.synchronizeTeam(gateway, activeTeamId, { isOnline });
      if (report) {
        setSyncReport(report);
      }
      await loadSyncState();
      await onDataSynced();
      setAuthMessage('Sincronización completada.');
    } catch (err) {
      await loadSyncState();
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo sincronizar en este momento.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveConflict(
    conflict: SyncConflict,
    decision: 'resuelto_local' | 'resuelto_remoto' | 'resuelto_fusionado',
  ) {
    if (!activeTeamId) return;
    setAuthError(null);
    setBusy(true);
    try {
      let mergedData: Record<string, unknown> | undefined;
      if (decision === 'resuelto_fusionado') {
        mergedData = JSON.parse(mergedJson) as Record<string, unknown>;
      }
      await syncService.resolveConflictExplicitly({
        gateway,
        teamId: activeTeamId,
        conflictId: conflict.id,
        decision,
        mergedData,
        actorMembershipId: activeRemoteMembership?.id ?? null,
      });
      setSelectedConflictId(null);
      setMergedJson('');
      setAuthMessage('Conflicto resuelto correctamente.');
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo resolver el conflicto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDirectJoinRequest(e: FormEvent) {
    e.preventDefault();
    if (!joinTeamIdInput.trim()) {
      setAuthError('Ingresa el identificador del equipo al que deseas solicitar ingreso.');
      return;
    }
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await authService.submitJoinRequest(
        gateway,
        isOnline,
        joinTeamIdInput.trim(),
        joinMessageInput.trim() || undefined,
      );
      setJoinTeamIdInput('');
      setJoinMessageInput('');
      setAuthMessage('Solicitud enviada al administrador del equipo.');
      await onSessionChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdrawSelf() {
    if (!activeRemoteMembership || !activeTeamId) return;
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      const teamMembers = remoteTeams
        .filter((entry) => entry.team.id === activeTeamId)
        .map((entry) => entry.membership);
      if (
        teamMembers.length <= 1 &&
        !canRemoveOrDemoteAdmin(
          teamMembers,
          activeRemoteMembership.id,
          activeRemoteMembership.rol,
          'retirada',
        )
      ) {
        throw new Error('No puedes retirarte si eres el último Administrador activo del equipo.');
      }
      await authService.updateMembershipAccess(gateway, isOnline, {
        teamMemberships: teamMembers,
        targetMembershipId: activeRemoteMembership.id,
        newRol: activeRemoteMembership.rol,
        newEstado: 'retirada',
        actorMembership: activeRemoteMembership,
      });
      setAuthMessage('Saliste del equipo correctamente.');
      await onSessionChanged();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo procesar tu salida.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewMigration() {
    const targetSource = sourceMigrationTeamId || activeTeamId;
    if (!targetSource) return;
    const preview = await authService.buildLocalMigrationPreview(targetSource);
    setMigrationPreview(preview);
    setMigrationResult(null);
  }

  async function handleExecuteMigration() {
    if (!activeTeamId || !activeRemoteMembership) return;
    const sourceId = sourceMigrationTeamId || activeTeamId;
    setBusy(true);
    setAuthError(null);
    try {
      const res = await authService.executeLocalMigrationToRemote(gateway, isOnline, {
        localTeamId: sourceId,
        remoteTeamId: activeTeamId,
        actorMembership: activeRemoteMembership,
      });
      setMigrationResult(
        res.already_imported
          ? `Lote ya importado (${res.summary.songsCount} canciones, ${res.summary.setlistsCount} setlists).`
          : `Respaldo subido al equipo (${res.summary.songsCount} canciones, ${res.summary.setlistsCount} setlists).`,
      );
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo completar la importación.');
    } finally {
      setBusy(false);
    }
  }

  const pendingOpsCount = operations.filter((op) => op.estado !== 'sincronizada').length;
  const activeMembershipId = activeRemoteMembership?.id ?? null;
  const openConflicts = conflicts.filter(
    (c) =>
      c.estado === 'pendiente' &&
      (!c.actor_membership_id || c.actor_membership_id === activeMembershipId),
  );
  const activeTeamsCount = remoteTeams.filter((t) => t.membership.estado === 'activa').length;

  return (
    <div className="jn-account-page">
      <header className="jn-account-topbar">
        <button
          type="button"
          className="jn-account-back-btn"
          aria-label="Volver al inicio"
          title="Volver al inicio"
          onClick={onBackHome}
        >
          <AppIcon name="chevron_left" size={22} />
        </button>
        <h1 className="jn-account-title">Mi cuenta</h1>
        <span className="jn-account-status-dot-wrap" title={syncStatusLabel ?? (isOnline ? 'En línea' : 'Sin conexión')}>
          <StatusIndicator
            tone={syncStatus === 'error' ? 'danger' : isOnline ? 'success' : 'neutral'}
            label={syncStatusLabel ?? (isOnline ? 'En línea' : 'Sin conexión')}
            pulse={syncStatus === 'sincronizando'}
          />
        </span>
      </header>

      {!gateway && (
        <InlineNotice tone="warning" role="status">
          Backend remoto no configurado en este entorno
          {configurationError ? ` (${configurationError})` : ''}. Trabajas únicamente en este
          dispositivo.
        </InlineNotice>
      )}

      {authError && (
        <InlineNotice tone="danger" role="alert">
          {authError}
        </InlineNotice>
      )}

      {authMessage && (
        <InlineNotice tone="success" role="status">
          {authMessage}
        </InlineNotice>
      )}

      {/* 1. Banner contextual cuando la persona abrió un enlace de invitación (?invite=) */}
      {pendingInviteToken && (
        <Surface variant="spotlight" className="form-stack">
          <SectionHeader
            title="Invitación a un equipo"
            subtitle={
              invitePreviewLoading
                ? 'Verificando enlace…'
                : invitePreview
                  ? renderPreviewCopy(invitePreview).title
                  : 'Enlace de invitación detectado'
            }
          />
          {invitePreview && (
            <InlineNotice tone={renderPreviewCopy(invitePreview).tone} role="status">
              {renderPreviewCopy(invitePreview).detail}
            </InlineNotice>
          )}
          {!invitePreview && !invitePreviewLoading && (
            <p className="field-help">
              {isOnline
                ? session
                  ? 'Confirma abajo para enviar tu solicitud al administrador del equipo.'
                  : 'Inicia sesión o crea tu cuenta abajo para completar tu ingreso automáticamente.'
                : 'Sin conexión en este momento. Conservamos tu invitación para cuando vuelvas a estar en línea.'}
            </p>
          )}
          <div className="form-actions">
            {session && (!invitePreview || invitePreview.status === 'valid') && (
              <Button
                variant="primary"
                disabled={busy || !isOnline || !gateway}
                onClick={() => void handleJoinWithToken(pendingInviteToken)}
              >
                Enviar mi solicitud de ingreso
              </Button>
            )}
            {session && invitePreview?.status === 'already_active' && invitePreview.team_id && (
              <Button
                variant="primary"
                onClick={async () => {
                  if (onSelectTeam && invitePreview.team_id) {
                    await onSelectTeam(invitePreview.team_id);
                  }
                  onClearPendingInvite?.();
                  onBackHome();
                }}
              >
                Entrar al equipo
              </Button>
            )}
            {onClearPendingInvite && (
              <Button variant="ghost" size="sm" onClick={onClearPendingInvite}>
                Ocultar invitación
              </Button>
            )}
          </div>
        </Surface>
      )}

      {/* 2. Tu cuenta (Iniciar sesión / Crear cuenta o Perfil conectado) */}
      {!session ? (
        <section className="jn-auth-shell" aria-label="Accede a tu cuenta">
          <div className="jn-auth-hero">
            <div className="jn-auth-mark" aria-hidden="true">
              <AppIcon name="play_arrow" size={28} />
            </div>
            <h2 className="jn-auth-brand">JN PLAY</h2>
            <p className="jn-auth-tagline">
              {pendingInviteToken
                ? 'Inicia sesión o crea una cuenta para aceptar tu invitación.'
                : 'Tu equipo de alabanza, sincronizado.'}
            </p>
          </div>
          <div className="jn-auth-sheet">
            <div className="jn-seg-tabs" role="radiogroup" aria-label="Modo de acceso">
              <button
                type="button"
                role="radio"
                aria-checked={authMode === 'login'}
                className={`jn-seg-tab ${authMode === 'login' ? 'jn-seg-tab--active' : ''}`}
                onClick={() => {
                  setAuthError(null);
                  setAuthMode('login');
                }}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={authMode === 'signup'}
                className={`jn-seg-tab ${authMode === 'signup' ? 'jn-seg-tab--active' : ''}`}
                onClick={() => {
                  setAuthError(null);
                  setAuthMode('signup');
                }}
              >
                Crear cuenta
              </button>
            </div>

            <form className="jn-auth-form" onSubmit={(e) => void handleAuthSubmit(e)} noValidate>
              {authMode === 'signup' && (
                <TextField
                  id="auth-nombre"
                  label="Tu nombre completo"
                  required
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. María Pérez"
                />
              )}
              <TextField
                id="auth-email"
                label="Correo electrónico"
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@iglesia.org"
              />
              <div className="jn-auth-password-wrap">
                <TextField
                  id="auth-password"
                  label="Contraseña"
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                />
                <button
                  type="button"
                  className="jn-auth-eye-btn"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <AppIcon name={showPassword ? 'visibility_off' : 'visibility'} size={18} />
                </button>
              </div>
              {authMode === 'login' && (
                <div className="jn-auth-forgot-row">
                  <button
                    type="button"
                    className="jn-auth-link-btn"
                    onClick={() => setRecoverySheetOpen(true)}
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                </div>
              )}
              <button
                type="submit"
                className="jn-auth-submit-pill"
                disabled={busy || !gateway || !isOnline}
              >
                {authMode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
              </button>
            </form>

            <div className="jn-auth-or" aria-hidden="true">
              <span>o</span>
            </div>
            <button type="button" className="jn-auth-offline-pill" onClick={onBackHome}>
              Usar sin conexión en este equipo
            </button>
          </div>
        </section>
      ) : (
      <section className="jn-account-hero" aria-label="Cuenta conectada">
        <div className="jn-account-hero-body">
          <span className="jn-account-hero-eyebrow">Cuenta conectada</span>
          <h2 className="jn-account-hero-email">{session.email}</h2>
          <span className={`jn-account-verified-pill ${session.emailVerified ? 'is-ok' : ''}`}>
            <span className="jn-account-verified-dot" aria-hidden="true" />
            {session.emailVerified ? 'Verificada' : 'Por confirmar'}
          </span>
          <div className="jn-account-hero-actions">
            <button
              type="button"
              className="jn-account-hero-btn-secondary"
              disabled={busy}
              onClick={() => void handleSignOut()}
            >
              Cerrar sesión
            </button>
          </div>

          <details className="jn-account-password-details">
            <summary className="jn-account-password-summary">
              Cambiar mi contraseña
            </summary>
              <form
                className="form-grid-2 sub-form"
                style={{ marginTop: 'var(--space-3)' }}
                onSubmit={(e) => void handleChangePassword(e)}
                noValidate
              >
                <TextField
                  id="auth-new-password"
                  label="Nueva contraseña"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                />
                <div className="form-actions mmw-field-align-end">
                  <Button type="submit" variant="secondary" size="sm" disabled={busy || !isOnline}>
                    Guardar contraseña
                  </Button>
                </div>
              </form>
          </details>
        </div>
      </section>
      )}

      {/* 3. Tus equipos, solicitudes enviadas y cómo empezar */}
      {session && (
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title={activeTeamsCount === 0 ? 'Empieza con tu equipo' : 'Tus equipos'}
            subtitle={
              activeTeamsCount === 0
                ? 'Crea un equipo nuevo o únete con el enlace que te compartió tu líder.'
                : 'Cambia entre los equipos a los que perteneces o crea uno nuevo.'
            }
          />

          {/* Estado real de solicitudes enviadas por este usuario */}
          {myJoinRequests.length > 0 && (
            <div className="form-stack">
              <h3>Tus solicitudes de ingreso</h3>
              <ul className="mmw-list" aria-label="Mis solicitudes de ingreso">
                {myJoinRequests.map(({ request, team_nombre, membership_estado, membership_rol }) => (
                  <ListRow
                    key={request.id}
                    title={team_nombre}
                    subtitle={`Enviada el ${formatDisplayDate(request.created_at.slice(0, 10))}`}
                    trailing={
                      <Chip
                        tone={
                          request.estado === 'aprobada'
                            ? 'success'
                            : request.estado === 'rechazada'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {request.estado === 'aprobada'
                          ? `Aprobada · ${getHumanRoleLabel(membership_rol)}`
                          : request.estado === 'rechazada'
                            ? 'Rechazada'
                            : membership_estado === 'activa'
                              ? 'Activa'
                              : 'Pendiente de aprobación'}
                      </Chip>
                    }
                  />
                ))}
              </ul>
            </div>
          )}

          {/* Lista de equipos donde ya tiene membresía */}
          {remoteTeams.length > 0 && (
            <ul className="mmw-list" aria-label="Equipos de tu cuenta">
              {remoteTeams.map((entry) => {
                const isCurrent = entry.team.id === activeTeamId;
                const isActive = entry.membership.estado === 'activa';
                return (
                  <ListRow
                    key={entry.membership.id}
                    title={entry.team.nombre}
                    subtitle={
                      isActive
                        ? `Tu rol: ${getHumanRoleLabel(entry.membership.rol)}`
                        : getHumanMembershipStateLabel(entry.membership.estado)
                    }
                    trailing={
                      <div className="detail-actions">
                        <Chip tone={isActive ? 'success' : 'warning'}>
                          {isActive ? 'Activo' : getHumanMembershipStateLabel(entry.membership.estado)}
                        </Chip>
                        {isActive && (
                          <Button
                            variant={isCurrent ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={async () => {
                              if (onSelectTeam) await onSelectTeam(entry.team.id);
                              onOpenTeamPage?.();
                            }}
                          >
                            {isCurrent ? 'Ir a Equipo' : 'Seleccionar'}
                          </Button>
                        )}
                      </div>
                    }
                  />
                );
              })}
            </ul>
          )}

          {/* Dos opciones simples: Crear equipo o Unirse con enlace/código */}
          <div className="sub-form form-stack">
            <SegmentedControl
              label="Cómo quieres continuar"
              value={onboardingTab}
              onChange={(val) => setOnboardingTab(val)}
              options={[
                { value: 'create', label: 'Crear un equipo' },
                { value: 'join', label: 'Tengo un enlace o código' },
              ]}
            />

            {onboardingTab === 'create' ? (
              <form
                className="form-grid-2"
                onSubmit={(e) => void handleCreateRemoteTeam(e)}
                noValidate
              >
                <TextField
                  id="create-remote-team-name"
                  label="Nombre del equipo"
                  required
                  type="text"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="Ej. Alabanza Domingo"
                />
                <div className="form-actions mmw-field-align-end">
                  <Button type="submit" variant="primary" disabled={busy || !isOnline}>
                    Crear equipo
                  </Button>
                </div>
              </form>
            ) : (
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleJoinWithToken(inviteInput);
                }}
                noValidate
              >
                <TextField
                  id="accept-invitation-token"
                  label="Pega el enlace o código de invitación"
                  type="text"
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="https://.../?invite=... o código recibido"
                  hint="Acepta tanto el enlace completo que te compartieron por WhatsApp como el código suelto."
                />
                <div className="form-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={busy || !isOnline || !inviteInput.trim()}
                  >
                    Verificar y enviar solicitud
                  </Button>
                </div>

                <details>
                  <summary className="mmw-field-hint" style={{ cursor: 'pointer' }}>
                    ¿No tienes enlace? Solicitar acceso con ID del equipo
                  </summary>
                  <div className="form-stack" style={{ marginTop: 'var(--space-2)' }}>
                    <TextField
                      id="direct-join-team-id"
                      label="ID del equipo"
                      type="text"
                      value={joinTeamIdInput}
                      onChange={(e) => setJoinTeamIdInput(e.target.value)}
                      placeholder="Identificador compartido por el administrador"
                    />
                    <TextField
                      id="direct-join-msg"
                      label="Mensaje opcional"
                      type="text"
                      value={joinMessageInput}
                      onChange={(e) => setJoinMessageInput(e.target.value)}
                      placeholder="Ej. Toco guitarra los domingos"
                    />
                    <div className="form-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy || !isOnline || !joinTeamIdInput.trim()}
                        onClick={(e) => void handleSubmitDirectJoinRequest(e)}
                      >
                        Enviar solicitud directa
                      </Button>
                    </div>
                  </div>
                </details>
              </form>
            )}
          </div>

          {activeRemoteMembership?.estado === 'activa' && (
            <div className="form-actions">
              <Button variant="ghost" size="sm" disabled={busy || !isOnline} onClick={() => void handleWithdrawSelf()}>
                Salir de este equipo
              </Button>
            </div>
          )}
        </Surface>
      )}

      {/* 4. Sincronización simple para el usuario + resolución de conflictos si existen */}
      <Surface variant="subtle" className="form-stack">
        <SectionHeader
          title="Sincronización"
          subtitle={
            syncStatusCaption ??
            'La aplicación guarda automáticamente tus cambios aunque trabajes sin conexión.'
          }
          action={
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || !isOnline || !gateway || !session || !activeTeamId}
              onClick={() => void handleSyncNow()}
            >
              <AppIcon name="sync" size={16} />
              <span>Sincronizar ahora</span>
            </Button>
          }
        />

        {lastSyncError && (
          <InlineNotice tone="warning" role="alert">
            {lastSyncError}
          </InlineNotice>
        )}

        <dl className="status-grid">
          <div className="status-metric">
            <dt>Estado actual</dt>
            <dd>{syncStatusLabel ?? 'Al día'}</dd>
          </div>
          <div className="status-metric">
            <dt>Cambios pendientes</dt>
            <dd className="num">
              {pendingOpsCount === 0
                ? 'Ninguno'
                : pendingOpsCount === 1
                  ? '1 cambio por enviar'
                  : `${pendingOpsCount} cambios por enviar`}
            </dd>
          </div>
          <div className="status-metric">
            <dt>Última actualización</dt>
            <dd>
              {lastSyncedAt
                ? new Date(lastSyncedAt).toLocaleTimeString('es-ES', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Automática al conectar'}
            </dd>
          </div>
        </dl>

        {syncReport && (
          <InlineNotice tone="info" role="status">
            Sincronización completada: {syncReport.pushedApplied} enviados y{' '}
            {syncReport.pulledApplied} actualizados desde el equipo.
          </InlineNotice>
        )}

        {openConflicts.length > 0 && (
          <div className="form-stack" style={{ marginTop: 'var(--space-2)' }}>
            <h3>Cambios que necesitan tu decisión ({openConflicts.length})</h3>
            <p className="field-help">
              Dos dispositivos modificaron el mismo elemento mientras estaban sin conexión. Elige qué
              versión conservar.
            </p>
            <ul className="mmw-list" aria-label="Conflictos pendientes">
              {openConflicts.map((c) => {
                const diffs = computeSyncConflictFieldDiffs(c);
                const conflictFieldsLabel =
                  diffs.map((d) => d.field).join(', ') || 'cambios múltiples';
                const isSelected = selectedConflictId === c.id;
                return (
                  <ListRow
                    key={c.id}
                    title={`${c.entidad_tipo} (${conflictFieldsLabel})`}
                    subtitle={`Versión del dispositivo vs. equipo`}
                    meta={
                      isSelected ? (
                        <div className="form-stack sub-form" style={{ marginTop: 'var(--space-2)' }}>
                          {diffs.map((d) => (
                            <div key={d.field} className="arrangement-notes">
                              <strong>{d.field}:</strong> En este dispositivo{' '}
                              <code>{JSON.stringify(d.localValue)}</code> · En el equipo{' '}
                              <code>{JSON.stringify(d.remoteValue)}</code>
                            </div>
                          ))}
                          <TextAreaField
                            id={`conflict-merge-${c.id}`}
                            label="Edición combinada (JSON opcional)"
                            value={mergedJson}
                            onChange={(e) => setMergedJson(e.target.value)}
                            rows={4}
                          />
                          <div className="form-actions">
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busy || !isOnline}
                              onClick={() => void handleResolveConflict(c, 'resuelto_local')}
                            >
                              Conservar mis cambios
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy || !isOnline}
                              onClick={() => void handleResolveConflict(c, 'resuelto_remoto')}
                            >
                              Usar versión del equipo
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy || !isOnline || !mergedJson.trim()}
                              onClick={() => void handleResolveConflict(c, 'resuelto_fusionado')}
                            >
                              Guardar mezcla
                            </Button>
                          </div>
                        </div>
                      ) : undefined
                    }
                    trailing={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelectedConflictId(isSelected ? null : c.id);
                          setMergedJson(JSON.stringify(c.datos_locales, null, 2));
                        }}
                      >
                        {isSelected ? 'Cerrar' : 'Revisar'}
                      </Button>
                    }
                  />
                );
              })}
            </ul>
          </div>
        )}

        <details>
          <summary className="mmw-field-hint" style={{ cursor: 'pointer' }}>
            Opciones avanzadas y copia desde este dispositivo
          </summary>
          <div className="form-stack" style={{ marginTop: 'var(--space-3)' }}>
            {operations.length === 0 ? (
              <EmptyState
                title="Todo al día"
                description="No hay cambios esperando para sincronizarse."
              />
            ) : (
              <ul className="mmw-list" aria-label="Cola de cambios">
                {operations.map((op) => (
                  <ListRow
                    key={op.id}
                    title={`${op.entidad_tipo} (${op.operacion})`}
                    subtitle={
                      op.ultimo_error
                        ? `${OP_STATE_LABELS[op.estado]} · ${op.ultimo_error}`
                        : OP_STATE_LABELS[op.estado]
                    }
                    trailing={
                      op.estado !== 'sincronizada' && activeTeamId ? (
                        confirmingDiscardOpId === op.id ? (
                          <div className="inline-actions">
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={async () => {
                                await syncService.discardPendingOperation(op.id, activeTeamId);
                                setConfirmingDiscardOpId(null);
                                await loadSyncState();
                                await onPendingChange?.();
                              }}
                            >
                              Confirmar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmingDiscardOpId(null)}
                            >
                              Cancelar
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-actions">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                await syncService.retryRecoverableOperation(op.id, activeTeamId);
                                if (isOnline && onRunManualSync) {
                                  await onRunManualSync();
                                }
                                await loadSyncState();
                                await onPendingChange?.();
                              }}
                            >
                              Reintentar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmingDiscardOpId(op.id)}
                            >
                              Descartar
                            </Button>
                          </div>
                        )
                      ) : undefined
                    }
                  />
                ))}
              </ul>
            )}

            {localTeams.length > 0 && activeRemoteMembership && (
              <div className="form-stack sub-form">
                <h3>Subir biblioteca creada sin cuenta a este equipo</h3>
                <p className="field-help">
                  Útil si creaste canciones o setlists en este navegador antes de iniciar sesión. Los
                  datos locales anteriores se conservan intactos.
                </p>
                <div className="form-grid-2">
                  <SelectField
                    id="migration-source-team"
                    label="Espacio guardado en este dispositivo"
                    value={sourceMigrationTeamId}
                    onChange={(e) => {
                      setSourceMigrationTeamId(e.target.value);
                      setMigrationPreview(null);
                    }}
                  >
                    {localTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre}
                      </option>
                    ))}
                  </SelectField>
                  <div className="form-actions mmw-field-align-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handlePreviewMigration()}
                    >
                      Ver qué se copiará
                    </Button>
                  </div>
                </div>
                {migrationPreview && (
                  <div className="form-stack">
                    <p className="field-help">
                      Canciones: {migrationPreview.summary.songsCount} · Setlists:{' '}
                      {migrationPreview.summary.setlistsCount} · Servicios:{' '}
                      {migrationPreview.summary.servicesCount}
                    </p>
                    <label style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={migrationBackupChecked}
                        onChange={(e) => setMigrationBackupChecked(e.target.checked)}
                      />
                      <span>Confirmo copiar estos datos al equipo activo</span>
                    </label>
                    <div className="form-actions">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!migrationBackupChecked || busy || !isOnline}
                        onClick={() => void handleExecuteMigration()}
                      >
                        Copiar al equipo
                      </Button>
                    </div>
                  </div>
                )}
                {migrationResult && (
                  <InlineNotice tone="success" role="status">
                    {migrationResult}
                  </InlineNotice>
                )}
              </div>
            )}

            <p className="mmw-field-hint">
              Referencia de sincronización: {cursorSeq}
            </p>
          </div>
        </details>
      </Surface>

      <OverlayDialog
        open={recoverySheetOpen}
        title="Recuperar acceso"
        variant="sheet"
        onClose={() => setRecoverySheetOpen(false)}
      >
        <p className="field-help" style={{ marginBottom: 'var(--space-3)' }}>
          Te enviaremos un enlace a tu correo para elegir una contraseña nueva.
        </p>
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setAuthError(null);
            setAuthMessage(null);
            setBusy(true);
            try {
              await authService.requestPasswordReset(gateway, isOnline, email);
              setRecoverySheetOpen(false);
              setAuthMessage(
                'Si ese correo tiene una cuenta, recibirás instrucciones para cambiar tu contraseña.',
              );
            } catch (err) {
              setAuthError(
                err instanceof Error ? err.message : 'No se pudo enviar la solicitud de acceso.',
              );
            } finally {
              setBusy(false);
            }
          }}
          noValidate
        >
          <TextField
            id="recovery-email-input"
            label="Correo de tu cuenta"
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nombre@iglesia.org"
          />
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={() => setRecoverySheetOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !gateway || !isOnline}>
              Enviar instrucciones
            </Button>
          </div>
        </form>
      </OverlayDialog>
    </div>
  );
}
