-- JN PLAY — Migración 0001: Esquema PostgreSQL inicial (Fase 4)
-- Basado en MODELO_DATOS.md v0.2 y ampliaciones locales de Fases 3.1–3.5.
-- Ejecutar antes de 0002_rls_and_security.sql y 0003_rpc_workflows.sql.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS public.sync_change_seq START 1;

CREATE OR REPLACE FUNCTION public.tg_touch_sync_metadata()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_at IS NULL THEN
      NEW.created_at := NOW();
    END IF;
    NEW.updated_at := COALESCE(NEW.updated_at, NOW());
  ELSE
    NEW.updated_at := NOW();
  END IF;
  NEW.sync_cursor := nextval('public.sync_change_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_touch_append_only_cursor()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.sync_cursor := nextval('public.sync_change_seq');
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. IDENTIDAD, EQUIPOS E INCORPORACIÓN
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  nombre VARCHAR(120) NOT NULL CHECK (char_length(btrim(nombre)) > 0),
  email VARCHAR(255) UNIQUE,
  telefono VARCHAR(40),
  avatar_url TEXT,
  es_registro_local BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.teams (
  id UUID PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL CHECK (char_length(btrim(nombre)) > 0),
  descripcion TEXT,
  direccion VARCHAR(180),
  telefono VARCHAR(40),
  created_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.memberships (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  rol VARCHAR(30) CHECK (rol IN ('administrador', 'director_musical', 'lider', 'integrante')),
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'activa', 'suspendida', 'retirada', 'revocada')),
  origen VARCHAR(30) NOT NULL
    CHECK (origen IN ('creador', 'invitacion', 'solicitud_directa', 'registro_local')),
  invitation_id UUID,
  join_request_id UUID,
  aprobada_por UUID REFERENCES public.users(id) ON DELETE SET NULL,
  aprobada_en TIMESTAMPTZ,
  suspendida_por UUID REFERENCES public.users(id) ON DELETE SET NULL,
  suspendida_en TIMESTAMPTZ,
  finalizada_por UUID REFERENCES public.users(id) ON DELETE SET NULL,
  finalizada_en TIMESTAMPTZ,
  motivo_estado TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, team_id),
  UNIQUE (id, team_id)
);

CREATE TABLE IF NOT EXISTS public.invitations (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  invitado_por_membership_id UUID NOT NULL,
  email_destino VARCHAR(255),
  rol_sugerido VARCHAR(30) NOT NULL
    CHECK (rol_sugerido IN ('administrador', 'director_musical', 'lider', 'integrante')),
  token_hash TEXT NOT NULL UNIQUE,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'aceptada', 'expirada', 'revocada')),
  expira_en TIMESTAMPTZ NOT NULL,
  aceptada_por_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  aceptada_en TIMESTAMPTZ,
  revocada_por UUID REFERENCES public.users(id) ON DELETE SET NULL,
  revocada_en TIMESTAMPTZ,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_inv_creator_membership
    FOREIGN KEY (invitado_por_membership_id, team_id)
    REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.join_requests (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  solicitante_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invitation_id UUID REFERENCES public.invitations(id) ON DELETE SET NULL,
  mensaje TEXT,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  revisada_por_membership_id UUID,
  revisada_en TIMESTAMPTZ,
  rol_asignado VARCHAR(30) CHECK (rol_asignado IN ('administrador', 'director_musical', 'lider', 'integrante')),
  motivo_decision TEXT,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_jr_reviewer_membership
    FOREIGN KEY (revisada_por_membership_id, team_id)
    REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.perfiles_musicales (
  id UUID PRIMARY KEY,
  membership_id UUID NOT NULL,
  team_id UUID NOT NULL,
  instrumento VARCHAR(80) NOT NULL CHECK (char_length(btrim(instrumento)) > 0),
  habilidad_nivel VARCHAR(20) CHECK (habilidad_nivel IN ('beginner', 'intermediate', 'advanced', 'expert')),
  funcion VARCHAR(80),
  es_principal BOOLEAN NOT NULL DEFAULT FALSE,
  notas TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_perfil_membership
    FOREIGN KEY (membership_id, team_id)
    REFERENCES public.memberships(id, team_id) ON DELETE CASCADE
);

-- ============================================================================
-- 2. BIBLIOTECA MUSICAL Y RECURSOS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.songs (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  titulo VARCHAR(140) NOT NULL CHECK (char_length(btrim(titulo)) > 0),
  artista VARCHAR(120),
  autores VARCHAR(180),
  tonalidad_original_raiz VARCHAR(4) CHECK (tonalidad_original_raiz IN ('C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B')),
  tonalidad_original_modo VARCHAR(10) CHECK (tonalidad_original_modo IN ('mayor', 'menor')),
  bpm_original INTEGER CHECK (bpm_original IS NULL OR (bpm_original BETWEEN 20 AND 300)),
  compas_original VARCHAR(16),
  notas_generales TEXT,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by UUID,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id)
);

