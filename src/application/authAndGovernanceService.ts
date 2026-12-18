import {
  AuditLog,
  ChangeProposal,
  Invitation,
  JoinRequest,
  Membership,
  MembershipState,
  ProposalChangeType,
  ProposalDecisionEvent,
  Setlist,
  SetlistCollaborator,
  SetlistVersion,
  Team,
  TeamRole,
  User,
} from '../domain/models';
import {
  canPerformPermissionAction,
  canRemoveOrDemoteAdmin,
} from '../domain/permissions';
import {
  buildInvitationUrl,
  extractInvitationToken,
  generateSecureInvitationToken,
  sha256HexClient,
} from '../domain/syncAndConflict';
import {
  AuditRepository,
  BackupRepository,
} from '../infrastructure/idb/communicationsAndAuditRepository';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import { SetlistRepository, SetlistVersionRepository } from '../infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../infrastructure/idb/syncAndResourceRepository';
import { TeamRepository } from '../infrastructure/idb/repositories';
import {
  InvitationPreviewResult,
  LocalWorkspaceMigrationPayload,
  MyJoinRequestSummary,
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
  TeamGovernanceSnapshot,
} from '../infrastructure/remote/backendGateway';
import { DomainValidationError } from './workspaceService';

export function createAuthAndGovernanceService(deps: {
  teamRepo: TeamRepository;
  setlistRepo: SetlistRepository;
  setlistVersionRepo: SetlistVersionRepository;
  syncRepo: ReturnType<typeof createSyncAndResourceRepositories>;
  backupRepo: BackupRepository;
  auditRepo: AuditRepository;
}) {
  function requireOnlineGateway(
    gateway: RemoteBackendGateway | null,
    isOnline: boolean,
  ): RemoteBackendGateway {
    if (!isOnline) {
      throw new Error('Esta operación sensible exige conexión a Internet.');
    }
    if (!gateway) {
      throw new Error(
        'Backend remoto no configurado. Revisa VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en .env.local.',
      );
    }
    return gateway;
  }

  return {
    async getSession(gateway: RemoteBackendGateway | null): Promise<RemoteSessionInfo | null> {
      if (!gateway) return null;
      return gateway.getSession();
    },

    async signUp(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        nombre: string;
        email: string;
        password: string;
        pendingInviteToken?: string | null;
      },
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!input.nombre.trim()) {
        throw new DomainValidationError(['El nombre completo es obligatorio.']);
      }
      if (!input.email.includes('@')) {
        throw new DomainValidationError(['Ingresa un correo electrónico válido.']);
      }
      if (input.password.length < 8) {
        throw new DomainValidationError(['La contraseña debe tener al menos 8 caracteres.']);
      }
      const cleanToken = input.pendingInviteToken ? extractInvitationToken(input.pendingInviteToken) : '';
      const emailRedirectTo = cleanToken
        ? buildInvitationUrl(cleanToken)
        : typeof window !== 'undefined' && window.location
          ? window.location.origin + (window.location.pathname || '/')
          : undefined;
      return gw.signUp({
        nombre: input.nombre,
        email: input.email,
        password: input.password,
        emailRedirectTo,
      });
    },

    async signIn(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: { email: string; password: string },
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!input.email.trim() || !input.password) {
        throw new DomainValidationError(['Correo y contraseña obligatorios.']);
      }
      return gw.signIn(input);
    },

    async signOut(gateway: RemoteBackendGateway | null): Promise<void> {
      if (!gateway) return;
      await gateway.signOut();
    },

    async requestPasswordReset(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      email: string,
    ): Promise<void> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!email.includes('@')) {
        throw new DomainValidationError(['Ingresa el correo de tu cuenta.']);
      }
      await gw.requestPasswordReset(email);
    },

    async updatePassword(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      newPassword: string,
    ): Promise<void> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (newPassword.length < 8) {
        throw new DomainValidationError(['La nueva contraseña debe tener al menos 8 caracteres.']);
      }
      await gw.updatePassword(newPassword);
    },

    async createRemoteTeamAndSelect(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: { nombre: string; descripcion?: string; direccion?: string; telefono?: string },
    ): Promise<RemoteTeamMembershipSummary> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!input.nombre.trim()) {
        throw new DomainValidationError(['El nombre del equipo es obligatorio.']);
      }
      const session = await gw.getSession();
      if (!session) {
        throw new Error('Debes iniciar sesión antes de crear un equipo remoto.');
      }
      const appUser = await gw.ensureAppUser(undefined, session.email);
      const teamId = generateId();
      const created = await gw.createRemoteTeamWithAdmin({
        id: teamId,
        nombre: input.nombre.trim(),
        descripcion: input.descripcion?.trim() || undefined,
        direccion: input.direccion?.trim() || undefined,
        telefono: input.telefono?.trim() || undefined,
      });

      await deps.teamRepo.saveTeam(created.team);
      await deps.teamRepo.setActiveTeamId(created.team.id);

      return {
        team: created.team,
        membership: created.membership,
        appUser,
      };
    },

    async createInvitationWithOneTimeToken(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        teamId: string;
        rolSugerido: TeamRole;
        expiresInHours: number;
        emailDestino?: string;
        actorMembership: Membership;
      },
    ): Promise<{ invitation: Invitation; rawToken: string }> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!canPerformPermissionAction('team:invite', { membership: input.actorMembership })) {
        throw new Error('Solo un Administrador activo puede emitir invitaciones.');
      }
      const { rawToken, tokenHash } = await generateSecureInvitationToken();
      const expiraEn = new Date(
        Date.now() + Math.max(1, input.expiresInHours) * 3600 * 1000,
      ).toISOString();

      const invitation = await gw.createInvitation({
        team_id: input.teamId,
        token_hash: tokenHash,
        rol_sugerido: input.rolSugerido,
        expira_en: expiraEn,
        email_destino: input.emailDestino?.trim() || undefined,
      });

      await deps.syncRepo.putInvitation(invitation);
      return { invitation, rawToken };
    },

    async previewInvitationByToken(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      rawTokenOrUrl: string,
    ): Promise<InvitationPreviewResult> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const cleanToken = extractInvitationToken(rawTokenOrUrl);
      if (!cleanToken) {
        throw new DomainValidationError(['Ingresa un enlace o código de invitación válido.']);
      }
      const tokenHash = await sha256HexClient(cleanToken);
      return gw.previewInvitation(tokenHash);
    },

    async acceptInvitationByToken(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      rawTokenOrUrl: string,
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      const cleanToken = extractInvitationToken(rawTokenOrUrl);
      if (!cleanToken) {
        throw new DomainValidationError(['Ingresa un código o token de invitación válido.']);
      }
      const tokenHash = await sha256HexClient(cleanToken);
      const result = await gw.acceptInvitation(tokenHash);
      await deps.syncRepo.putInvitation(result.invitation);
      await deps.syncRepo.putJoinRequest(result.join_request);
      if (result.team) {
        const existingTeam = await deps.teamRepo.getTeamById(result.team.id);
        await deps.teamRepo.saveTeam(
          existingTeam
            ? { ...existingTeam, ...result.team }
            : {
                id: result.team.id,
                nombre: result.team.nombre,
                descripcion: result.team.descripcion,
                created_by: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
        );
      }
      await deps.syncRepo.saveUpdatedMembership(result.membership);
      return result;
    },

    async joinWithInvitationToken(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      rawTokenOrUrl: string,
    ): Promise<{
      outcome:
        | 'request_created'
        | 'already_pending'
        | 'already_active'
        | 'expired'
        | 'revoked'
        | 'used_by_other'
        | 'not_found'
        | 'restricted_state'
        | 'request_rejected';
      preview: InvitationPreviewResult;
      result?: Awaited<ReturnType<RemoteBackendGateway['acceptInvitation']>>;
    }> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const cleanToken = extractInvitationToken(rawTokenOrUrl);
      if (!cleanToken) {
        throw new DomainValidationError(['Ingresa un enlace o código de invitación válido.']);
      }
      const tokenHash = await sha256HexClient(cleanToken);
      const preview = await gw.previewInvitation(tokenHash);

      if (preview.status === 'valid') {
        const result = await gw.acceptInvitation(tokenHash);
        await deps.syncRepo.putInvitation(result.invitation);
        await deps.syncRepo.putJoinRequest(result.join_request);
        await deps.syncRepo.saveUpdatedMembership(result.membership);
        if (result.team) {
          const existingTeam = await deps.teamRepo.getTeamById(result.team.id);
          await deps.teamRepo.saveTeam(
            existingTeam
              ? { ...existingTeam, ...result.team }
              : {
                  id: result.team.id,
                  nombre: result.team.nombre,
                  descripcion: result.team.descripcion,
                  created_by: null,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                },
          );
        }
        return { outcome: 'request_created', preview, result };
      }

      if (preview.status === 'used_by_me') {
        return { outcome: 'already_pending', preview };
      }

      if (preview.status === 'already_active') {
        if (preview.team_id) {
          await deps.teamRepo.setActiveTeamId(preview.team_id);
        }
        return { outcome: 'already_active', preview };
      }

      return { outcome: preview.status, preview };
    },

    async loadTeamGovernanceState(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      teamId: string,
    ): Promise<TeamGovernanceSnapshot> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const snapshot = await gw.listTeamGovernance(teamId);
      await deps.syncRepo.cacheGovernanceSnapshot({
        users: snapshot.members.map((m) => m.user),
        memberships: snapshot.members.map((m) => m.membership),
        perfiles: snapshot.members.flatMap((m) => m.perfiles),
        invitations: snapshot.invitations,
        joinRequests: snapshot.join_requests.map((j) => j.request),
      });
      return snapshot;
    },

    async loadMyJoinRequests(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
    ): Promise<MyJoinRequestSummary[]> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const list = await gw.listMyJoinRequests();
      for (const item of list) {
        await deps.syncRepo.putJoinRequest(item.request);
      }
      return list;
    },

    async revokeInvitation(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      invitation: Invitation,
      actorMembership: Membership,
    ): Promise<void> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (!canPerformPermissionAction('team:invite', { membership: actorMembership })) {
        throw new Error('Solo un Administrador activo puede revocar invitaciones.');
      }
      await gw.revokeInvitation(invitation.id, invitation.team_id);
      await deps.syncRepo.putInvitation({
        ...invitation,
        estado: 'revocada',
        revocada_en: new Date().toISOString(),
      });
    },

    async submitJoinRequest(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      teamId: string,
      mensaje?: string,
    ): Promise<JoinRequest> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const req = await gw.submitJoinRequest(teamId, mensaje);
      await deps.syncRepo.putJoinRequest(req);
      return req;
    },

    async reviewJoinRequest(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        request: JoinRequest;
        approve: boolean;
        rolAsignado?: TeamRole;
        motivo?: string;
        actorMembership: Membership;
      },
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('team:review_join_requests', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Administrador activo puede aprobar o rechazar solicitudes.');
      }
      const res = await gw.reviewJoinRequest({
        join_request_id: input.request.id,
        approve: input.approve,
        rol_asignado: input.rolAsignado,
        motivo: input.motivo,
      });
      await deps.syncRepo.putJoinRequest(res.join_request);
      return res;
    },

    async updateMembershipAccess(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        teamMemberships: Membership[];
        targetMembershipId: string;
        newRol: TeamRole | null;
        newEstado: MembershipState;
        motivo?: string;
        actorMembership: Membership;
      },
    ): Promise<Membership> {
      const gw = requireOnlineGateway(gateway, isOnline);
      const isSelfWithdrawal =
        input.newEstado === 'retirada' &&
        input.targetMembershipId === input.actorMembership.id;

      if (
        !isSelfWithdrawal &&
        !canPerformPermissionAction('team:manage_members', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Administrador activo puede modificar roles o estados.');
      }

      if (
        !canRemoveOrDemoteAdmin(
          input.teamMemberships,
          input.targetMembershipId,
          input.newRol,
          input.newEstado,
        )
      ) {
        throw new DomainValidationError([
          'No puedes suspender, rebajar ni retirar al último Administrador activo del equipo.',
        ]);
      }

      const updatedMem = await gw.updateMembershipAccess({
        membership_id: input.targetMembershipId,
        new_rol: input.newRol,
        new_estado: input.newEstado,
        motivo: input.motivo,
      });
      await deps.syncRepo.saveUpdatedMembership(updatedMem);
      return updatedMem;
    },

    async linkLocalMemberToVerifiedAccount(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        teamId: string;
        localMembershipId: string;
        targetEmail: string;
        assignedRol: TeamRole;
        actorMembership: Membership;
      },
    ): Promise<Membership> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('team:manage_members', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Administrador activo puede vincular cuentas.');
      }
      if (!input.targetEmail.includes('@')) {
        throw new DomainValidationError([
          'Debes proporcionar el correo verificado de la persona para vincular su cuenta.',
        ]);
      }
      const linked = await gw.linkLocalMemberAccount({
        team_id: input.teamId,
        local_membership_id: input.localMembershipId,
        target_user_email: input.targetEmail.trim(),
        assigned_rol: input.assignedRol,
      });
      await deps.syncRepo.saveUpdatedMembership(linked);
      return linked;
    },

    async publishSetlistOfficial(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        setlistId: string;
        teamId: string;
        localVersionId: string;
        notasPublicacion?: string;
        actorMembership: Membership;
      },
    ): Promise<SetlistVersion> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('setlist:publish_official', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Director musical activo puede publicar una versión oficial.');
      }

      const bundle = await deps.setlistVersionRepo.getWithItems(
        input.localVersionId,
        input.teamId,
      );
      if (!bundle || bundle.version.setlist_id !== input.setlistId) {
        throw new PersistenceError('NOT_FOUND', 'La instantánea base para publicar no existe.');
      }

      const officialVersionId = generateId();
      const officialItems = bundle.items.map((item) => ({
        ...item,
        id: generateId(),
        setlist_version_id: officialVersionId,
      }));

      const published = await gw.publishSetlistVersionOfficial({
        setlist_id: input.setlistId,
        version: {
          ...bundle.version,
          id: officialVersionId,
          estado_publicacion: 'publicada_oficial',
        },
        items: officialItems,
        notas_publicacion: input.notasPublicacion,
      });
      await deps.syncRepo.saveOfficialSetlistPublication(published, officialItems);
      return published;
    },

    async restoreSetlistOfficial(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: { setlistId: string; motivo?: string; actorMembership: Membership },
    ): Promise<Setlist> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('setlist:restore_archived', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error(
          'Solo Administrador o Director musical activo pueden restaurar un setlist archivado.',
        );
      }
      const restored = await gw.restoreSetlistOfficial({
        setlist_id: input.setlistId,
        motivo: input.motivo,
      });
      await deps.syncRepo.saveRestoredSetlist(restored);
      return restored;
    },

    async createChangeProposal(input: {
      setlistId: string;
      teamId: string;
      revisionBorradorBase: number;
      actorMembership: Membership;
      collaborator?: SetlistCollaborator | null;
      tipoCambio: ProposalChangeType;
      elementoObjetivoTipo: 'setlist' | 'setlist_draft_item';
      elementoObjetivoId: string | null;
      valorAnterior?: Record<string, unknown>;
      valorPropuesto: Record<string, unknown>;
      comentarioAutor?: string;
    }): Promise<ChangeProposal> {
      if (
        !canPerformPermissionAction('setlist:propose_change', {
          membership: input.actorMembership,
          collaborator: input.collaborator ?? null,
        })
      ) {
        throw new Error('No estás autorizado para proponer cambios en este setlist.');
      }

      const now = new Date().toISOString();
      const proposal: ChangeProposal = {
        id: generateId(),
        setlist_id: input.setlistId,
        team_id: input.teamId,
        revision_borrador_base: input.revisionBorradorBase,
        autor_membership_id: input.actorMembership.id,
        tipo_cambio: input.tipoCambio,
        elemento_objetivo_tipo: input.elementoObjetivoTipo,
        elemento_objetivo_id: input.elementoObjetivoId,
        valor_anterior: input.valorAnterior,
        valor_propuesto: input.valorPropuesto,
        comentario_autor: input.comentarioAutor?.trim() || undefined,
        estado: 'pendiente',
        created_at: now,
        updated_at: now,
      };

      const createdEvent: ProposalDecisionEvent = {
        id: generateId(),
        proposal_id: proposal.id,
        actor_membership_id: input.actorMembership.id,
        accion: 'creada',
        estado_resultante: 'pendiente',
        comentario: proposal.comentario_autor,
        revision_borrador_momento: input.revisionBorradorBase,
        created_at: now,
      };

      await deps.syncRepo.saveProposalWithEvent(proposal, createdEvent, {
        id: generateId(),
        team_id: input.teamId,
        actor_membership_id: input.actorMembership.id,
        entidad_tipo: 'change_proposal',
        entidad_id: proposal.id,
        operacion: 'create',
        revision_base: 0,
        payload: { ...proposal, event: createdEvent },
        estado: 'pendiente',
        clave_idempotencia: `proposal:create:${proposal.id}`,
        intentos: 0,
        created_at_local: now,
      });

      return proposal;
    },

    async reviewChangeProposal(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        proposal: ChangeProposal;
        approve: boolean;
        comentario?: string;
        actorMembership: Membership;
      },
    ): Promise<ChangeProposal> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        input.approve &&
        !canPerformPermissionAction('setlist:approve_proposal', {
          membership: input.actorMembership,
          proposalAuthorMembershipId: input.proposal.autor_membership_id,
          allowDirectorSelfApproval: false,
        })
      ) {
        throw new Error(
          'No puedes aprobar esta propuesta (requiere Director musical y la autoaprobación propia está deshabilitada).',
        );
      }

      const updated = await gw.reviewChangeProposal({
        proposal_id: input.proposal.id,
        approve: input.approve,
        comentario: input.comentario,
      });

      const event: ProposalDecisionEvent = {
        id: generateId(),
        proposal_id: updated.id,
        actor_membership_id: input.actorMembership.id,
        accion: input.approve ? 'aprobada' : 'rechazada',
        estado_resultante: updated.estado,
        comentario: input.comentario?.trim() || undefined,
        revision_borrador_momento: input.proposal.revision_borrador_base,
        created_at: new Date().toISOString(),
      };

      await deps.syncRepo.saveProposalWithEvent(updated, event);
      return updated;
    },

    async buildLocalMigrationPreview(localTeamId: string): Promise<LocalWorkspaceMigrationPayload> {
      const stores = await deps.backupRepo.exportAllStores();
      const songs = stores.songs.filter((s) => s.team_id === localTeamId);
      const arrangements = stores.arrangements.filter((a) => a.team_id === localTeamId);
      const setlists = stores.setlists.filter((s) => s.team_id === localTeamId);
      const setlistVersions = stores.setlist_versions.filter((v) => v.team_id === localTeamId);
      const services = stores.services.filter((s) => s.team_id === localTeamId);
      const localMemberships: Membership[] = stores.memberships
        .filter((m) => m.team_id === localTeamId)
        .map((m) => ({
          ...m,
          origen: 'registro_local',
          rol: null,
          estado: m.estado === 'retirada' ? 'retirada' : 'pendiente',
        }));
      const memberUserIds = new Set(localMemberships.map((m) => m.user_id));
      const localUsers: User[] = stores.users
        .filter((u) => memberUserIds.has(u.id))
        .map((u) => ({
          ...u,
          es_registro_local: true,
        }));
      const announcements = stores.announcements.filter((a) => a.team_id === localTeamId);

      return {
        batch_id: `migration-${localTeamId}`,
        team_id: localTeamId,
        summary: {
          songsCount: songs.length,
          arrangementsCount: arrangements.length,
          setlistsCount: setlists.length,
          setlistVersionsCount: setlistVersions.length,
          servicesCount: services.length,
          localMembersCount: localMemberships.length,
          announcementsCount: announcements.length,
        },
        records: {
          songs,
          arrangements,
          setlists,
          setlistVersions,
          services,
          localUsers,
          localMemberships,
          announcements,
        },
      };
    },

    async executeLocalMigrationToRemote(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        localTeamId: string;
        remoteTeamId: string;
        actorMembership: Membership;
      },
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('team:admin_config', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Administrador activo puede importar datos locales al equipo remoto.');
      }

      const preview = await this.buildLocalMigrationPreview(input.localTeamId);
      const payload: LocalWorkspaceMigrationPayload = {
        ...preview,
        batch_id: generateId(),
        team_id: input.remoteTeamId,
      };

      const res = await gw.importLocalWorkspaceBatch(payload);

      // Si se migra desde otro equipo local distinto al remoto destino, encolar copias locales con nuevos IDs en el equipo remoto
      if (input.localTeamId !== input.remoteTeamId && !res.already_imported) {
        const stores = await deps.backupRepo.exportAllStores();
        const now = new Date().toISOString();
        const songIdMap = new Map<string, string>();
        const arrIdMap = new Map<string, string>();

        for (const song of stores.songs.filter((s) => s.team_id === input.localTeamId && s.activa)) {
          const newSongId = generateId();
          songIdMap.set(song.id, newSongId);
          await deps.syncRepo.putPendingOperation({
            id: generateId(),
            team_id: input.remoteTeamId,
            actor_membership_id: input.actorMembership.id,
            entidad_tipo: 'song',
            entidad_id: newSongId,
            operacion: 'create',
            revision_base: 0,
            payload: { ...song, id: newSongId, team_id: input.remoteTeamId, revision: 1, created_at: now, updated_at: now },
            estado: 'pendiente',
            clave_idempotencia: `mig-song:${res.batch_id}:${newSongId}`,
            intentos: 0,
            created_at_local: now,
          });
        }

        for (const arr of stores.arrangements.filter((a) => a.team_id === input.localTeamId)) {
          const mappedSongId = songIdMap.get(arr.song_id);
          if (!mappedSongId) continue;
          const newArrId = generateId();
          arrIdMap.set(arr.id, newArrId);
          const secs = stores.song_sections
            .filter((s) => s.arrangement_id === arr.id)
            .sort((a, b) => a.orden - b.orden)
            .map((sec) => {
              const newSecId = generateId();
              const lineas = stores.section_lines
                .filter((l) => l.section_id === sec.id)
                .sort((a, b) => a.orden - b.orden)
                .map((ln) => {
                  const newLineId = generateId();
                  const acordes = stores.chord_placements
                    .filter((c) => c.line_id === ln.id)
                    .sort((a, b) => a.orden_en_linea - b.orden_en_linea)
                    .map((ch) => ({ ...ch, id: generateId(), line_id: newLineId }));
                  return { ...ln, id: newLineId, section_id: newSecId, acordes };
                });
              return { ...sec, id: newSecId, arrangement_id: newArrId, lineas };
            });

          await deps.syncRepo.putPendingOperation({
            id: generateId(),
            team_id: input.remoteTeamId,
            actor_membership_id: input.actorMembership.id,
            entidad_tipo: 'arrangement',
            entidad_id: newArrId,
            operacion: 'create',
            revision_base: 0,
            payload: {
              arrangement: { ...arr, id: newArrId, song_id: mappedSongId, team_id: input.remoteTeamId, revision: 1, created_at: now, updated_at: now },
              sections: secs,
              sections_count: secs.length,
            },
            estado: 'pendiente',
            clave_idempotencia: `mig-arr:${res.batch_id}:${newArrId}`,
            intentos: 0,
            created_at_local: now,
          });
        }

        if (input.actorMembership.rol === 'director_musical') {
          for (const sl of stores.setlists.filter((s) => s.team_id === input.localTeamId && s.estado !== 'archivado')) {
            const newSlId = generateId();
            const items = stores.setlist_draft_items
              .filter((i) => i.setlist_id === sl.id)
              .sort((a, b) => a.posicion - b.posicion)
              .map((i, idx) => ({
                ...i,
                id: generateId(),
                setlist_id: newSlId,
                song_id: songIdMap.get(i.song_id) ?? i.song_id,
                arrangement_id: arrIdMap.get(i.arrangement_id) ?? i.arrangement_id,
                posicion: idx + 1,
              }))
              .filter((i) => songIdMap.has(i.song_id) || stores.songs.some((s) => s.id === i.song_id && s.team_id === input.remoteTeamId));

            await deps.syncRepo.putPendingOperation({
              id: generateId(),
              team_id: input.remoteTeamId,
              actor_membership_id: input.actorMembership.id,
              entidad_tipo: 'setlist',
              entidad_id: newSlId,
              operacion: 'create',
              revision_base: 0,
              payload: { ...sl, id: newSlId, team_id: input.remoteTeamId, estado: 'borrador', version_vigente_id: null, revision_borrador: 1, items },
              estado: 'pendiente',
              clave_idempotencia: `mig-sl:${res.batch_id}:${newSlId}`,
              intentos: 0,
              created_at_local: now,
            });
          }
        }
      }
      const audit: AuditLog = {
        id: generateId(),
        team_id: input.localTeamId,
        actor_user_id: null,
        actor_membership_id: input.actorMembership.id,
        origen_evento: 'local',
        accion: 'migracion_local_enviada_sin_borrar_datos',
        entidad_tipo: 'migration_batch',
        entidad_id: res.batch_id,
        contexto: {
          remote_team_id: input.remoteTeamId,
          already_imported: res.already_imported,
          ...payload.summary,
        },
        created_at: new Date().toISOString(),
      };
      await deps.auditRepo.append(audit);

      return { ...res, summary: payload.summary };
    },

    async updateTeamSettingsRemote(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        teamId: string;
        nombre: string;
        descripcion?: string;
        direccion?: string;
        telefono?: string;
        expectedUpdatedAt?: string;
        actorMembership: Membership;
      },
    ): Promise<Team> {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        !canPerformPermissionAction('team:admin_config', {
          membership: input.actorMembership,
        })
      ) {
        throw new Error('Solo un Administrador activo puede modificar la configuración del equipo.');
      }
      const updated = await gw.updateRemoteTeamSettings({
        team_id: input.teamId,
        nombre: input.nombre.trim(),
        descripcion: input.descripcion?.trim() || undefined,
        direccion: input.direccion?.trim() || undefined,
        telefono: input.telefono?.trim() || undefined,
        expected_updated_at: input.expectedUpdatedAt,
      });
      await deps.teamRepo.saveTeam(updated);
      return updated;
    },

    async cancelServiceOfficialRemote(
      gateway: RemoteBackendGateway | null,
      isOnline: boolean,
      input: {
        serviceId: string;
        expectedRevision?: number;
        motivo?: string;
        actorMembership: Membership;
      },
    ) {
      const gw = requireOnlineGateway(gateway, isOnline);
      if (
        input.actorMembership.estado !== 'activa' ||
        (input.actorMembership.rol !== 'administrador' &&
          input.actorMembership.rol !== 'director_musical')
      ) {
        throw new Error('Solo Administrador o Director musical activo pueden cancelar servicios oficialmente.');
      }
      const canceled = await gw.cancelServiceOfficial({
        service_id: input.serviceId,
        expected_revision: input.expectedRevision,
        motivo: input.motivo,
      });
      await deps.syncRepo.saveCancelledService(canceled);
      return canceled;
    },
  };
}
