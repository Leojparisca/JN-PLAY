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
        setAuthMessage('Sesión iniciada correctamente.');
        setPassword('');
        await onSessionChanged();
      } else if (authMode === 'signup') {
        const res = await authService.signUp(gateway, isOnline, {
          nombre,
          email,
          password,
        });
        setAuthMessage(
          res.requiresEmailVerification
            ? 'Cuenta registrada. Verifica tu correo electrónico antes de iniciar sesión.'
            : 'Cuenta creada y sesión iniciada.',
        );
        setPassword('');
        await onSessionChanged();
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
      <div className="page-header">
        <div>
          <h1>Cuenta y sincronización entre dispositivos</h1>
          <p className="page-subtitle">
            IndexedDB sigue siendo la base de lectura y trabajo offline; el servidor verifica
            sesión, membresía, roles, revisiones y conflictos.
          </p>
        </div>
        <button type="button" className="btn-secundario" onClick={onBackHome}>
          Volver a Inicio
        </button>
      </div>

      {configurationError && (
        <div className="form-alert alert-error" role="alert">
          {configurationError}
        </div>
      )}
      {!gateway && !configurationError && (
        <div className="form-alert alert-warning" role="status">
          <strong>Backend remoto no configurado en este entorno:</strong> copia{' '}
          <code>.env.example</code> a <code>.env.local</code> con <code>VITE_SUPABASE_URL</code> y{' '}
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> después de crear tu proyecto en Supabase y
          aplicar las migraciones de <code>supabase/migrations/</code>. Mientras tanto, la
          aplicación continúa operando únicamente en IndexedDB local.
        </div>
      )}
      {authError && (
        <div className="form-alert alert-error" role="alert">
          {authError}
        </div>
      )}
      {authMessage && (
        <div className="form-alert alert-info" role="status">
          {authMessage}
        </div>
      )}

      {/* 1. AUTENTICACIÓN Y SESIÓN */}
      <section className="panel-card">
        <div className="panel-header">
          <h2>Estado de cuenta y sesión</h2>
          <span className={session ? 'badge-local' : 'meta-pill'}>
            {session ? `Conectado: ${session.email}` : 'Sin sesión autenticada'}
          </span>
        </div>

        {!session ? (
          <div className="form-stack">
            <div className="badge-row" role="tablist" aria-label="Opciones de cuenta">
              <button
                type="button"
                className={authMode === 'login' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
                onClick={() => setAuthMode('login')}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                className={authMode === 'signup' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
                onClick={() => setAuthMode('signup')}
              >
                Crear cuenta
              </button>
              <button
                type="button"
                className={authMode === 'reset' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
                onClick={() => setAuthMode('reset')}
              >
                Recuperar contraseña
              </button>
            </div>

            <form className="form-stack" onSubmit={handleAuthSubmit} noValidate>
              {authMode === 'signup' && (
                <div className="form-field">
                  <label htmlFor="auth-nombre">Nombre completo *</label>
                  <input
                    id="auth-nombre"
                    className="input-control"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    required
                  />
                </div>
              )}
              <div className="form-field">
                <label htmlFor="auth-email">Correo electrónico *</label>
                <input
                  id="auth-email"
                  type="email"
                  className="input-control"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              {authMode !== 'reset' && (
                <div className="form-field">
                  <label htmlFor="auth-password">Contraseña *</label>
                  <input
                    id="auth-password"
                    type="password"
                    className="input-control"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </div>
              )}
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-primario"
                  disabled={busy || !gateway || !isOnline}
                >
                  {authMode === 'login'
                    ? 'Iniciar sesión'
                    : authMode === 'signup'
                      ? 'Crear cuenta'
                      : 'Enviar recuperación'}
                </button>
              </div>
            </form>
          </div>
        ) : (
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
              <div className="form-field">
                <label htmlFor="auth-new-pass">Cambiar contraseña (mín. 8 caracteres)</label>
                <input
                  id="auth-new-pass"
                  type="password"
                  className="input-control"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-secundario" disabled={busy || !isOnline}>
                  Actualizar contraseña
                </button>
                <button
                  type="button"
                  className="btn-peligro"
                  disabled={busy}
                  onClick={() => void handleSignOut()}
                >
                  Cerrar sesión
                </button>
              </div>
            </form>
          </div>
        )}
      </section>

      {/* 2. EQUIPOS REMOTOS E INVITACIONES */}
      {session && (
        <section className="panel-card">
          <h2>Equipos remotos e incorporación</h2>
          <p className="label-muted">
            Equipos remotos donde tienes membresía: {remoteTeams.length}.
          </p>

          {remoteTeams.length > 0 && (
            <ul className="song-list sub-form" aria-label="Tus equipos remotos">
              {remoteTeams.map((entry) => (
                <li key={entry.team.id} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>{entry.team.nombre}</strong>
                      <p className="field-help">
                        ID para solicitud directa: <code>{entry.team.id}</code>
                      </p>
                    </div>
                    <div className="detail-actions">
                      <span className="badge-local">
                        {entry.membership.rol ?? 'sin rol'} · {entry.membership.estado}
                      </span>
                      {onSelectTeam && entry.team.id !== activeTeamId && (
                        <button
                          type="button"
                          className="btn-secundario btn-compact"
                          onClick={() => void onSelectTeam(entry.team.id)}
                        >
                          Usar este equipo
                        </button>
                      )}
                      {entry.team.id === activeTeamId && (
                        <span className="meta-pill">Activo</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form className="form-grid-2 sub-form" onSubmit={handleCreateRemoteTeam}>
            <div className="form-field">
              <label htmlFor="remote-team-name">Crear nuevo equipo remoto (serás Administrador)</label>
              <input
                id="remote-team-name"
                className="input-control"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder="Ej. Alabanza Central"
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-primario" disabled={busy || !isOnline}>
                Crear equipo remoto
              </button>
            </div>
          </form>

          <form className="form-grid-2 sub-form" onSubmit={handleAcceptInvitation}>
            <div className="form-field">
              <label htmlFor="accept-inv-token">Tengo un código o token de invitación</label>
              <input
                id="accept-inv-token"
                className="input-control"
                value={acceptToken}
                onChange={(e) => setAcceptToken(e.target.value)}
                placeholder="Pega el código de invitación"
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-secundario" disabled={busy || !isOnline}>
                Aceptar invitación
              </button>
            </div>
          </form>

          <form className="form-stack sub-form" onSubmit={handleSubmitJoinRequest}>
            <h3>Solicitar unirme sin invitación (por ID de equipo)</h3>
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="join-team-id">ID del equipo</label>
                <input
                  id="join-team-id"
                  className="input-control"
                  value={joinTeamIdInput}
                  onChange={(e) => setJoinTeamIdInput(e.target.value)}
                  placeholder="UUID del equipo"
                />
              </div>
              <div className="form-field">
                <label htmlFor="join-msg">Mensaje para el Administrador (opcional)</label>
                <input
                  id="join-msg"
                  className="input-control"
                  value={joinMessageInput}
                  onChange={(e) => setJoinMessageInput(e.target.value)}
                  placeholder="Ej. Soy guitarrista del turno AM"
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-secundario" disabled={busy || !isOnline}>
                Enviar solicitud de ingreso
              </button>
            </div>
          </form>

          {activeRemoteMembership?.rol === 'administrador' &&
            activeRemoteMembership.estado === 'activa' && (
              <>
                <form className="form-stack sub-form" onSubmit={handleCreateInvitation}>
                  <h3>Emitir invitación (token de un solo uso con hash en servidor)</h3>
                  <div className="form-grid-2">
                    <div className="form-field">
                      <label htmlFor="inv-email">Correo destinatario (opcional)</label>
                      <input
                        id="inv-email"
                        type="email"
                        className="input-control"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="inv-role">Rol sugerido</label>
                      <select
                        id="inv-role"
                        className="input-control"
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as TeamRole)}
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="btn-primario" disabled={busy || !isOnline}>
                      Generar invitación segura
                    </button>
                  </div>
                  {generatedRawToken && (
                    <div className="form-alert alert-info">
                      Código de invitación (se muestra una sola vez):{' '}
                      <code>{generatedRawToken}</code>
                    </div>
                  )}
                </form>

                {invitations.filter((i) => i.estado === 'pendiente').length > 0 && (
                  <div className="sub-form form-stack">
                    <h3>Invitaciones pendientes ({invitations.filter((i) => i.estado === 'pendiente').length})</h3>
                    <ul className="song-list">
                      {invitations
                        .filter((i) => i.estado === 'pendiente')
                        .map((inv) => (
                          <li key={inv.id} className="surface-well">
                            <div className="panel-header">
                              <span>
                                {inv.email_destino ?? 'Invitación abierta'} · Rol: {inv.rol_sugerido}
                              </span>
                              <button
                                type="button"
                                className="btn-peligro btn-compact"
                                disabled={busy || !isOnline}
                                onClick={() => void handleRevokeInvitation(inv)}
                              >
                                Revocar
                              </button>
                            </div>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                <div className="sub-form form-stack">
                  <h3>
                    Solicitudes de ingreso pendientes (
                    {joinRequests.filter((r) => r.estado === 'pendiente').length})
                  </h3>
                  {joinRequests.filter((r) => r.estado === 'pendiente').length === 0 ? (
                    <p className="empty-hint">
                      Sin solicitudes pendientes sincronizadas. Pulsa «Sincronizar ahora» para buscar nuevas solicitudes.
                    </p>
                  ) : (
                    <ul className="song-list">
                      {joinRequests
                        .filter((r) => r.estado === 'pendiente')
                        .map((req) => (
                          <li key={req.id} className="surface-well">
                            <div className="panel-header">
                              <div>
                                <strong>Usuario {req.solicitante_user_id}</strong>
                                {req.mensaje && <p className="field-help">{req.mensaje}</p>}
                              </div>
                              <div className="detail-actions">
                                <select
                                  aria-label={`Rol para solicitud ${req.id}`}
                                  className="input-control input-compact"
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
                                <button
                                  type="button"
                                  className="btn-primario btn-compact"
                                  disabled={busy || !isOnline}
                                  onClick={() => void handleReviewJoinRequest(req, true)}
                                >
                                  Aprobar
                                </button>
                                <button
                                  type="button"
                                  className="btn-peligro btn-compact"
                                  disabled={busy || !isOnline}
                                  onClick={() => void handleReviewJoinRequest(req, false)}
                                >
                                  Rechazar
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              </>
            )}

          {activeRemoteMembership?.estado === 'activa' && (
            <div className="sub-form form-actions">
              <button
                type="button"
                className="btn-peligro btn-compact"
                disabled={busy || !isOnline}
                onClick={() => void handleWithdrawSelf()}
              >
                Retirarme voluntariamente de este equipo
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. SINCRONIZACIÓN BIDIRECCIONAL Y CONFLICTOS */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Sincronización bidireccional y cola local</h2>
            <p className="label-muted">
              Cursor incremental del equipo: #{cursorSeq} · Operaciones en cola:{' '}
              {operations.filter((o) => o.estado !== 'sincronizada').length}
            </p>
          </div>
          <button
            type="button"
            className="btn-primario"
            disabled={busy || !gateway || !session || !activeTeamId || !isOnline}
            onClick={() => void handleSyncNow()}
          >
            Sincronizar ahora
          </button>
        </div>

        {syncReport && (
          <div className="form-alert alert-info" role="status">
            Sincronización completada: {syncReport.pushedApplied} subidas aplicadas,{' '}
            {syncReport.pushedConflicts} conflictos detectados, {syncReport.pulledApplied} cambios
            remotos descargados (cursor #{syncReport.nextCursor}).
          </div>
        )}

        {operations.length === 0 ? (
          <p className="empty-hint">No hay operaciones registradas para este equipo.</p>
        ) : (
          <ul className="song-list">
            {operations.slice(0, 15).map((op) => (
              <li key={op.id} className="surface-well">
                <div className="panel-header">
                  <strong>
                    {op.entidad_tipo} · {op.operacion} (rev base {op.revision_base})
                  </strong>
                  <span className={op.estado === 'conflicto' ? 'badge-rojo' : 'meta-pill'}>
                    {OP_STATE_LABELS[op.estado]}
                  </span>
                </div>
                {op.ultimo_error && <p className="field-warning">{op.ultimo_error}</p>}
                {op.estado === 'error_recuperable' && (
                  <div>
                    <button
                      type="button"
                      className="btn-secundario btn-compact"
                      onClick={() =>
                        activeTeamId &&
                        void syncService
                          .retryRecoverableOperation(op.id, activeTeamId)
                          .then(loadSyncState)
                      }
                    >
                      Reintentar operación
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="sub-form">
          <h3>Conflictos de sincronización pendientes ({pendingConflicts.length})</h3>
          {pendingConflicts.length === 0 ? (
            <p className="empty-hint">No hay conflictos concurrentes pendientes.</p>
          ) : (
            <ul className="song-list">
              {pendingConflicts.map((conf) => (
                <li key={conf.id} className="surface-well">
                  <div className="panel-header">
                    <strong>
                      {conf.entidad_tipo} ({conf.entidad_id})
                    </strong>
                    <span className="badge-rojo">
                      Rev. base {conf.revision_base} vs remota {conf.revision_remota}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => {
                      setSelectedConflictId(conf.id);
                      setMergedJson(JSON.stringify(conf.datos_remotos, null, 2));
                    }}
                  >
                    Comparar y resolver conflicto
                  </button>
                </li>
              ))}
            </ul>
          )}

          {activeConflict && (
            <div className="surface-well sub-form">
              <h4>Comparación explícita (sin último cambio ganador)</h4>
              <ul className="song-list">
                {computeSyncConflictFieldDiffs(activeConflict).map((diff) => (
                  <li key={diff.field} className="label-muted">
                    <strong>{diff.field}:</strong> local=<code>{JSON.stringify(diff.localValue)}</code>{' '}
                    vs remoto=<code>{JSON.stringify(diff.remoteValue)}</code>
                  </li>
                ))}
              </ul>
              <div className="form-field">
                <label htmlFor="conflict-merge-json">Fusión manual (JSON)</label>
                <textarea
                  id="conflict-merge-json"
                  className="input-control"
                  rows={5}
                  value={mergedJson}
                  onChange={(e) => setMergedJson(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn-primario btn-compact"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_local')}
                >
                  Conservar versión local
                </button>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_remoto')}
                >
                  Conservar versión remota
                </button>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(activeConflict, 'resuelto_fusionado')}
                >
                  Guardar fusión manual
                </button>
                <button
                  type="button"
                  className="btn-peligro btn-compact"
                  onClick={() => setSelectedConflictId(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {resolvedConflicts.length > 0 && (
            <p className="label-muted">
              Historial de conflictos resueltos conservados: {resolvedConflicts.length}.
            </p>
          )}
        </div>
      </section>

      {/* 4. MIGRACIÓN CONTROLADA DE DATOS LOCALES */}
      {session && activeTeamId && (
        <section className="panel-card">
          <h2>Migración de datos locales al entorno remoto</h2>
          <p className="label-muted">
            Importación idempotente preservando UUIDs. Los integrantes locales sin cuenta se
            mantienen como perfiles locales pendientes de vinculación por correo verificado; nunca
            se borran tus datos locales automáticamente.
          </p>

          {localTeams.length > 1 && (
            <div className="form-field">
              <label htmlFor="mig-source-team">Equipo local de origen a importar</label>
              <select
                id="mig-source-team"
                className="input-control"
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
              </select>
            </div>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn-secundario"
              onClick={() => void handlePreviewMigration()}
            >
              Analizar datos locales a migrar
            </button>
          </div>

          {migrationPreview && (
            <div className="sub-form form-stack">
              <div className="badge-row">
                <span className="meta-pill">Canciones: {migrationPreview.summary.songsCount}</span>
                <span className="meta-pill">Arreglos: {migrationPreview.summary.arrangementsCount}</span>
                <span className="meta-pill">Setlists: {migrationPreview.summary.setlistsCount}</span>
                <span className="meta-pill">Versiones: {migrationPreview.summary.setlistVersionsCount}</span>
                <span className="meta-pill">
                  Integrantes locales sin cuenta: {migrationPreview.summary.localMembersCount}
                </span>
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
                <button
                  type="button"
                  className="btn-primario"
                  disabled={
                    busy ||
                    !migrationBackupChecked ||
                    !isOnline ||
                    activeRemoteMembership?.rol !== 'administrador'
                  }
                  onClick={() => void handleExecuteMigration()}
                >
                  Importar lote al equipo remoto
                </button>
              </div>
            </div>
          )}

          {migrationResult && (
            <div className="form-alert alert-info" role="status">
              {migrationResult}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