CREATE TABLE IF NOT EXISTS public.arrangements (
  id UUID PRIMARY KEY,
  song_id UUID NOT NULL,
  team_id UUID NOT NULL,
  nombre VARCHAR(100) NOT NULL CHECK (char_length(btrim(nombre)) > 0),
  tonalidad_base_raiz VARCHAR(4) NOT NULL CHECK (tonalidad_base_raiz IN ('C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B')),
  tonalidad_base_modo VARCHAR(10) NOT NULL CHECK (tonalidad_base_modo IN ('mayor', 'menor')),
  preferencia_alteraciones VARCHAR(15) NOT NULL DEFAULT 'auto'
    CHECK (preferencia_alteraciones IN ('sostenidos', 'bemoles', 'auto')),
  bpm_referencia INTEGER CHECK (bpm_referencia IS NULL OR (bpm_referencia BETWEEN 20 AND 300)),
  compas VARCHAR(16),
  es_predeterminado BOOLEAN NOT NULL DEFAULT FALSE,
  notas_musicales TEXT,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by UUID,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  UNIQUE (id, song_id, team_id),
  CONSTRAINT fk_arr_song FOREIGN KEY (song_id, team_id) REFERENCES public.songs(id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.song_sections (
  id UUID PRIMARY KEY,
  arrangement_id UUID NOT NULL,
  team_id UUID NOT NULL,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  tipo VARCHAR(20) NOT NULL
    CHECK (tipo IN ('introduccion','estrofa','preestribillo','coro','puente','instrumental','solo','final','otro')),
  nombre VARCHAR(80) NOT NULL,
  indicaciones TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  CONSTRAINT fk_sec_arr FOREIGN KEY (arrangement_id, team_id) REFERENCES public.arrangements(id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.section_lines (
  id UUID PRIMARY KEY,
  section_id UUID NOT NULL,
  team_id UUID NOT NULL,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  tipo_linea VARCHAR(20) NOT NULL CHECK (tipo_linea IN ('letra', 'instrumental', 'indicacion')),
  texto_letra TEXT,
  compases_texto TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  CONSTRAINT fk_line_sec FOREIGN KEY (section_id, team_id) REFERENCES public.song_sections(id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.chord_placements (
  id UUID PRIMARY KEY,
  line_id UUID NOT NULL,
  team_id UUID NOT NULL,
  posicion_caracter INTEGER NOT NULL CHECK (posicion_caracter >= 0),
  orden_en_linea INTEGER NOT NULL CHECK (orden_en_linea >= 1),
  beat_posicion NUMERIC(6,2),
  raiz VARCHAR(4) NOT NULL CHECK (raiz IN ('C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B')),
  calidad VARCHAR(10) NOT NULL CHECK (calidad IN ('maj','min','dim','aug','sus2','sus4','5','dom')),
  extensiones VARCHAR(30),
  alteraciones VARCHAR(30),
  bajo_raiz VARCHAR(4) CHECK (bajo_raiz IN ('C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B')),
  simbolo_display_override VARCHAR(40),
  notas_acorde TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_chord_line FOREIGN KEY (line_id, team_id) REFERENCES public.section_lines(id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.song_resources (
  id UUID PRIMARY KEY,
  song_id UUID NOT NULL,
  arrangement_id UUID,
  team_id UUID NOT NULL,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('pdf', 'audio', 'documento', 'imagen')),
  nombre_archivo VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  tamano_bytes BIGINT NOT NULL CHECK (tamano_bytes > 0 AND tamano_bytes <= 52428800),
  storage_path TEXT NOT NULL UNIQUE,
  checksum_sha256 VARCHAR(64),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  subido_por UUID,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_res_song FOREIGN KEY (song_id, team_id) REFERENCES public.songs(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_res_arr FOREIGN KEY (arrangement_id, song_id, team_id) REFERENCES public.arrangements(id, song_id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  nombre VARCHAR(60) NOT NULL CHECK (char_length(btrim(nombre)) > 0),
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('etiqueta', 'categoria')),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  UNIQUE (team_id, nombre, tipo)
);

CREATE TABLE IF NOT EXISTS public.song_tags (
  id UUID PRIMARY KEY,
  song_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  team_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (song_id, tag_id),
  CONSTRAINT fk_st_song FOREIGN KEY (song_id, team_id) REFERENCES public.songs(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_st_tag FOREIGN KEY (tag_id, team_id) REFERENCES public.tags(id, team_id) ON DELETE CASCADE
);

-- ============================================================================
-- 3. SETLISTS, VERSIONES INMUTABLES Y COLABORACIÓN
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.setlists (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  nombre VARCHAR(140) NOT NULL CHECK (char_length(btrim(nombre)) > 0),
  descripcion TEXT,
  estado VARCHAR(20) NOT NULL DEFAULT 'borrador'
    CHECK (estado IN ('borrador', 'en_revision', 'publicado', 'archivado')),
  version_vigente_id UUID,
  revision_borrador INTEGER NOT NULL DEFAULT 1 CHECK (revision_borrador >= 1),
  created_by UUID,
  archived_by UUID,
  archived_at TIMESTAMPTZ,
  restored_by UUID,
  restored_at TIMESTAMPTZ,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id)
);

CREATE TABLE IF NOT EXISTS public.setlist_draft_items (
  id UUID PRIMARY KEY,
  setlist_id UUID NOT NULL,
  team_id UUID NOT NULL,
  song_id UUID NOT NULL,
  arrangement_id UUID NOT NULL,
  posicion INTEGER NOT NULL CHECK (posicion >= 1),
  tonalidad_raiz VARCHAR(4) NOT NULL CHECK (tonalidad_raiz IN ('C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B')),
  tonalidad_modo VARCHAR(10) NOT NULL CHECK (tonalidad_modo IN ('mayor', 'menor')),
  bpm INTEGER CHECK (bpm IS NULL OR (bpm BETWEEN 20 AND 300)),
  notas TEXT,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (setlist_id, posicion),
  CONSTRAINT fk_sdi_setlist FOREIGN KEY (setlist_id, team_id) REFERENCES public.setlists(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_sdi_arr FOREIGN KEY (arrangement_id, song_id, team_id) REFERENCES public.arrangements(id, song_id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.setlist_versions (
  id UUID PRIMARY KEY,
  setlist_id UUID NOT NULL,
  team_id UUID NOT NULL,
  numero_version INTEGER NOT NULL CHECK (numero_version >= 1),
  version_anterior_id UUID,
  estado_publicacion VARCHAR(25) NOT NULL DEFAULT 'publicada_oficial'
    CHECK (estado_publicacion IN ('instantanea_local', 'publicada_oficial')),
  publicada_por UUID,
  publicada_en TIMESTAMPTZ,
  notas_publicacion TEXT,
  snapshot_completo JSONB NOT NULL,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (setlist_id, numero_version),
  UNIQUE (id, setlist_id, team_id),
  CONSTRAINT fk_sv_setlist FOREIGN KEY (setlist_id, team_id) REFERENCES public.setlists(id, team_id) ON DELETE RESTRICT,
  CONSTRAINT fk_sv_prev FOREIGN KEY (version_anterior_id, setlist_id, team_id) REFERENCES public.setlist_versions(id, setlist_id, team_id) ON DELETE RESTRICT,
  CHECK (version_anterior_id IS NULL OR version_anterior_id <> id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_setlist_vigente_version'
  ) THEN
    ALTER TABLE public.setlists
      ADD CONSTRAINT fk_setlist_vigente_version
      FOREIGN KEY (version_vigente_id, id, team_id)
      REFERENCES public.setlist_versions(id, setlist_id, team_id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.setlist_version_items (
  id UUID PRIMARY KEY,
  setlist_version_id UUID NOT NULL,
  setlist_id UUID NOT NULL,
  team_id UUID NOT NULL,
  song_id UUID NOT NULL,
  arrangement_id UUID NOT NULL,
  posicion INTEGER NOT NULL CHECK (posicion >= 1),
  tonalidad_raiz VARCHAR(4) NOT NULL,
  tonalidad_modo VARCHAR(10) NOT NULL,
  bpm INTEGER,
  notas_interpretacion TEXT,
  snapshot_contenido_musical JSONB NOT NULL,
  UNIQUE (setlist_version_id, posicion),
  CONSTRAINT fk_svi_version FOREIGN KEY (setlist_version_id, setlist_id, team_id)
    REFERENCES public.setlist_versions(id, setlist_id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.setlist_collaborators (
  id UUID PRIMARY KEY,
  setlist_id UUID NOT NULL,
  team_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  nivel_acceso VARCHAR(25) NOT NULL CHECK (nivel_acceso IN ('proponer_cambios', 'editar_borrador')),
  autorizado_por UUID NOT NULL,
  estado VARCHAR(15) NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'revocado')),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  UNIQUE (setlist_id, membership_id),
  CONSTRAINT fk_sc_setlist FOREIGN KEY (setlist_id, team_id) REFERENCES public.setlists(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_sc_membership FOREIGN KEY (membership_id, team_id) REFERENCES public.memberships(id, team_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.change_proposals (
  id UUID PRIMARY KEY,
  setlist_id UUID NOT NULL,
  team_id UUID NOT NULL,
  revision_borrador_base INTEGER NOT NULL CHECK (revision_borrador_base >= 1),
  autor_membership_id UUID NOT NULL,
  tipo_cambio VARCHAR(30) NOT NULL
    CHECK (tipo_cambio IN ('agregar_cancion','quitar_cancion','reordenar','cambiar_arreglo','cambiar_tonalidad','cambiar_bpm','editar_notas','editar_metadatos')),
  elemento_objetivo_tipo VARCHAR(30) NOT NULL CHECK (elemento_objetivo_tipo IN ('setlist', 'setlist_draft_item')),
  elemento_objetivo_id UUID,
  valor_anterior JSONB,
  valor_propuesto JSONB NOT NULL,
  comentario_autor TEXT,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'aprobada', 'rechazada', 'retirada', 'obsoleta')),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  CONSTRAINT fk_cp_setlist FOREIGN KEY (setlist_id, team_id) REFERENCES public.setlists(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_cp_author FOREIGN KEY (autor_membership_id, team_id) REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.proposal_decision_events (
  id UUID PRIMARY KEY,
  proposal_id UUID NOT NULL,
  team_id UUID NOT NULL,
  actor_membership_id UUID NOT NULL,
  accion VARCHAR(25) NOT NULL
    CHECK (accion IN ('creada','comentario','aprobada','rechazada','retirada','marcada_obsoleta')),
  estado_resultante VARCHAR(20) NOT NULL
    CHECK (estado_resultante IN ('pendiente','aprobada','rechazada','retirada','obsoleta')),
  comentario TEXT,
  revision_borrador_momento INTEGER NOT NULL,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_pde_proposal FOREIGN KEY (proposal_id, team_id) REFERENCES public.change_proposals(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_pde_actor FOREIGN KEY (actor_membership_id, team_id) REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT
);

-- ============================================================================
-- 4. SERVICIOS, ASIGNACIONES Y PARTICIPACIÓN
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.services (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  tipo_evento VARCHAR(25) NOT NULL CHECK (tipo_evento IN ('servicio', 'ensayo', 'evento_especial')),
  titulo VARCHAR(140) NOT NULL CHECK (char_length(btrim(titulo)) > 0),
  fecha DATE NOT NULL,
  hora_inicio VARCHAR(8) NOT NULL,
  hora_fin VARCHAR(8),
  ubicacion VARCHAR(180),
  responsable_membership_id UUID,
  setlist_id UUID,
  setlist_version_id UUID,
  funciones_requeridas JSONB NOT NULL DEFAULT '[]'::jsonb,
  estado VARCHAR(20) NOT NULL DEFAULT 'planificado'
    CHECK (estado IN ('planificado', 'confirmado', 'en_curso', 'finalizado', 'cancelado')),
  descripcion TEXT,
  notas TEXT,
  cancelado_por UUID,
  cancelado_en TIMESTAMPTZ,
  motivo_cancelacion TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by UUID,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, team_id),
  CONSTRAINT fk_svc_responsable FOREIGN KEY (responsable_membership_id, team_id)
    REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT,
  CONSTRAINT fk_svc_version FOREIGN KEY (setlist_version_id, setlist_id, team_id)
    REFERENCES public.setlist_versions(id, setlist_id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.assignments (
  id UUID PRIMARY KEY,
  service_id UUID NOT NULL,
  team_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  funcion_musical VARCHAR(80) NOT NULL CHECK (char_length(btrim(funcion_musical)) > 0),
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'aceptada', 'rechazada', 'tentativa', 'cancelada_admin')),
  notas TEXT,
  creado_por UUID,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, service_id, team_id, membership_id),
  CONSTRAINT fk_asg_service FOREIGN KEY (service_id, team_id) REFERENCES public.services(id, team_id) ON DELETE CASCADE,
  CONSTRAINT fk_asg_membership FOREIGN KEY (membership_id, team_id) REFERENCES public.memberships(id, team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.participations (
  id UUID PRIMARY KEY,
  assignment_id UUID NOT NULL,
  service_id UUID NOT NULL,
  team_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  respuesta VARCHAR(25) NOT NULL CHECK (respuesta IN ('aceptado', 'rechazado', 'disponible_tentativa')),
  comentario TEXT,
  es_respuesta_vigente BOOLEAN NOT NULL DEFAULT TRUE,
  respondida_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  CONSTRAINT fk_part_assignment_strict
    FOREIGN KEY (assignment_id, service_id, team_id, membership_id)
    REFERENCES public.assignments(id, service_id, team_id, membership_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_participations_vigente
  ON public.participations(assignment_id) WHERE es_respuesta_vigente = TRUE;

-- ============================================================================
-- 5. COMUNICACIONES, AUDITORÍA Y SINCRONIZACIÓN
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  service_id UUID,
  titulo VARCHAR(150) NOT NULL CHECK (char_length(btrim(titulo)) > 0),
  contenido TEXT NOT NULL CHECK (char_length(btrim(contenido)) > 0),
  prioridad VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (prioridad IN ('normal', 'importante', 'urgente')),
  estado VARCHAR(20) NOT NULL DEFAULT 'activo' CHECK (estado IN ('borrador', 'activo', 'archivado')),
  creado_por UUID,
  visible_desde TIMESTAMPTZ NOT NULL,
  visible_hasta TIMESTAMPTZ,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_ann_service FOREIGN KEY (service_id, team_id) REFERENCES public.services(id, team_id) ON DELETE SET NULL,
  CHECK (visible_hasta IS NULL OR visible_hasta > visible_desde)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  membership_id UUID,
  alcance VARCHAR(20) NOT NULL DEFAULT 'membresia' CHECK (alcance IN ('equipo_local', 'membresia')),
  clave_idempotencia VARCHAR(160),
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('anuncio', 'asignacion', 'membresia', 'propuesta', 'servicio')),
  referencia_tipo VARCHAR(40),
  referencia_id UUID,
  titulo VARCHAR(180) NOT NULL,
  mensaje TEXT NOT NULL,
  leida BOOLEAN NOT NULL DEFAULT FALSE,
  leida_en TIMESTAMPTZ,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_notif_membership FOREIGN KEY (membership_id, team_id) REFERENCES public.memberships(id, team_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_idempotencia
  ON public.notifications(team_id, clave_idempotencia) WHERE clave_idempotencia IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY,
  team_id UUID REFERENCES public.teams(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_membership_id UUID,
  origen_evento VARCHAR(10) NOT NULL DEFAULT 'remoto' CHECK (origen_evento IN ('local', 'remoto')),
  accion VARCHAR(80) NOT NULL,
  entidad_tipo VARCHAR(50) NOT NULL,
  entidad_id TEXT NOT NULL,
  contexto JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sync_operation_receipts (
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(160) NOT NULL,
  operation_id UUID NOT NULL,
  entidad_tipo VARCHAR(50) NOT NULL,
  entidad_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  outcome VARCHAR(30) NOT NULL CHECK (outcome IN ('applied', 'conflict', 'rejected_auth')),
  resulting_revision INTEGER,
  conflict_id UUID,
  response_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (team_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.sync_conflicts (
  id UUID PRIMARY KEY,
  pending_operation_id UUID NOT NULL,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  entidad_tipo VARCHAR(50) NOT NULL,
  entidad_id UUID NOT NULL,
  actor_membership_id UUID,
  revision_base INTEGER NOT NULL,
  revision_remota INTEGER NOT NULL,
  datos_base JSONB,
  datos_locales JSONB NOT NULL,
  datos_remotos JSONB NOT NULL,
  estado VARCHAR(25) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'resuelto_local', 'resuelto_remoto', 'resuelto_fusionado')),
  resuelto_por_membership_id UUID,
  resuelto_en TIMESTAMPTZ,
  sync_cursor BIGINT NOT NULL DEFAULT nextval('public.sync_change_seq'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.migration_batches (
  id UUID PRIMARY KEY,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  imported_by_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  summary JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. ÍNDICES Y TRIGGERS DE INMUTABILIDAD Y CURSOR
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_songs_team_cursor ON public.songs(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_arrangements_team_cursor ON public.arrangements(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_setlists_team_cursor ON public.setlists(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_sv_team_cursor ON public.setlist_versions(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_services_team_cursor ON public.services(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_assignments_team_cursor ON public.assignments(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_memberships_team_cursor ON public.memberships(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_announcements_team_cursor ON public.announcements(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_notifications_team_cursor ON public.notifications(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_audit_team_cursor ON public.audit_logs(team_id, sync_cursor);
CREATE INDEX IF NOT EXISTS idx_conflicts_team_cursor ON public.sync_conflicts(team_id, sync_cursor);

CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Los registros históricos (%) son inmutables (append-only).', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS tr_immutable_setlist_versions ON public.setlist_versions;
CREATE TRIGGER tr_immutable_setlist_versions
  BEFORE UPDATE OR DELETE ON public.setlist_versions
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

DROP TRIGGER IF EXISTS tr_immutable_setlist_version_items ON public.setlist_version_items;
CREATE TRIGGER tr_immutable_setlist_version_items
  BEFORE UPDATE OR DELETE ON public.setlist_version_items
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

DROP TRIGGER IF EXISTS tr_immutable_proposal_events ON public.proposal_decision_events;
CREATE TRIGGER tr_immutable_proposal_events
  BEFORE UPDATE OR DELETE ON public.proposal_decision_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

DROP TRIGGER IF EXISTS tr_immutable_audit_logs ON public.audit_logs;
CREATE TRIGGER tr_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

-- Triggers de cursor incremental
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'teams','memberships','invitations','join_requests','perfiles_musicales',
      'songs','arrangements','song_resources','setlists','setlist_collaborators',
      'change_proposals','services','assignments','announcements','sync_conflicts'
    ])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS tr_sync_meta_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER tr_sync_meta_%I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_touch_sync_metadata();',
      tbl, tbl
    );
  END LOOP;

  FOR tbl IN
    SELECT unnest(ARRAY[
      'tags','setlist_versions','proposal_decision_events','participations','notifications','audit_logs'
    ])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS tr_sync_cursor_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER tr_sync_cursor_%I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_touch_append_only_cursor();',
      tbl, tbl
    );
  END LOOP;
END $$;
