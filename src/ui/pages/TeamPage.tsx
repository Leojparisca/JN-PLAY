import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createAuthAndGovernanceService,
} from '../../application/authAndGovernanceService';
import {
  InstrumentCount,
  createTeamService,
} from '../../application/teamService';
import {
  formatDisplayDate,
} from '../../domain/agendaDates';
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

import {
  canPerformPermissionAction,
} from '../../domain/permissions';
import {
  validateMemberInput,
  validatePerfilMusicalInput,
} from '../../domain/teamAndServiceValidation';
import {
  MemberAssignmentSummary,
} from '../../infrastructure/idb/teamAndServiceRepository';
import {
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
  TeamGovernanceSnapshot,
} from '../../infrastructure/remote/backendGateway';
import {
  TeamInviteDialog,
} from '../components/TeamInviteDialog';
import {
  TeamActivityPanel,
} from '../components/TeamActivityPanel';
import {
  DEFAULT_DB_NAME,
} from '../../infrastructure/idb/db';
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
  SectionHeader,
  SelectField,
  Surface,
  SwitchControl,
  TextField,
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

  const hasLoadedRef = useRef(false);

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setMembers([]);
      return;
    }
    try {
      if (!hasLoadedRef.current) setLoading(true);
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
      hasLoadedRef.current = true;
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
        if (!hasLoadedRef.current) setLoading(true);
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
      <div className="jn-team-header">
        <h1 className="jn-team-header-title">Equipo</h1>
        <div className="jn-team-header-actions">
          {canAdminTeam && (
            <button
              type="button"
              className="jn-team-invite-btn"
              aria-label="Invitar integrante"
              disabled={!isOnline}
              onClick={() => {
                setError(null);
                setInviteDialogOpen(true);
              }}
            >
              <AppIcon name="link" size={15} />
              <span>Invitar</span>
            </button>
          )}
          {canManageRoster && (
            <button
              type="button"
              className="jn-team-icon-btn"
              aria-label="+ Nuevo integrante"
              title="Nuevo integrante"
              onClick={() => {
                resetMemberForm();
                setError(null);
                setStatusMessage(null);
                setView({ mode: 'create' });
              }}
            >
              <AppIcon name="add" size={18} />
            </button>
          )}
        </div>
      </div>

      {(canAdminTeam || (activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol))) && (
        <div className="jn-seg-tabs" role="tablist" aria-label="Secciones de equipo">
          <button
            type="button"
            role="tab"
            aria-selected={teamTab === 'integrantes'}
            className={`jn-seg-tab${teamTab === 'integrantes' ? ' jn-seg-tab--active' : ''}`}
            onClick={() => setTeamTab('integrantes')}
          >
            <span>Integrantes</span>
            <span className="jn-seg-tab-count">{members.length}</span>
          </button>
          {activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol) && (
            <button
              type="button"
              role="tab"
              aria-selected={teamTab === 'resumen'}
              className={`jn-seg-tab${teamTab === 'resumen' ? ' jn-seg-tab--active' : ''}`}
              onClick={() => setTeamTab('resumen')}
            >
              <span>Resumen</span>
            </button>
          )}
          {canAdminTeam && (
            <button
              type="button"
              role="tab"
              aria-selected={teamTab === 'invitar'}
              aria-label={`Invitar y solicitudes (${pendingJoinRequests.length})`}
              className={`jn-seg-tab${teamTab === 'invitar' ? ' jn-seg-tab--active' : ''}`}
              onClick={() => setTeamTab('invitar')}
            >
              <span>Solicitudes</span>
              {pendingJoinRequests.length > 0 && (
                <span className="jn-seg-tab-count">{pendingJoinRequests.length}</span>
              )}
            </button>
          )}
        </div>
      )}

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

      {teamTab === 'resumen' && activeRemoteMembership && isLeadershipRole(activeRemoteMembership.rol) && (
        <TeamActivityPanel
          dbName={dbName}
          member={activeRemoteMembership}
          services={services}
          mode="summary"
          onChanged={onPendingChange}
        />
      )}

      {teamTab === 'integrantes' && (
        <>
          <div className="jn-team-bento">
            <div className="jn-team-bento-top">
              <div>
                <span className="jn-team-bento-kicker">Equipo activo</span>
                <h2 className="jn-team-bento-title">{activeTeam.nombre}</h2>
                {activeTeam.descripcion && (
                  <p className="jn-team-bento-sub">{activeTeam.descripcion}</p>
                )}
              </div>
              <div className="jn-team-bento-stat">
                <span className="jn-team-bento-num">{summary.totalActive}</span>
                <span className="jn-team-bento-unit">
                  {summary.totalActive === 1 ? 'integrante' : 'integrantes'}
                </span>
              </div>
            </div>

            {remoteTeams.length > 1 && onSelectTeam && (
              <select
                id="team-page-switcher"
                aria-label="Cambiar de equipo"
                className="jn-team-switcher-on-bento"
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
              </select>
            )}

            {summary.instruments.length > 0 && (
              <div className="jn-team-bento-chips" aria-label="Resumen de instrumentos del equipo">
                {summary.instruments.map((item) => (
                  <span key={item.instrumento} className="jn-team-bento-chip">
                    {item.instrumento} · {item.cantidad}
                  </span>
                ))}
              </div>
            )}

            {session && gateway && (
              <div className="jn-team-bento-foot">
                <button
                  type="button"
                  className="jn-team-bento-link"
                  disabled={!isOnline}
                  onClick={() => setCreateTeamDialogOpen(true)}
                >
                  + Crear otro equipo
                </button>
                {onOpenAccount && (
                  <button
                    type="button"
                    className="jn-team-bento-link"
                    onClick={onOpenAccount}
                  >
                    Mi cuenta →
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="jn-team-toolbar">
            <div className="jn-team-search-row">
              <div className="jn-team-search-pill">
                <AppIcon name="search" size={16} />
                <input
                  id="team-search"
                  type="search"
                  className="jn-team-search-input"
                  aria-label="Buscar integrante"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar integrante o instrumento..."
                />
                {query && (
                  <button
                    type="button"
                    className="jn-team-search-clear"
                    aria-label="Limpiar búsqueda"
                    onClick={() => setQuery('')}
                  >
                    <AppIcon name="close" size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className={`jn-team-icon-btn${includeArchived ? ' jn-team-icon-btn--active' : ''}`}
                aria-label="Mostrar archivados"
                aria-pressed={includeArchived}
                title={includeArchived ? 'Ocultar archivados' : 'Mostrar archivados'}
                onClick={() => setIncludeArchived((v) => !v)}
              >
                <AppIcon name="archive" size={17} />
              </button>
            </div>

            {summary.instruments.length > 0 && (
              <div className="jn-team-filter-chips" role="group" aria-label="Filtrar instrumento / función">
                <button
                  type="button"
                  className={`jn-team-filter-chip${instrumentFilter === '' ? ' jn-team-filter-chip--active' : ''}`}
                  onClick={() => setInstrumentFilter('')}
                >
                  Todos
                </button>
                {summary.instruments.map((item) => {
                  const active = instrumentFilter.toLowerCase() === item.instrumento.toLowerCase();
                  return (
                    <button
                      key={item.instrumento}
                      type="button"
                      className={`jn-team-filter-chip${active ? ' jn-team-filter-chip--active' : ''}`}
                      onClick={() => setInstrumentFilter(active ? '' : item.instrumento)}
                    >
                      {item.instrumento}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <span className="jn-micro-label">Integrantes</span>

          {loading ? (
            <LoadingState label="Cargando integrantes…" />
          ) : members.length === 0 ? (
            <EmptyState
              title="No hay integrantes registrados"
              description="Registra integrantes localmente y asigna sus instrumentos o funciones musicales."
            />
          ) : (
            <ul className="jn-editorial-list" aria-label="Listado de integrantes">
              {members.map(({ user, membership, perfiles }) => {
                const isArchived =
                  membership.estado === 'retirada' || membership.estado === 'revocada';
                const roleLabel = isArchived
                  ? 'Archivado'
                  : membership.estado === 'pendiente'
                    ? 'Pendiente'
                    : membership.rol
                      ? getHumanRoleLabel(membership.rol)
                      : 'Sin cuenta';
                const roleDotClass = isArchived
                  ? 'jn-role-dot--danger'
                  : membership.estado === 'pendiente'
                    ? 'jn-role-dot--warning'
                    : membership.rol === 'administrador'
                      ? 'jn-role-dot--admin'
                      : 'jn-role-dot--success';
                const instrumentsLine =
                  perfiles.length > 0
                    ? perfiles
                        .map((p) => (p.funcion ? `${p.instrumento} (${p.funcion})` : p.instrumento))
                        .join(' · ')
                    : 'Sin perfil musical registrado';

                return (
                  <li key={membership.id} className="jn-member-tile">
                    <button
                      type="button"
                      className="jn-member-tile-btn"
                      onClick={() => {
                        setStatusMessage(null);
                        setShowProfileForm(false);
                        void loadMemberDetail(membership.id);
                        setView({ mode: 'detail', membershipId: membership.id });
                      }}
                    >
                      <UserAvatar
                        name={user.nombre}
                        avatarUrl={user.avatar_url ?? user.imagen_perfil}
                        gateway={gateway}
                        online={isOnline}
                        size="md"
                      />
                      <div className="jn-member-tile-main">
                        <div className="jn-member-tile-row">
                          <span className="jn-member-tile-name">{user.nombre}</span>
                          <span className={`jn-role-dot ${roleDotClass}`}>{roleLabel}</span>
                        </div>
                        <span className="jn-member-tile-meta">{instrumentsLine}</span>
                      </div>
                      <AppIcon name="chevron_right" size={18} style={{ color: 'var(--text-muted)' }} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {canAdminTeam && teamTab === 'invitar' && (
        <div className="form-stack">
          <div className="jn-team-bento">
            <div className="jn-team-bento-top">
              <div>
                <span className="jn-team-bento-kicker">Invitaciones</span>
                <h2 className="jn-team-bento-title">Solicitudes pendientes</h2>
                <p className="jn-team-bento-sub">
                  Aprueba a quienes usaron tu enlace y asigna su rol.
                </p>
              </div>
              <div className="jn-team-bento-stat">
                <span className="jn-team-bento-num">{pendingJoinRequests.length}</span>
                <span className="jn-team-bento-unit">
                  {pendingJoinRequests.length === 1 ? 'pendiente' : 'pendientes'}
                </span>
              </div>
            </div>
            <div className="jn-team-bento-foot">
              <button
                type="button"
                className="jn-team-bento-link"
                disabled={!isOnline}
                onClick={() => {
                  setError(null);
                  setInviteDialogOpen(true);
                }}
              >
                + Generar enlace
              </button>
              <button
                type="button"
                className="jn-team-bento-link"
                disabled={!isOnline || governanceLoading}
                onClick={() => void loadGovernance()}
              >
                {governanceLoading ? 'Actualizando…' : 'Actualizar →'}
              </button>
            </div>
          </div>

          <span className="jn-micro-label">Solicitudes</span>

          {pendingJoinRequests.length === 0 && activeInvitations.length === 0 && !governanceLoading && (
            <p className="jn-empty-tile">
              No hay solicitudes pendientes. Toca <strong>Invitar</strong> para compartir un enlace con tu equipo.
            </p>
          )}

          {pendingJoinRequests.length > 0 && (
            <ul className="jn-editorial-list" aria-label="Solicitudes pendientes de aprobación">
              {pendingJoinRequests.map(({ request, solicitante_nombre, solicitante_email }) => {
                const linkedInvitation =
                  activeInvitations.find((i) => i.id === request.invitation_id) ??
                  governanceData?.invitations.find((i) => i.id === request.invitation_id);
                const selectedRol =
                  reviewRoleByReq[request.id] ??
                  normalizeTeamRole(linkedInvitation?.rol_sugerido) ??
                  'musico';
                const requestDate = formatDisplayDate(request.created_at.slice(0, 10));
                return (
                  <li key={request.id} className="jn-request-tile">
                    <div className="jn-summary-tile-top">
                      <span className="initial-avatar">
                        {solicitante_nombre.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="jn-member-tile-main">
                        <span className="jn-member-tile-name">{solicitante_nombre}</span>
                        <span className="jn-member-tile-meta">
                          {request.invitation_id ? 'Enlace de invitación' : 'Solicitud directa'}
                          {' · '}
                          {requestDate}
                          {solicitante_email ? ` · ${solicitante_email}` : ''}
                        </span>
                      </div>
                    </div>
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
                              `${solicitante_nombre} ahora forma parte del equipo como ${getHumanRoleLabel(selectedRol)}.`,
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
                  </li>
                );
              })}
            </ul>
          )}

          {activeInvitations.length > 0 && (
            <details>
              <summary className="jn-micro-label" style={{ cursor: 'pointer' }}>
                Enlaces activos ({activeInvitations.length})
              </summary>
              <ul className="jn-editorial-list" aria-label="Invitaciones activas" style={{ marginTop: 'var(--space-2)' }}>
                {activeInvitations.map((inv) => (
                  <li key={inv.id} className="jn-request-tile">
                    <div className="jn-summary-tile-top">
                      <div className="jn-member-tile-main">
                        <span className="jn-member-tile-name">
                          Rol sugerido: {getHumanRoleLabel(inv.rol_sugerido)}
                        </span>
                        <span className="jn-member-tile-meta">
                          Válida hasta {formatDisplayDate(inv.expira_en.slice(0, 10))}
                          {inv.email_destino ? ` · Para ${inv.email_destino}` : ' · Enlace abierto'}
                        </span>
                      </div>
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
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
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
