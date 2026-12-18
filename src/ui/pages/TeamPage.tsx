import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { InstrumentCount, createTeamService } from '../../application/teamService';
import { formatDisplayDate } from '../../domain/agendaDates';
import {
  Membership,
  MembershipState,
  SKILL_LEVELS,
  SkillLevel,
  TEAM_ROLES,
  Team,
  TeamMemberDetails,
  TeamRole,
} from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import { validateMemberInput, validatePerfilMusicalInput } from '../../domain/teamAndServiceValidation';
import { MemberAssignmentSummary } from '../../infrastructure/idb/teamAndServiceRepository';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  FormSection,
  InlineNotice,
  ListRow,
  LoadingState,
  PageHeader,
  SearchField,
  SectionHeader,
  SelectField,
  Surface,
  SwitchControl,
  TextField,
} from '../design-system';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

type TeamService = ReturnType<typeof createTeamService>;

type TeamViewMode =
  | { mode: 'list' }
  | { mode: 'create' }
  | { mode: 'detail'; membershipId: string }
  | { mode: 'edit'; membershipId: string };

interface TeamPageProps {
  activeTeam: Team | null;
  teamService: TeamService;
  authService?: ReturnType<typeof createAuthAndGovernanceService>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  activeRemoteMembership?: Membership | null;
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
  activeTeam,
  teamService,
  authService,
  gateway = null,
  isOnline = true,
  activeRemoteMembership = null,
  onPendingChange,
  onGoHome,
}: TeamPageProps) => {
  const [view, setView] = useState<TeamViewMode>({ mode: 'list' });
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
  const [govRole, setGovRole] = useState<TeamRole>('integrante');
  const [govState, setGovState] = useState<MembershipState>('activa');
  const [linkEmail, setLinkEmail] = useState('');
  const [linkRole, setLinkRole] = useState<TeamRole>('integrante');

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
        setGovRole(details.membership.rol ?? 'integrante');
        setGovState(details.membership.estado);
        setLinkEmail(details.user.email ?? '');
        setLinkRole(details.membership.rol ?? 'integrante');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar el perfil.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, teamService],
  );

  useEffect(() => {
    setView({ mode: 'list' });
    setSelectedMember(null);
  }, [activeTeam?.id]);

  useEffect(() => {
    if (view.mode === 'list') {
      void loadList();
    }
  }, [loadList, view.mode]);

  if (!activeTeam) {
    return (
      <div className="page-stack">
        <header className="page-header">
          <h1>Equipo</h1>
        </header>
        <section className="panel-card">
          <p className="empty-hint">
            Selecciona o crea un equipo local en Inicio para gestionar sus integrantes.
          </p>
          <button type="button" className="btn-primario" onClick={onGoHome}>
            Ir a Inicio
          </button>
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
            <Button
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
            </Button>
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
                  {isArchived ? 'Archivado / retirado' : `Estado: ${selectedMember.membership.estado}`}
                </Chip>
                <Chip>
                  Rol de autorización:{' '}
                  {selectedMember.membership.rol ??
                    (activeRemoteMembership ? 'Sin rol asignado' : 'Sin asignar (Fase 4)')}
                </Chip>
              </div>
            }
          />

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
                      {r}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id="gov-state-select"
                  label="Estado de membresía"
                  value={govState}
                  onChange={(e) => setGovState(e.target.value as MembershipState)}
                >
                  <option value="activa">activa</option>
                  <option value="suspendida">suspendida</option>
                  <option value="revocada">revocada</option>
                  <option value="retirada">retirada</option>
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
                        {r}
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
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  resetProfileForm();
                  setShowProfileForm((v) => !v);
                }}
              >
                {showProfileForm ? 'Cerrar' : '+ Añadir perfil musical'}
              </Button>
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
                  trailing={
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
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void handleDeleteProfile(p.id)}
                      >
                        Quitar
                      </Button>
                    </div>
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

  return (
    <div className="page-stack">
      <PageHeader
        title="Equipo"
        subtitle="Equipo local · Sin autenticación remota"
        action={
          <Button
            variant="primary"
            onClick={() => {
              resetMemberForm();
              setError(null);
              setStatusMessage(null);
              setView({ mode: 'create' });
            }}
          >
            + Nuevo integrante
          </Button>
        }
      />

      <Surface variant="spotlight">
        <SectionHeader
          title={activeTeam.nombre}
          subtitle={activeTeam.descripcion || undefined}
          action={
            <Chip tone="accent">
              <span className="num">
                {summary.totalActive}{' '}
                {summary.totalActive === 1 ? 'registro local' : 'registros locales'}
              </span>
            </Chip>
          }
        />

        {summary.instruments.length > 0 && (
          <div className="tag-list" aria-label="Resumen de instrumentos del equipo">
            {summary.instruments.map((item) => (
              <Chip key={item.instrumento} className="num">
                {item.instrumento}: {item.cantidad}
              </Chip>
            ))}
          </div>
        )}
        <p className="field-help">
          Los registros de integrantes se guardan únicamente en IndexedDB de este navegador. Las
          invitaciones y roles se sincronizan al conectar tu cuenta en Equipo remoto.
        </p>
      </Surface>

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

      {loading ? (
        <LoadingState label="Cargando integrantes desde IndexedDB…" />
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
                    <span
                      className={`st-avatar ${isArchived ? 'st-avatar--subtle' : 'st-avatar--accent'}`}
                      aria-hidden="true"
                    >
                      {getInitials(user.nombre)}
                    </span>
                    <div className="mmw-list-row-main">
                      <span className="mmw-list-row-title">{user.nombre}</span>
                      <div className="mmw-list-row-sub">
                        {perfiles.length > 0
                          ? perfiles
                              .map((p) => `${p.instrumento}${p.funcion ? ` (${p.funcion})` : ''}`)
                              .join(' · ')
                          : 'Sin perfil musical registrado'}
                      </div>
                    </div>
                  </div>
                  <div className="mmw-list-row-trailing">
                    <Chip tone={isArchived ? 'danger' : membership.rol ? 'success' : 'neutral'}>
                      {isArchived
                        ? 'Archivado'
                        : membership.rol ?? 'Registro local'}
                    </Chip>
                    <AppIcon name="chevron_right" size={18} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
