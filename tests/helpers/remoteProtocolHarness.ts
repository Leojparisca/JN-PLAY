import {
  Announcement,
  Arrangement,
  Assignment,
  ChangeProposal,
  Invitation,
  JoinRequest,
  Membership,
  Notification,
  Participation,
  PerfilMusical,
  Service,
  Setlist,
  SetlistCollaborator,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionItem,
  Song,
  SongResource,
  SongSectionWithLines,
  SyncConflict,
  Team,
  User,
} from '../../src/domain/models';
import {
  canPerformPermissionAction,
  canRemoveOrDemoteAdmin,
} from '../../src/domain/permissions';
import {
  InvitationPreviewResult,
  LocalWorkspaceMigrationPayload,
  MyJoinRequestSummary,
  RemoteBackendGateway,
  RemoteSessionInfo,
  SyncPushOutcomeItem,
  TeamGovernanceSnapshot,
} from '../../src/infrastructure/remote/backendGateway';

interface StoredAuthAccount {
  authUserId: string;
  user: User;
  password: string;
  verified: boolean;
  lastEmailRedirectTo?: string;
}

/**
 * Simulador de protocolo estricto (SOLO PARA PRUEBAS DE VITEST) que reproduce en
 * memoria las invariantes de las migraciones PostgreSQL 0001..0004: RLS, tokens
 * hasheados, regla de último administrador, idempotencia, revisiones y conflictos.
 */
export class InMemoryRemoteProtocolServer {
  private seq = 0;
  readonly accountsByEmail = new Map<string, StoredAuthAccount>();
  readonly teams = new Map<string, Team>();
  readonly memberships = new Map<string, Membership>();
  readonly invitations = new Map<string, Invitation>();
  readonly joinRequests = new Map<string, JoinRequest>();
  readonly songs = new Map<string, { record: Song; cursor: number }>();
  readonly arrangements = new Map<string, { record: Arrangement; cursor: number }>();
  readonly arrangementSections = new Map<string, SongSectionWithLines[]>();
  readonly setlists = new Map<string, { record: Setlist; cursor: number }>();
  readonly setlistDraftItems = new Map<string, SetlistDraftItem>();
  readonly services = new Map<string, { record: Service; cursor: number }>();
  readonly assignments = new Map<string, { record: Assignment; cursor: number }>();
  readonly participations = new Map<string, { record: Participation; cursor: number }>();
  readonly announcements = new Map<string, { record: Announcement; cursor: number }>();
  readonly perfilesMusicales = new Map<string, { record: PerfilMusical; cursor: number }>();
  readonly notifications = new Map<string, { record: Notification; cursor: number }>();
  readonly versions = new Map<string, { record: SetlistVersion; items: SetlistVersionItem[]; cursor: number }>();
  readonly collaborators = new Map<string, SetlistCollaborator>();
  readonly proposals = new Map<string, ChangeProposal>();
  readonly conflicts = new Map<string, { record: SyncConflict; cursor: number }>();
  readonly deletions = new Map<string, { team_id: string; entidad_tipo: 'song' | 'setlist' | 'service'; entidad_id: string; cursor: number }>();
  readonly receipts = new Map<string, SyncPushOutcomeItem>();
  readonly resources = new Map<string, { meta: SongResource; bytes: ArrayBuffer }>();
  readonly migrationBatches = new Map<string, LocalWorkspaceMigrationPayload>();
  readonly auditEvents: Array<{ teamId: string; accion: string; actorMembershipId: string | null }> = [];
  simulateNetworkDrop = false;

  addNotification(notification: Notification): void {
    this.notifications.set(notification.id, {
      record: notification,
      cursor: this.nextCursor(),
    });
  }

  seedLegacyReceipt(teamId: string, idempotencyKey: string, outcome: SyncPushOutcomeItem): void {
    this.receipts.set(`${teamId}:${idempotencyKey}`, outcome);
  }

  private nextCursor(): number {
    this.seq += 1;
    return this.seq;
  }

