import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import {
  ChangeProposal,
  Membership,
  PROPOSAL_CHANGE_TYPES,
  ProposalChangeType,
  Setlist,
  SetlistCollaborator,
  SetlistVersion,
  TeamMemberDetails,
} from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';

interface SetlistGovernancePanelProps {
  teamId: string;
  setlist: Setlist;
  versions: SetlistVersion[];
  members: TeamMemberDetails[];
  activeMembership: Membership | null;
  gateway: RemoteBackendGateway | null;
  isOnline: boolean;
  authService: ReturnType<typeof createAuthAndGovernanceService>;
  syncRepo: ReturnType<typeof createSyncAndResourceRepositories>;
  onUpdated: () => Promise<void>;
}

const CHANGE_TYPE_LABELS: Record<ProposalChangeType, string> = {
  agregar_cancion: 'Agregar canción',
  quitar_cancion: 'Quitar canción',
  reordenar: 'Reordenar',
  cambiar_arreglo: 'Cambiar arreglo',
  cambiar_tonalidad: 'Cambiar tonalidad',
  cambiar_bpm: 'Cambiar BPM',
  editar_notas: 'Editar notas',
  editar_metadatos: 'Editar metadatos',
};

export function SetlistGovernancePanel({
  teamId,
  setlist,
  versions,
  members,
  activeMembership,
  gateway,
  isOnline,
  authService,
  syncRepo,
  onUpdated,
}: SetlistGovernancePanelProps) {
  const [collaborators, setCollaborators] = useState<SetlistCollaborator[]>([]);
  const [proposals, setProposals] = useState<ChangeProposal[]>([]);
  const [collabMemId, setCollabMemId] = useState('');
  const [collabAccess, setCollabAccess] = useState<'proponer_cambios' | 'editar_borrador'>(
    'proponer_cambios',
  );
  const [propType, setPropType] = useState<ProposalChangeType>('editar_notas');
  const [propDetail, setPropDetail] = useState('');
  const [propComment, setPropComment] = useState('');
  const [publishVersionId, setPublishVersionId] = useState('');
  const [publishNotes, setPublishNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadGovernanceData = useCallback(async () => {
    const [cols, props] = await Promise.all([
      syncRepo.listCollaborators(setlist.id),
      syncRepo.listProposals(setlist.id, teamId),
    ]);
    setCollaborators(cols);
    setProposals(props);
  }, [setlist.id, syncRepo, teamId]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  useEffect(() => {
    if (!collabMemId && members.length > 0) {
      setCollabMemId(members[0].membership.id);
    }
  }, [collabMemId, members]);

  useEffect(() => {
    if (!publishVersionId && versions.length > 0) {
      setPublishVersionId(versions[0].id);
    }
  }, [publishVersionId, versions]);

  const myCollab =
    activeMembership
      ? collaborators.find(
          (c) => c.membership_id === activeMembership.id && c.estado === 'activo',
        ) ?? null
      : null;

  const canManageCollabs = canPerformPermissionAction('setlist:manage_collaborators', {
    membership: activeMembership,
  });
  const canPropose = canPerformPermissionAction('setlist:propose_change', {
    membership: activeMembership,
    collaborator: myCollab,
  });
  const canPublishOfficial = canPerformPermissionAction('setlist:publish_official', {
    membership: activeMembership,
  });

  const memberNameById = new Map(members.map((m) => [m.membership.id, m.user.nombre]));

  async function handleGrantCollaborator(e: FormEvent) {
    e.preventDefault();
    if (!gateway || !isOnline || !collabMemId) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const granted = await gateway.grantCollaborator({
        setlist_id: setlist.id,
        team_id: teamId,
        membership_id: collabMemId,
        nivel_acceso: collabAccess,
      });
      await syncRepo.putCollaborator(granted);
      await loadGovernanceData();
      setMessage('Colaborador autorizado en línea.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo autorizar al colaborador.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeCollaborator(collabId: string) {
    if (!gateway || !isOnline) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await gateway.revokeCollaborator(collabId, teamId);
      const existing = collaborators.find((c) => c.id === collabId);
      if (existing) {
        await syncRepo.putCollaborator({
          ...existing,
          estado: 'revocado',
          revoked_at: new Date().toISOString(),
        });
      }
      await loadGovernanceData();
      setMessage('Colaboración revocada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo revocar al colaborador.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateProposal(e: FormEvent) {
    e.preventDefault();
    if (!activeMembership) return;
    setError(null);
    setMessage(null);
    if (!propDetail.trim()) {
      setError('Describe el cambio propuesto antes de enviarlo.');
      return;
    }
    setBusy(true);
    try {
      await authService.createChangeProposal({
        setlistId: setlist.id,
        teamId,
        revisionBorradorBase: setlist.revision_borrador,
        actorMembership: activeMembership,
        collaborator: myCollab,
        tipoCambio: propType,
        elementoObjetivoTipo: 'setlist',
        elementoObjetivoId: null,
        valorPropuesto: { resumen: propDetail.trim() },
        comentarioAutor: propComment,
      });
      setPropDetail('');
      setPropComment('');
      await Promise.all([loadGovernanceData(), onUpdated()]);
      setMessage('Propuesta de cambio guardada y encolada para sincronización.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la propuesta.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewProposal(proposal: ChangeProposal, approve: boolean) {
    if (!activeMembership) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await authService.reviewChangeProposal(gateway, isOnline, {
        proposal,
        approve,
        actorMembership: activeMembership,
      });
      await Promise.all([loadGovernanceData(), onUpdated()]);
      setMessage(
        approve
          ? 'Propuesta aprobada oficialmente y auditada.'
          : 'Propuesta rechazada y registrada en el historial.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo revisar la propuesta.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishOfficial(e: FormEvent) {
    e.preventDefault();
    if (!activeMembership || !publishVersionId) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const published = await authService.publishSetlistOfficial(gateway, isOnline, {
        setlistId: setlist.id,
        teamId,
        localVersionId: publishVersionId,
        notasPublicacion: publishNotes,
        actorMembership: activeMembership,
      });
      setPublishNotes('');
      await onUpdated();
      setMessage(`Versión v${published.numero_version} publicada oficialmente en el servidor.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo publicar la versión oficial.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-card form-stack">
      <div className="panel-header">
        <div>
          <h2>Publicación oficial, colaboración y propuestas</h2>
          <p className="label-muted">
            Tu rol en equipo: <strong>{activeMembership?.rol ?? 'sin membresía activa'}</strong>
            {myCollab ? ` · Acceso setlist: ${myCollab.nivel_acceso}` : ''}
          </p>
        </div>
        {setlist.estado === 'publicado' && (
          <span className="badge-local">Publicado oficialmente</span>
        )}
      </div>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="alert-azul form-alert" role="status">
          {message}
        </div>
      )}

      {canPublishOfficial && setlist.estado !== 'archivado' && (
        <form className="sub-form form-stack" onSubmit={handlePublishOfficial}>
          <h3>Publicar versión oficial (Director musical · en línea)</h3>
          {versions.length === 0 ? (
            <p className="empty-hint">
              Congela primero una instantánea local desde la planificación para publicarla oficialmente.
            </p>
          ) : (
            <>
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="pub-ver-select">Instantánea base</label>
                  <select
                    id="pub-ver-select"
                    className="input-control"
                    value={publishVersionId}
                    onChange={(e) => setPublishVersionId(e.target.value)}
                  >
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.numero_version} · {v.estado_publicacion}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="pub-notes">Notas de publicación oficial</label>
                  <input
                    id="pub-notes"
                    className="input-control"
                    value={publishNotes}
                    onChange={(e) => setPublishNotes(e.target.value)}
                    placeholder="Ej. Aprobada para culto dominical"
                  />
                </div>
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-primario btn-compact"
                  disabled={busy || !gateway || !isOnline}
                >
                  Publicar versión oficial
                </button>
              </div>
            </>
          )}
        </form>
      )}

      <div className="sub-form form-stack">
        <h3>Colaboradores autorizados ({collaborators.filter((c) => c.estado === 'activo').length})</h3>
        {collaborators.filter((c) => c.estado === 'activo').length === 0 ? (
          <p className="empty-hint">Sin colaboradores delegados en este setlist.</p>
        ) : (
          <ul className="song-list">
            {collaborators
              .filter((c) => c.estado === 'activo')
              .map((col) => (
                <li key={col.id} className="surface-well">
                  <div className="panel-header">
                    <span>
                      <strong>{memberNameById.get(col.membership_id) ?? col.membership_id}</strong> ·{' '}
                      {col.nivel_acceso}
                    </span>
                    {canManageCollabs && (
                      <button
                        type="button"
                        className="btn-peligro btn-compact"
                        disabled={busy || !isOnline || !gateway}
                        onClick={() => void handleRevokeCollaborator(col.id)}
                      >
                        Revocar
                      </button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        )}

        {canManageCollabs && setlist.estado !== 'archivado' && (
          <form className="form-grid-3" onSubmit={handleGrantCollaborator}>
            <div className="form-field">
              <label htmlFor="collab-mem">Integrante</label>
              <select
                id="collab-mem"
                className="input-control"
                value={collabMemId}
                onChange={(e) => setCollabMemId(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.membership.id} value={m.membership.id}>
                    {m.user.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="collab-level">Nivel</label>
              <select
                id="collab-level"
                className="input-control"
                value={collabAccess}
                onChange={(e) =>
                  setCollabAccess(e.target.value as 'proponer_cambios' | 'editar_borrador')
                }
              >
                <option value="proponer_cambios">Proponer cambios</option>
                <option value="editar_borrador">Editar borrador</option>
              </select>
            </div>
            <div className="form-actions">
              <button
                type="submit"
                className="btn-secundario btn-compact"
                disabled={busy || !gateway || !isOnline || !collabMemId}
              >
                Autorizar colaborador
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="sub-form form-stack">
        <h3>Propuestas de cambio ({proposals.length})</h3>
        {canPropose && setlist.estado !== 'archivado' && (
          <form className="form-stack" onSubmit={handleCreateProposal}>
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="prop-type">Tipo de cambio</label>
                <select
                  id="prop-type"
                  className="input-control"
                  value={propType}
                  onChange={(e) => setPropType(e.target.value as ProposalChangeType)}
                >
                  {PROPOSAL_CHANGE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {CHANGE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="prop-detail">Cambio sugerido *</label>
                <input
                  id="prop-detail"
                  className="input-control"
                  value={propDetail}
                  onChange={(e) => setPropDetail(e.target.value)}
                  placeholder="Ej. Subir tono a G para el coro final"
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="prop-comment">Justificación (opcional)</label>
              <input
                id="prop-comment"
                className="input-control"
                value={propComment}
                onChange={(e) => setPropComment(e.target.value)}
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-secundario btn-compact" disabled={busy}>
                Enviar propuesta
              </button>
            </div>
          </form>
        )}

        {proposals.length === 0 ? (
          <p className="empty-hint">No hay propuestas registradas en este setlist.</p>
        ) : (
          <ul className="song-list">
            {proposals.map((prop) => {
              const isOwn = activeMembership?.id === prop.autor_membership_id;
              const canApproveThis = canPerformPermissionAction('setlist:approve_proposal', {
                membership: activeMembership,
                proposalAuthorMembershipId: prop.autor_membership_id,
                allowDirectorSelfApproval: false,
              });
              const canRejectThis = activeMembership?.rol === 'director_musical';
              return (
                <li key={prop.id} className="surface-well">
                  <div className="panel-header">
                    <strong>
                      {CHANGE_TYPE_LABELS[prop.tipo_cambio]} ·{' '}
                      {memberNameById.get(prop.autor_membership_id) ?? prop.autor_membership_id}
                    </strong>
                    <span className={prop.estado === 'aprobada' ? 'badge-local' : 'meta-pill'}>
                      {prop.estado}
                    </span>
                  </div>
                  <p className="field-help">
                    {JSON.stringify(prop.valor_propuesto)}
                    {prop.comentario_autor ? ` — ${prop.comentario_autor}` : ''}
                  </p>
                  {prop.estado === 'pendiente' && canRejectThis && (
                    <div className="detail-actions">
                      <button
                        type="button"
                        className="btn-primario btn-compact"
                        disabled={busy || !isOnline || !gateway || !canApproveThis}
                        title={
                          isOwn
                            ? 'La autoaprobación del Director musical está deshabilitada por seguridad.'
                            : undefined
                        }
                        onClick={() => void handleReviewProposal(prop, true)}
                      >
                        Aprobar
                      </button>
                      <button
                        type="button"
                        className="btn-peligro btn-compact"
                        disabled={busy || !isOnline || !gateway}
                        onClick={() => void handleReviewProposal(prop, false)}
                      >
                        Rechazar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
