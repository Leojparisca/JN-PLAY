import {
  Membership,
  SetlistCollaborator,
  TeamRole,
} from './models';

export type PermissionAction =
  | 'team:read'
  | 'team:admin_config'
  | 'team:audit_read'
  | 'team:manage_members'
  | 'team:invite'
  | 'team:review_join_requests'
  | 'team:full_backup'
  | 'team:delete'
  | 'song:read'
  | 'song:write'
  | 'song:archive'
  | 'song:delete'
  | 'song:upload_resource'
  | 'setlist:read'
  | 'setlist:edit_draft'
  | 'setlist:propose_change'
  | 'setlist:approve_proposal'
  | 'setlist:publish_official'
  | 'setlist:restore_archived'
  | 'setlist:delete'
  | 'setlist:manage_collaborators'
  | 'service:read'
  | 'service:write'
  | 'service:delete'
  | 'service:assign'
  | 'attendance:read'
  | 'attendance:manage'
  | 'participation:respond_own'
  | 'profile:edit_own'
  | 'announcement:write'
  | 'sync:resolve_conflict';

export interface PermissionContext {
  membership: Pick<Membership, 'id' | 'team_id' | 'rol' | 'estado'> | null;
  targetMembershipId?: string;
  collaborator?: Pick<SetlistCollaborator, 'membership_id' | 'nivel_acceso' | 'estado'> | null;
  proposalAuthorMembershipId?: string;
  /**
   * Decisión pendiente en v0.2: mientras no se apruebe lo contrario, se mantiene
   * configuración conservadora que impide autoaprobación del Director musical.
   */
  allowDirectorSelfApproval?: boolean;
}

export function isActiveAuthorizedMembership(
  membership: Pick<Membership, 'rol' | 'estado'> | null | undefined,
): membership is Pick<Membership, 'rol' | 'estado'> & { rol: TeamRole; estado: 'activa' } {
  return Boolean(membership && membership.estado === 'activa' && membership.rol !== null);
}

/**
 * Espejo de dominio de la matriz de permisos v0.2 verificada por RLS/RPC en servidor.
 * Nota: la interfaz nunca sustituye la validación obligatoria en backend.
 */
export function canPerformPermissionAction(
  action: PermissionAction,
  ctx: PermissionContext,
): boolean {
  if (!isActiveAuthorizedMembership(ctx.membership)) {
    return false;
  }

  const role = ctx.membership.rol;
  const activeCollab =
    ctx.collaborator &&
    ctx.collaborator.membership_id === ctx.membership.id &&
    ctx.collaborator.estado === 'activo'
      ? ctx.collaborator
      : null;

  switch (action) {
    case 'attendance:manage':
      return role === 'administrador' || role === 'lider';
    case 'attendance:read':
      return role === 'administrador' || role === 'lider' || role === 'director_musical' ||
        ctx.targetMembershipId === ctx.membership.id;
    case 'team:read':
    case 'song:read':
    case 'setlist:read':
    case 'service:read':
      return true;

    case 'team:admin_config':
    case 'team:audit_read':
    case 'team:manage_members':
    case 'team:invite':
    case 'team:review_join_requests':
    case 'team:full_backup':
    case 'team:delete':
      return role === 'administrador';

    case 'song:write':
    case 'song:archive':
    case 'song:delete':
    case 'service:delete':
    case 'song:upload_resource':
    case 'service:write':
    case 'service:assign':
    case 'announcement:write':
    case 'sync:resolve_conflict':
    case 'setlist:manage_collaborators':
    case 'setlist:delete':
      return role === 'administrador' || role === 'director_musical';

    case 'setlist:edit_draft':
      return (
        role === 'administrador' || role === 'director_musical' || activeCollab?.nivel_acceso === 'editar_borrador'
      );

    case 'setlist:propose_change':
      return (
        role === 'director_musical' ||
        role === 'administrador' ||
        activeCollab?.nivel_acceso === 'proponer_cambios' ||
        activeCollab?.nivel_acceso === 'editar_borrador'
      );

    case 'setlist:approve_proposal': {
      if (role !== 'director_musical') return false;
      const allowSelf = ctx.allowDirectorSelfApproval ?? false;
      if (!allowSelf && ctx.proposalAuthorMembershipId === ctx.membership.id) {
        return false;
      }
      return true;
    }

    case 'setlist:publish_official':
      return role === 'administrador' || role === 'director_musical';

    case 'setlist:restore_archived':
      return role === 'administrador' || role === 'director_musical';

    case 'participation:respond_own':
    case 'profile:edit_own':
      return !ctx.targetMembershipId || ctx.targetMembershipId === ctx.membership.id;

    default:
      return false;
  }
}

export function canRemoveOrDemoteAdmin(
  memberships: ReadonlyArray<Pick<Membership, 'id' | 'rol' | 'estado'>>,
  targetMembershipId: string,
  nextRole: TeamRole | null,
  nextState: Membership['estado'],
): boolean {
  const target = memberships.find((m) => m.id === targetMembershipId);
  if (!target) return false;

  const isCurrentlyActiveAdmin = target.estado === 'activa' && target.rol === 'administrador';
  const remainsActiveAdmin = nextState === 'activa' && nextRole === 'administrador';

  if (!isCurrentlyActiveAdmin || remainsActiveAdmin) {
    return true;
  }

  const remainingActiveAdmins = memberships.filter(
    (m) => m.id !== targetMembershipId && m.estado === 'activa' && m.rol === 'administrador',
  );
  return remainingActiveAdmins.length > 0;
}
