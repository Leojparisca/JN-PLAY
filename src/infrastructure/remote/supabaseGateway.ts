import { SupabaseClient, createClient } from '@supabase/supabase-js';
import {
  ChangeProposal,
  Invitation,
  JoinRequest,
  Membership,
  PendingSyncOperation,
  Service,
  Setlist,
  SetlistCollaborator,
  SetlistVersion,
  SongResource,
  SyncConflict,
  Team,
  User,
} from '../../domain/models';
import { readRemoteBackendEnv } from '../config/env';
import { PROFILE_IMAGE_MAX_BYTES } from '../../domain/profileImage';
import { friendlyRateLimitError } from '../../domain/rateLimit';
import { PullDeltaPayload } from '../idb/syncAndResourceRepository';
import {
  InvitationPreviewResult,
  LocalWorkspaceMigrationPayload,
  MyJoinRequestSummary,
  RemoteBackendGateway,
  RemoteSessionInfo,
  RemoteTeamMembershipSummary,
  SyncPushOutcomeItem,
  TeamGovernanceSnapshot,
} from './backendGateway';

function mapSupabaseSession(
  session: { user?: { id: string; email?: string; email_confirmed_at?: string | null }; expires_at?: number } | null,
): RemoteSessionInfo | null {
  if (!session?.user) return null;
  return {
    authUserId: session.user.id,
    email: session.user.email ?? '',
    emailVerified: Boolean(session.user.email_confirmed_at),
    expiresAt: session.expires_at,
  };
}

function throwIfSupabaseError(error: { message: string } | null): void {
  if (error) {
    throw new Error(friendlyRateLimitError(error.message));
  }
}