  registerVerifiedAccount(nombre: string, email: string, password: string): StoredAuthAccount {
    const cleanEmail = email.trim().toLowerCase();
    const acc: StoredAuthAccount = {
      authUserId: crypto.randomUUID(),
      user: {
        id: crypto.randomUUID(),
        nombre,
        email: cleanEmail,
        es_registro_local: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      password,
      verified: true,
    };
    this.accountsByEmail.set(cleanEmail, acc);
    return acc;
  }

  verifyRegisteredAccount(email: string): void {
    const acc = this.accountsByEmail.get(email.trim().toLowerCase());
    if (acc) {
      acc.verified = true;
    }
  }

  createDeviceGateway(initialEmail?: string): RemoteBackendGateway {
    const server = this;
    let currentSession: RemoteSessionInfo | null = null;
    if (initialEmail) {
      const acc = server.accountsByEmail.get(initialEmail.toLowerCase());
      if (acc) {
        currentSession = {
          authUserId: acc.authUserId,
          email: acc.user.email!,
          emailVerified: acc.verified,
        };
      }
    }

    const listeners = new Set<(s: RemoteSessionInfo | null) => void>();

    const requireAuthAccount = (): StoredAuthAccount => {
      if (server.simulateNetworkDrop) {
        throw new Error('Network failed to fetch');
      }
      if (!currentSession) {
        throw new Error('Sesión no iniciada o expirada.');
      }
      const acc = Array.from(server.accountsByEmail.values()).find(
        (a) => a.authUserId === currentSession!.authUserId,
      );
      if (!acc) throw new Error('Cuenta autenticada no encontrada.');
      return acc;
    };

    const requireActiveMembership = (teamId: string): Membership => {
      const acc = requireAuthAccount();
      const mem = Array.from(server.memberships.values()).find(
        (m) => m.team_id === teamId && m.user_id === acc.user.id && m.estado === 'activa' && m.rol !== null,
      );
      if (!mem) {
        throw new Error('RLS denegado: no posees membresía activa en este equipo.');
      }
      return mem;
    };

    return {
      providerName: 'test-protocol',

      async getSession() {
        return currentSession;
      },

      onAuthStateChange(cb) {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },

      async signUp({ nombre, email, password, emailRedirectTo }) {
        const cleanEmail = email.trim().toLowerCase();
        if (server.accountsByEmail.has(cleanEmail)) {
          throw new Error('El correo ya está registrado.');
        }
        const acc: StoredAuthAccount = {
          authUserId: crypto.randomUUID(),
          user: {
            id: crypto.randomUUID(),
            nombre: nombre.trim(),
            email: cleanEmail,
            es_registro_local: false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          password,
          verified: false,
          lastEmailRedirectTo: emailRedirectTo,
        };
        server.accountsByEmail.set(cleanEmail, acc);
        return { session: null, requiresEmailVerification: true };
      },

      async signIn({ email, password }) {
        const acc = server.accountsByEmail.get(email.trim().toLowerCase());
        if (!acc || acc.password !== password) {
          throw new Error('Credenciales inválidas.');
        }
        if (!acc.verified) {
          throw new Error('Verifica tu correo electrónico antes de iniciar sesión.');
        }
        currentSession = {
          authUserId: acc.authUserId,
          email: acc.user.email!,
          emailVerified: acc.verified,
        };
        listeners.forEach((cb) => cb(currentSession));
        return currentSession;
      },

      async signOut() {
        currentSession = null;
        listeners.forEach((cb) => cb(null));
      },

      async requestPasswordReset() {
        // Respuesta neutra para no enumerar cuentas
      },

      async updatePassword(newPassword) {
        const acc = requireAuthAccount();
        acc.password = newPassword;
      },

      async ensureAppUser() {
        return requireAuthAccount().user;
      },

      async createRemoteTeamWithAdmin(input) {
        const acc = requireAuthAccount();
        const now = new Date().toISOString();
        const team: Team = {
          id: input.id,
          nombre: input.nombre,
          descripcion: input.descripcion,
          direccion: input.direccion,
          telefono: input.telefono,
          created_by: acc.user.id,
          created_at: now,
          updated_at: now,
        };
        const membership: Membership = {
          id: crypto.randomUUID(),
          user_id: acc.user.id,
          team_id: team.id,
          rol: 'administrador',
          estado: 'activa',
          origen: 'creador',
          revision: 1,
          created_at: now,
          updated_at: now,
        };
        server.teams.set(team.id, team);
        server.memberships.set(membership.id, membership);
        server.auditEvents.push({
          teamId: team.id,
          accion: 'equipo_creado_con_admin',
          actorMembershipId: membership.id,
        });
        return { team, membership };
      },

      async updateRemoteTeamSettings(input) {
        const mem = requireActiveMembership(input.team_id);
        if (!canPerformPermissionAction('team:admin_config', { membership: mem })) {
          throw new Error('RLS denegado: solo Administrador puede editar la configuración del equipo.');
        }
        const current = server.teams.get(input.team_id);
        if (!current) throw new Error('Equipo no encontrado.');
        if (input.expected_updated_at && current.updated_at !== input.expected_updated_at) {
          throw new Error('La configuración del equipo cambió en otro dispositivo.');
        }
        const updated: Team = {
          ...current,
          nombre: input.nombre,
          descripcion: input.descripcion,
          direccion: input.direccion,
          telefono: input.telefono,
          updated_at: new Date().toISOString(),
        };
        server.teams.set(current.id, updated);
        server.auditEvents.push({
          teamId: current.id,
          accion: 'equipo_configuracion_actualizada_remota',
          actorMembershipId: mem.id,
        });
        return updated;
      },

      async cancelServiceOfficial(input) {
        const entry = server.services.get(input.service_id);
        if (!entry) throw new Error('Servicio no encontrado.');
        const mem = requireActiveMembership(entry.record.team_id);
        if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
          throw new Error('RLS denegado: solo Administrador o Director musical cancela servicios.');
        }
        if (entry.record.estado === 'cancelado') return entry.record;
        if (input.expected_revision !== undefined && entry.record.revision !== input.expected_revision) {
          throw new Error('El servicio cambió en el servidor.');
        }
        const updated: Service = {
          ...entry.record,
          estado: 'cancelado',
          cancelado_por: mem.user_id,
          cancelado_en: new Date().toISOString(),
          motivo_cancelacion: input.motivo,
          revision: entry.record.revision + 1,
          updated_at: new Date().toISOString(),
        };
        server.services.set(updated.id, { record: updated, cursor: server.nextCursor() });
        server.auditEvents.push({
          teamId: updated.team_id,
          accion: 'servicio_cancelado_oficial',
          actorMembershipId: mem.id,
        });
        return updated;
      },

      async listMyTeamsAndMemberships() {
        const acc = requireAuthAccount();
        return Array.from(server.memberships.values())
          .filter((m) => m.user_id === acc.user.id)
          .map((m) => ({
            team: server.teams.get(m.team_id)!,
            membership: m,
            appUser: acc.user,
          }))
          .filter((x) => Boolean(x.team));
      },

      async createInvitation(input) {
        const mem = requireActiveMembership(input.team_id);
        if (!canPerformPermissionAction('team:invite', { membership: mem })) {
          throw new Error('RLS denegado: solo Administrador puede invitar.');
        }
        const now = new Date().toISOString();
        const inv: Invitation = {
          id: crypto.randomUUID(),
          team_id: input.team_id,
          invitado_por_membership_id: mem.id,
          email_destino: input.email_destino ?? null,
          rol_sugerido: input.rol_sugerido,
          token_hash: input.token_hash,
          estado: 'pendiente',
          expira_en: input.expira_en,
          created_at: now,
          updated_at: now,
        };
        server.invitations.set(inv.id, inv);
        return inv;
      },

      async previewInvitation(tokenHash): Promise<InvitationPreviewResult> {
        if (server.simulateNetworkDrop) {
          throw new Error('Network failed to fetch');
        }
        const inv = Array.from(server.invitations.values()).find((i) => i.token_hash === tokenHash);
        if (!inv) {
          return { status: 'not_found' };
        }
        const team = server.teams.get(inv.team_id);
        const acc = currentSession
          ? Array.from(server.accountsByEmail.values()).find(
              (a) => a.authUserId === currentSession!.authUserId,
            )
          : undefined;
        const existingMem = acc
          ? Array.from(server.memberships.values()).find(
              (m) => m.team_id === inv.team_id && m.user_id === acc.user.id,
            )
          : undefined;
        const latestReq = acc
          ? Array.from(server.joinRequests.values())
              .filter(
                (r) =>
                  r.invitation_id === inv.id && r.solicitante_user_id === acc.user.id,
              )
              .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
          : undefined;

        if (existingMem && existingMem.estado === 'activa') {
          return {
            status: 'already_active',
            team_id: inv.team_id,
            team_nombre: team?.nombre,
            membership_estado: existingMem.estado,
            rol_asignado: existingMem.rol ?? undefined,
          };
        }
        if (existingMem && (existingMem.estado === 'suspendida' || existingMem.estado === 'revocada')) {
          return {
            status: 'restricted_state',
            team_id: inv.team_id,
            team_nombre: team?.nombre,
            membership_estado: existingMem.estado,
          };
        }
        if (inv.estado === 'revocada') {
          return { status: 'revoked', team_id: inv.team_id, team_nombre: team?.nombre };
        }
        if (
          inv.estado === 'expirada' ||
          (inv.estado === 'pendiente' && Date.parse(inv.expira_en) <= Date.now())
        ) {
          return {
            status: 'expired',
            team_id: inv.team_id,
            team_nombre: team?.nombre,
            expira_en: inv.expira_en,
          };
        }
        if (inv.estado === 'aceptada') {
          if (acc && inv.aceptada_por_user_id === acc.user.id) {
            if (latestReq?.estado === 'rechazada') {
              return {
                status: 'request_rejected',
                team_id: inv.team_id,
                team_nombre: team?.nombre,
                join_request_estado: 'rechazada',
              };
            }
            return {
              status: 'used_by_me',
              team_id: inv.team_id,
              team_nombre: team?.nombre,
              rol_sugerido: inv.rol_sugerido,
              join_request_estado: latestReq?.estado ?? 'pendiente',
              membership_estado: existingMem?.estado,
            };
          }
          return { status: 'used_by_other', team_id: inv.team_id, team_nombre: team?.nombre };
        }
        return {
          status: 'valid',
          team_id: inv.team_id,
          team_nombre: team?.nombre,
          rol_sugerido: inv.rol_sugerido,
          expira_en: inv.expira_en,
          requires_email_match: Boolean(inv.email_destino),
        };
      },

      async acceptInvitation(tokenHash) {
        const acc = requireAuthAccount();
        const inv = Array.from(server.invitations.values()).find((i) => i.token_hash === tokenHash);
        if (!inv) throw new Error('Invitación inválida.');

        const existingMem = Array.from(server.memberships.values()).find(
          (m) => m.team_id === inv.team_id && m.user_id === acc.user.id,
        );
        if (existingMem && existingMem.estado === 'activa') {
          throw new Error('Ya tienes una membresía activa en este equipo.');
        }
        if (existingMem && (existingMem.estado === 'revocada' || existingMem.estado === 'suspendida')) {
          throw new Error(`Membresía ${existingMem.estado}: no puede reactivarse mediante invitación.`);
        }

        if (inv.estado !== 'pendiente') throw new Error('Invitación ya consumida o revocada.');
        if (Date.parse(inv.expira_en) <= Date.now()) {
          inv.estado = 'expirada';
          server.auditEvents.push({
            teamId: inv.team_id,
            accion: 'invitacion_expirada',
            actorMembershipId: null,
          });
          throw new Error('La invitación ha expirado.');
        }
        if (inv.email_destino && inv.email_destino.toLowerCase() !== (acc.user.email ?? '').toLowerCase()) {
          throw new Error('Invitación restringida a otro correo.');
        }

        const now = new Date().toISOString();
        inv.estado = 'aceptada';
        inv.aceptada_por_user_id = acc.user.id;
        inv.aceptada_en = now;

        let req = Array.from(server.joinRequests.values()).find(
          (r) =>
            r.team_id === inv.team_id &&
            r.solicitante_user_id === acc.user.id &&
            r.estado === 'pendiente',
        );
        if (!req) {
          req = {
            id: crypto.randomUUID(),
            team_id: inv.team_id,
            solicitante_user_id: acc.user.id,
            invitation_id: inv.id,
            estado: 'pendiente',
            created_at: now,
            updated_at: now,
          };
          server.joinRequests.set(req.id, req);
        }

        let membership = existingMem;
        if (membership) {
          membership.rol = null;
          membership.estado = 'pendiente';
          membership.origen = 'invitacion';
          membership.invitation_id = inv.id;
          membership.join_request_id = req.id;
          membership.revision += 1;
          membership.updated_at = now;
        } else {
          membership = {
            id: crypto.randomUUID(),
            user_id: acc.user.id,
            team_id: inv.team_id,
            rol: null,
            estado: 'pendiente',
            origen: 'invitacion',
            invitation_id: inv.id,
            join_request_id: req.id,
            revision: 1,
            created_at: now,
            updated_at: now,
          };
          server.memberships.set(membership.id, membership);
        }
        const teamObj = server.teams.get(inv.team_id);
        return {
          invitation: inv,
          join_request: req,
          membership,
          team: teamObj
            ? { id: teamObj.id, nombre: teamObj.nombre, descripcion: teamObj.descripcion }
            : undefined,
        };
      },

      async listTeamGovernance(teamId): Promise<TeamGovernanceSnapshot> {
        const mem = requireActiveMembership(teamId);
        if (!canPerformPermissionAction('team:invite', { membership: mem })) {
          throw new Error('RLS denegado: solo un Administrador activo puede consultar solicitudes e invitaciones.');
        }
        const members = Array.from(server.memberships.values())
          .filter((m) => m.team_id === teamId)
          .map((m) => {
            const acc = Array.from(server.accountsByEmail.values()).find((a) => a.user.id === m.user_id);
            const user: User = acc?.user ?? {
              id: m.user_id,
              nombre: 'Integrante',
              es_registro_local: true,
              created_at: m.created_at,
              updated_at: m.updated_at,
            };
            const perfiles = Array.from(server.perfilesMusicales.values())
              .map((p) => p.record)
              .filter((p) => p.membership_id === m.id && p.team_id === teamId);
            return { membership: m, user, perfiles };
          });
        const invitations = Array.from(server.invitations.values())
          .filter((i) => i.team_id === teamId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        const join_requests = Array.from(server.joinRequests.values())
          .filter((r) => r.team_id === teamId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((r) => {
            const acc = Array.from(server.accountsByEmail.values()).find(
              (a) => a.user.id === r.solicitante_user_id,
            );
            return {
              request: r,
              solicitante_nombre: acc?.user.nombre ?? 'Integrante sin nombre',
              solicitante_email: acc?.user.email ?? null,
            };
          });
        return { members, invitations, join_requests };
      },

      async listMyJoinRequests(): Promise<MyJoinRequestSummary[]> {
        const acc = requireAuthAccount();
        return Array.from(server.joinRequests.values())
          .filter((r) => r.solicitante_user_id === acc.user.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((r) => {
            const teamObj = server.teams.get(r.team_id);
            const mem = Array.from(server.memberships.values()).find(
              (m) => m.team_id === r.team_id && m.user_id === acc.user.id,
            );
            return {
              request: r,
              team_nombre: teamObj?.nombre ?? 'Equipo',
              team_descripcion: teamObj?.descripcion ?? null,
              membership_estado: mem?.estado ?? null,
              membership_rol: mem?.rol ?? null,
            };
          });
      },

      async revokeInvitation(invitationId, teamId) {
        const mem = requireActiveMembership(teamId);
        if (!canPerformPermissionAction('team:invite', { membership: mem })) {
          throw new Error('RLS denegado.');
        }
        const inv = server.invitations.get(invitationId);
        if (!inv || inv.team_id !== teamId) throw new Error('No encontrada.');
        inv.estado = 'revocada';
      },

      async submitJoinRequest(teamId, mensaje) {
        const acc = requireAuthAccount();
        const now = new Date().toISOString();
        const req: JoinRequest = {
          id: crypto.randomUUID(),
          team_id: teamId,
          solicitante_user_id: acc.user.id,
          invitation_id: null,
          mensaje,
          estado: 'pendiente',
          created_at: now,
          updated_at: now,
        };
        server.joinRequests.set(req.id, req);
        return req;
      },

      async reviewJoinRequest(input) {
        const req = server.joinRequests.get(input.join_request_id);
        if (!req) throw new Error('Solicitud no encontrada.');
        const adminMem = requireActiveMembership(req.team_id);
        if (!canPerformPermissionAction('team:review_join_requests', { membership: adminMem })) {
          throw new Error('RLS denegado: solo Administrador revisa solicitudes.');
        }
        req.estado = input.approve ? 'aprobada' : 'rechazada';
        req.revisada_por_membership_id = adminMem.id;
        req.revisada_en = new Date().toISOString();
        req.rol_asignado = input.approve ? (input.rol_asignado ?? 'integrante') : null;

        let membership = Array.from(server.memberships.values()).find(
          (m) => m.team_id === req.team_id && m.user_id === req.solicitante_user_id,
        ) ?? null;

        if (input.approve) {
          const now = new Date().toISOString();
          if (membership) {
            membership.rol = req.rol_asignado ?? 'integrante';
            membership.estado = 'activa';
            membership.revision += 1;
          } else {
            membership = {
              id: crypto.randomUUID(),
              user_id: req.solicitante_user_id,
              team_id: req.team_id,
              rol: req.rol_asignado ?? 'integrante',
              estado: 'activa',
              origen: req.invitation_id ? 'invitacion' : 'solicitud_directa',
              revision: 1,
              created_at: now,
              updated_at: now,
            };
            server.memberships.set(membership.id, membership);
          }
        } else if (membership && membership.estado === 'pendiente') {
          server.memberships.delete(membership.id);
          membership = null;
        }
        return { join_request: req, membership };
      },

      async updateMembershipAccess(input) {
        const target = server.memberships.get(input.membership_id);
        if (!target) throw new Error('Membresía no encontrada.');
        const acc = requireAuthAccount();
        const isSelfWithdraw =
          input.new_estado === 'retirada' && target.user_id === acc.user.id;
        let isAdmin = false;
        try {
          const adminMem = requireActiveMembership(target.team_id);
          isAdmin = canPerformPermissionAction('team:manage_members', { membership: adminMem });
        } catch {
          isAdmin = false;
        }
        if (!isSelfWithdraw && !isAdmin) {
          throw new Error('RLS denegado: solo Administrador gestiona membresías.');
        }
        if (isSelfWithdraw && !isAdmin && input.new_rol !== target.rol) {
          throw new Error('No está permitido alterar el rol durante una retirada voluntaria.');
        }

        const teamMems = Array.from(server.memberships.values()).filter(
          (m) => m.team_id === target.team_id,
        );
        if (
          !canRemoveOrDemoteAdmin(teamMems, target.id, input.new_rol, input.new_estado)
        ) {
          throw new Error(
            'No se puede suspender, rebajar ni retirar al último Administrador activo.',
          );
        }

        target.rol = input.new_rol;
        target.estado = input.new_estado;
        target.revision += 1;
        target.updated_at = new Date().toISOString();

        if (input.new_estado === 'revocada') {
          for (const col of server.collaborators.values()) {
            if (col.membership_id === target.id) col.estado = 'revocado';
          }
        }
        return target;
      },

      async linkLocalMemberAccount() {
        throw new Error('Usa vinculación administrativa directa cuando el usuario exista.');
      },

      async publishSetlistVersionOfficial(input) {
        const setlistTeamId = input.version.team_id;
        const mem = requireActiveMembership(setlistTeamId);
        if (!canPerformPermissionAction('setlist:publish_official', { membership: mem })) {
          throw new Error('RLS denegado: solo Director musical publica versión oficial.');
        }
        const existingSl = server.setlists.get(input.setlist_id);
        if (!existingSl || existingSl.record.team_id !== setlistTeamId) {
          throw new Error('Setlist no encontrado.');
        }
        if (existingSl.record.estado === 'archivado') {
          throw new Error('No se puede publicar un setlist archivado.');
        }
        const alreadyPublished = server.versions.get(input.version.id);
        if (alreadyPublished?.record.setlist_id === input.setlist_id) return alreadyPublished.record;
        const existingCount = Array.from(server.versions.values()).filter(
          (v) => v.record.setlist_id === input.setlist_id,
        ).length;
        const published: SetlistVersion = {
          ...input.version,
          numero_version: existingCount + 1,
          version_anterior_id: existingSl.record.version_vigente_id ?? null,
          estado_publicacion: 'publicada_oficial',
          publicada_por: mem.id,
          publicada_en: new Date().toISOString(),
          notas_publicacion: input.notas_publicacion ?? input.version.notas_publicacion,
        };
        server.versions.set(published.id, {
          record: published,
          items: structuredClone(input.items),
          cursor: server.nextCursor(),
        });
        server.setlists.set(existingSl.record.id, {
          record: {
            ...existingSl.record,
            version_vigente_id: published.id,
            estado: 'publicado',
            revision_borrador: existingSl.record.revision_borrador + 1,
            updated_at: new Date().toISOString(),
          },
          cursor: server.nextCursor(),
        });
        server.addNotification({
          id: crypto.randomUUID(),
          team_id: setlistTeamId,
          membership_id: null,
          alcance: 'equipo_local',
          tipo: 'propuesta',
          titulo: published.version_anterior_id ? 'Setlist actualizado' : 'Nuevo setlist publicado',
          mensaje: published.version_anterior_id ? 'El setlist del próximo servicio ha sido actualizado.' :
            'Ya puedes consultar las canciones del próximo servicio.',
          referencia_tipo: 'setlist_version',
          referencia_id: published.id,
          clave_idempotencia: 'setlist-version:' + published.id,
          created_at: new Date().toISOString(),
        });
        return published;
      },

      async restoreSetlistOfficial(input) {
        const existingSl = server.setlists.get(input.setlist_id);
        if (!existingSl) {
          throw new Error('Setlist no encontrado.');
        }
        const mem = requireActiveMembership(existingSl.record.team_id);
        if (!canPerformPermissionAction('setlist:restore_archived', { membership: mem })) {
          throw new Error('RLS denegado: solo Administrador o Director musical restaura setlists.');
        }
        const nextEstado: Setlist['estado'] = existingSl.record.version_vigente_id
          ? 'publicado'
          : 'borrador';
        const restored: Setlist = {
          ...existingSl.record,
          estado: nextEstado,
          restored_by: mem.user_id,
          restored_at: new Date().toISOString(),
          revision_borrador: existingSl.record.revision_borrador + 1,
          updated_at: new Date().toISOString(),
        };
        server.setlists.set(restored.id, { record: restored, cursor: server.nextCursor() });
        server.auditEvents.push({
          teamId: restored.team_id,
          accion: 'setlist_restaurado_oficial',
          actorMembershipId: mem.id,
        });
        return restored;
      },

      async grantCollaborator(input) {
        const mem = requireActiveMembership(input.team_id);
        if (!canPerformPermissionAction('setlist:manage_collaborators', { membership: mem })) {
          throw new Error('RLS denegado.');
        }
        const col: SetlistCollaborator = {
          id: crypto.randomUUID(),
          setlist_id: input.setlist_id,
          membership_id: input.membership_id,
          nivel_acceso: input.nivel_acceso,
          autorizado_por: mem.id,
          estado: 'activo',
          created_at: new Date().toISOString(),
        };
        server.collaborators.set(col.id, col);
        return col;
      },

      async revokeCollaborator(collaboratorId, teamId) {
        requireActiveMembership(teamId);
        const col = server.collaborators.get(collaboratorId);
        if (col) col.estado = 'revocado';
      },

      async reviewChangeProposal(input) {
        const prop = server.proposals.get(input.proposal_id);
        if (!prop) throw new Error('Propuesta no encontrada.');
        const mem = requireActiveMembership(prop.team_id);
        if (
          input.approve &&
          !canPerformPermissionAction('setlist:approve_proposal', {
            membership: mem,
            proposalAuthorMembershipId: prop.autor_membership_id,
            allowDirectorSelfApproval: false,
          })
        ) {
          throw new Error('Autoaprobación bloqueada o rol no autorizado.');
        }
        prop.estado = input.approve ? 'aprobada' : 'rechazada';
        return prop;
      },

      async pushSyncBatch(teamId, operations) {
        const mem = requireActiveMembership(teamId);
        const results: SyncPushOutcomeItem[] = [];

        const makeConflict = (
          op: { id: string; entidad_id: string; revision_base: number; payload: Record<string, unknown> },
          entidadTipo: string,
          revRemota: number,
          datosRemotos: Record<string, unknown>,
        ): SyncPushOutcomeItem => {
          const now = new Date().toISOString();
          const conflict: SyncConflict = {
            id: crypto.randomUUID(),
            pending_operation_id: op.id,
            team_id: teamId,
            entidad_tipo: entidadTipo,
            entidad_id: op.entidad_id,
            actor_membership_id: mem.id,
            revision_base: op.revision_base,
            revision_remota: revRemota,
            datos_base: null,
            datos_locales: op.payload,
            datos_remotos: datosRemotos,
            estado: 'pendiente',
            created_at: now,
            updated_at: now,
          };
          server.conflicts.set(conflict.id, { record: conflict, cursor: server.nextCursor() });
          return {
            operation_id: op.id,
            outcome: 'conflict',
            persisted: false,
            conflict_id: conflict.id,
            revision_remota: revRemota,
            conflict,
          };
        };

        const finishOp = (
          idemKey: string,
          res: SyncPushOutcomeItem,
          auditAction?: string,
        ) => {
          if (auditAction && res.persisted === true) {
            server.auditEvents.push({
              teamId,
              accion: auditAction,
              actorMembershipId: mem.id,
            });
          }
          server.receipts.set(idemKey, res);
          results.push(res);
        };

        for (const op of operations) {
          const idemKey = `${teamId}:${op.clave_idempotencia ?? op.id}`;
          const prev = server.receipts.get(idemKey);
          if (prev) {
            if (prev.outcome === 'applied' && prev.persisted !== true) {
              results.push({ ...prev, replayed: true, legacy_receipt_unverified: true });
            } else {
              results.push({ ...prev, replayed: true });
            }
            continue;
          }

          if (op.entidad_tipo === 'song') {
            if (!canPerformPermissionAction('song:write', { membership: mem })) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Tu rol actual no permite modificar canciones.',
              });
              continue;
            }
            const existing = server.songs.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Violación de aislamiento entre equipos.',
              });
              continue;
            }
            if (op.operacion === 'permanent_delete') {
              if (!canPerformPermissionAction('song:delete', { membership: mem })) {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_auth',
                  persisted: false,
                  error: 'Tu rol actual no permite eliminar canciones permanentemente.',
                });
                continue;
              }
              if (existing) {
                for (const [arrId, arrEntry] of Array.from(server.arrangements.entries())) {
                  if (arrEntry.record.song_id === op.entidad_id && arrEntry.record.team_id === teamId) {
                    server.arrangements.delete(arrId);
                    server.arrangementSections.delete(arrId);
                  }
                }
                for (const [itemId, item] of Array.from(server.setlistDraftItems.entries())) {
                  if (item.song_id === op.entidad_id) {
                    server.setlistDraftItems.delete(itemId);
                  }
                }
                for (const [resId, resEntry] of Array.from(server.resources.entries())) {
                  if (resEntry.meta.song_id === op.entidad_id && resEntry.meta.team_id === teamId) {
                    server.resources.delete(resId);
                  }
                }
                server.songs.delete(op.entidad_id);
              }
              server.deletions.set(`song:${op.entidad_id}`, {
                team_id: teamId,
                entidad_tipo: 'song',
                entidad_id: op.entidad_id,
                cursor: server.nextCursor(),
              });
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: existing?.record.revision ?? 1 },
                'song_eliminada_sync',
              );
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(idemKey, makeConflict(op, 'song', existing.record.revision, { ...existing.record }));
              continue;
            }
            const payloadSong = op.payload as unknown as Partial<Song>;
            if (!existing && (op.operacion === 'soft_delete' || !payloadSong.titulo?.trim())) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_unsupported',
                persisted: false,
                error: 'La canción requiere título válido para crearse.',
              });
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextSong: Song = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                team_id: teamId,
                titulo: String(payloadSong.titulo ?? 'Sin título'),
                activa: true,
                revision: 1,
                created_by: mem.user_id,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...payloadSong,
              activa: op.operacion === 'soft_delete' ? false : (payloadSong.activa ?? existing?.record.activa ?? true),
              id: op.entidad_id,
              team_id: teamId,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.songs.set(nextSong.id, { record: nextSong, cursor: server.nextCursor() });
            finishOp(
              idemKey,
              {
                operation_id: op.id,
                outcome: 'applied',
                persisted: true,
                resulting_revision: nextRev,
              },
              existing ? 'song_actualizada_sync' : 'song_creada_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'arrangement') {
            if (!canPerformPermissionAction('song:write', { membership: mem })) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Tu rol actual no permite modificar arreglos.',
              });
              continue;
            }
            const payloadObj = op.payload as Record<string, unknown>;
            const pArr = (
              payloadObj.arrangement && typeof payloadObj.arrangement === 'object'
                ? payloadObj.arrangement
                : payloadObj
            ) as Partial<Arrangement> & { nombre?: string };

            const hasSectionsKey = 'sections' in payloadObj;
            const sectionsCount = Number(payloadObj.sections_count ?? 0);
            if (!hasSectionsKey && sectionsCount > 0) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_unsupported',
                persisted: false,
                error: 'El arreglo declara secciones musicales que no fueron incluidas en el payload.',
              });
              continue;
            }

            const existing = server.arrangements.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'El arreglo pertenece a otro equipo.',
              });
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(
                idemKey,
                makeConflict(op, 'arrangement', existing.record.revision, { ...existing.record }),
              );
              continue;
            }
            const parentSongId = String(pArr.song_id ?? existing?.record.song_id ?? '');
            const parentSong = server.songs.get(parentSongId);
            if (!existing && (!parentSong || parentSong.record.team_id !== teamId)) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_unsupported',
                persisted: false,
                error: 'La canción padre del arreglo no existe en el equipo.',
              });
              continue;
            }
            const resolvedName = (pArr.nombre_arreglo ?? pArr.nombre ?? existing?.record.nombre_arreglo ?? '').trim();
            if (!resolvedName) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_unsupported',
                persisted: false,
                error: 'Falta nombre_arreglo.',
              });
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextArr: Arrangement = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                song_id: parentSongId,
                team_id: teamId,
                nombre_arreglo: resolvedName,
                tonalidad_base_raiz: pArr.tonalidad_base_raiz ?? 'C',
                tonalidad_base_modo: pArr.tonalidad_base_modo ?? 'mayor',
                preferencia_alteraciones: pArr.preferencia_alteraciones ?? 'auto',
                es_predeterminado: Boolean(pArr.es_predeterminado),
                revision: 1,
                created_by: mem.user_id,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...pArr,
              nombre_arreglo: resolvedName,
              id: op.entidad_id,
              team_id: teamId,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.arrangements.set(nextArr.id, { record: nextArr, cursor: server.nextCursor() });
            if (hasSectionsKey && Array.isArray(payloadObj.sections)) {
              server.arrangementSections.set(
                nextArr.id,
                structuredClone(payloadObj.sections as SongSectionWithLines[]),
              );
            }
            finishOp(
              idemKey,
              {
                operation_id: op.id,
                outcome: 'applied',
                persisted: true,
                resulting_revision: nextRev,
              },
              existing ? 'arrangement_actualizado_sync' : 'arrangement_creado_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'setlist') {
            const canCollab = Array.from(server.collaborators.values()).some(
              (c) =>
                c.setlist_id === op.entidad_id &&
                c.membership_id === mem.id &&
                c.estado === 'activo' &&
                c.nivel_acceso === 'editar_borrador',
            );
            if (mem.rol !== 'administrador' && mem.rol !== 'director_musical' && !canCollab) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Solo Director musical o colaborador autorizado puede editar setlists.',
              });
              continue;
            }
            const pSl = op.payload as Record<string, unknown>;
            if (pSl.estado === 'publicado' || pSl.version_vigente_id || pSl.action === 'publish_official') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'La publicación oficial solo puede ejecutarse mediante rpc_publish_setlist_version.',
              });
              continue;
            }
            const existing = server.setlists.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'El setlist pertenece a otro equipo.',
              });
              continue;
            }
            if (op.operacion === 'permanent_delete') {
              if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_auth',
                  persisted: false,
                  error: 'Solo administradores y directores musicales pueden eliminar setlists permanentemente.',
                });
                continue;
              }
              if (existing) {
                for (const [svcId, svcEntry] of Array.from(server.services.entries())) {
                  if (svcEntry.record.team_id === teamId && svcEntry.record.setlist_id === op.entidad_id) {
                    server.services.set(svcId, {
                      record: {
                        ...svcEntry.record,
                        setlist_id: null,
                        setlist_version_id: null,
                        revision: svcEntry.record.revision + 1,
                      },
                      cursor: server.nextCursor(),
                    });
                  }
                }
                for (const [itemId, item] of Array.from(server.setlistDraftItems.entries())) {
                  if (item.setlist_id === op.entidad_id) {
                    server.setlistDraftItems.delete(itemId);
                  }
                }
                for (const [verId, verEntry] of Array.from(server.versions.entries())) {
                  if (verEntry.record.setlist_id === op.entidad_id && verEntry.record.team_id === teamId) {
                    server.versions.delete(verId);
                  }
                }
                for (const [colId, col] of Array.from(server.collaborators.entries())) {
                  if (col.setlist_id === op.entidad_id && col.team_id === teamId) {
                    server.collaborators.delete(colId);
                  }
                }
                for (const [propId, prop] of Array.from(server.proposals.entries())) {
                  if (prop.setlist_id === op.entidad_id && prop.team_id === teamId) {
                    server.proposals.delete(propId);
                  }
                }
                server.setlists.delete(op.entidad_id);
              }
              server.deletions.set(`setlist:${op.entidad_id}`, {
                team_id: teamId,
                entidad_tipo: 'setlist',
                entidad_id: op.entidad_id,
                cursor: server.nextCursor(),
              });
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: existing?.record.revision_borrador ?? 1 },
                'setlist_eliminado_sync',
              );
              continue;
            }
            if (existing && existing.record.revision_borrador !== op.revision_base) {
              finishOp(
                idemKey,
                makeConflict(op, 'setlist', existing.record.revision_borrador, { ...existing.record }),
              );
              continue;
            }
            if (!existing) {
              if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_auth',
                  persisted: false,
                  error: 'Solo Director musical puede crear un setlist.',
                });
                continue;
              }
              const now = new Date().toISOString();
              const sl: Setlist = {
                id: op.entidad_id,
                team_id: teamId,
                nombre: String(pSl.nombre ?? 'Setlist'),
                descripcion: pSl.descripcion as string | undefined,
                estado: 'borrador',
                version_vigente_id: null,
                revision_borrador: 1,
                created_by: mem.user_id,
                created_at: now,
                updated_at: now,
              };
              server.setlists.set(sl.id, { record: sl, cursor: server.nextCursor() });
              if (Array.isArray(pSl.items)) {
                (pSl.items as SetlistDraftItem[]).forEach((it, idx) => {
                  server.setlistDraftItems.set(it.id, {
                    ...it,
                    setlist_id: sl.id,
                    posicion: idx + 1,
                  });
                });
              }
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: 1 },
                'setlist_creado_sync',
              );
              continue;
            }

            if (existing.record.estado === 'archivado') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Un setlist archivado no puede modificarse ni restaurarse en lote genérico.',
              });
              continue;
            }
            if (existing.record.estado === 'publicado' && mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
              finishOp(idemKey, { operation_id: op.id, outcome: 'rejected_auth', persisted: false,
                error: 'Solo administradores y directores pueden editar un setlist publicado.' });
              continue;
            }

            const action = pSl.action as string | undefined;
            if (action) {
              if (existing.record.estado !== 'borrador' && existing.record.estado !== 'en_revision' && existing.record.estado !== 'publicado') {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_auth',
                  persisted: false,
                  error: 'No se pueden editar ítems de un setlist publicado o archivado.',
                });
                continue;
              }
              if (action === 'add_item') {
                const item = pSl.item as SetlistDraftItem | undefined;
                if (!item || typeof item !== 'object') {
                  finishOp(idemKey, {
                    operation_id: op.id,
                    outcome: 'rejected_unsupported',
                    persisted: false,
                    error: 'add_item requiere objeto item completo.',
                  });
                  continue;
                }
                const currentItems = Array.from(server.setlistDraftItems.values()).filter(
                  (d) => d.setlist_id === existing.record.id,
                );
                server.setlistDraftItems.set(item.id, {
                  ...item,
                  setlist_id: existing.record.id,
                  posicion: currentItems.length + 1,
                });
              } else if (action === 'update_item') {
                const itemId = String(pSl.item_id ?? '');
                const item = pSl.item as SetlistDraftItem | undefined;
                const existingItem = server.setlistDraftItems.get(itemId);
                if (!item || !existingItem || existingItem.setlist_id !== existing.record.id) {
                  finishOp(idemKey, {
                    operation_id: op.id,
                    outcome: 'rejected_unsupported',
                    persisted: false,
                    error: 'El ítem a actualizar no existe.',
                  });
                  continue;
                }
                server.setlistDraftItems.set(itemId, {
                  ...existingItem,
                  ...item,
                  id: itemId,
                  setlist_id: existing.record.id,
                });
              } else if (action === 'reorder') {
                const order = pSl.order as string[] | undefined;
                const currentItems = Array.from(server.setlistDraftItems.values()).filter(
                  (d) => d.setlist_id === existing.record.id,
                );
                if (
                  !Array.isArray(order) ||
                  order.length !== currentItems.length ||
                  order.some((id) => server.setlistDraftItems.get(id)?.setlist_id !== existing.record.id)
                ) {
                  finishOp(idemKey, {
                    operation_id: op.id,
                    outcome: 'rejected_unsupported',
                    persisted: false,
                    error: 'order inválido.',
                  });
                  continue;
                }
                order.forEach((id, idx) => {
                  const row = server.setlistDraftItems.get(id)!;
                  server.setlistDraftItems.set(id, { ...row, posicion: idx + 1 });
                });
              } else if (action === 'remove_item') {
                const itemId = String(pSl.item_id ?? '');
                const existingItem = server.setlistDraftItems.get(itemId);
                if (!existingItem || existingItem.setlist_id !== existing.record.id) {
                  finishOp(idemKey, {
                    operation_id: op.id,
                    outcome: 'rejected_unsupported',
                    persisted: false,
                    error: 'Ítem no encontrado para eliminar.',
                  });
                  continue;
                }
                server.setlistDraftItems.delete(itemId);
                const remaining = Array.from(server.setlistDraftItems.values())
                  .filter((d) => d.setlist_id === existing.record.id)
                  .sort((a, b) => a.posicion - b.posicion);
                remaining.forEach((row, idx) => {
                  server.setlistDraftItems.set(row.id, { ...row, posicion: idx + 1 });
                });
              } else {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_unsupported',
                  persisted: false,
                  error: `Acción no soportada: ${action}`,
                });
                continue;
              }
              const nextRev = existing.record.revision_borrador + 1;
              server.setlists.set(existing.record.id, {
                record: {
                  ...existing.record,
                  revision_borrador: nextRev,
                  updated_at: new Date().toISOString(),
                },
                cursor: server.nextCursor(),
              });
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
                `setlist_${action}_sync`,
              );
              continue;
            }

            if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Solo Director musical edita metadatos o archiva setlists.',
              });
              continue;
            }
            if (existing.record.estado !== 'borrador' && existing.record.estado !== 'en_revision' && existing.record.estado !== 'publicado' && op.operacion !== 'soft_delete') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Setlist publicado no editable en cabecera.',
              });
              continue;
            }
            const nextRev = existing.record.revision_borrador + 1;
            server.setlists.set(existing.record.id, {
              record: {
                ...existing.record,
                nombre: (pSl.nombre as string | undefined) ?? existing.record.nombre,
                descripcion: 'descripcion' in pSl ? (pSl.descripcion as string | undefined) : existing.record.descripcion,
                estado: op.operacion === 'soft_delete' ? 'archivado' : ((pSl.estado as Setlist['estado'] | undefined) ?? existing.record.estado),
                revision_borrador: nextRev,
                updated_at: new Date().toISOString(),
              },
              cursor: server.nextCursor(),
            });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
              op.operacion === 'soft_delete' ? 'setlist_archivado_sync' : 'setlist_actualizado_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'team') {
            finishOp(idemKey, {
              operation_id: op.id,
              outcome: 'rejected_unsupported',
              persisted: false,
              error: 'La administración del equipo exige conexión mediante rpc_update_team_settings; rechazada en lote genérico para evitar LWW.',
            });
            continue;
          }

          if (op.entidad_tipo === 'perfil_musical') {
            const pPm = op.payload as Partial<PerfilMusical>;
            const targetMemId = pPm.membership_id ?? mem.id;
            const existing = server.perfilesMusicales.get(op.entidad_id);
            const ownerMemId = existing?.record.membership_id ?? targetMemId;
            if (ownerMemId !== mem.id && mem.rol !== 'administrador') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Solo puedes modificar tu propio perfil musical.',
              });
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(idemKey, makeConflict(op, 'perfil_musical', existing.record.revision, { ...existing.record }));
              continue;
            }
            if (op.operacion === 'soft_delete') {
              if (!existing) {
                finishOp(idemKey, {
                  operation_id: op.id,
                  outcome: 'rejected_unsupported',
                  persisted: false,
                  error: 'El perfil musical no existe en el servidor; no se realizó escritura.',
                });
                continue;
              }
              server.perfilesMusicales.delete(op.entidad_id);
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: existing.record.revision },
                'perfil_musical_eliminado_sync',
              );
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextPm: PerfilMusical = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                membership_id: targetMemId,
                instrumento: String(pPm.instrumento ?? ''),
                es_principal: Boolean(pPm.es_principal),
                revision: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...pPm,
              id: op.entidad_id,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.perfilesMusicales.set(nextPm.id, { record: nextPm, cursor: server.nextCursor() });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
              existing ? 'perfil_musical_actualizado_sync' : 'perfil_musical_creado_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'service') {
            if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Tu rol no permite modificar servicios.',
              });
              continue;
            }
            const pSvc = op.payload as Partial<Service>;
            if (op.operacion === 'soft_delete' || pSvc.estado === 'cancelado') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'La cancelación oficial exige rpc_cancel_service_official en línea.',
              });
              continue;
            }
            const existing = server.services.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'El servicio pertenece a otro equipo.',
              });
              continue;
            }
            if (op.operacion === 'permanent_delete') {
              if (!existing) { finishOp(idemKey, { operation_id: op.id, outcome: 'rejected_unsupported', persisted: false }); continue; }
              if (existing.record.revision !== op.revision_base) { finishOp(idemKey, makeConflict(op, 'service', existing.record.revision, { ...existing.record })); continue; }
              server.services.delete(op.entidad_id);
              for (const [id, a] of server.assignments) if (a.record.service_id === op.entidad_id && a.record.team_id === teamId) server.assignments.delete(id);
              for (const [id, p] of server.participations) if (p.record.service_id === op.entidad_id && p.record.team_id === teamId) server.participations.delete(id);
              server.deletions.set('service:' + op.entidad_id, { team_id: teamId, entidad_tipo: 'service', entidad_id: op.entidad_id, cursor: server.nextCursor() });
              finishOp(idemKey, { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: existing.record.revision }, 'service_eliminado_permanente');
              continue;
            }
            if (existing && existing.record.estado === 'cancelado') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Un servicio cancelado es histórico.',
              });
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(idemKey, makeConflict(op, 'service', existing.record.revision, { ...existing.record }));
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextSvc: Service = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                team_id: teamId,
                tipo_evento: pSvc.tipo_evento ?? 'servicio',
                titulo: String(pSvc.titulo ?? 'Servicio'),
                fecha: String(pSvc.fecha ?? '2026-12-20'),
                hora_inicio: String(pSvc.hora_inicio ?? '10:00'),
                responsable_membership_id: pSvc.responsable_membership_id ?? null,
                funciones_requeridas: pSvc.funciones_requeridas ?? [],
                estado: pSvc.estado ?? 'planificado',
                revision: 1,
                created_by: mem.user_id,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...pSvc,
              id: op.entidad_id,
              team_id: teamId,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.services.set(nextSvc.id, { record: nextSvc, cursor: server.nextCursor() });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
              existing ? 'service_actualizado_sync' : 'service_creado_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'assignment') {
            if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Tu rol no permite gestionar asignaciones.',
              });
              continue;
            }
            const pAsg = op.payload as Partial<Assignment>;
            const existing = server.assignments.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'La asignación pertenece a otro equipo.',
              });
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(idemKey, makeConflict(op, 'assignment', existing.record.revision, { ...existing.record }));
              continue;
            }
            const svcId = existing?.record.service_id ?? String(pAsg.service_id ?? '');
            const svc = server.services.get(svcId);
            if (!svc || svc.record.team_id !== teamId || svc.record.estado === 'cancelado') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Servicio inexistente o cancelado.',
              });
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextAsg: Assignment = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                service_id: svcId,
                team_id: teamId,
                membership_id: String(pAsg.membership_id ?? ''),
                funcion_musical: String(pAsg.funcion_musical ?? 'Músico'),
                estado: pAsg.estado ?? 'pendiente',
                creado_por: mem.user_id,
                revision: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...pAsg,
              id: op.entidad_id,
              team_id: teamId,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.assignments.set(nextAsg.id, { record: nextAsg, cursor: server.nextCursor() });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
              existing ? 'assignment_actualizada_sync' : 'assignment_creada_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'participation') {
            const pPart = op.payload as Partial<Participation>;
            if (pPart.membership_id !== mem.id) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Solo puedes responder tu propia asignación.',
              });
              continue;
            }
            const asg = server.assignments.get(String(pPart.assignment_id ?? ''));
            const svc = asg ? server.services.get(asg.record.service_id) : undefined;
            if (!asg || asg.record.team_id !== teamId || asg.record.membership_id !== mem.id || asg.record.service_id !== pPart.service_id) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Asignación inconsistente.',
              });
              continue;
            }
            if (!svc || svc.record.estado === 'cancelado') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'No se puede responder a una convocatoria de un servicio cancelado.',
              });
              continue;
            }
            if (asg.record.estado === 'cancelada_admin') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'La asignación fue cancelada administrativamente.',
              });
              continue;
            }
            for (const [pid, pEntry] of server.participations.entries()) {
              if (pEntry.record.assignment_id === asg.record.id && pEntry.record.es_respuesta_vigente) {
                server.participations.set(pid, {
                  record: { ...pEntry.record, es_respuesta_vigente: false },
                  cursor: server.nextCursor(),
                });
              }
            }
            const nextPart: Participation = {
              id: op.entidad_id,
              assignment_id: asg.record.id,
              service_id: asg.record.service_id,
              team_id: teamId,
              membership_id: mem.id,
              respuesta: pPart.respuesta ?? 'aceptado',
              comentario: pPart.comentario,
              es_respuesta_vigente: true,
              respondida_en: pPart.respondida_en ?? new Date().toISOString(),
            };
            server.participations.set(nextPart.id, { record: nextPart, cursor: server.nextCursor() });
            const nextAsgStatus: Assignment['estado'] =
              nextPart.respuesta === 'aceptado'
                ? 'aceptada'
                : nextPart.respuesta === 'rechazado'
                  ? 'rechazada'
                  : 'tentativa';
            server.assignments.set(asg.record.id, {
              record: { ...asg.record, estado: nextAsgStatus, revision: asg.record.revision + 1 },
              cursor: server.nextCursor(),
            });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: 1 },
              'participacion_registrada_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'announcement') {
            if (mem.rol !== 'administrador' && mem.rol !== 'director_musical') {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Tu rol no permite gestionar anuncios.',
              });
              continue;
            }
            const pAnn = op.payload as Partial<Announcement>;
            const existing = server.announcements.get(op.entidad_id);
            if (existing && existing.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'El anuncio pertenece a otro equipo.',
              });
              continue;
            }
            if (
              existing &&
              existing.record.estado === 'archivado' &&
              (op.operacion !== 'soft_delete' || (pAnn.estado ?? 'archivado') !== 'archivado')
            ) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'La restauración de un anuncio archivado requiere autorización en línea.',
              });
              continue;
            }
            if (existing && existing.record.revision !== op.revision_base) {
              finishOp(idemKey, makeConflict(op, 'announcement', existing.record.revision, { ...existing.record }));
              continue;
            }
            const nextRev = existing ? existing.record.revision + 1 : 1;
            const nextAnn: Announcement = {
              ...(existing?.record ?? {
                id: op.entidad_id,
                team_id: teamId,
                titulo: String(pAnn.titulo ?? 'Anuncio'),
                contenido: String(pAnn.contenido ?? ''),
                prioridad: pAnn.prioridad ?? 'normal',
                estado: pAnn.estado ?? 'activo',
                creado_por: mem.user_id,
                visible_desde: pAnn.visible_desde ?? new Date().toISOString(),
                activo: true,
                revision: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
              ...pAnn,
              estado: op.operacion === 'soft_delete' ? 'archivado' : (pAnn.estado ?? existing?.record.estado ?? 'activo'),
              activo: op.operacion === 'soft_delete' ? false : (pAnn.activo ?? existing?.record.activo ?? true),
              id: op.entidad_id,
              team_id: teamId,
              revision: nextRev,
              updated_at: new Date().toISOString(),
            };
            server.announcements.set(nextAnn.id, { record: nextAnn, cursor: server.nextCursor() });
            finishOp(
              idemKey,
              { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: nextRev },
              existing ? 'announcement_actualizado_sync' : 'announcement_creado_sync',
            );
            continue;
          }

          if (op.entidad_tipo === 'change_proposal') {
            const pProp = op.payload as Partial<ChangeProposal>;
            const sl = pProp.setlist_id ? server.setlists.get(pProp.setlist_id) : undefined;
            if (!sl || sl.record.team_id !== teamId) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'Setlist de propuesta no pertenece al equipo.',
              });
              continue;
            }
            if (pProp.autor_membership_id !== mem.id) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_auth',
                persisted: false,
                error: 'No autorizado para proponer cambios a nombre de otro miembro.',
              });
              continue;
            }
            const existing = server.proposals.get(op.entidad_id);
            if (!existing) {
              const now = new Date().toISOString();
              const nextProp: ChangeProposal = {
                id: op.entidad_id,
                setlist_id: sl.record.id,
                team_id: teamId,
                revision_borrador_base: pProp.revision_borrador_base ?? 1,
                autor_membership_id: mem.id,
                tipo_cambio: pProp.tipo_cambio ?? 'editar_metadatos',
                elemento_objetivo_tipo: pProp.elemento_objetivo_tipo ?? 'setlist',
                elemento_objetivo_id: pProp.elemento_objetivo_id ?? null,
                valor_anterior: pProp.valor_anterior,
                valor_propuesto: pProp.valor_propuesto ?? {},
                comentario_autor: pProp.comentario_autor,
                estado: 'pendiente',
                created_at: now,
                updated_at: now,
              };
              server.proposals.set(nextProp.id, nextProp);
              finishOp(
                idemKey,
                { operation_id: op.id, outcome: 'applied', persisted: true, resulting_revision: 1 },
                'change_proposal_creada_sync',
              );
              continue;
            }
            const sameData =
              existing.team_id === teamId &&
              existing.setlist_id === sl.record.id &&
              existing.autor_membership_id === mem.id &&
              JSON.stringify(existing.valor_propuesto) === JSON.stringify(pProp.valor_propuesto ?? {});
            const hasConfirmedReceipt = Array.from(server.receipts.values()).some(
              (r) =>
                r.outcome === 'applied' &&
                r.persisted === true &&
                r.operation_id === op.id,
            );
            if (sameData && hasConfirmedReceipt) {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'applied',
                persisted: true,
                resulting_revision: 1,
                replayed: true,
              });
            } else {
              finishOp(idemKey, {
                operation_id: op.id,
                outcome: 'rejected_unsupported',
                persisted: false,
                error: 'La propuesta ya existía sin nueva escritura.',
              });
            }
            continue;
          }

          finishOp(idemKey, {
            operation_id: op.id,
            outcome: 'rejected_unsupported',
            persisted: false,
            error: `La entidad "${op.entidad_tipo}" no admite aplicación automática por lote.`,
          });
        }

        return results;
      },

      async pullSyncChanges(teamId, cursor) {
        const acc = requireAuthAccount();
        const mem = requireActiveMembership(teamId);
        const team = server.teams.get(teamId);
        const teamMemberships = Array.from(server.memberships.values()).filter(
          (m) => m.team_id === teamId,
        );
        const teamUserIds = new Set(teamMemberships.map((m) => m.user_id));
        const users = Array.from(server.accountsByEmail.values())
          .map((a) => a.user)
          .filter((u) => teamUserIds.has(u.id));
        const perfiles = Array.from(server.perfilesMusicales.values())
          .filter((x) => teamMemberships.some((m) => m.id === x.record.membership_id) && x.cursor > cursor)
          .map((x) => x.record);
        const songs = Array.from(server.songs.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        const arrEntries = Array.from(server.arrangements.values()).filter(
          (x) => x.record.team_id === teamId && x.cursor > cursor,
        );
        const arrangements = arrEntries.map((x) => x.record);
        const songSections = arrEntries.flatMap((x) =>
          (server.arrangementSections.get(x.record.id) ?? []).map((sec) => ({
            id: sec.id,
            arrangement_id: sec.arrangement_id,
            orden: sec.orden,
            tipo_seccion: sec.tipo_seccion,
            etiqueta_seccion: sec.etiqueta_seccion,
            indicaciones_seccion: sec.indicaciones_seccion,
            created_at: sec.created_at,
            updated_at: sec.updated_at,
          })),
        );
        const sectionLines = arrEntries.flatMap((x) =>
          (server.arrangementSections.get(x.record.id) ?? []).flatMap((sec) =>
            sec.lineas.map((ln) => ({
              id: ln.id,
              section_id: ln.section_id,
              orden: ln.orden,
              tipo_linea: ln.tipo_linea,
              texto_letra: ln.texto_letra,
              compases_texto: ln.compases_texto,
              created_at: ln.created_at,
            })),
          ),
        );
        const chordPlacements = arrEntries.flatMap((x) =>
          (server.arrangementSections.get(x.record.id) ?? []).flatMap((sec) =>
            sec.lineas.flatMap((ln) => ln.acordes),
          ),
        );
        const setlistEntries = Array.from(server.setlists.values()).filter(
          (x) => x.record.team_id === teamId && x.cursor > cursor,
        );
        const setlists = setlistEntries.map((x) => x.record);
        const pulledSetlistIds = new Set(setlists.map((s) => s.id));
        const setlistDraftItems = Array.from(server.setlistDraftItems.values())
          .filter((d) => pulledSetlistIds.has(d.setlist_id))
          .map((d) => ({ ...d, posicion: Math.max(0, d.posicion - 1) }));
        const setlistVersions = Array.from(server.versions.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => ({ version: x.record, items: x.items }));
        const setlistCollaborators = Array.from(server.collaborators.values()).filter((c) =>
          Array.from(server.setlists.values()).some(
            (s) => s.record.id === c.setlist_id && s.record.team_id === teamId,
          ),
        );
        const changeProposals = Array.from(server.proposals.values()).filter(
          (p) => p.team_id === teamId,
        );
        const invitations =
          mem.rol === 'administrador'
            ? Array.from(server.invitations.values())
                .filter((i) => i.team_id === teamId)
                .map((i) => ({ ...i, token_hash: 'sha256:redacted' }))
            : [];
        const joinRequests = Array.from(server.joinRequests.values()).filter(
          (jr) =>
            jr.team_id === teamId &&
            (jr.solicitante_user_id === acc.user.id || mem.rol === 'administrador'),
        );
        const songResources = Array.from(server.resources.values())
          .filter((r) => r.meta.team_id === teamId)
          .map((r) => ({ ...r.meta, descargado_offline: false, estado_subida: 'subido' as const }));
        const services = Array.from(server.services.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        const assignments = Array.from(server.assignments.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        const participations = Array.from(server.participations.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        const announcements = Array.from(server.announcements.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        const notifications = Array.from(server.notifications.values())
          .filter(
            (x) =>
              x.record.team_id === teamId &&
              x.cursor > cursor &&
              (x.record.membership_id === null || x.record.membership_id === mem.id),
          )
          .map((x) => x.record);
        const conflicts = Array.from(server.conflicts.values())
          .filter((x) => x.record.team_id === teamId && x.cursor > cursor)
          .map((x) => x.record);
        return {
          next_cursor: server.seq,
          teams: team ? [team] : [],
          users,
          memberships: teamMemberships,
          perfiles_musicales: perfiles,
          songs,
          arrangements,
          song_sections: songSections,
          section_lines: sectionLines,
          chord_placements: chordPlacements,
          song_resources: songResources,
          setlists,
          setlist_draft_items: setlistDraftItems,
          setlist_versions: setlistVersions,
          setlist_collaborators: setlistCollaborators,
          change_proposals: changeProposals,
          invitations,
          join_requests: joinRequests,
          services,
          assignments,
          participations,
          announcements,
          notifications,
          sync_conflicts: conflicts,
          deleted_entities: Array.from(server.deletions.values())
            .filter((d) => d.team_id === teamId && d.cursor > cursor)
            .map((d) => ({
              entidad_tipo: d.entidad_tipo,
              entidad_id: d.entidad_id,
              sync_cursor: d.cursor,
            })),
        };
      },

      async resolveSyncConflict(input) {
        const entry = server.conflicts.get(input.conflict_id);
        if (!entry) throw new Error('Conflicto no encontrado.');
        const mem = requireActiveMembership(entry.record.team_id);

        if (entry.record.entidad_tipo === 'setlist') {
          if (mem.rol !== 'director_musical') {
            throw new Error('RLS denegado: solo Director musical resuelve conflictos de setlists.');
          }
        } else if (entry.record.entidad_tipo === 'perfil_musical') {
          const pmEntry = server.perfilesMusicales.get(entry.record.entidad_id);
          if (mem.rol !== 'administrador' && pmEntry?.record.membership_id !== mem.id) {
            throw new Error('RLS denegado.');
          }
        } else if (!canPerformPermissionAction('sync:resolve_conflict', { membership: mem })) {
          throw new Error('RLS denegado: no autorizado a resolver conflictos.');
        }

        if (entry.record.estado !== 'pendiente') {
          throw new Error('El conflicto ya fue resuelto.');
        }
        if (
          input.decision === 'resuelto_fusionado' &&
          (!input.merged_data || typeof input.merged_data !== 'object')
        ) {
          throw new Error('La fusión manual requiere datos válidos.');
        }

        const targetData =
          input.decision === 'resuelto_local'
            ? entry.record.datos_locales
            : input.decision === 'resuelto_remoto'
              ? entry.record.datos_remotos
              : input.merged_data!;

        if (entry.record.entidad_tipo === 'song') {
          const songEntry = server.songs.get(entry.record.entidad_id);
          if (!songEntry || songEntry.record.team_id !== entry.record.team_id || songEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('La canción no existe o cambió nuevamente en el servidor.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pSong = targetData as Partial<Song>;
            songEntry.record = {
              ...songEntry.record,
              ...pSong,
              id: songEntry.record.id,
              team_id: songEntry.record.team_id,
              revision: songEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            songEntry.cursor = server.nextCursor();
          }
        } else if (entry.record.entidad_tipo === 'arrangement') {
          const arrEntry = server.arrangements.get(entry.record.entidad_id);
          if (!arrEntry || arrEntry.record.team_id !== entry.record.team_id || arrEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('El arreglo no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const td = targetData as Record<string, unknown>;
            const pArr = (
              td.arrangement && typeof td.arrangement === 'object' ? td.arrangement : td
            ) as Partial<Arrangement> & { nombre?: string };
            arrEntry.record = {
              ...arrEntry.record,
              ...pArr,
              nombre_arreglo: pArr.nombre_arreglo ?? pArr.nombre ?? arrEntry.record.nombre_arreglo,
              id: arrEntry.record.id,
              team_id: arrEntry.record.team_id,
              revision: arrEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            arrEntry.cursor = server.nextCursor();
            if (Array.isArray(td.sections)) {
              server.arrangementSections.set(
                arrEntry.record.id,
                structuredClone(td.sections as SongSectionWithLines[]),
              );
            }
          }
        } else if (entry.record.entidad_tipo === 'setlist') {
          const slEntry = server.setlists.get(entry.record.entidad_id);
          if (!slEntry || slEntry.record.team_id !== entry.record.team_id || slEntry.record.revision_borrador !== entry.record.revision_remota) {
            throw new Error('El setlist no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pSl = targetData as Partial<Setlist>;
            if (pSl.estado === 'publicado' || pSl.version_vigente_id) {
              throw new Error('No se puede publicar mediante resolución de conflicto.');
            }
            slEntry.record = {
              ...slEntry.record,
              nombre: pSl.nombre ?? slEntry.record.nombre,
              descripcion: 'descripcion' in pSl ? pSl.descripcion : slEntry.record.descripcion,
              revision_borrador: slEntry.record.revision_borrador + 1,
              updated_at: new Date().toISOString(),
            };
            slEntry.cursor = server.nextCursor();
          }
        } else if (entry.record.entidad_tipo === 'perfil_musical') {
          const pmEntry = server.perfilesMusicales.get(entry.record.entidad_id);
          if (!pmEntry || pmEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('El perfil musical no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pPm = targetData as Partial<PerfilMusical>;
            pmEntry.record = {
              ...pmEntry.record,
              ...pPm,
              id: pmEntry.record.id,
              revision: pmEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            pmEntry.cursor = server.nextCursor();
          }
        } else if (entry.record.entidad_tipo === 'service') {
          const svcEntry = server.services.get(entry.record.entidad_id);
          if (!svcEntry || svcEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('El servicio no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pSvc = targetData as Partial<Service>;
            if (svcEntry.record.estado === 'cancelado' || pSvc.estado === 'cancelado') {
              throw new Error('No se puede modificar ni cancelar un servicio desde resolución de conflictos.');
            }
            svcEntry.record = {
              ...svcEntry.record,
              ...pSvc,
              id: svcEntry.record.id,
              team_id: svcEntry.record.team_id,
              revision: svcEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            svcEntry.cursor = server.nextCursor();
          }
        } else if (entry.record.entidad_tipo === 'assignment') {
          const asgEntry = server.assignments.get(entry.record.entidad_id);
          if (!asgEntry || asgEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('La asignación no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pAsg = targetData as Partial<Assignment>;
            asgEntry.record = {
              ...asgEntry.record,
              funcion_musical: pAsg.funcion_musical ?? asgEntry.record.funcion_musical,
              estado: pAsg.estado ?? asgEntry.record.estado,
              notas: 'notas' in pAsg ? pAsg.notas : asgEntry.record.notas,
              revision: asgEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            asgEntry.cursor = server.nextCursor();
          }
        } else if (entry.record.entidad_tipo === 'announcement') {
          const annEntry = server.announcements.get(entry.record.entidad_id);
          if (!annEntry || annEntry.record.revision !== entry.record.revision_remota) {
            throw new Error('El anuncio no existe o cambió nuevamente.');
          }
          if (input.decision !== 'resuelto_remoto') {
            const pAnn = targetData as Partial<Announcement>;
            annEntry.record = {
              ...annEntry.record,
              ...pAnn,
              id: annEntry.record.id,
              team_id: annEntry.record.team_id,
              revision: annEntry.record.revision + 1,
              updated_at: new Date().toISOString(),
            };
            annEntry.cursor = server.nextCursor();
          }
        } else {
          throw new Error(`Sin manejador seguro de resolución para ${entry.record.entidad_tipo}.`);
        }

        entry.record = {
          ...entry.record,
          estado: input.decision,
          resuelto_por_membership_id: mem.id,
          resuelto_en: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        entry.cursor = server.nextCursor();
        server.auditEvents.push({
          teamId: entry.record.team_id,
          accion: `conflicto_${input.decision}`,
          actorMembershipId: mem.id,
        });
        return entry.record;
      },

      async uploadSongResource({ resource, bytes }) {
        const mem = requireActiveMembership(resource.team_id);
        if (!canPerformPermissionAction('song:upload_resource', { membership: mem })) {
          throw new Error('RLS denegado: solo Director musical o Administrador sube recursos.');
        }
        if (!resource.storage_path.startsWith(`${resource.team_id}/`)) {
          throw new Error('Política Storage denegada: la ruta debe pertenecer al equipo.');
        }
        const saved: SongResource = {
          ...resource,
          estado_subida: 'subido',
          subido_por: mem.id,
        };
        server.resources.set(saved.id, { meta: saved, bytes });
        return saved;
      },

      async downloadSongResource(storagePath) {
        const found = Array.from(server.resources.values()).find(
          (r) => r.meta.storage_path === storagePath,
        );
        if (!found) throw new Error('Recurso no encontrado.');
        requireActiveMembership(found.meta.team_id);
        return found.bytes;
      },

      async deleteSongResource(resourceId) {
        const found = server.resources.get(resourceId);
        if (!found) return;
        const mem = requireActiveMembership(found.meta.team_id);
        if (!canPerformPermissionAction('song:upload_resource', { membership: mem })) {
          throw new Error('RLS denegado.');
        }
        server.resources.delete(resourceId);
      },

      async importLocalWorkspaceBatch(payload) {
        const mem = requireActiveMembership(payload.team_id);
        if (!canPerformPermissionAction('team:admin_config', { membership: mem })) {
          throw new Error('RLS denegado.');
        }
        if (server.migrationBatches.has(payload.batch_id)) {
          return { batch_id: payload.batch_id, already_imported: true };
        }
        server.migrationBatches.set(payload.batch_id, payload);
        for (const s of payload.records.songs as Song[]) {
          server.songs.set(s.id, {
            record: { ...s, team_id: payload.team_id },
            cursor: server.nextCursor(),
          });
        }
        return { batch_id: payload.batch_id, already_imported: false };
      },
    };
  }
}
