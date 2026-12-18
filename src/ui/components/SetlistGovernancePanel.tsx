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
import {
  Button,
  Chip,
  FormSection,
  InlineNotice,
  ListRow,
  SectionHeader,
  SelectField,
  Surface,
  TextField,
} from '../design-system';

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
    <Surface variant="elevated" className="form-stack">
      <SectionHeader
        title="Publicación oficial, colaboración y propuestas"
        subtitle={`Tu rol en equipo: ${activeMembership?.rol ?? 'sin membresía activa'}${
          myCollab ? ` · Acceso setlist: ${myCollab.nivel_acceso}` : ''
        }`}
        action={
          setlist.estado === 'publicado' ? (
            <Chip tone="success">Publicado oficialmente</Chip>
          ) : undefined
        }
      />

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}
      {message && (
        <InlineNotice tone="info" role="status">
          {message}
        </InlineNotice>
      )}

      {canPublishOfficial && setlist.estado !== 'archivado' && (
        <FormSection title="Publicar versión oficial (Director musical · en línea)">
          <form className="form-stack" onSubmit={handlePublishOfficial}>
            {versions.length === 0 ? (
              <p className="empty-hint">
                Congela primero una instantánea local desde la planificación para publicarla oficialmente.
              </p>
            ) : (
              <>
                <div className="form-grid-2">
                  <SelectField
                    id="pub-ver-select"
                    label="Instantánea base"
                    value={publishVersionId}
                    onChange={(e) => setPublishVersionId(e.target.value)}
                  >
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.numero_version} · {v.estado_publicacion}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    id="pub-notes"
                    label="Notas de publicación oficial"
                    value={publishNotes}
                    onChange={(e) => setPublishNotes(e.target.value)}
                    placeholder="Ej. Aprobada para culto dominical"
                  />
                </div>
                <div className="form-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={busy || !gateway || !isOnline}
                  >
                    Publicar versión oficial
                  </Button>
                </div>
              </>
            )}
          </form>
        </FormSection>
      )}

      <FormSection
        title={`Colaboradores autorizados (${collaborators.filter((c) => c.estado === 'activo').length})`}
      >
        {collaborators.filter((c) => c.estado === 'activo').length === 0 ? (
          <p className="empty-hint">Sin colaboradores delegados en este setlist.</p>
        ) : (
          <ul className="mmw-list">
            {collaborators
              .filter((c) => c.estado === 'activo')
              .map((col) => (
                <ListRow
                  key={col.id}
                  title={memberNameById.get(col.membership_id) ?? col.membership_id}
                  subtitle={col.nivel_acceso}
                  trailing={
                    canManageCollabs ? (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busy || !isOnline || !gateway}
                        onClick={() => void handleRevokeCollaborator(col.id)}
                      >
                        Revocar
                      </Button>
                    ) : undefined
                  }
                />
              ))}
          </ul>
        )}

        {canManageCollabs && setlist.estado !== 'archivado' && (
          <form className="form-grid-3" onSubmit={handleGrantCollaborator}>
            <SelectField
              id="collab-mem"
              label="Integrante"
              value={collabMemId}
              onChange={(e) => setCollabMemId(e.target.value)}
            >
              {members.map((m) => (
                <option key={m.membership.id} value={m.membership.id}>
                  {m.user.nombre}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="collab-level"
              label="Nivel"
              value={collabAccess}
              onChange={(e) =>
                setCollabAccess(e.target.value as 'proponer_cambios' | 'editar_borrador')
              }
            >
              <option value="proponer_cambios">Proponer cambios</option>
              <option value="editar_borrador">Editar borrador</option>
            </SelectField>
            <div className="form-actions mmw-field-align-end">
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                disabled={busy || !gateway || !isOnline || !collabMemId}
              >
                Autorizar colaborador
              </Button>
            </div>
          </form>
        )}
      </FormSection>

      <FormSection title={`Propuestas de cambio (${proposals.length})`}>
        {canPropose && setlist.estado !== 'archivado' && (
          <form className="form-stack" onSubmit={handleCreateProposal}>
            <div className="form-grid-2">
              <SelectField
                id="prop-type"
                label="Tipo de cambio"
                value={propType}
                onChange={(e) => setPropType(e.target.value as ProposalChangeType)}
              >
                {PROPOSAL_CHANGE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CHANGE_TYPE_LABELS[t]}
                  </option>
                ))}
              </SelectField>
              <TextField
                id="prop-detail"
                label="Cambio sugerido"
                required
                value={propDetail}
                onChange={(e) => setPropDetail(e.target.value)}
                placeholder="Ej. Subir tono a G para el coro final"
              />
            </div>
            <TextField
              id="prop-comment"
              label="Justificación (opcional)"
              value={propComment}
              onChange={(e) => setPropComment(e.target.value)}
            />
            <div className="form-actions">
              <Button type="submit" variant="secondary" size="sm" disabled={busy}>
                Enviar propuesta
              </Button>
            </div>
          </form>
        )}

        {proposals.length === 0 ? (
          <p className="empty-hint">No hay propuestas registradas en este setlist.</p>
        ) : (
          <ul className="mmw-list">
            {proposals.map((prop) => {
              const isOwn = activeMembership?.id === prop.autor_membership_id;
              const canApproveThis = canPerformPermissionAction('setlist:approve_proposal', {
                membership: activeMembership,
                proposalAuthorMembershipId: prop.autor_membership_id,
                allowDirectorSelfApproval: false,
              });
              const canRejectThis = activeMembership?.rol === 'director_musical';
              return (
                <ListRow
                  key={prop.id}
                  title={`${CHANGE_TYPE_LABELS[prop.tipo_cambio]} · ${
                    memberNameById.get(prop.autor_membership_id) ?? prop.autor_membership_id
                  }`}
                  subtitle={`${JSON.stringify(prop.valor_propuesto)}${
                    prop.comentario_autor ? ` — ${prop.comentario_autor}` : ''
                  }`}
                  trailing={
                    <div className="detail-actions">
                      <Chip tone={prop.estado === 'aprobada' ? 'success' : 'neutral'}>
                        {prop.estado}
                      </Chip>
                      {prop.estado === 'pendiente' && canRejectThis && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busy || !isOnline || !gateway || !canApproveThis}
                            title={
                              isOwn
                                ? 'La autoaprobación del Director musical está deshabilitada por seguridad.'
                                : undefined
                            }
                            onClick={() => void handleReviewProposal(prop, true)}
                          >
                            Aprobar
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busy || !isOnline || !gateway}
                            onClick={() => void handleReviewProposal(prop, false)}
                          >
                            Rechazar
                          </Button>
                        </>
                      )}
                    </div>
                  }
                />
              );
            })}
          </ul>
        )}
      </FormSection>
    </Surface>
  );
}