export function createSupabaseBackendGateway(
  supabaseUrl: string,
  publishableKey: string,
): RemoteBackendGateway {
  const client: SupabaseClient = createClient(supabaseUrl, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return {
    providerName: 'supabase',
    async deleteTeamPermanent(teamId, confirmName) {
      const { data: resources } = await client.from('song_resources').select('storage_path').eq('team_id', teamId);
      const { error } = await client.rpc('rpc_delete_team_permanent', { p_team_id: teamId, p_confirm_name: confirmName });
      throwIfSupabaseError(error);
      const paths = (resources ?? []).map(r => r.storage_path as string).filter(p => p?.startsWith(teamId + '/'));
      if (paths.length) {
        try {
          const { data: removed, error: storageError } = await client.storage.from('song-resources').remove(paths);
          if (storageError || (removed?.length ?? 0) < paths.length)
            console.warn('El equipo se eliminó. Quedan archivos de Storage por limpiar.', storageError?.message);
        } catch {
          // The database deletion has already committed. Continue with local cleanup.
          console.warn('El equipo se eliminó. No se pudo completar la limpieza de Storage.');
        }
      }
    },
    async acknowledgeAnnouncement(teamId, id, revision) {
      const { error } = await client.rpc('rpc_ack_announcement', { p_team_id: teamId, p_announcement_id: id, p_revision: revision });
      throwIfSupabaseError(error);
    },
    async listAnnouncementReads(teamId) {
      const { data, error } = await client.from('announcement_reads').select('announcement_id,membership_id,revision').eq('team_id', teamId);
      throwIfSupabaseError(error);
      return data ?? [];
    },
    async hasPushSubscription(membershipId, endpoint) {
      const { data, error } = await client.from('push_subscriptions').select('id')
        .eq('membership_id', membershipId).eq('endpoint', endpoint).eq('activo', true).maybeSingle();
      throwIfSupabaseError(error);
      return Boolean(data);
    },
    async emitTeamInsights(teamId, alerts) {
      const { error } = await client.rpc('rpc_emit_team_insights', { p_team_id: teamId, p_alerts: alerts });
      throwIfSupabaseError(error);
    },
    async savePushSubscription(membership, subscription) {
      const { data, error } = await client.auth.getUser();
      throwIfSupabaseError(error);
      if (!data.user) throw new Error('Inicia sesión para activar notificaciones.');
      const keys = subscription.toJSON().keys;
      if (!keys?.p256dh || !keys.auth) throw new Error('Suscripción inválida.');
      const result = await client.from('push_subscriptions').upsert({
        user_id: data.user.id, team_id: membership.team_id, membership_id: membership.id,
        endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth,
        user_agent: navigator.userAgent, activo: true, updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
      throwIfSupabaseError(result.error);
    },
    async deletePushSubscription(endpoint) {
      const { error } = await client.from('push_subscriptions').delete().eq('endpoint', endpoint);
      throwIfSupabaseError(error);
    },

    async updateOwnProfile({ nombre, telefono, photo }) {
      const { data: session, error: authError } = await client.auth.getUser();
      throwIfSupabaseError(authError);
      if (!session.user) throw new Error('Inicia sesión para editar tu perfil.');
      if (!nombre.trim() || nombre.trim().length > 120) throw new Error('El nombre debe tener entre 1 y 120 caracteres.');
      if (photo && (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > PROFILE_IMAGE_MAX_BYTES)) {
        throw new Error('Usa una imagen JPG, PNG o WebP de hasta 2 MB.');
      }
      const { data: current, error: readError } = await client.from('users').select('*').eq('auth_user_id', session.user.id).single();
      throwIfSupabaseError(readError);
      let path: string | null = current.avatar_url;
      if (photo) {
        path = `${session.user.id}/${crypto.randomUUID()}`;
        const { error } = await client.storage.from('profile-photos').upload(path, photo, { contentType: photo.type });
        throwIfSupabaseError(error);
      } else if (photo === null) {
        path = null;
      }
      const { data, error } = await client.from('users').update({
        nombre: nombre.trim(), telefono: telefono?.trim() || null, avatar_url: path,
      }).eq('auth_user_id', session.user.id).select().single();
      if (error) {
        if (photo && path) await client.storage.from('profile-photos').remove([path]);
        throw new Error(error.message);
      }
      if (current.avatar_url && current.avatar_url !== path && current.avatar_url.startsWith(session.user.id + '/')) {
        await client.storage.from('profile-photos').remove([current.avatar_url]);
      }
      return data as User;
    },
    async downloadProfilePhoto(path) {
      const { data, error } = await client.storage.from('profile-photos').download(path);
      throwIfSupabaseError(error);
      if (!data) throw new Error('No se pudo cargar la fotografía.');
      return data;
    },
    async listNotificationReads(membershipId) {
      const { data, error } = await client.from('notification_reads').select('notification_id').eq('membership_id', membershipId);
      throwIfSupabaseError(error);
      return (data ?? []).map(row => row.notification_id as string);
    },
    async markNotificationRead(membershipId, notificationId) {
      const { error } = await client.from('notification_reads').upsert(
        { membership_id: membershipId, notification_id: notificationId },
        { onConflict: 'membership_id,notification_id', ignoreDuplicates: true },
      );
      throwIfSupabaseError(error);
    },
    async markNotificationsRead(membershipId, notificationIds) {
      if (!notificationIds.length) return;
      const { error } = await client.from('notification_reads').upsert(
        notificationIds.map(notification_id => ({ membership_id: membershipId, notification_id })),
        { onConflict: 'membership_id,notification_id', ignoreDuplicates: true },
      );
      throwIfSupabaseError(error);
    },

    async getSession() {
      const { data, error } = await client.auth.getSession();
      throwIfSupabaseError(error);
      return mapSupabaseSession(data.session);
    },

    onAuthStateChange(cb) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        cb(mapSupabaseSession(session));
      });
      return () => data.subscription.unsubscribe();
    },

    async signUp({ nombre, email, password, emailRedirectTo }) {
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { nombre: nombre.trim() },
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
        },
      });
      throwIfSupabaseError(error);
      const mapped = mapSupabaseSession(data.session);
      if (mapped) {
        await client.rpc('rpc_ensure_app_user', {
          p_nombre: nombre.trim(),
          p_email: null,
        });
      }
      return {
        session: mapped,
        requiresEmailVerification: !mapped,
      };
    },

    async signIn({ email, password }) {
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      throwIfSupabaseError(error);
      const mapped = mapSupabaseSession(data.session);
      if (!mapped) {
        throw new Error('No se pudo obtener una sesión válida.');
      }
      await client.rpc('rpc_ensure_app_user', {
        p_nombre: null,
        p_email: null,
      });
      return mapped;
    },

    async signOut() {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            await client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
            await sub.unsubscribe();
          }
        } catch { /* Signing out must also work offline. */ }
      }
      const { error } = await client.auth.signOut();
      throwIfSupabaseError(error);
    },

    async requestPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email.trim());
      throwIfSupabaseError(error);
    },

    async updatePassword(newPassword) {
      const { error } = await client.auth.updateUser({ password: newPassword });
      throwIfSupabaseError(error);
    },

    async ensureAppUser(nombre) {
      const { data, error } = await client.rpc('rpc_ensure_app_user', {
        p_nombre: nombre ?? null,
        p_email: null,
      });
      throwIfSupabaseError(error);
      return data as User;
    },

    async createRemoteTeamWithAdmin(input) {
      const { data, error } = await client.rpc('rpc_create_team_with_admin', {
        p_team_id: input.id,
        p_nombre: input.nombre,
        p_descripcion: input.descripcion ?? null,
        p_direccion: input.direccion ?? null,
        p_telefono: input.telefono ?? null,
      });
      throwIfSupabaseError(error);
      return data as { team: Team; membership: Membership };
    },

    async updateRemoteTeamSettings(input) {
      const { data, error } = await client.rpc('rpc_update_team_settings', {
        p_team_id: input.team_id,
        p_nombre: input.nombre,
        p_descripcion: input.descripcion ?? null,
        p_direccion: input.direccion ?? null,
        p_telefono: input.telefono ?? null,
        p_expected_updated_at: input.expected_updated_at ?? null,
      });
      throwIfSupabaseError(error);
      return data as Team;
    },

    async cancelServiceOfficial(input) {
      const { data, error } = await client.rpc('rpc_cancel_service_official', {
        p_service_id: input.service_id,
        p_expected_revision: input.expected_revision ?? null,
        p_motivo: input.motivo ?? null,
      });
      throwIfSupabaseError(error);
      return data as Service;
    },

    async listMyTeamsAndMemberships(): Promise<RemoteTeamMembershipSummary[]> {
      const appUser = await this.ensureAppUser();
      const { data: memberships, error: mErr } = await client
        .from('memberships')
        .select('*, teams(*)')
        .eq('user_id', appUser.id);
      throwIfSupabaseError(mErr);

      return ((memberships ?? []) as Array<Membership & { teams: Team | null }>)
        .filter((row) => row.teams !== null)
        .map((row) => {
          const { teams, ...membership } = row;
          return {
            team: teams!,
            membership,
            appUser,
          };
        });
    },

    async createInvitation(input) {
      const { data, error } = await client.rpc('rpc_create_invitation', {
        p_team_id: input.team_id,
        p_token_hash: input.token_hash,
        p_rol_sugerido: input.rol_sugerido,
        p_expira_en: input.expira_en,
        p_email_destino: input.email_destino ?? null,
      });
      throwIfSupabaseError(error);
      return data as Invitation;
    },

    async previewInvitation(tokenHash) {
      const { data, error } = await client.rpc('rpc_preview_invitation', {
        p_token_hash: tokenHash,
      });
      throwIfSupabaseError(error);
      return data as InvitationPreviewResult;
    },

    async acceptInvitation(tokenHash) {
      const { data, error } = await client.rpc('rpc_accept_invitation', {
        p_token_hash: tokenHash,
      });
      throwIfSupabaseError(error);
      const parsed = data as {
        accepted?: boolean;
        expired?: boolean;
        error?: string;
        invitation: Invitation;
        join_request: JoinRequest | null;
        membership: Membership | null;
        team?: Pick<Team, 'id' | 'nombre' | 'descripcion'>;
      };
      if (parsed.accepted === false || parsed.expired) {
        throw new Error(parsed.error ?? 'La invitación ha expirado.');
      }
      if (!parsed.join_request || !parsed.membership) {
        throw new Error('Respuesta incompleta al aceptar la invitación.');
      }
      return {
        invitation: parsed.invitation,
        join_request: parsed.join_request,
        membership: parsed.membership,
        team: parsed.team,
      };
    },

    async revokeInvitation(invitationId, _teamId) {
      const { error } = await client.rpc('rpc_revoke_invitation', {
        p_invitation_id: invitationId,
      });
      throwIfSupabaseError(error);
    },

    async listTeamGovernance(teamId) {
      const { data, error } = await client.rpc('rpc_list_team_governance', {
        p_team_id: teamId,
      });
      throwIfSupabaseError(error);
      return data as TeamGovernanceSnapshot;
    },

    async listMyJoinRequests() {
      const { data, error } = await client.rpc('rpc_list_my_join_requests');
      throwIfSupabaseError(error);
      return (data ?? []) as MyJoinRequestSummary[];
    },

    async submitJoinRequest(teamId, mensaje) {
      const user = await this.ensureAppUser();
      const { data, error } = await client
        .from('join_requests')
        .insert({
          id: crypto.randomUUID(),
          team_id: teamId,
          solicitante_user_id: user.id,
          mensaje: mensaje?.trim() || null,
          estado: 'pendiente',
        })
        .select()
        .single();
      throwIfSupabaseError(error);
      return data as JoinRequest;
    },

    async reviewJoinRequest(input) {
      const { data, error } = await client.rpc('rpc_review_join_request', {
        p_join_request_id: input.join_request_id,
        p_approve: input.approve,
        p_rol_asignado: input.rol_asignado ?? 'integrante',
        p_motivo: input.motivo ?? null,
      });
      throwIfSupabaseError(error);
      return data as { join_request: JoinRequest; membership?: Membership | null };
    },

    async updateMembershipAccess(input) {
      const { data, error } = await client.rpc('rpc_update_membership_access', {
        p_membership_id: input.membership_id,
        p_new_rol: input.new_rol,
        p_new_estado: input.new_estado,
        p_motivo: input.motivo ?? null,
      });
      throwIfSupabaseError(error);
      return data as Membership;
    },

    async linkLocalMemberAccount(input) {
      const { data, error } = await client.rpc('rpc_link_local_member_account', {
        p_team_id: input.team_id,
        p_local_membership_id: input.local_membership_id,
        p_target_user_email: input.target_user_email,
        p_assigned_rol: input.assigned_rol,
      });
      throwIfSupabaseError(error);
      return data as Membership;
    },

    async publishSetlistVersionOfficial(input) {
      const { data, error } = await client.rpc('rpc_publish_setlist_version', {
        p_setlist_id: input.setlist_id,
        p_version_id: input.version.id,
        p_snapshot_completo: input.version.snapshot_completo,
        p_items: input.items,
        p_notas_publicacion: input.notas_publicacion ?? null,
      });
      throwIfSupabaseError(error);
      return data as SetlistVersion;
    },

    async restoreSetlistOfficial(input) {
      const { data, error } = await client.rpc('rpc_restore_setlist_official', {
        p_setlist_id: input.setlist_id,
        p_motivo: input.motivo ?? null,
      });
      throwIfSupabaseError(error);
      return data as Setlist;
    },

    async grantCollaborator(input) {
      const appUser = await this.ensureAppUser();
      const { data, error } = await client
        .from('setlist_collaborators')
        .upsert(
          {
            id: crypto.randomUUID(),
            setlist_id: input.setlist_id,
            team_id: input.team_id,
            membership_id: input.membership_id,
            nivel_acceso: input.nivel_acceso,
            autorizado_por: appUser.id,
            estado: 'activo',
          },
          { onConflict: 'setlist_id,membership_id' },
        )
        .select()
        .single();
      throwIfSupabaseError(error);
      return data as SetlistCollaborator;
    },

    async revokeCollaborator(collaboratorId, teamId) {
      const { error } = await client
        .from('setlist_collaborators')
        .update({ estado: 'revocado', revoked_at: new Date().toISOString() })
        .eq('id', collaboratorId)
        .eq('team_id', teamId);
      throwIfSupabaseError(error);
    },

    async reviewChangeProposal(input) {
      const { data, error } = await client.rpc('rpc_review_change_proposal', {
        p_proposal_id: input.proposal_id,
        p_approve: input.approve,
        p_comentario: input.comentario ?? null,
      });
      throwIfSupabaseError(error);
      return data as ChangeProposal;
    },

    async pushSyncBatch(teamId, operations: PendingSyncOperation[]) {
      const { data, error } = await client.rpc('rpc_sync_push_batch', {
        p_team_id: teamId,
        p_operations: operations,
      });
      throwIfSupabaseError(error);
      return ((data as { results?: SyncPushOutcomeItem[] })?.results ?? []) as SyncPushOutcomeItem[];
    },

    async pullSyncChanges(teamId, cursor) {
      const { data, error } = await client.rpc('rpc_sync_pull_changes', {
        p_team_id: teamId,
        p_cursor: cursor,
      });
      throwIfSupabaseError(error);
      return data as PullDeltaPayload;
    },

    async resolveSyncConflict(input) {
      const { data, error } = await client.rpc('rpc_resolve_sync_conflict', {
        p_conflict_id: input.conflict_id,
        p_decision: input.decision,
        p_merged_data: input.merged_data ?? null,
      });
      throwIfSupabaseError(error);
      return data as SyncConflict;
    },

    async uploadSongResource({ resource, bytes }) {
      const { error: upErr } = await client.storage
        .from('song-resources')
        .upload(resource.storage_path, bytes, {
          contentType: resource.mime_type,
          upsert: false,
        });
      throwIfSupabaseError(upErr);

      const { data, error: metaErr } = await client
        .from('song_resources')
        .insert({
          id: resource.id,
          song_id: resource.song_id,
          arrangement_id: resource.arrangement_id ?? null,
          team_id: resource.team_id,
          tipo: resource.tipo,
          nombre_archivo: resource.nombre_archivo,
          mime_type: resource.mime_type,
          tamano_bytes: resource.tamano_bytes,
          storage_path: resource.storage_path,
          checksum_sha256: resource.checksum_sha256 ?? null,
          revision: resource.revision,
          subido_por: resource.subido_por,
          activo: true,
        })
        .select()
        .single();
      throwIfSupabaseError(metaErr);
      return data as SongResource;
    },

    async downloadSongResource(storagePath) {
      const { data, error } = await client.storage.from('song-resources').download(storagePath);
      throwIfSupabaseError(error);
      if (!data) {
        throw new Error('No se recibió el contenido del archivo remoto.');
      }
      return data.arrayBuffer();
    },

    async deleteSongResource(resourceId, storagePath) {
      const { error: stErr } = await client.storage.from('song-resources').remove([storagePath]);
      throwIfSupabaseError(stErr);
      const { error: dbErr } = await client
        .from('song_resources')
        .update({ activo: false })
        .eq('id', resourceId);
      throwIfSupabaseError(dbErr);
    },

    async importLocalWorkspaceBatch(payload: LocalWorkspaceMigrationPayload) {
      const { data, error } = await client.rpc('rpc_import_local_workspace_batch', {
        p_batch_id: payload.batch_id,
        p_team_id: payload.team_id,
        p_summary: payload.summary,
      });
      throwIfSupabaseError(error);
      return data as { batch_id: string; already_imported: boolean };
    },
  };
}

export function createConfiguredRemoteGateway(): {
  gateway: RemoteBackendGateway | null;
  configurationError?: string;
} {
  const env = readRemoteBackendEnv();
  if (!env.configured || !env.supabaseUrl || !env.supabasePublishableKey) {
    return {
      gateway: null,
      configurationError: env.configurationError,
    };
  }
  return {
    gateway: createSupabaseBackendGateway(env.supabaseUrl, env.supabasePublishableKey),
  };
}
