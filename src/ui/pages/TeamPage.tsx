import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { InstrumentCount, createTeamService } from '../../application/teamService';
import { formatDisplayDate } from '../../domain/agendaDates';
import {
  getHumanMembershipStateLabel,
  getHumanRoleLabel,
  isLeadershipRole,
  normalizeTeamRole,
} from '../../domain/labels';
import {
  Membership,
  Service,
  MembershipState,
  SKILL_LEVELS,
  SkillLevel,
  TEAM_ROLES,
  Team,
  TeamMemberDetails,
  TeamRole,
} from '../../domain/models';
import { getMusicalFunctionIcon } from '../../domain/musicalFunctions';
import { canPerformPermissionAction } from '../../domain/permissions';
import { validateMemberInput, validatePerfilMusicalInput } from '../../domain/teamAndServiceValidation';
import { MemberAssignmentSummary } from '../../infrastructure/idb/teamAndServiceRepository';
import {
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
  TeamGovernanceSnapshot,
} from '../../infrastructure/remote/backendGateway';
import { TeamInviteDialog } from '../components/TeamInviteDialog';
import { TeamActivityPanel } from '../components/TeamActivityPanel';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  FormSection,
  InlineNotice,
  ListRow,
  LoadingState,
  OverlayDialog,
  PageHeader,
  SearchField,
  SectionHeader,
  SelectField,
  Surface,
  SwitchControl,
  TextField,
  UnderlineTabs,
  UserAvatar,
} from '../design-system';

type TeamService = ReturnType<typeof createTeamService>;

type TeamViewMode =
  | { mode: 'list' }
  | { mode: 'create' }
  | { mode: 'detail'; membershipId: string }
  | { mode: 'edit'; membershipId: string };

interface TeamPageProps {
  dbName?: string;
  services?: Service[];
  activeTeam: Team | null;
  teamService: TeamService;
  authService?: ReturnType<typeof createAuthAndGovernanceService>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  session?: RemoteSessionInfo | null;
  activeRemoteMembership?: Membership | null;
  remoteTeams?: RemoteTeamMembershipSummary[];
  onSelectTeam?: (teamId: string) => Promise<void>;
  onTeamGovernanceUpdated?: () => Promise<void>;
  onOpenAccount?: () => void;
  onPendingChange: () => Promise<void>;
  onGoHome: () => void;
}

const SKILL_LABELS: Record<SkillLevel, string> = {
  beginner: 'Inicial',
  intermediate: 'Intermedio',
  advanced: 'Avanzado',
  expert: 'Experto',
};

