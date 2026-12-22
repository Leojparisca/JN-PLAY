export const NOTE_ROOTS = [
  'C',
  'C#',
  'Db',
  'D',
  'D#',
  'Eb',
  'E',
  'F',
  'F#',
  'Gb',
  'G',
  'G#',
  'Ab',
  'A',
  'A#',
  'Bb',
  'B',
] as const;

export type NoteRoot = (typeof NOTE_ROOTS)[number];

export const KEY_MODES = ['mayor', 'menor'] as const;
export type KeyMode = (typeof KEY_MODES)[number];

export const ACCIDENTAL_PREFERENCES = ['sostenidos', 'bemoles', 'auto'] as const;
export type AccidentalPreference = (typeof ACCIDENTAL_PREFERENCES)[number];

export const SECTION_TYPES = [
  'introduccion',
  'estrofa',
  'preestribillo',
  'coro',
  'puente',
  'instrumental',
  'solo',
  'final',
  'otro',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const LINE_TYPES = ['letra', 'instrumental', 'indicacion'] as const;
export type LineType = (typeof LINE_TYPES)[number];

export const CHORD_QUALITIES = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4', '5', 'dom'] as const;
export type ChordQuality = (typeof CHORD_QUALITIES)[number];

export const TAG_TYPES = ['etiqueta', 'categoria'] as const;
export type TagType = (typeof TAG_TYPES)[number];

export const SYNC_OPERATIONS = ['create', 'update', 'soft_delete', 'permanent_delete'] as const;
export type SyncOperationType = (typeof SYNC_OPERATIONS)[number];

export const SYNC_STATUSES = [
  'pendiente',
  'sincronizando',
  'enviando',
  'sincronizada',
  'conflicto',
  'error_recuperable',
  'rechazada_autorizacion',
  'no_soportada',
  'rechazada',
] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const SETLIST_STATUSES = ['borrador', 'en_revision', 'publicado', 'archivado'] as const;
export type SetlistStatus = (typeof SETLIST_STATUSES)[number];

export const SETLIST_VERSION_PUBLICATION_STATES = [
  'instantanea_local',
  'publicada_oficial',
] as const;
export type SetlistVersionPublicationState =
  (typeof SETLIST_VERSION_PUBLICATION_STATES)[number];

export const COLLABORATOR_ACCESS_LEVELS = ['proponer_cambios', 'editar_borrador'] as const;
export type CollaboratorAccessLevel = (typeof COLLABORATOR_ACCESS_LEVELS)[number];

export const PROPOSAL_CHANGE_TYPES = [
  'agregar_cancion',
  'quitar_cancion',
  'reordenar',
  'cambiar_arreglo',
  'cambiar_tonalidad',
  'cambiar_bpm',
  'editar_notas',
  'editar_metadatos',
] as const;
export type ProposalChangeType = (typeof PROPOSAL_CHANGE_TYPES)[number];

export const PROPOSAL_STATUSES = [
  'pendiente',
  'aprobada',
  'rechazada',
  'retirada',
  'obsoleta',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_ACTIONS = [
  'creada',
  'comentario',
  'aprobada',
  'rechazada',
  'retirada',
  'marcada_obsoleta',
] as const;
export type ProposalAction = (typeof PROPOSAL_ACTIONS)[number];

export const TEAM_ROLES = [
  'administrador',
  'director_musical',
  'lider',
  'cantante',
  'musico',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const MEMBERSHIP_STATES = [
  'pendiente',
  'activa',
  'suspendida',
  'retirada',
  'revocada',
] as const;
export type MembershipState = (typeof MEMBERSHIP_STATES)[number];

export const MEMBERSHIP_ORIGINS = [
  'creador',
  'invitacion',
  'solicitud_directa',
  'registro_local',
] as const;
export type MembershipOrigin = (typeof MEMBERSHIP_ORIGINS)[number];

export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const SERVICE_EVENT_TYPES = ['servicio', 'ensayo', 'evento_especial'] as const;
export type ServiceEventType = (typeof SERVICE_EVENT_TYPES)[number];

export const SERVICE_STATUSES = [
  'planificado',
  'confirmado',
  'en_curso',
  'finalizado',
  'cancelado',
] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const ASSIGNMENT_STATUSES = [
  'pendiente',
  'aceptada',
  'rechazada',
  'tentativa',
  'cancelada_admin',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const PARTICIPATION_RESPONSES = [
  'aceptado',
  'rechazado',
  'disponible_tentativa',
] as const;
export type ParticipationResponse = (typeof PARTICIPATION_RESPONSES)[number];

export const ANNOUNCEMENT_PRIORITIES = ['normal', 'importante', 'urgente'] as const;
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

export const ANNOUNCEMENT_STATES = ['borrador', 'activo', 'archivado'] as const;
export type AnnouncementState = (typeof ANNOUNCEMENT_STATES)[number];

export const NOTIFICATION_TYPES = [
  'asignacion',
  'servicio',
  'propuesta',
  'membresia',
  'anuncio',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_SCOPES = ['equipo_local', 'membresia'] as const;
export type NotificationScope = (typeof NOTIFICATION_SCOPES)[number];

/**
 * Contexto de equipo local. En Fase 3.1 `created_by` es null mientras no exista
 * autenticación de User/Membership (se vinculará en Fase 4).
 */
export interface Team {
  id: string;
  nombre: string;
  descripcion?: string;
  direccion?: string;
  telefono?: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Song {
  id: string;
  team_id: string;
  titulo: string;
  artista?: string;
  autores?: string;
  tonalidad_original_raiz?: NoteRoot;
  tonalidad_original_modo?: KeyMode;
  bpm_original?: number;
  compas_original?: string;
  notas_generales?: string;
  activa: boolean;
  revision: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Arrangement {
  id: string;
  song_id: string;
  team_id: string;
  nombre_arreglo: string;
  descripcion?: string;
  tonalidad_base_raiz: NoteRoot;
  tonalidad_base_modo: KeyMode;
  preferencia_alteraciones: AccidentalPreference;
  bpm_referencia?: number;
  compas?: string;
  notas_musicales?: string;
  es_predeterminado: boolean;
  revision: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SongSection {
  id: string;
  arrangement_id: string;
  tipo_seccion: SectionType;
  etiqueta_seccion: string;
  orden: number;
  indicaciones_seccion?: string;
  created_at: string;
  updated_at: string;
}

export interface SectionLine {
  id: string;
  section_id: string;
  orden: number;
  tipo_linea: LineType;
  texto_letra?: string;
  compases_texto?: string;
  created_at: string;
}

export interface ChordPlacement {
  id: string;
  line_id: string;
  posicion_caracter: number;
  orden_en_linea: number;
  beat_posicion?: number;
  raiz: NoteRoot;
  calidad: ChordQuality;
  extensiones?: string;
  alteraciones?: string;
  bajo_raiz?: NoteRoot;
  simbolo_display_override?: string;
  notas_acorde?: string;
  created_at: string;
}

export interface Tag {
  id: string;
  team_id: string;
  nombre: string;
  tipo: TagType;
  created_at: string;
}

export interface SongTag {
  id: string;
  song_id: string;
  tag_id: string;
  created_at: string;
}

export interface PendingSyncOperation {
  id: string;
  team_id: string;
  actor_membership_id: string | null;
  entidad_tipo:
    | 'song'
    | 'arrangement'
    | 'setlist'
    | 'membership'
    | 'perfil_musical'
    | 'service'
    | 'assignment'
    | 'participation'
    | 'team'
    | 'announcement'
    | 'song_resource'
    | 'change_proposal'
    | 'setlist_collaborator'
    | 'rehearsal_attendance'
    | 'song_practice_check'
    | 'monthly_schedule_proposal';
  entidad_id: string;
  operacion: SyncOperationType;
  revision_base: number;
  payload: Record<string, unknown>;
  estado: SyncStatus;
  clave_idempotencia?: string;
  dependencias?: string[];
  intentos?: number;
  ultimo_error?: string;
  proximo_reintento_at?: string;
  error_detalle?: string;
  created_at_local: string;
  synced_at?: string;
}

export const INVITATION_STATES = ['pendiente', 'aceptada', 'expirada', 'revocada'] as const;
export type InvitationState = (typeof INVITATION_STATES)[number];

export interface Invitation {
  id: string;
  team_id: string;
  invitado_por_membership_id: string;
  email_destino?: string | null;
  rol_sugerido: TeamRole;
  token_hash: string;
  estado: InvitationState;
  expira_en: string;
  aceptada_por_user_id?: string | null;
  aceptada_en?: string;
  revocada_por?: string | null;
  revocada_en?: string;
  created_at: string;
  updated_at: string;
}

export const JOIN_REQUEST_STATES = ['pendiente', 'aprobada', 'rechazada', 'cancelada'] as const;
export type JoinRequestState = (typeof JOIN_REQUEST_STATES)[number];

export interface JoinRequest {
  id: string;
  team_id: string;
  solicitante_user_id: string;
  invitation_id?: string | null;
  mensaje?: string;
  estado: JoinRequestState;
  revisada_por_membership_id?: string | null;
  revisada_en?: string;
  rol_asignado?: TeamRole | null;
  motivo_decision?: string;
  created_at: string;
  updated_at: string;
}

export const SONG_RESOURCE_TYPES = ['pdf', 'audio', 'documento', 'imagen'] as const;
export type SongResourceType = (typeof SONG_RESOURCE_TYPES)[number];

export const SONG_RESOURCE_UPLOAD_STATES = ['pendiente_subida', 'subido', 'error'] as const;
export type SongResourceUploadState = (typeof SONG_RESOURCE_UPLOAD_STATES)[number];

export interface SongResource {
  id: string;
  song_id: string;
  arrangement_id?: string | null;
  team_id: string;
  tipo: SongResourceType;
  nombre_archivo: string;
  mime_type: string;
  tamano_bytes: number;
  storage_path: string;
  checksum_sha256?: string;
  descargado_offline: boolean;
  estado_subida: SongResourceUploadState;
  revision: number;
  subido_por: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface LocalResourceBlob {
  resource_id: string;
  team_id: string;
  nombre_archivo: string;
  mime_type: string;
  tamano_bytes: number;
  bytes: ArrayBuffer;
  saved_at: string;
}

export interface SyncCursorState {
  team_id: string;
  last_cursor_seq: number;
  last_synced_at: string;
}

export const SYNC_CONFLICT_STATUSES = [
  'pendiente',
  'resuelto_local',
  'resuelto_remoto',
  'resuelto_fusionado',
] as const;
export type SyncConflictStatus = (typeof SYNC_CONFLICT_STATUSES)[number];

export interface SyncConflict {
  id: string;
  pending_operation_id: string;
  team_id: string;
  entidad_tipo: string;
  entidad_id: string;
  actor_membership_id: string | null;
  revision_base: number;
  revision_remota: number;
  datos_base?: Record<string, unknown> | null;
  datos_locales: Record<string, unknown>;
  datos_remotos: Record<string, unknown>;
  estado: SyncConflictStatus;
  resuelto_por_membership_id?: string | null;
  resuelto_en?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Identidad global de persona. En modo local previo a Fase 4, `email` puede quedar
 * indefinido y `es_registro_local` indica que aún no es una cuenta verificada.
 */
export interface User {
  id: string;
  nombre: string;
  email?: string;
  telefono?: string;
  imagen_perfil?: string;
  avatar_url?: string | null;
  es_registro_local: boolean;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  id: string;
  user_id: string;
  team_id: string;
  rol: TeamRole | null;
  estado: MembershipState;
  origen: MembershipOrigin;
  invitation_id?: string | null;
  join_request_id?: string | null;
  aprobada_por?: string | null;
  aprobada_en?: string;
  suspendida_por?: string | null;
  suspendida_en?: string;
  finalizada_por?: string | null;
  finalizada_en?: string;
  motivo_estado?: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface PerfilMusical {
  id: string;
  membership_id: string;
  instrumento: string;
  habilidad_nivel?: SkillLevel;
  funcion?: string;
  es_principal: boolean;
  notas?: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface RequiredFunctionSlot {
  id: string;
  funcion: string;
  cantidad: number;
}

export interface ServiceVestimenta {
  mujeres?: string;
  hombres?: string;
  nota?: string;
}

export interface Service {
  estado_planificacion?: 'propuesta' | 'confirmado';
  id: string;
  team_id: string;
  tipo_evento: ServiceEventType;
  titulo: string;
  fecha: string;
  hora_inicio: string;
  hora_fin?: string;
  ubicacion?: string;
  responsable_membership_id: string | null;
  setlist_id?: string | null;
  setlist_version_id?: string | null;
  funciones_requeridas: RequiredFunctionSlot[];
  vestimenta?: ServiceVestimenta | null;
  estado: ServiceStatus;
  descripcion?: string;
  notas?: string;
  cancelado_por?: string | null;
  cancelado_en?: string;
  motivo_cancelacion?: string;
  revision: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Assignment {
  reemplaza_a_assignment_id?: string | null;
  id: string;
  service_id: string;
  team_id: string;
  membership_id: string;
  funcion_musical: string;
  estado: AssignmentStatus;
  notas?: string;
  creado_por: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface RehearsalAttendance {
  id: string;
  team_id: string;
  service_id: string;
  membership_id: string;
  estado: 'presente' | 'tardanza' | 'justificado' | 'ausente';
  nota?: string | null;
  registrado_por: string | null;
  registrado_en: string;
  revision: number;
  updated_at: string;
}

export interface SongPracticeCheck {
  id: string;
  team_id: string;
  service_id: string;
  song_id: string;
  membership_id: string;
  practicada: boolean;
  practicada_en: string | null;
  updated_at: string;
  revision: number;
}

export interface MonthlyScheduleProposal {
  id: string;
  team_id: string;
  mes_iso: string;
  estado: 'borrador' | 'publicada' | 'cerrada';
  publicada_en: string | null;
  publicada_por: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface Participation {
  id: string;
  assignment_id: string;
  service_id: string;
  team_id: string;
  membership_id: string;
  respuesta: ParticipationResponse;
  comentario?: string;
  es_respuesta_vigente: boolean;
  respondida_en: string;
}

export interface TeamMemberDetails {
  user: User;
  membership: Membership;
  perfiles: PerfilMusical[];
}

export interface AssignmentWithHistory {
  assignment: Assignment;
  member: TeamMemberDetails;
  participations: Participation[];
  vigente?: Participation;
}

export interface ServiceWithDetails {
  service: Service;
  responsable?: TeamMemberDetails;
  assignments: AssignmentWithHistory[];
}

export interface Announcement {
  categoria?: 'general' | 'ensayo' | 'uniforme' | 'urgente';
  id: string;
  team_id: string;
  service_id?: string | null;
  titulo: string;
  contenido: string;
  prioridad: AnnouncementPriority;
  estado: AnnouncementState;
  creado_por: string | null;
  visible_desde: string;
  visible_hasta?: string;
  activo: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: string;
  team_id: string;
  membership_id: string | null;
  alcance: NotificationScope;
  clave_idempotencia?: string;
  tipo: NotificationType;
  referencia_tipo?: string;
  referencia_id?: string;
  titulo: string;
  mensaje: string;
  leida: boolean;
  leida_en?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  team_id: string | null;
  actor_user_id: string | null;
  actor_membership_id: string | null;
  origen_evento: 'local' | 'remoto';
  accion: string;
  entidad_tipo: string;
  entidad_id: string;
  contexto: Record<string, unknown>;
  created_at: string;
}

export interface Setlist {
  id: string;
  team_id: string;
  nombre: string;
  descripcion?: string;
  estado: SetlistStatus;
  version_vigente_id: string | null;
  revision_borrador: number;
  created_by: string | null;
  archived_by?: string | null;
  archived_at?: string;
  restored_by?: string | null;
  restored_at?: string;
  created_at: string;
  updated_at: string;
}

export interface SetlistDraftItem {
  id: string;
  setlist_id: string;
  song_id: string;
  arrangement_id: string;
  posicion: number;
  tonalidad_raiz: NoteRoot;
  tonalidad_modo: KeyMode;
  bpm?: number;
  notas?: string;
  updated_by: string | null;
  updated_at: string;
}

export interface SongInterpretationSnapshot {
  song_id: string;
  song_titulo: string;
  song_artista?: string;
  song_autores?: string;
  song_tonalidad_original_raiz?: NoteRoot;
  song_tonalidad_original_modo?: KeyMode;
  song_bpm_original?: number;
  song_compas_original?: string;
  song_revision_al_congelar: number;
  arrangement_id: string;
  arrangement_nombre: string;
  arrangement_tonalidad_base_raiz: NoteRoot;
  arrangement_tonalidad_base_modo: KeyMode;
  arrangement_preferencia_alteraciones: AccidentalPreference;
  arrangement_bpm_referencia?: number;
  arrangement_compas?: string;
  arrangement_notas_musicales?: string;
  arrangement_revision_al_congelar: number;
  secciones: SongSectionWithLines[];
}

export interface SetlistSnapshotDocument {
  setlist_id: string;
  team_id: string;
  nombre: string;
  descripcion?: string;
  numero_version: number;
  revision_borrador_origen: number;
  congelada_en: string;
  items_count: number;
}

export interface SetlistVersion {
  id: string;
  setlist_id: string;
  team_id: string;
  numero_version: number;
  version_anterior_id: string | null;
  estado_publicacion: SetlistVersionPublicationState;
  publicada_por: string | null;
  publicada_en: string | null;
  notas_publicacion?: string;
  snapshot_completo: SetlistSnapshotDocument;
  created_at: string;
}

export interface SetlistVersionItem {
  id: string;
  setlist_version_id: string;
  song_id: string;
  arrangement_id: string;
  posicion: number;
  tonalidad_raiz: NoteRoot;
  tonalidad_modo: KeyMode;
  bpm?: number;
  notas_interpretacion?: string;
  snapshot_contenido_musical: SongInterpretationSnapshot;
}

export interface SetlistWithDraftItems {
  setlist: Setlist;
  items: SetlistDraftItem[];
  versionsCount: number;
}

export interface SetlistVersionWithItems {
  version: SetlistVersion;
  items: SetlistVersionItem[];
}

/**
 * Tipos preparados según MODELO_DATOS.md v0.2 para colaboración futura.
 * Sin persistencia ni flujo multiusuario activo en Fase 3.2.
 */
export interface SetlistCollaborator {
  id: string;
  setlist_id: string;
  membership_id: string;
  nivel_acceso: CollaboratorAccessLevel;
  autorizado_por: string;
  estado: 'activo' | 'revocado';
  created_at: string;
  revoked_at?: string;
}

export interface ChangeProposal {
  id: string;
  setlist_id: string;
  team_id: string;
  revision_borrador_base: number;
  autor_membership_id: string;
  tipo_cambio: ProposalChangeType;
  elemento_objetivo_tipo: 'setlist' | 'setlist_draft_item';
  elemento_objetivo_id: string | null;
  valor_anterior?: Record<string, unknown>;
  valor_propuesto: Record<string, unknown>;
  comentario_autor?: string;
  estado: ProposalStatus;
  created_at: string;
  updated_at: string;
}

export interface ProposalDecisionEvent {
  id: string;
  proposal_id: string;
  actor_membership_id: string;
  accion: ProposalAction;
  estado_resultante: ProposalStatus;
  comentario?: string;
  revision_borrador_momento: number;
  created_at: string;
}

export interface SectionLineWithChords extends SectionLine {
  acordes: ChordPlacement[];
}

export interface SongSectionWithLines extends SongSection {
  lineas: SectionLineWithChords[];
}

export interface ArrangementWithStructure extends Arrangement {
  secciones: SongSectionWithLines[];
}

export interface SongWithDetails {
  song: Song;
  tags: Tag[];
  arreglos: ArrangementWithStructure[];
}
