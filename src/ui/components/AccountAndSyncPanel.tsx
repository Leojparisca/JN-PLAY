import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import {
  SyncCycleReport,
  createSyncEngineService,
} from '../../application/syncEngineService';
import { DomainValidationError } from '../../application/workspaceService';
import {
  Invitation,
  JoinRequest,
  Membership,
  PendingSyncOperation,
  SyncConflict,
  TEAM_ROLES,
  Team,
  TeamRole,
} from '../../domain/models';
import { canRemoveOrDemoteAdmin } from '../../domain/permissions';
import { computeSyncConflictFieldDiffs } from '../../domain/syncAndConflict';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import {
  LocalWorkspaceMigrationPayload,
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
} from '../../infrastructure/remote/backendGateway';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  FormField,
  FormSection,
  InlineNotice,
  ListRow,
  OverlayDialog,
  PageHeader,
  SectionHeader,
  SelectField,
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
  authService: ReturnType<typeof createAuthAndGovernanceService>;
  syncService: ReturnType<typeof createSyncEngineService>;
  syncRepo?: ReturnType<typeof createSyncAndResourceRepositories>;
  onSelectTeam?: (teamId: string) => Promise<void>;
  onSessionChanged: () => Promise<void>;
  onDataSynced: () => Promise<void>;
  onBackHome: () => void;
}

const OP_STATE_LABELS: Record<PendingSyncOperation['estado'], string> = {
  pendiente: 'Pendiente',
  sincronizando: 'Sincronizando',
  enviando: 'Enviando',
  sincronizada: 'Sincronizada',
  conflicto: 'En conflicto',
  error_recuperable: 'Error recuperable',
  rechazada_autorizacion: 'Rechazada por autorización',
  no_soportada: 'No soportada en lote',
  rechazada: 'Rechazada',
};

