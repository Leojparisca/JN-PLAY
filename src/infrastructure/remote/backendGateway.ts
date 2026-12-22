import {
  ChangeProposal,
  Invitation,
  JoinRequest,
  JoinRequestState,
  Membership,
  MembershipState,
  PendingSyncOperation,
  PerfilMusical,
  Service,
  Setlist,
  SetlistCollaborator,
  SetlistVersion,
  SetlistVersionItem,
  SongResource,
  SyncConflict,
  SyncConflictStatus,
  Team,
  TeamRole,
  User,
} from '../../domain/models';
import { PullDeltaPayload } from '../idb/syncAndResourceRepository';

export interface RemoteSessionInfo {
  authUserId: string;
  email: string;
  emailVerified: boolean;
  expiresAt?: number;
}

export interface RemoteAuthResult {
  session: RemoteSessionInfo | null;
  requiresEmailVerification: boolean;
}

export interface RemoteTeamMembershipSummary {
  team: Team;
  membership: Membership;
  appUser: User;
}

export type InvitationPreviewStatus =
  | 'valid'
  | 'expired'
  | 'revoked'
  | 'used_by_me'
  | 'used_by_other'
  | 'not_found'
  | 'already_active'
  | 'restricted_state'
  | 'request_rejected';

export interface InvitationPreviewResult {
  status: InvitationPreviewStatus;
  team_id?: string;
  team_nombre?: string;
  rol_sugerido?: TeamRole;
  expira_en?: string;
  requires_email_match?: boolean;
  join_request_estado?: JoinRequestState;
  membership_estado?: MembershipState;
  rol_asignado?: TeamRole;
}

export interface TeamGovernanceSnapshot {
  members: Array<{
    membership: Membership;
    user: User;
    perfiles: PerfilMusical[];
  }>;
  invitations: Invitation[];
  join_requests: Array<{
    request: JoinRequest;
    solicitante_nombre: string;
    solicitante_email?: string | null;
  }>;
}

export interface MyJoinRequestSummary {
  request: JoinRequest;
  team_nombre: string;
  team_descripcion?: string | null;
  membership_estado?: MembershipState | null;
  membership_rol?: TeamRole | null;
}

export interface SyncPushOutcomeItem {
  operation_id: string;
  outcome: 'applied' | 'conflict' | 'rejected_auth' | 'rejected_unsupported' | 'rate_limited';
  persisted?: boolean;
  resulting_revision?: number;
  revision_remota?: number;
  conflict_id?: string;
  conflict?: SyncConflict;
  error?: string;
  replayed?: boolean;
  legacy_receipt_unverified?: boolean;
}

export interface LocalWorkspaceMigrationPayload {
  batch_id: string;
  team_id: string;
  summary: {
    songsCount: number;
    arrangementsCount: number;
    setlistsCount: number;
    setlistVersionsCount: number;
    servicesCount: number;
    localMembersCount: number;
    announcementsCount: number;
  };
  records: {
    songs: unknown[];
    arrangements: unknown[];
    setlists: unknown[];
    setlistVersions: unknown[];
    services: unknown[];
    localUsers: User[];
    localMemberships: Membership[];
    announcements: unknown[];
  };
}

export interface RemoteBackendGateway {
  deleteTeamPermanent(teamId: string, confirmName: string): Promise<void>;
  acknowledgeAnnouncement?(teamId: string, id: string, revision: number): Promise<void>;
  listAnnouncementReads?(teamId: string): Promise<Array<{ announcement_id: string; membership_id: string; revision: number }>>;
  emitTeamInsights?(teamId: string, alerts: Array<{ kind: string; subject: string }>): Promise<void>;
  savePushSubscription?(membership: Membership, subscription: PushSubscription): Promise<void>;
  hasPushSubscription?(membershipId: string, endpoint: string): Promise<boolean>;
  deletePushSubscription?(endpoint: string): Promise<void>;
  updateOwnProfile?(input: { nombre: string; telefono?: string; photo?: File | null }): Promise<User>;
  downloadProfilePhoto?(path: string): Promise<Blob>;
  listNotificationReads?(membershipId: string): Promise<string[]>;
  markNotificationRead?(membershipId: string, notificationId: string): Promise<void>;
  markNotificationsRead?(membershipId: string, notificationIds: string[]): Promise<void>;
  readonly providerName: 'supabase' | 'test-protocol';