export const TeamPage = ({
  dbName = DEFAULT_DB_NAME,
  services = [],
  activeTeam,
  teamService,
  authService,
  gateway = null,
  isOnline = true,
  session = null,
  activeRemoteMembership = null,
  remoteTeams = [],
  onSelectTeam,
  onTeamGovernanceUpdated,
  onOpenAccount,
  onPendingChange,
  onGoHome,
}: TeamPageProps) => {
  const [view, setView] = useState<TeamViewMode>({ mode: 'list' });
  const [teamTab, setTeamTab] = useState<'integrantes' | 'resumen' | 'invitar'>('integrantes');
  const [members, setMembers] = useState<TeamMemberDetails[]>([]);
  const [summary, setSummary] = useState<{
    totalActive: number;
    instruments: InstrumentCount[];
  }>({ totalActive: 0, instruments: [] });
  const [query, setQuery] = useState('');
  const [instrumentFilter, setInstrumentFilter] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [govRole, setGovRole] = useState<TeamRole>('musico');
  const [govState, setGovState] = useState<MembershipState>('activa');
  const [linkEmail, setLinkEmail] = useState('');
  const [linkRole, setLinkRole] = useState<TeamRole>('musico');
  const [governanceData, setGovernanceData] = useState<TeamGovernanceSnapshot | null>(null);
  const [governanceLoading, setGovernanceLoading] = useState(false);
  const [reviewRoleByReq, setReviewRoleByReq] = useState<Record<string, TeamRole>>({});
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [createTeamDialogOpen, setCreateTeamDialogOpen] = useState(false);
  const [newRemoteTeamName, setNewRemoteTeamName] = useState('');
  const [creatingTeamBusy, setCreatingTeamBusy] = useState(false);

  // Member form
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');

  // Selected detail
  const [selectedMember, setSelectedMember] = useState<TeamMemberDetails | null>(null);
  const [memberAssignments, setMemberAssignments] = useState<MemberAssignmentSummary[]>([]);

  // Musical profile form
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | undefined>(undefined);
  const [instrumento, setInstrumento] = useState('');
  const [funcion, setFuncion] = useState('');
  const [habilidadNivel, setHabilidadNivel] = useState<SkillLevel>('intermediate');
  const [esPrincipal, setEsPrincipal] = useState(false);
  const [notasPerfil, setNotasPerfil] = useState('');

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setMembers([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const [listData, summaryData] = await Promise.all([
        teamService.listMembers(activeTeam.id, {
          query,
          instrumentOrFunction: instrumentFilter,
          includeArchived,
        }),
        teamService.getTeamMusicalSummary(activeTeam.id),
      ]);
      setMembers(listData);
      setSummary(summaryData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar los integrantes.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, includeArchived, instrumentFilter, query, teamService]);

  const loadMemberDetail = useCallback(
    async (membershipId: string) => {
      if (!activeTeam) return;
      try {
        setLoading(true);
        setError(null);
        const [details, assignments] = await Promise.all([
          teamService.getMemberDetails(membershipId, activeTeam.id),
          teamService.getMemberAssignments(membershipId, activeTeam.id),
        ]);
        if (!details) {
          setSelectedMember(null);
          setView({ mode: 'list' });
          return;
        }
        setSelectedMember(details);
        setMemberAssignments(assignments);
        setNombre(details.user.nombre);
        setEmail(details.user.email ?? '');
        setTelefono(details.user.telefono ?? '');
        setGovRole(normalizeTeamRole(details.membership.rol) ?? 'musico');
        setGovState(details.membership.estado);
        setLinkEmail(details.user.email ?? '');
        setLinkRole(normalizeTeamRole(details.membership.rol) ?? 'musico');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar el perfil.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, teamService],
  );

  const canAdminTeam = Boolean(
    canPerformPermissionAction('team:invite', {
      membership: activeRemoteMembership,
    }),
  );
  const canManageRoster =
    canAdminTeam || (!activeRemoteMembership && activeTeam?.created_by == null);

  const loadGovernance = useCallback(async () => {
    if (!activeTeam || !authService || !gateway || !isOnline || !canAdminTeam) {
      return;
    }
    try {
      setGovernanceLoading(true);
      const snapshot = await authService.loadTeamGovernanceState(gateway, isOnline, activeTeam.id);
      setGovernanceData(snapshot);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar las solicitudes pendientes del equipo.',
      );
    } finally {
      setGovernanceLoading(false);
    }
  }, [activeTeam, authService, canAdminTeam, gateway, isOnline]);

  useEffect(() => {
    setView({ mode: 'list' });
    setSelectedMember(null);
    setGovernanceData(null);
  }, [activeTeam?.id]);

  useEffect(() => {
    if (view.mode === 'list') {
      void loadList();
      void loadGovernance();
    }
  }, [loadGovernance, loadList, view.mode]);

  if (!activeTeam) {
    return (
      <div className="page-stack">
        <header className="page-header">
          <h1>Equipo</h1>
        </header>
        <section className="panel-card form-stack">
          <p className="empty-hint">
            Selecciona o crea un equipo en <strong>Mi cuenta</strong> (o un equipo local en Inicio)
            para invitar integrantes y gestionar sus perfiles.
          </p>
          <div className="form-actions">
            {onOpenAccount && (
              <Button variant="primary" onClick={onOpenAccount}>
                Ir a Mi cuenta
              </Button>
            )}
            <Button variant="secondary" onClick={onGoHome}>
              Ir a Inicio
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const resetMemberForm = () => {
    setNombre('');
    setEmail('');
    setTelefono('');
  };

  const resetProfileForm = () => {
    setEditingProfileId(undefined);
    setInstrumento('');
    setFuncion('');
    setHabilidadNivel('intermediate');
    setEsPrincipal(false);
    setNotasPerfil('');
  };

  const handleSaveMember = async (e: FormEvent, editingMembershipId?: string) => {
    e.preventDefault();
    setError(null);
    const validation = validateMemberInput({
      team_id: activeTeam.id,
      nombre,
      email: email || undefined,
      telefono: telefono || undefined,
    });
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }

    try {
      if (editingMembershipId) {
        await teamService.updateLocalMember(editingMembershipId, activeTeam.id, {
          nombre,
          email: email || undefined,
          telefono: telefono || undefined,
        });
        await Promise.all([loadMemberDetail(editingMembershipId), loadList(), onPendingChange()]);
        setStatusMessage('Datos locales del integrante actualizados.');
        setView({ mode: 'detail', membershipId: editingMembershipId });
      } else {
        const created = await teamService.createLocalMember({
          team_id: activeTeam.id,
          nombre,
          email: email || undefined,
          telefono: telefono || undefined,
        });
        await Promise.all([loadList(), onPendingChange(), loadMemberDetail(created.membership.id)]);
        setStatusMessage('Integrante registrado localmente en IndexedDB.');
        setView({ mode: 'detail', membershipId: created.membership.id });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el integrante.');
    }
  };

  const handleToggleArchive = async (membershipId: string, archived: boolean) => {
    setError(null);
    try {
      await teamService.setMemberArchived(membershipId, activeTeam.id, archived);
      await Promise.all([loadMemberDetail(membershipId), loadList(), onPendingChange()]);
      setStatusMessage(
        archived
          ? 'Registro archivado localmente conservando su historial.'
          : 'Registro local reactivado para planificación.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el estado del registro.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    setError(null);

    const validation = validatePerfilMusicalInput({
      membership_id: selectedMember.membership.id,
      instrumento,
      habilidad_nivel: habilidadNivel,
      funcion: funcion || undefined,
      es_principal: esPrincipal,
      notas: notasPerfil || undefined,
    });
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }

    try {
      await teamService.saveMusicalProfile(
        activeTeam.id,
        {
          membership_id: selectedMember.membership.id,
          instrumento,
          habilidad_nivel: habilidadNivel,
          funcion: funcion || undefined,
          es_principal: esPrincipal,
          notas: notasPerfil || undefined,
        },
        editingProfileId,
      );
      await Promise.all([
        loadMemberDetail(selectedMember.membership.id),
        loadList(),
        onPendingChange(),
      ]);
      setShowProfileForm(false);
      resetProfileForm();
      setStatusMessage('Perfil musical guardado en IndexedDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil musical.');
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    if (!selectedMember) return;
    setError(null);
    try {
      await teamService.removeMusicalProfile(
        activeTeam.id,
        selectedMember.membership.id,
        profileId,
      );
      await Promise.all([
        loadMemberDetail(selectedMember.membership.id),
        loadList(),
        onPendingChange(),
      ]);
      setStatusMessage('Perfil musical eliminado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el perfil musical.');
    }
  };

  if (view.mode === 'create' || (view.mode === 'edit' && selectedMember)) {
    const isEdit = view.mode === 'edit';
    return (
      <div className="page-stack">
        <Surface variant="elevated" className="mmw-form-surface">
          <form
            className="form-stack"
            onSubmit={(e) => void handleSaveMember(e, isEdit ? view.membershipId : undefined)}
            noValidate
          >
            <SectionHeader
              title={isEdit ? 'Editar integrante local' : 'Nuevo integrante local'}
              subtitle="Registro local en dispositivo (independiente de la autenticación remota y de los roles de permiso)."
            />

            {error && (
              <InlineNotice tone="danger" role="alert">
                {error}
              </InlineNotice>
            )}

            <FormSection title="Identidad y contacto">
              <TextField
                id="member-nombre"
                label="Nombre completo"
                required
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. María Pérez"
              />

              <div className="form-grid-2">
                <TextField
                  id="member-email"
                  label="Correo electrónico (opcional, privado)"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@ejemplo.com"
                />
                <TextField
                  id="member-telefono"
                  label="Teléfono (opcional, privado)"
                  type="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="+1 555 0100"
                />
              </div>
            </FormSection>

            <div className="form-actions">
              <Button type="submit" variant="primary">
                {isEdit ? 'Guardar cambios' : 'Registrar integrante'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setView(isEdit ? { mode: 'detail', membershipId: view.membershipId } : { mode: 'list' });
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </Surface>
      </div>
    );
  }

  if (view.mode === 'detail') {
    if (!selectedMember || selectedMember.membership.id !== view.membershipId) {
      return (
        <div className="page-stack">
          <LoadingState label="Cargando perfil del integrante…" />
        </div>
      );
    }

    const isArchived =
      selectedMember.membership.estado === 'retirada' ||
      selectedMember.membership.estado === 'revocada';

    return (
      <div className="page-stack">
        <div className="st-sticky-detail-bar">
          <button
            type="button"
            className="st-back-link"
            onClick={() => setView({ mode: 'list' })}
          >
            <AppIcon name="arrow_back" size={18} />
            <span>Volver al equipo</span>
          </button>
          <div className="detail-actions">
            {canManageRoster && <><Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setError(null);
                setView({ mode: 'edit', membershipId: selectedMember.membership.id });
              }}
            >
              Editar datos
            </Button>
            <Button
              variant={isArchived ? 'primary' : 'danger'}
              size="sm"
              onClick={() =>
                void handleToggleArchive(selectedMember.membership.id, !isArchived)
              }
            >
              {isArchived ? 'Reactivar registro' : 'Archivar registro'}
            </Button></>}
          </div>
        </div>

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

        <Surface variant="spotlight">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
            <UserAvatar
              name={selectedMember.user.nombre}
              avatarUrl={selectedMember.user.avatar_url ?? selectedMember.user.imagen_perfil}
              gateway={gateway}
              online={isOnline}
              size="lg"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <SectionHeader
                title={selectedMember.user.nombre}
                subtitle={
                  selectedMember.user.es_registro_local
                    ? 'Registro local · Sin cuenta verificada'
                    : 'Cuenta verificada'
                }
                action={
                  <div className="badge-row">
                    <Chip tone={isArchived ? 'danger' : 'accent'}>
                      {getHumanMembershipStateLabel(selectedMember.membership.estado)}
                    </Chip>
                    <Chip>
                      Rol: {getHumanRoleLabel(selectedMember.membership.rol)}
                    </Chip>
                  </div>
                }
              />
            </div>
          </div>

          <h2>Datos de contacto</h2>
          <dl className="meta-strip">
            <div>
              <dt>Correo</dt>
              <dd>{selectedMember.user.email || 'No registrado'}</dd>
            </div>
            <div>
              <dt>Teléfono</dt>
              <dd>{selectedMember.user.telefono || 'No registrado'}</dd>
            </div>
            <div>
              <dt>Origen</dt>
              <dd>{selectedMember.membership.origen}</dd>
            </div>
          </dl>
        </Surface>

        {authService &&
          gateway &&
          canPerformPermissionAction('team:manage_members', {
            membership: activeRemoteMembership,
          }) && (
            <Surface variant="elevated" className="form-stack">
              <SectionHeader
                title="Gobernanza remota de membresía (Administrador en línea)"
                level="h2"
              />
              <div className="form-grid-3">
                <SelectField
                  id="gov-role-select"
                  label="Rol asignado"
                  value={govRole}
                  onChange={(e) => setGovRole(e.target.value as TeamRole)}
                >
                  {TEAM_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {getHumanRoleLabel(r)}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id="gov-state-select"
                  label="Estado de acceso"
                  value={govState}
                  onChange={(e) => setGovState(e.target.value as MembershipState)}
                >
                  <option value="activa">Activo</option>
                  <option value="suspendida">Suspendido</option>
                  <option value="revocada">Revocado</option>
                  <option value="retirada">Retirado</option>
                </SelectField>
                <div className="form-actions mmw-field-align-end">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!isOnline}
                    onClick={async () => {
                      setError(null);
                      try {
                        await authService.updateMembershipAccess(gateway, isOnline, {
                          teamMemberships: members.map((m) => m.membership),
                          targetMembershipId: selectedMember.membership.id,
                          newRol: govState === 'activa' ? govRole : selectedMember.membership.rol,
                          newEstado: govState,
                          actorMembership: activeRemoteMembership!,
                        });
                        await Promise.all([
                          loadMemberDetail(selectedMember.membership.id),
                          loadList(),
                          onPendingChange(),
                        ]);
                        setStatusMessage('Rol y estado de membresía actualizados en servidor.');
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo actualizar el acceso de la membresía.',
                        );
                      }
                    }}
                  >
                    Aplicar cambios remotos
                  </Button>
                </div>
              </div>

              {selectedMember.membership.origen === 'registro_local' && (
                <div className="form-grid-3 sub-form">
                  <TextField
                    id="link-verif-email"
                    label="Vincular correo verificado"
                    type="email"
                    value={linkEmail}
                    onChange={(e) => setLinkEmail(e.target.value)}
                    placeholder="integrante@iglesia.org"
                  />
                  <SelectField
                    id="link-verif-role"
                    label="Rol inicial tras vincular"
                    value={linkRole}
                    onChange={(e) => setLinkRole(e.target.value as TeamRole)}
                  >
                    {TEAM_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {getHumanRoleLabel(r)}
                      </option>
                    ))}
                  </SelectField>
                  <div className="form-actions mmw-field-align-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!isOnline}
                      onClick={async () => {
                        setError(null);
                        try {
                          await authService.linkLocalMemberToVerifiedAccount(gateway, isOnline, {
                            teamId: activeTeam.id,
                            localMembershipId: selectedMember.membership.id,
                            targetEmail: linkEmail,
                            assignedRol: linkRole,
                            actorMembership: activeRemoteMembership!,
                          });
                          await Promise.all([
                            loadMemberDetail(selectedMember.membership.id),
                            loadList(),
                            onPendingChange(),
                          ]);
                          setStatusMessage('Registro local vinculado a cuenta verificada.');
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : 'No se pudo vincular el perfil local.',
                          );
                        }
                      }}
                    >
                      Vincular cuenta
                    </Button>
                  </div>
                </div>
              )}
            </Surface>
          )}

        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title={`Perfiles musicales (${selectedMember.perfiles.length})`}
            subtitle="Los instrumentos y habilidades son independientes de los roles de permiso."
            action={canAdminTeam ?
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  resetProfileForm();
                  setShowProfileForm((v) => !v);
                }}
              >
                {showProfileForm ? 'Cerrar' : '+ Añadir perfil musical'}
              </Button> : undefined
            }
          />

          {showProfileForm && (
            <form className="form-stack sub-form" onSubmit={handleSaveProfile} noValidate>
              <div className="form-grid-2">
                <TextField
                  id="profile-instrumento"
                  label="Instrumento / Voz"
                  required
                  type="text"
                  value={instrumento}
                  onChange={(e) => setInstrumento(e.target.value)}
                  placeholder="Ej. Guitarra eléctrica, Piano, Voz"
                />
                <TextField
                  id="profile-funcion"
                  label="Función musical"
                  type="text"
                  value={funcion}
                  onChange={(e) => setFuncion(e.target.value)}
                  placeholder="Ej. Vocalista principal, Guitarra líder"
                />
              </div>

              <div className="form-grid-2">
                <SelectField
                  id="profile-nivel"
                  label="Nivel de habilidad"
                  value={habilidadNivel}
                  onChange={(e) => setHabilidadNivel(e.target.value as SkillLevel)}
                >
                  {SKILL_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {SKILL_LABELS[lvl]}
                    </option>
                  ))}
                </SelectField>

                <div className="mmw-field-align-end">
                  <SwitchControl
                    id="profile-es-principal"
                    label="Función principal en el equipo"
                    checked={esPrincipal}
                    onChange={setEsPrincipal}
                  />
                </div>
              </div>

              <TextField
                id="profile-notas"
                label="Notas musicales"
                type="text"
                value={notasPerfil}
                onChange={(e) => setNotasPerfil(e.target.value)}
              />

              <div className="form-actions">
                <Button type="submit" variant="primary" size="sm">
                  {editingProfileId ? 'Actualizar perfil' : 'Guardar perfil musical'}
                </Button>
              </div>
            </form>
          )}

          {selectedMember.perfiles.length === 0 ? (
            <p className="empty-hint">
              Aún no tiene instrumentos o funciones musicales registradas en este equipo.
            </p>
          ) : (
            <ul className="mmw-list" aria-label="Perfiles musicales del integrante">
              {selectedMember.perfiles.map((p) => (
                <ListRow
                  key={p.id}
                  title={`${p.instrumento}${p.funcion ? ` · ${p.funcion}` : ''}`}
                  subtitle={`${p.habilidad_nivel ? `Nivel: ${SKILL_LABELS[p.habilidad_nivel]}` : ''}${
                    p.es_principal ? ' · Principal' : ''
                  }`}
                  meta={
                    p.notas ? <p className="arrangement-notes">{p.notas}</p> : undefined
                  }
                  trailing={canAdminTeam ?
                    <div className="detail-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingProfileId(p.id);
                          setInstrumento(p.instrumento);
                          setFuncion(p.funcion ?? '');
                          setHabilidadNivel(p.habilidad_nivel ?? 'intermediate');
                          setEsPrincipal(p.es_principal);
                          setNotasPerfil(p.notas ?? '');
                          setShowProfileForm(true);
                        }}
                      >
                        Editar
                      </Button>
                      <button
                        type="button"
                        className="jn-icon-bare jn-icon-bare--danger"
                        aria-label="Quitar"
                        title="Quitar función musical"
                        onClick={() => void handleDeleteProfile(p.id)}
                      >
                        <AppIcon name="trash" size={18} />
                      </button>
                    </div> : undefined
                  }
                />
              ))}
            </ul>
          )}
        </Surface>

        <section className="field-band">
          <SectionHeader
            title={`Asignaciones e historial de participación (${memberAssignments.length})`}
          />
          {memberAssignments.length === 0 ? (
            <p className="empty-hint">Este integrante aún no tiene asignaciones registradas.</p>
          ) : (
            <ul className="mmw-list" aria-label="Asignaciones del integrante">
              {memberAssignments.map(({ assignment, service, participations, vigente }) => (
                <ListRow
                  key={assignment.id}
                  title={`${service.titulo} · ${assignment.funcion_musical}`}
                  subtitle={
                    <span className="num">
                      {formatDisplayDate(service.fecha)} · {service.hora_inicio}
                    </span>
                  }
                  meta={
                    vigente ? (
                      <span className="num">
                        Última respuesta: <strong>{vigente.respuesta}</strong>
                        {vigente.comentario ? ` (${vigente.comentario})` : ''} · Historial:{' '}
                        {participations.length}
                      </span>
                    ) : undefined
                  }
                  trailing={
                    <Chip
                      tone={
                        service.estado === 'cancelado' || assignment.estado === 'rechazada'
                          ? 'danger'
                          : 'accent'
                      }
                    >
                      {service.estado === 'cancelado'
                        ? 'Servicio cancelado (no vigente)'
                        : assignment.estado}
                    </Chip>
                  }
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  const pendingJoinRequests = (governanceData?.join_requests ?? []).filter(
    (entry) => entry.request.estado === 'pendiente',
  );
  const activeInvitations = (governanceData?.invitations ?? []).filter(
    (inv) => inv.estado === 'pendiente',
  );

  return (
    <div className="page-stack">
      <PageHeader
        title="Equipo"
        subtitle={
          activeRemoteMembership
            ? `${activeTeam.nombre} · Tu rol: ${
                activeRemoteMembership.estado === 'activa'
                  ? getHumanRoleLabel(activeRemoteMembership.rol)
                  : getHumanMembershipStateLabel(activeRemoteMembership.estado)
              }`
            : 'Gestión de integrantes y perfiles musicales'
        }
        action={
          <div className="detail-actions">
            {canAdminTeam && (
              <Button
                variant="primary"
                disabled={!isOnline}
                onClick={() => {
                  setError(null);
                  setInviteDialogOpen(true);
                }}
              >
                <AppIcon name="link" size={16} />
                <span>Invitar integrante</span>
              </Button>
            )}
            {canManageRoster && <Button
              variant="secondary"
              onClick={() => {
                resetMemberForm();
                setError(null);
                setStatusMessage(null);
                setView({ mode: 'create' });
              }}
            >
              + Nuevo integrante
            </Button>}
          </div>
        }
      />

      {(canAdminTeam || (activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol))) && (
        <UnderlineTabs
          label="Secciones de equipo"
          value={teamTab}
          onChange={setTeamTab}
          items={[
            { id: 'integrantes', label: 'Integrantes', count: members.length },
            ...(activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol) ? [{ id: 'resumen' as const, label: 'Resumen del mes' }] : []),
            ...(canAdminTeam ? [{ id: 'invitar' as const, label: 'Invitar y solicitudes', count: pendingJoinRequests.length }] : []),
          ]}
        />
      )}
      {teamTab === 'resumen' && activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol) &&
        <TeamActivityPanel dbName={dbName} member={activeRemoteMembership} services={services}
          mode="summary" onChanged={onPendingChange} />}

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

      {teamTab === 'integrantes' && (
        <Surface variant="spotlight" className="form-stack">
          <SectionHeader
            title={activeTeam.nombre}
            subtitle={activeTeam.descripcion || undefined}
            action={
              <div className="badge-row">
                <Chip tone="accent">
                  <span className="num">
                    {summary.totalActive}{' '}
                    {summary.totalActive === 1 ? 'integrante' : 'integrantes'}
                  </span>
                </Chip>
                {canAdminTeam && pendingJoinRequests.length > 0 && (
                  <Chip tone="warning">
                    Solicitudes pendientes: {pendingJoinRequests.length}
                  </Chip>
                )}
              </div>
            }
          />

          {(remoteTeams.length > 1 || (session && gateway)) && (
            <div className="form-grid-2">
              {remoteTeams.length > 1 && onSelectTeam && (
                <SelectField
                  id="team-page-switcher"
                  label="Cambiar de equipo"
                  value={activeTeam.id}
                  onChange={(e) => void onSelectTeam(e.target.value)}
                >
                  {remoteTeams.map((entry) => (
                    <option key={entry.team.id} value={entry.team.id}>
                      {entry.team.nombre} (
                      {entry.membership.estado === 'activa'
                        ? getHumanRoleLabel(entry.membership.rol)
                        : getHumanMembershipStateLabel(entry.membership.estado)}
                      )
                    </option>
                  ))}
                </SelectField>
              )}
              {session && gateway && (
                <div className="form-actions mmw-field-align-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isOnline}
                    onClick={() => setCreateTeamDialogOpen(true)}
                  >
                    Crear otro equipo
                  </Button>
                  {onOpenAccount && (
                    <Button variant="ghost" size="sm" onClick={onOpenAccount}>
                      Mi cuenta
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {summary.instruments.length > 0 && (
            <div className="tag-list" aria-label="Resumen de instrumentos del equipo">
              {summary.instruments.map((item) => (
                <Chip key={item.instrumento} className="num">
                  {item.instrumento}: {item.cantidad}
                </Chip>
              ))}
            </div>
          )}
        </Surface>
      )}

      {canAdminTeam && teamTab === 'invitar' && (
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title={`Solicitudes e invitaciones (${pendingJoinRequests.length} pendientes)`}
            subtitle="Aprueba a las personas que usaron tu enlace y asigna el rol con el que participarán."
            action={
              <div className="detail-actions">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!isOnline}
                  onClick={() => {
                    setError(null);
                    setInviteDialogOpen(true);
                  }}
                >
                  <AppIcon name="link" size={16} />
                  <span>Generar enlace</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!isOnline || governanceLoading}
                  onClick={() => void loadGovernance()}
                >
                  {governanceLoading ? 'Actualizando…' : 'Actualizar'}
                </Button>
              </div>
            }
          />

          {pendingJoinRequests.length === 0 && activeInvitations.length === 0 && !governanceLoading && (
            <p className="empty-hint">
              No hay solicitudes pendientes en este momento. Usa el botón{' '}
              <strong>Invitar integrante</strong> arriba para generar y compartir un enlace con
              alguien de tu equipo.
            </p>
          )}

          {pendingJoinRequests.length > 0 && (
            <ul className="mmw-list" aria-label="Solicitudes pendientes de aprobación">
              {pendingJoinRequests.map(({ request, solicitante_nombre, solicitante_email }) => {
                const linkedInvitation = activeInvitations.find(
                  (i) => i.id === request.invitation_id,
                ) ?? governanceData?.invitations.find((i) => i.id === request.invitation_id);
                const selectedRol =
                  reviewRoleByReq[request.id] ?? normalizeTeamRole(linkedInvitation?.rol_sugerido) ?? 'musico';
                const requestDate = formatDisplayDate(request.created_at.slice(0, 10));
                return (
                  <ListRow
                    key={request.id}
                    title={solicitante_nombre}
                    subtitle={
                      <span>
                        {request.invitation_id
                          ? 'Mediante enlace de invitación'
                          : 'Solicitud directa'}
                        {' · '}
                        {requestDate}
                        {solicitante_email ? ` · ${solicitante_email}` : ''}
                      </span>
                    }
                    meta={
                      <div className="form-grid-2" style={{ marginTop: 'var(--space-2)' }}>
                        {request.mensaje && (
                          <p className="arrangement-notes">{request.mensaje}</p>
                        )}
                        <SelectField
                          id={`req-role-${request.id}`}
                          label="Rol al aprobar"
                          value={selectedRol}
                          onChange={(e) =>
                            setReviewRoleByReq((prev) => ({
                              ...prev,
                              [request.id]: e.target.value as TeamRole,
                            }))
                          }
                        >
                          {TEAM_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {getHumanRoleLabel(r)}
                            </option>
                          ))}
                        </SelectField>
                      </div>
                    }
                    trailing={
                      <div className="detail-actions">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={!isOnline}
                          onClick={async () => {
                            if (!authService) return;
                            setError(null);
                            try {
                              await authService.reviewJoinRequest(gateway, isOnline, {
                                request,
                                approve: true,
                                rolAsignado: selectedRol,
                                actorMembership: activeRemoteMembership!,
                              });
                              await Promise.all([
                                loadGovernance(),
                                loadList(),
                                onPendingChange(),
                                onTeamGovernanceUpdated ? onTeamGovernanceUpdated() : Promise.resolve(),
                              ]);
                              setStatusMessage(
                                `${solicitante_nombre} ahora forma parte del equipo como ${getHumanRoleLabel(
                                  selectedRol,
                                )}.`,
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo aprobar la solicitud.',
                              );
                            }
                          }}
                        >
                          Aprobar
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!isOnline}
                          onClick={async () => {
                            if (!authService) return;
                            setError(null);
                            try {
                              await authService.reviewJoinRequest(gateway, isOnline, {
                                request,
                                approve: false,
                                actorMembership: activeRemoteMembership!,
                              });
                              await Promise.all([loadGovernance(), loadList()]);
                              setStatusMessage(`Solicitud de ${solicitante_nombre} rechazada.`);
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo rechazar la solicitud.',
                              );
                            }
                          }}
                        >
                          Rechazar
                        </Button>
                      </div>
                    }
                  />
                );
              })}
            </ul>
          )}

          {activeInvitations.length > 0 && (
            <details>
              <summary className="mmw-field-hint" style={{ cursor: 'pointer' }}>
                Enlaces de invitación activos ({activeInvitations.length})
              </summary>
              <ul className="mmw-list" aria-label="Invitaciones activas" style={{ marginTop: 'var(--space-2)' }}>
                {activeInvitations.map((inv) => (
                  <ListRow
                    key={inv.id}
                    title={`Rol sugerido: ${getHumanRoleLabel(inv.rol_sugerido)}`}
                    subtitle={`Válida hasta ${formatDisplayDate(inv.expira_en.slice(0, 10))}${
                      inv.email_destino ? ` · Para ${inv.email_destino}` : ' · Enlace abierto'
                    }`}
                    trailing={
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!isOnline}
                        onClick={async () => {
                          if (!authService) return;
                          setError(null);
                          try {
                            await authService.revokeInvitation(
                              gateway,
                              isOnline,
                              inv,
                              activeRemoteMembership!,
                            );
                            await loadGovernance();
                            setStatusMessage('Invitación cancelada.');
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : 'No se pudo cancelar la invitación.',
                            );
                          }
                        }}
                      >
                        Cancelar enlace
                      </Button>
                    }
                  />
                ))}
              </ul>
            </details>
          )}
        </Surface>
      )}

      {teamTab === 'integrantes' && (
        <>
          <Surface variant="subtle" className="search-bar-card">
        <div className="search-controls">
          <SearchField
            id="team-search"
            label="Buscar integrante"
            className="search-input-wrap"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder="Nombre o instrumento"
          />
          <TextField
            id="team-inst-filter"
            label="Filtrar instrumento / función"
            type="text"
            value={instrumentFilter}
            onChange={(e) => setInstrumentFilter(e.target.value)}
            placeholder="Ej. Guitarra, Piano"
          />
          <SwitchControl
            id="team-include-archived"
            label="Mostrar archivados"
            checked={includeArchived}
            onChange={setIncludeArchived}
          />
        </div>
      </Surface>

      {loading ? (
        <LoadingState label="Cargando integrantes…" />
      ) : members.length === 0 ? (
        <EmptyState
          title="No hay integrantes registrados"
          description="Registra integrantes localmente y asigna sus instrumentos o funciones musicales."
        />
      ) : (
        <ul className="mmw-list" aria-label="Listado de integrantes">
          {members.map(({ user, membership, perfiles }) => {
            const isArchived =
              membership.estado === 'retirada' || membership.estado === 'revocada';
            return (
              <li key={membership.id} className="mmw-list-row">
                <button
                  type="button"
                  className="mmw-list-row-trigger"
                  onClick={() => {
                    setStatusMessage(null);
                    setShowProfileForm(false);
                    void loadMemberDetail(membership.id);
                    setView({ mode: 'detail', membershipId: membership.id });
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-3)',
                      minWidth: 0,
                      flex: '1 1 220px',
                    }}
                  >
                    <UserAvatar
                      name={user.nombre}
                      avatarUrl={user.avatar_url ?? user.imagen_perfil}
                      gateway={gateway}
                      online={isOnline}
                      size="md"
                    />
                    <div className="mmw-list-row-main">
                      <span className="mmw-list-row-title">{user.nombre}</span>
                      <div
                        className="mmw-list-row-sub"
                        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: '2px' }}
                      >
                        {perfiles.length > 0 ? (
                          perfiles.map((p) => (
                            <span
                              key={p.id}
                              className="jn-preset-chip"
                              style={{ padding: '1px 8px', cursor: 'default' }}
                            >
                              <AppIcon
                                name={getMusicalFunctionIcon(p.funcion || p.instrumento)}
                                size={13}
                              />
                              <span>
                                {p.instrumento}
                                {p.funcion ? ` (${p.funcion})` : ''}
                              </span>
                            </span>
                          ))
                        ) : (
                          <span>Sin perfil musical registrado</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mmw-list-row-trailing">
                    <Chip
                      tone={
                        isArchived
                          ? 'danger'
                          : membership.estado === 'pendiente'
                            ? 'warning'
                            : membership.rol
                              ? 'success'
                              : 'neutral'
                      }
                    >
                      {isArchived
                        ? 'Archivado'
                        : membership.estado === 'pendiente'
                          ? 'Pendiente'
                          : membership.rol
                            ? getHumanRoleLabel(membership.rol)
                            : 'Sin cuenta vinculada'}
                    </Chip>
                    <AppIcon name="chevron_right" size={18} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
        </>
      )}

      {authService && activeRemoteMembership && (
        <TeamInviteDialog
          open={inviteDialogOpen}
          teamId={activeTeam.id}
          teamName={activeTeam.nombre}
          actorMembership={activeRemoteMembership}
          gateway={gateway}
          isOnline={isOnline}
          authService={authService}
          onCreated={async () => {
            await loadGovernance();
            setStatusMessage('Enlace de invitación creado.');
          }}
          onClose={() => setInviteDialogOpen(false)}
        />
      )}

      <OverlayDialog
        open={createTeamDialogOpen}
        title="Crear nuevo equipo"
        variant="sheet"
        onClose={() => setCreateTeamDialogOpen(false)}
      >
        <p className="field-help" style={{ marginBottom: 'var(--space-3)' }}>
          Serás el administrador inicial y podrás invitar a tus integrantes con un enlace.
        </p>
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!authService || !newRemoteTeamName.trim()) return;
            setCreatingTeamBusy(true);
            setError(null);
            try {
              const created = await authService.createRemoteTeamAndSelect(gateway, isOnline, {
                nombre: newRemoteTeamName,
              });
              setNewRemoteTeamName('');
              setCreateTeamDialogOpen(false);
              if (onTeamGovernanceUpdated) await onTeamGovernanceUpdated();
              if (onSelectTeam) await onSelectTeam(created.team.id);
              setStatusMessage(`Equipo "${created.team.nombre}" creado.`);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'No se pudo crear el equipo.');
            } finally {
              setCreatingTeamBusy(false);
            }
          }}
          noValidate
        >
          <TextField
            id="team-page-create-name"
            label="Nombre del equipo"
            required
            type="text"
            value={newRemoteTeamName}
            onChange={(e) => setNewRemoteTeamName(e.target.value)}
            placeholder="Ej. Alabanza Domingo"
          />
          <div className="form-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateTeamDialogOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={!isOnline || creatingTeamBusy}>
              {creatingTeamBusy ? 'Creando…' : 'Crear equipo'}
            </Button>
          </div>
        </form>
      </OverlayDialog>
    </div>
  );
};