export function AccountAndSyncPanel({
  gateway,
  configurationError,
  isOnline,
  activeTeamId,
  localTeams = [],
  session,
  activeRemoteMembership,
  remoteTeams,
  authService,
  syncService,
  syncRepo,
  onSelectTeam,
  onSessionChanged,
  onDataSynced,
  onBackHome,
}: AccountAndSyncPanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [recoverySheetOpen, setRecoverySheetOpen] = useState(false);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newTeamName, setNewTeamName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('integrante');
  const [generatedRawToken, setGeneratedRawToken] = useState<string | null>(null);
  const [acceptToken, setAcceptToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('invite') ?? '';
  });
  const [joinTeamIdInput, setJoinTeamIdInput] = useState('');
  const [joinMessageInput, setJoinMessageInput] = useState('');
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [reviewRoleByReq, setReviewRoleByReq] = useState<Record<string, TeamRole>>({});

  const [operations, setOperations] = useState<PendingSyncOperation[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [cursorSeq, setCursorSeq] = useState(0);
  const [syncReport, setSyncReport] = useState<SyncCycleReport | null>(null);
  const [selectedConflictId, setSelectedConflictId] = useState<string | null>(null);
  const [mergedJson, setMergedJson] = useState('');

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
      setInvitations([]);
      setJoinRequests([]);
      return;
    }
    const [ops, confs, cursor, invs, reqs] = await Promise.all([
      syncService.listOperations(activeTeamId),
      syncService.listConflicts(activeTeamId),
      syncService.getCursorInfo(activeTeamId),
      syncRepo ? syncRepo.listInvitations(activeTeamId) : Promise.resolve([]),
      syncRepo ? syncRepo.listJoinRequests(activeTeamId) : Promise.resolve([]),
    ]);
    setOperations(ops);
    setConflicts(confs);
    setCursorSeq(cursor?.last_cursor_seq ?? 0);
    setInvitations(invs);
    setJoinRequests(reqs);
  }, [activeTeamId, syncRepo, syncService]);

  useEffect(() => {
    if (!sourceMigrationTeamId && activeTeamId) {
      setSourceMigrationTeamId(activeTeamId);
    }
  }, [activeTeamId, sourceMigrationTeamId]);

  useEffect(() => {
    void loadSyncState();
  }, [loadSyncState]);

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
      } else if (authMode === 'signup') {
        const res = await authService.signUp(gateway, isOnline, {
          nombre,
          email,
          password,
        });
        setPassword('');
        await onSessionChanged();
        setAuthMessage(
          res.requiresEmailVerification
            ? 'Cuenta registrada. Verifica tu correo electrónico antes de iniciar sesión.'
            : 'Cuenta creada y sesión iniciada.',
        );
      } else {
        await authService.requestPasswordReset(gateway, isOnline, email);
        setAuthMessage(
          'Si el correo existe en la plataforma, recibirás instrucciones para restablecer tu contraseña.',
        );
      }
    } catch (err) {
      if (err instanceof DomainValidationError) {
        setAuthError(err.errors.join(' '));
      } else {
        setAuthError(err instanceof Error ? err.message : 'Error de autenticación.');
      }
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
        'Sesión cerrada. Las operaciones locales pendientes no se eliminaron para evitar pérdida de trabajo.',
      );
      await onSessionChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo cerrar la sesión.');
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
      setAuthMessage(
        `Equipo remoto "${created.team.nombre}" creado con tu membresía de Administrador activa.`,
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo crear el equipo remoto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvitation(e: FormEvent) {
    e.preventDefault();
    if (!activeTeamId || !activeRemoteMembership) return;
    setAuthError(null);
    setAuthMessage(null);
    setGeneratedRawToken(null);
    setBusy(true);
    try {
      const res = await authService.createInvitationWithOneTimeToken(gateway, isOnline, {
        teamId: activeTeamId,
        rolSugerido: inviteRole,
        expiresInHours: 72,
        emailDestino: inviteEmail || undefined,
        actorMembership: activeRemoteMembership,
      });
      setGeneratedRawToken(res.rawToken);
      setInviteEmail('');
      setAuthMessage(
        'Invitación creada. El servidor almacenó únicamente su hash; comparte este código de un solo uso ahora.',
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo crear la invitación.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptInvitation(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await authService.acceptInvitationByToken(gateway, isOnline, acceptToken);
      setAcceptToken('');
      setAuthMessage(
        'Invitación aceptada. Se creó una solicitud pendiente de aprobación administrativa.',
      );
      await onSessionChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo aceptar la invitación.');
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
      const report = await syncService.synchronizeTeam(gateway, activeTeamId, { isOnline });
      setSyncReport(report);
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      await loadSyncState();
      setAuthError(err instanceof Error ? err.message : 'Error durante la sincronización.');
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
      setAuthMessage(`Conflicto resuelto (${decision}) y auditado.`);
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo resolver el conflicto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitJoinRequest(e: FormEvent) {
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
      setAuthMessage('Solicitud enviada al Administrador del equipo.');
      await onSessionChanged();
      await loadSyncState();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewJoinRequest(req: JoinRequest, approve: boolean) {
    if (!activeRemoteMembership) return;
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await authService.reviewJoinRequest(gateway, isOnline, {
        request: req,
        approve,
        rolAsignado: reviewRoleByReq[req.id] ?? 'integrante',
        actorMembership: activeRemoteMembership,
      });
      setAuthMessage(approve ? 'Solicitud aprobada y membresía activada.' : 'Solicitud rechazada.');
      if (activeTeamId) {
        await syncService.synchronizeTeam(gateway, activeTeamId, { isOnline });
      }
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo revisar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvitation(inv: Invitation) {
    if (!activeRemoteMembership) return;
    setAuthError(null);
    setBusy(true);
    try {
      await authService.revokeInvitation(gateway, isOnline, inv, activeRemoteMembership);
      setAuthMessage('Invitación revocada.');
      await loadSyncState();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo revocar la invitación.');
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
      setAuthMessage('Te has retirado voluntariamente del equipo.');
      await onSessionChanged();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo procesar la retirada.');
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
          ? `Lote ${res.batch_id} ya había sido importado (idempotente). Los datos locales se conservan intactos.`
          : `Importación registrada (lote ${res.batch_id}: ${res.summary.songsCount} canciones, ${res.summary.setlistsCount} setlists, ${res.summary.localMembersCount} perfiles locales sin cuentas falsas). Tus datos locales permanecen conservados.`,
      );
      await loadSyncState();
      await onDataSynced();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo completar la importación.');
    } finally {
      setBusy(false);
    }
  }

  const pendingConflicts = conflicts.filter((c) => c.estado === 'pendiente');
  const resolvedConflicts = conflicts.filter((c) => c.estado !== 'pendiente');
  const activeConflict = pendingConflicts.find((c) => c.id === selectedConflictId) ?? null;

  return (
    <div className="page-stack">
      <PageHeader
        title="Cuenta y sincronización entre dispositivos"
        subtitle="IndexedDB sigue siendo la base de lectura y trabajo offline; el servidor verifica sesión, membresía, roles, revisiones y conflictos."
        action={
          <Button variant="secondary" size="sm" onClick={onBackHome}>
            Volver a Inicio
          </Button>
        }
      />

      {configurationError && (
        <InlineNotice tone="danger" role="alert">
          {configurationError}
        </InlineNotice>
      )}
      {!gateway && !configurationError && (
        <InlineNotice tone="warning" title="Backend remoto no configurado en este entorno:" role="status">
          Copia <code>.env.example</code> a <code>.env.local</code> con{' '}
          <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> después de
          crear tu proyecto en Supabase y aplicar las migraciones de{' '}
          <code>supabase/migrations/</code>. Mientras tanto, la aplicación continúa operando
          únicamente en IndexedDB local.
        </InlineNotice>
      )}
      {authError && (
        <InlineNotice tone="danger" role="alert">
          {authError}
        </InlineNotice>
      )}
      {authMessage && (
        <InlineNotice tone="info" role="status">
          {authMessage}
        </InlineNotice>
      )}

      {/* 1. AUTENTICACIÓN Y SESIÓN (Stitch Screen 1: Acceso y bienvenida) */}
      {!session ? (
        <Surface variant="elevated" className="st-auth-shell" >
          <div className="st-auth-topbar">
            <div className="brand-wordmark">
              <span className="brand-badge-jn" aria-hidden="true">
                JN
              </span>
              <span className="brand-mark">JN PLAY</span>
            </div>
            <button
              type="button"
              className="st-link-action"
              onClick={() => setInviteSheetOpen(true)}
            >
              Tengo una invitación
            </button>
          </div>

          <div className="mmw-page-header-copy">
            <h2>Tu música lista, con o sin señal</h2>
            <p className="page-subtitle">
              Accede a las canciones, setlists y servicios de tu equipo de alabanza desde cualquier lugar.
            </p>
          </div>

          <div className="st-tabs" role="group" aria-label="Opciones de cuenta">
            <button
              type="button"
              className={`st-tab ${authMode === 'login' ? 'st-tab--active' : ''}`}
              aria-pressed={authMode === 'login'}
              onClick={() => setAuthMode('login')}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              className={`st-tab ${authMode === 'signup' ? 'st-tab--active' : ''}`}
              aria-pressed={authMode === 'signup'}
              onClick={() => setAuthMode('signup')}
            >
              Crear cuenta
            </button>
          </div>

          <form className="form-stack" onSubmit={handleAuthSubmit} noValidate>
            {authMode === 'signup' && (
              <TextField
                id="auth-nombre"
                label="Nombre completo"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Tu nombre"
              />
            )}
            <TextField
              id="auth-email"
              label="Correo electrónico"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.org"
            />
            {authMode !== 'reset' && (
              <FormField id="auth-password" label="Contraseña" required>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="auth-password"
                    className="mmw-input"
                    required
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    style={{ paddingRight: '46px' }}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    style={{
                      position: 'absolute',
                      right: '4px',
                      width: '38px',
                      height: '38px',
                      border: 0,
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <AppIcon name={showPassword ? 'visibility_off' : 'visibility'} size={18} />
                  </button>
                </div>
              </FormField>
            )}
            {authMode === 'login' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-4px' }}>
                <button
                  type="button"
                  className="st-link-action"
                  onClick={() => {
                    setAuthMode('reset');
                    setRecoverySheetOpen(true);
                  }}
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
            )}
            <div className="form-actions">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={busy || !gateway || !isOnline}
              >
                {authMode === 'login'
                  ? 'Iniciar sesión'
                  : authMode === 'signup'
                    ? 'Crear cuenta'
                    : 'Enviar recuperación'}
              </Button>
            </div>
          </form>

          {localTeams.length > 0 && onSelectTeam && (
            <div
              style={{
                paddingTop: 'var(--space-4)',
                borderTop: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
              }}
            >
              <span className="mmw-field-hint">Equipos disponibles localmente en este dispositivo</span>
              <ul className="mmw-list">
                {localTeams.map((team) => (
                  <li key={team.id} className="mmw-list-row">
                    <button
                      type="button"
                      className="mmw-list-row-trigger"
                      onClick={async () => {
                        await onSelectTeam(team.id);
                        onBackHome();
                      }}
                    >
                      <div className="mmw-list-row-main">
                        <span className="mmw-list-row-title">{team.nombre}</span>
                        <span className="mmw-list-row-sub">
                          {team.id === activeTeamId ? 'Equipo activo actual' : 'Seleccionar equipo'}
                        </span>
                      </div>
                      <AppIcon name="chevron_right" size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <OverlayDialog
            open={inviteSheetOpen}
            title="Ingresar con invitación"
            variant="sheet"
            onClose={() => setInviteSheetOpen(false)}
          >
            <form
              className="form-stack"
              onSubmit={async (e) => {
                await handleAcceptInvitation(e);
                setInviteSheetOpen(false);
              }}
            >
              <p className="field-help">
                Pega el código o enlace de invitación enviado por el Administrador de tu equipo. Necesitas iniciar sesión antes de aceptarlo.
              </p>
              <TextField
                id="sheet-accept-inv-token"
                label="Código o token de invitación"
                required
                value={acceptToken}
                onChange={(e) => setAcceptToken(e.target.value)}
                placeholder="Pega el código de invitación"
              />
              <Button type="submit" variant="primary" fullWidth disabled={busy || !gateway || !isOnline}>
                Aceptar invitación
              </Button>
            </form>
          </OverlayDialog>

          <OverlayDialog
            open={recoverySheetOpen}
            title="Recuperar acceso"
            variant="sheet"
            onClose={() => {
              setRecoverySheetOpen(false);
              setAuthMode('login');
            }}
          >
            <form
              className="form-stack"
              onSubmit={async (e) => {
                setAuthMode('reset');
                await handleAuthSubmit(e);
              }}
            >
              <p className="field-help">
                Te enviaremos un enlace seguro a tu correo si está registrado en la plataforma.
              </p>
              <TextField
                id="sheet-recovery-email"
                label="Correo electrónico"
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.org"
              />
              <Button type="submit" variant="primary" fullWidth disabled={busy || !gateway || !isOnline}>
                Enviar recuperación
              </Button>
            </form>
          </OverlayDialog>
        </Surface>
      ) : (
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title="Estado de cuenta y sesión"
            action={
              <Chip tone="success">
                {`Conectado: ${session.email}`}
              </Chip>
            }
          />
          <div className="form-stack">
            <dl className="status-grid">
              <div className="status-metric">
                <dt>Correo</dt>
                <dd>{session.email}</dd>
              </div>
              <div className="status-metric">
                <dt>Verificación de correo</dt>
                <dd>{session.emailVerified ? 'Verificado' : 'Pendiente'}</dd>
              </div>
              <div className="status-metric">
                <dt>Rol en equipo activo</dt>
                <dd>
                  {activeRemoteMembership
                    ? `${activeRemoteMembership.rol ?? 'sin rol'} (${activeRemoteMembership.estado})`
                    : 'Sin membresía remota vinculada al equipo local actual'}
                </dd>
              </div>
            </dl>

            <form className="form-grid-2" onSubmit={handleChangePassword}>
              <TextField
                id="auth-new-pass"
                label="Cambiar contraseña (mín. 8 caracteres)"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <div className="form-actions mmw-field-align-end">
                <Button type="submit" variant="secondary" disabled={busy || !isOnline}>
                  Actualizar contraseña
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => void handleSignOut()}>
                  Cerrar sesión
                </Button>
              </div>
            </form>
          </div>
        </Surface>
      )}

      {/* 2. EQUIPOS REMOTOS E INVITACIONES */}
      {session && (
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title="Equipos remotos e incorporación"
            subtitle={`Equipos remotos donde tienes membresía: ${remoteTeams.length}.`}
          />

          {remoteTeams.length > 0 && (
            <ul className="mmw-list" aria-label="Tus equipos remotos">
              {remoteTeams.map((entry) => (
                <ListRow
                  key={entry.team.id}
                  title={entry.team.nombre}
                  subtitle={
                    <span>
                      ID para solicitud directa: <code>{entry.team.id}</code>
                    </span>
                  }
                  trailing={
                    <div className="detail-actions">
                      <Chip tone="accent">
                        {entry.membership.rol ?? 'sin rol'} · {entry.membership.estado}
                      </Chip>
                      {onSelectTeam && entry.team.id !== activeTeamId && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void onSelectTeam(entry.team.id)}
                        >
                          Usar este equipo
                        </Button>
                      )}
                      {entry.team.id === activeTeamId && <Chip tone="success">Activo</Chip>}
                    </div>
                  }
                />
              ))}
            </ul>
          )}

          <FormSection title="Crear o unirse a un equipo">
            <form className="form-grid-2" onSubmit={handleCreateRemoteTeam}>
              <TextField
                id="remote-team-name"
                label="Crear nuevo equipo remoto (serás Administrador)"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder="Ej. Alabanza Central"
              />
              <div className="form-actions mmw-field-align-end">
                <Button type="submit" variant="primary" disabled={busy || !isOnline}>
                  Crear equipo remoto
                </Button>
              </div>
            </form>

            <form className="form-grid-2" onSubmit={handleAcceptInvitation}>
              <TextField
                id="accept-inv-token"
                label="Tengo un código o token de invitación"
                value={acceptToken}
                onChange={(e) => setAcceptToken(e.target.value)}
                placeholder="Pega el código de invitación"
              />
              <div className="form-actions mmw-field-align-end">
                <Button type="submit" variant="secondary" disabled={busy || !isOnline}>
                  Aceptar invitación
                </Button>
              </div>
            </form>
          </FormSection>

          <FormSection title="Solicitar unirme sin invitación (por ID de equipo)">
            <form className="form-stack" onSubmit={handleSubmitJoinRequest}>
              <div className="form-grid-2">
                <TextField
                  id="join-team-id"
                  label="ID del equipo"
                  value={joinTeamIdInput}
                  onChange={(e) => setJoinTeamIdInput(e.target.value)}
                  placeholder="UUID del equipo"
                />
                <TextField
                  id="join-msg"
                  label="Mensaje para el Administrador (opcional)"
                  value={joinMessageInput}
                  onChange={(e) => setJoinMessageInput(e.target.value)}
                  placeholder="Ej. Soy guitarrista del turno AM"
                />
              </div>
              <div className="form-actions">
                <Button type="submit" variant="secondary" disabled={busy || !isOnline}>
                  Enviar solicitud de ingreso
                </Button>
              </div>
            </form>
          </FormSection>

          {activeRemoteMembership?.rol === 'administrador' &&
            activeRemoteMembership.estado === 'activa' && (
              <>
                <FormSection title="Emitir invitación (token de un solo uso con hash en servidor)">
                  <form className="form-stack" onSubmit={handleCreateInvitation}>
                    <div className="form-grid-2">
                      <TextField
                        id="inv-email"
                        label="Correo destinatario (opcional)"
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                      <SelectField
                        id="inv-role"
                        label="Rol sugerido"
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as TeamRole)}
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                    <div className="form-actions">
                      <Button type="submit" variant="primary" disabled={busy || !isOnline}>
                        Generar invitación segura
                      </Button>
                    </div>
                    {generatedRawToken && (
                      <InlineNotice tone="info" role="status">
                        Código de invitación (se muestra una sola vez):{' '}
                        <code>{generatedRawToken}</code>
                      </InlineNotice>
                    )}
                  </form>
                </FormSection>

                {invitations.filter((i) => i.estado === 'pendiente').length > 0 && (
                  <FormSection
                    title={`Invitaciones pendientes (${invitations.filter((i) => i.estado === 'pendiente').length})`}
                  >
                    <ul className="mmw-list">
                      {invitations
                        .filter((i) => i.estado === 'pendiente')
                        .map((inv) => (
                          <ListRow
                            key={inv.id}
                            title={inv.email_destino ?? 'Invitación abierta'}
                            subtitle={`Rol: ${inv.rol_sugerido}`}
                            trailing={
                              <Button
                                variant="danger"
                                size="sm"
                                disabled={busy || !isOnline}
                                onClick={() => void handleRevokeInvitation(inv)}
                              >
                                Revocar
                              </Button>
                            }
                          />
                        ))}
                    </ul>
                  </FormSection>
                )}

                <FormSection
                  title={`Solicitudes de ingreso pendientes (${
                    joinRequests.filter((r) => r.estado === 'pendiente').length
                  })`}
                >
                  {joinRequests.filter((r) => r.estado === 'pendiente').length === 0 ? (
                    <EmptyState
                      title="Sin solicitudes pendientes"
                      description="Pulsa «Sincronizar ahora» para buscar nuevas solicitudes."
                    />
                  ) : (
                    <ul className="mmw-list">
                      {joinRequests
                        .filter((r) => r.estado === 'pendiente')
                        .map((req) => (
                          <ListRow
                            key={req.id}
                            title={`Usuario ${req.solicitante_user_id}`}
                            subtitle={req.mensaje || undefined}
                            trailing={
                              <div className="detail-actions">
                                <select
                                  aria-label={`Rol para solicitud ${req.id}`}
                                  className="mmw-input mmw-select input-compact"
                                  value={reviewRoleByReq[req.id] ?? 'integrante'}
                                  onChange={(e) =>
                                    setReviewRoleByReq((prev) => ({
                                      ...prev,
                                      [req.id]: e.target.value as TeamRole,
                                    }))
                                  }
                                >
                                  {TEAM_ROLES.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={busy || !isOnline}
                                  onClick={() => void handleReviewJoinRequest(req, true)}
                                >
                                  Aprobar
                                </Button>
                                <Button
                                  variant="danger"
                                  size="sm"
                                  disabled={busy || !isOnline}
                                  onClick={() => void handleReviewJoinRequest(req, false)}
                                >
                                  Rechazar
                                </Button>
                              </div>
                            }
                          />
                        ))}
                    </ul>
                  )}
                </FormSection>
              </>
            )}

          {activeRemoteMembership?.estado === 'activa' && (
            <div className="sub-form form-actions">
              <Button
                variant="danger"
                size="sm"
                disabled={busy || !isOnline}
                onClick={() => void handleWithdrawSelf()}
              >
                Retirarme voluntariamente de este equipo
              </Button>
            </div>
          )}
        </Surface>
      )}

      {/* 3. SINCRONIZACIÓN BIDIRECCIONAL Y CONFLICTOS */}
      <Surface variant="elevated" className="form-stack">
        <SectionHeader
          title="Sincronización bidireccional y cola local"
          subtitle={`Cursor incremental del equipo: #${cursorSeq} · Operaciones en cola: ${
            operations.filter((o) => o.estado !== 'sincronizada').length
          }`}
          action={
            <Button
              variant="primary"
              disabled={busy || !gateway || !session || !activeTeamId || !isOnline}
              onClick={() => void handleSyncNow()}
            >
              Sincronizar ahora
            </Button>
          }
        />

        {syncReport && (
          <InlineNotice tone="info" role="status">
            Sincronización completada: {syncReport.pushedApplied} subidas aplicadas,{' '}
            {syncReport.pushedConflicts} conflictos detectados, {syncReport.pulledApplied} cambios
            remotos descargados (cursor #{syncReport.nextCursor}).
          </InlineNotice>
        )}

        {operations.length === 0 ? (
          <p className="empty-hint">No hay operaciones registradas para este equipo.</p>
        ) : (
          <ul className="mmw-list">
            {operations.slice(0, 15).map((op) => (
              <ListRow
                key={op.id}
                title={
                  <span className="num">
                    {op.entidad_tipo} · {op.operacion} (rev base {op.revision_base})
                  </span>
                }
                subtitle={op.ultimo_error || undefined}
                trailing={
                  <div className="detail-actions">
                    <Chip tone={op.estado === 'conflicto' ? 'danger' : 'neutral'}>
                      {OP_STATE_LABELS[op.estado]}
                    </Chip>
                    {op.estado === 'error_recuperable' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          activeTeamId &&
                          void syncService
                            .retryRecoverableOperation(op.id, activeTeamId)
                            .then(loadSyncState)
                        }
                      >
                        Reintentar operación
                      </Button>
                    )}
                  </div>
                }
              />
            ))}
          </ul>
        )}

        <FormSection title={`Conflictos de sincronización pendientes (${pendingConflicts.length})`}>
          {pendingConflicts.length === 0 ? (
            <p className="empty-hint">No hay conflictos concurrentes pendientes.</p>
          ) : (
            <ul className="mmw-list">
              {pendingConflicts.map((conf) => (
                <ListRow
                  key={conf.id}
                  title={`${conf.entidad_tipo} (${conf.entidad_id})`}
                  trailing={
                    <div className="detail-actions">
                      <Chip tone="danger" className="num">
                        Rev. base {conf.revision_base} vs remota {conf.revision_remota}
                      </Chip>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelectedConflictId(conf.id);
                          setMergedJson(JSON.stringify(conf.datos_remotos, null, 2));
                        }}
                      >
                        Comparar y resolver conflicto
                      </Button>
                    </div>
                  }
                />
              ))}
            </ul>
          )}

          {activeConflict && (
            <Surface variant="subtle" className="form-stack">
              <h4>Comparación explícita (sin último cambio ganador)</h4>
              <ul className="mmw-list">
                {computeSyncConflictFieldDiffs(activeConflict).map((diff) => (
                  <li key={diff.field} className="mmw-list-row">
                    <div className="mmw-list-row-static">
                      <span className="label-muted">
                        <strong>{diff.field}:</strong> local=<code>{JSON.stringify(diff.localValue)}</code>{' '}
                        vs remoto=<code>{JSON.stringify(diff.remoteValue)}</code>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <TextAreaField
                id="conflict-merge-json"
                label="Fusión manual (JSON)"
                rows={5}
                value={mergedJson}
                onChange={(e) => setMergedJson(e.target.value)}
              />
              <div className="form-actions">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_local')}
                >
                  Conservar versión local
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_remoto')}
                >
                  Conservar versión remota
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_fusionado')}
                >
                  Guardar fusión manual
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setSelectedConflictId(null)}
                >
                  Cancelar
                </Button>
              </div>
            </Surface>
          )}

          {resolvedConflicts.length > 0 && (
            <p className="label-muted num">
              Historial de conflictos resueltos conservados: {resolvedConflicts.length}.
            </p>
          )}
        </FormSection>
      </Surface>

      {/* 4. MIGRACIÓN CONTROLADA DE DATOS LOCALES */}
      {session && activeTeamId && (
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title="Migración de datos locales al entorno remoto"
            subtitle="Importación idempotente preservando UUIDs. Los integrantes locales sin cuenta se mantienen como perfiles locales pendientes de vinculación por correo verificado; nunca se borran tus datos locales automáticamente."
          />

          {localTeams.length > 1 && (
            <SelectField
              id="mig-source-team"
              label="Equipo local de origen a importar"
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
          )}

          <div className="form-actions">
            <Button variant="secondary" onClick={() => void handlePreviewMigration()}>
              Analizar datos locales a migrar
            </Button>
          </div>

          {migrationPreview && (
            <div className="sub-form form-stack">
              <div className="badge-row num">
                <Chip>Canciones: {migrationPreview.summary.songsCount}</Chip>
                <Chip>Arreglos: {migrationPreview.summary.arrangementsCount}</Chip>
                <Chip>Setlists: {migrationPreview.summary.setlistsCount}</Chip>
                <Chip>Versiones: {migrationPreview.summary.setlistVersionsCount}</Chip>
                <Chip>
                  Integrantes locales sin cuenta: {migrationPreview.summary.localMembersCount}
                </Chip>
              </div>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={migrationBackupChecked}
                  onChange={(e) => setMigrationBackupChecked(e.target.checked)}
                />
                Confirmo que generé un respaldo JSON previo antes de importar.
              </label>
              <div className="form-actions">
                <Button
                  variant="primary"
                  disabled={
                    busy ||
                    !migrationBackupChecked ||
                    !isOnline ||
                    activeRemoteMembership?.rol !== 'administrador'
                  }
                  onClick={() => void handleExecuteMigration()}
                >
                  Importar lote al equipo remoto
                </Button>
              </div>
            </div>
          )}

          {migrationResult && (
            <InlineNotice tone="info" role="status">
              {migrationResult}
            </InlineNotice>
          )}
        </Surface>
      )}
    </div>
  );
}