  getSession(): Promise<RemoteSessionInfo | null>;
  onAuthStateChange(cb: (session: RemoteSessionInfo | null) => void): () => void;
  signUp(input: {
    nombre: string;
    email: string;
    password: string;
    emailRedirectTo?: string;
  }): Promise<RemoteAuthResult>;
  signIn(input: { email: string; password: string }): Promise<RemoteSessionInfo>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  ensureAppUser(nombre?: string, email?: string): Promise<User>;

  createRemoteTeamWithAdmin(input: {
    id: string;
    nombre: string;
    descripcion?: string;
    direccion?: string;
    telefono?: string;
  }): Promise<{ team: Team; membership: Membership }>;
  updateRemoteTeamSettings(input: {
    team_id: string;
    nombre: string;
    descripcion?: string;
    direccion?: string;
    telefono?: string;
    expected_updated_at?: string;
  }): Promise<Team>;
  cancelServiceOfficial(input: {
    service_id: string;
    expected_revision?: number;
    motivo?: string;
  }): Promise<Service>;
  listMyTeamsAndMemberships(): Promise<RemoteTeamMembershipSummary[]>;

  createInvitation(input: {
    team_id: string;
    token_hash: string;
    rol_sugerido: TeamRole;
    expira_en: string;
    email_destino?: string;
  }): Promise<Invitation>;
  previewInvitation(tokenHash: string): Promise<InvitationPreviewResult>;
  acceptInvitation(tokenHash: string): Promise<{
    invitation: Invitation;
    join_request: JoinRequest;
    membership: Membership;
    team?: Pick<Team, 'id' | 'nombre' | 'descripcion'>;
  }>;
  revokeInvitation(invitationId: string, teamId: string): Promise<void>;
  listTeamGovernance(teamId: string): Promise<TeamGovernanceSnapshot>;
  listMyJoinRequests(): Promise<MyJoinRequestSummary[]>;
  submitJoinRequest(teamId: string, mensaje?: string): Promise<JoinRequest>;
  reviewJoinRequest(input: {
    join_request_id: string;
    approve: boolean;
    rol_asignado?: TeamRole;
    motivo?: string;
  }): Promise<{ join_request: JoinRequest; membership?: Membership | null }>;
  updateMembershipAccess(input: {
    membership_id: string;
    new_rol: TeamRole | null;
    new_estado: MembershipState;
    motivo?: string;
  }): Promise<Membership>;
  linkLocalMemberAccount(input: {
    team_id: string;
    local_membership_id: string;
    target_user_email: string;
    assigned_rol: TeamRole;
  }): Promise<Membership>;

  publishSetlistVersionOfficial(input: {
    setlist_id: string;
    version: SetlistVersion;
    items: SetlistVersionItem[];
    notas_publicacion?: string;
  }): Promise<SetlistVersion>;
  restoreSetlistOfficial(input: { setlist_id: string; motivo?: string }): Promise<Setlist>;
  grantCollaborator(input: {
    setlist_id: string;
    team_id: string;
    membership_id: string;
    nivel_acceso: SetlistCollaborator['nivel_acceso'];
  }): Promise<SetlistCollaborator>;
  revokeCollaborator(collaboratorId: string, teamId: string): Promise<void>;
  reviewChangeProposal(input: {
    proposal_id: string;
    approve: boolean;
    comentario?: string;
  }): Promise<ChangeProposal>;

  pushSyncBatch(
    teamId: string,
    operations: PendingSyncOperation[],
  ): Promise<SyncPushOutcomeItem[]>;
  pullSyncChanges(teamId: string, cursor: number): Promise<PullDeltaPayload>;
  resolveSyncConflict(input: {
    conflict_id: string;
    decision: Exclude<SyncConflictStatus, 'pendiente'>;
    merged_data?: Record<string, unknown>;
  }): Promise<SyncConflict>;

  uploadSongResource(input: {
    resource: SongResource;
    bytes: ArrayBuffer;
  }): Promise<SongResource>;
  downloadSongResource(storagePath: string): Promise<ArrayBuffer>;
  deleteSongResource(resourceId: string, storagePath: string): Promise<void>;

  importLocalWorkspaceBatch(payload: LocalWorkspaceMigrationPayload): Promise<{
    batch_id: string;
    already_imported: boolean;
  }>;
}
