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
        <form
          className="panel-card form-stack"
          onSubmit={(e) => void handleSaveMember(e, isEdit ? view.membershipId : undefined)}
          noValidate
        >
          <div className="panel-header">
            <h2>{isEdit ? 'Editar integrante local' : 'Nuevo integrante local'}</h2>
          </div>

          <p className="field-help">
            Este registro es local en el dispositivo (sin cuenta autenticada ni verificación en
            servidor). Los perfiles musicales se registran por separado y no otorgan permisos de
            administración.
          </p>

          {error && (
            <div className="alert-rojo form-alert" role="alert">
              {error}
            </div>
          )}

          <div className="form-field">
            <label htmlFor="member-nombre">Nombre completo *</label>
            <input
              id="member-nombre"
              type="text"
              className="input-control"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. María Pérez"
              required
            />
          </div>

          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="member-email">Correo electrónico (opcional, privado)</label>
              <input
                id="member-email"
                type="email"
                className="input-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@ejemplo.com"
              />
            </div>

            <div className="form-field">
              <label htmlFor="member-telefono">Teléfono (opcional, privado)</label>
              <input
                id="member-telefono"
                type="tel"
                className="input-control"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="+1 555 0100"
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn-primario">
              {isEdit ? 'Guardar cambios' : 'Registrar integrante'}
            </button>
            <button
              type="button"
              className="btn-secundario"
              onClick={() => {
                setError(null);
                setView(isEdit ? { mode: 'detail', membershipId: view.membershipId } : { mode: 'list' });
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (view.mode === 'detail') {
    if (!selectedMember || selectedMember.membership.id !== view.membershipId) {
      return (
        <div className="page-stack">
          <div className="panel-card" role="status">
            Cargando perfil del integrante…
          </div>
        </div>
      );
    }

    const isArchived =
      selectedMember.membership.estado === 'retirada' ||
      selectedMember.membership.estado === 'revocada';

    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => setView({ mode: 'list' })}
          >
            ← Volver al equipo
          </button>
          <div className="detail-actions">
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => {
                setError(null);
                setView({ mode: 'edit', membershipId: selectedMember.membership.id });
              }}
            >
              Editar datos
            </button>
            <button
              type="button"
              className={isArchived ? 'btn-primario btn-compact' : 'btn-peligro btn-compact'}
              onClick={() =>
                void handleToggleArchive(selectedMember.membership.id, !isArchived)
              }
            >
              {isArchived ? 'Reactivar registro' : 'Archivar registro'}
            </button>
          </div>
        </div>

        {error && (
          <div className="alert-rojo form-alert" role="alert">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="alert-azul form-alert" role="status">
            {statusMessage}
          </div>
        )}

        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h1>{selectedMember.user.nombre}</h1>
              <p className="page-subtitle">
                {selectedMember.user.es_registro_local
                  ? 'Registro local · Sin cuenta verificada'
                  : 'Cuenta verificada'}
              </p>
            </div>
            <div className="badge-row">
              <span className={isArchived ? 'badge-rojo' : 'badge-local'}>
                {isArchived ? 'Archivado / retirado' : `Estado: ${selectedMember.membership.estado}`}
              </span>
              <span className="meta-pill">
                Rol de autorización:{' '}
                {selectedMember.membership.rol ??
                  (activeRemoteMembership ? 'Sin rol asignado' : 'Sin asignar (Fase 4)')}
              </span>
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
        </section>

        {authService &&
          gateway &&
          canPerformPermissionAction('team:manage_members', {
            membership: activeRemoteMembership,
          }) && (
            <section className="panel-card">
              <h2>Gobernanza remota de membresía (Administrador en línea)</h2>
              <div className="form-grid-3">
                  <div className="form-field">
                    <label htmlFor="gov-role-select">Rol asignado</label>
                    <select
                      id="gov-role-select"
                      className="input-control"
                      value={govRole}
                      onChange={(e) => setGovRole(e.target.value as TeamRole)}
                    >
                      {TEAM_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="gov-state-select">Estado de membresía</label>
                    <select
                      id="gov-state-select"
                      className="input-control"
                      value={govState}
                      onChange={(e) => setGovState(e.target.value as MembershipState)}
                    >
                      <option value="activa">activa</option>
                      <option value="suspendida">suspendida</option>
                      <option value="revocada">revocada</option>
                      <option value="retirada">retirada</option>
                    </select>
                  </div>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn-primario btn-compact"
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
                    </button>
                  </div>
                </div>

                {selectedMember.membership.origen === 'registro_local' && (
                  <div className="form-grid-3 sub-form">
                    <div className="form-field">
                      <label htmlFor="link-verif-email">Vincular correo verificado</label>
                      <input
                        id="link-verif-email"
                        type="email"
                        className="input-control"
                        value={linkEmail}
                        onChange={(e) => setLinkEmail(e.target.value)}
                        placeholder="integrante@iglesia.org"
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="link-verif-role">Rol inicial tras vincular</label>
                      <select
                        id="link-verif-role"
                        className="input-control"
                        value={linkRole}
                        onChange={(e) => setLinkRole(e.target.value as TeamRole)}
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn-secundario btn-compact"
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
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h2>Perfiles musicales ({selectedMember.perfiles.length})</h2>
              <p className="field-help">
                Los instrumentos y habilidades son independientes de los roles de permiso.
              </p>
            </div>
            <button
              type="button"
              className="btn-primario btn-compact"
              onClick={() => {
                resetProfileForm();
                setShowProfileForm((v) => !v);
              }}
            >
              {showProfileForm ? 'Cerrar' : '+ Añadir perfil musical'}
            </button>
          </div>

          {showProfileForm && (
            <form className="form-stack sub-form" onSubmit={handleSaveProfile} noValidate>
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="profile-instrumento">Instrumento / Voz *</label>
                  <input
                    id="profile-instrumento"
                    type="text"
                    className="input-control"
                    value={instrumento}
                    onChange={(e) => setInstrumento(e.target.value)}
                    placeholder="Ej. Guitarra eléctrica, Piano, Voz"
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="profile-funcion">Función musical</label>
                  <input
                    id="profile-funcion"
                    type="text"
                    className="input-control"
                    value={funcion}
                    onChange={(e) => setFuncion(e.target.value)}
                    placeholder="Ej. Vocalista principal, Guitarra líder"
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="profile-nivel">Nivel de habilidad</label>
                  <select
                    id="profile-nivel"
                    className="input-control"
                    value={habilidadNivel}
                    onChange={(e) => setHabilidadNivel(e.target.value as SkillLevel)}
                  >
                    {SKILL_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {SKILL_LABELS[lvl]}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={esPrincipal}
                    onChange={(e) => setEsPrincipal(e.target.checked)}
                  />
                  Función principal en el equipo
                </label>
              </div>

              <div className="form-field">
                <label htmlFor="profile-notas">Notas musicales</label>
                <input
                  id="profile-notas"
                  type="text"
                  className="input-control"
                  value={notasPerfil}
                  onChange={(e) => setNotasPerfil(e.target.value)}
                />
              </div>

              <div className="form-actions">
                <button type="submit" className="btn-primario btn-compact">
                  {editingProfileId ? 'Actualizar perfil' : 'Guardar perfil musical'}
                </button>
              </div>
            </form>
          )}

          {selectedMember.perfiles.length === 0 ? (
            <p className="empty-hint">
              Aún no tiene instrumentos o funciones musicales registradas en este equipo.
            </p>
          ) : (
            <ul className="song-list" aria-label="Perfiles musicales del integrante">
              {selectedMember.perfiles.map((p) => (
                <li key={p.id} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>
                        {p.instrumento}
                        {p.funcion ? ` · ${p.funcion}` : ''}
                      </strong>
                      <p className="field-help">
                        {p.habilidad_nivel ? `Nivel: ${SKILL_LABELS[p.habilidad_nivel]}` : ''}
                        {p.es_principal ? ' · Principal' : ''}
                      </p>
                      {p.notas && <p className="arrangement-notes">{p.notas}</p>}
                    </div>
                    <div className="detail-actions">
                      <button
                        type="button"
                        className="btn-secundario btn-compact"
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
                      </button>
                      <button
                        type="button"
                        className="btn-peligro btn-compact"
                        onClick={() => void handleDeleteProfile(p.id)}
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel-card">
          <h2>Asignaciones e historial de participación ({memberAssignments.length})</h2>
          {memberAssignments.length === 0 ? (
            <p className="empty-hint">Este integrante aún no tiene asignaciones registradas.</p>
          ) : (
            <ul className="song-list" aria-label="Asignaciones del integrante">
              {memberAssignments.map(({ assignment, service, participations, vigente }) => (
                <li key={assignment.id} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>
                        {service.titulo} · {assignment.funcion_musical}
                      </strong>
                      <p className="field-help">
                        {formatDisplayDate(service.fecha)} · {service.hora_inicio}
                      </p>
                      {vigente && (
                        <p className="field-help">
                          Última respuesta: <strong>{vigente.respuesta}</strong>
                          {vigente.comentario ? ` (${vigente.comentario})` : ''} · Historial:{' '}
                          {participations.length}
                        </p>
                      )}
                    </div>
                    <span
                      className={
                        service.estado === 'cancelado' || assignment.estado === 'rechazada'
                          ? 'badge-rojo'
                          : 'badge-local'
                      }
                    >
                      {service.estado === 'cancelado'
                        ? 'Servicio cancelado (no vigente)'
                        : assignment.estado}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Equipo</h1>
          <p className="page-subtitle">Equipo local · Sin autenticación remota</p>
        </div>
        <button
          type="button"
          className="btn-primario"
          onClick={() => {
            resetMemberForm();
            setError(null);
            setStatusMessage(null);
            setView({ mode: 'create' });
          }}
        >
          + Nuevo integrante
        </button>
      </header>

      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2>{activeTeam.nombre}</h2>
            {activeTeam.descripcion && <p className="page-subtitle">{activeTeam.descripcion}</p>}
          </div>
          <span className="badge-local">{summary.totalActive} registros locales</span>
        </div>

        {summary.instruments.length > 0 && (
          <div className="tag-list" aria-label="Resumen de instrumentos del equipo">
            {summary.instruments.map((item) => (
              <span key={item.instrumento} className="meta-pill">
                {item.instrumento}: {item.cantidad}
              </span>
            ))}
          </div>
        )}
        <p className="field-help">
          Los registros de integrantes se guardan únicamente en IndexedDB de este navegador. Las
          invitaciones, aprobación de solicitudes y roles de permiso estarán disponibles en la Fase 4.
        </p>
      </section>

      <section className="panel-card search-bar-card">
        <div className="search-controls">
          <div className="form-field search-input-wrap">
            <label htmlFor="team-search">Buscar integrante</label>
            <input
              id="team-search"
              type="search"
              className="input-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nombre, correo o instrumento..."
            />
          </div>
          <div className="form-field">
            <label htmlFor="team-inst-filter">Filtrar instrumento / función</label>
            <input
              id="team-inst-filter"
              type="text"
              className="input-control"
              value={instrumentFilter}
              onChange={(e) => setInstrumentFilter(e.target.value)}
              placeholder="Ej. Guitarra, Piano"
            />
          </div>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Mostrar archivados
          </label>
        </div>
      </section>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="alert-azul form-alert" role="status">
          {statusMessage}
        </div>
      )}

      {loading ? (
        <div className="panel-card" role="status">
          Cargando integrantes desde IndexedDB…
        </div>
      ) : members.length === 0 ? (
        <div className="panel-card empty-state">
          <h2>No hay integrantes registrados</h2>
          <p className="empty-hint">
            Registra integrantes localmente y asigna sus instrumentos o funciones musicales.
          </p>
        </div>
      ) : (
        <ul className="song-list" aria-label="Listado de integrantes">
          {members.map(({ user, membership, perfiles }) => {
            const isArchived =
              membership.estado === 'retirada' || membership.estado === 'revocada';
            return (
              <li key={membership.id} className="song-card">
                <button
                  type="button"
                  className="song-card-trigger"
                  onClick={() => {
                    setStatusMessage(null);
                    setShowProfileForm(false);
                    void loadMemberDetail(membership.id);
                    setView({ mode: 'detail', membershipId: membership.id });
                  }}
                >
                  <div>
                    <h3>{user.nombre}</h3>
                    {perfiles.length > 0 ? (
                      <div className="tag-list" style={{ marginTop: '0.35rem' }}>
                        {perfiles.map((p) => (
                          <span key={p.id} className="tag-pill">
                            {p.instrumento}
                            {p.funcion ? ` (${p.funcion})` : ''}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="field-help">Sin perfil musical registrado</p>
                    )}
                  </div>
                  <div className="song-card-meta">
                    <span className={isArchived ? 'badge-rojo' : 'badge-local'}>
                      {isArchived ? 'Archivado' : 'Registro local'}
                    </span>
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
