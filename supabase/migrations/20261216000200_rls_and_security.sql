-- JN PLAY — Migración 0002: Row Level Security (RLS), aislamiento por equipo y Storage privado

-- ============================================================================
-- 1. FUNCIONES AUXILIARES DE SEGURIDAD (SECURITY DEFINER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.users WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_active_membership(p_team_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.users u ON u.id = m.user_id
    WHERE u.auth_user_id = auth.uid()
      AND m.team_id = p_team_id
      AND m.estado = 'activa'
      AND m.rol IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.has_team_role(p_team_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.users u ON u.id = m.user_id
    WHERE u.auth_user_id = auth.uid()
      AND m.team_id = p_team_id
      AND m.estado = 'activa'
      AND m.rol = ANY(p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_membership_id(p_team_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id
  FROM public.memberships m
  JOIN public.users u ON u.id = m.user_id
  WHERE u.auth_user_id = auth.uid()
    AND m.team_id = p_team_id
    AND m.estado = 'activa'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.can_collaborate_setlist(p_setlist_id UUID, p_levels TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.setlist_collaborators sc
    JOIN public.memberships m ON m.id = sc.membership_id AND m.team_id = sc.team_id
    JOIN public.users u ON u.id = m.user_id
    WHERE sc.setlist_id = p_setlist_id
      AND sc.estado = 'activo'
      AND sc.nivel_acceso = ANY(p_levels)
      AND m.estado = 'activa'
      AND u.auth_user_id = auth.uid()
  );
$$;

-- ============================================================================
-- 2. ACTIVAR RLS EN TODAS LAS TABLAS
-- ============================================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles_musicales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arrangements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.section_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chord_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlist_draft_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlist_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlist_version_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlist_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_decision_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_batches ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 3. POLÍTICAS DE ACCESO POR ENTIDAD
-- ============================================================================

-- USERS: solo propio usuario autenticado o compañeros en equipo con membresía activa
CREATE POLICY users_select_self_or_teammates ON public.users
  FOR SELECT TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.memberships m_other
      WHERE m_other.user_id = users.id
        AND public.has_active_membership(m_other.team_id)
    )
  );

CREATE POLICY users_update_self_only ON public.users
  FOR UPDATE TO authenticated
  USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());

-- TEAMS: lectura solo si membresía activa; creación vía RPC atómica; edición solo Administrador
CREATE POLICY teams_select_active_member ON public.teams
  FOR SELECT TO authenticated
  USING (public.has_active_membership(id));

CREATE POLICY teams_update_admin ON public.teams
  FOR UPDATE TO authenticated
  USING (public.has_team_role(id, ARRAY['administrador']))
  WITH CHECK (public.has_team_role(id, ARRAY['administrador']));

-- MEMBERSHIPS: nunca se permite auto-promoción por UPDATE directo; cambios vía RPC
CREATE POLICY memberships_select_team_or_own ON public.memberships
  FOR SELECT TO authenticated
  USING (
    public.has_active_membership(team_id)
    OR user_id = public.current_app_user_id()
  );

-- INVITATIONS: jamás expuestas públicamente; solo Administrador activo del equipo
CREATE POLICY invitations_select_admin ON public.invitations
  FOR SELECT TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador']));

-- JOIN REQUESTS: visibles para el solicitante o Administradores del equipo
CREATE POLICY join_requests_select ON public.join_requests
  FOR SELECT TO authenticated
  USING (
    solicitante_user_id = public.current_app_user_id()
    OR public.has_team_role(team_id, ARRAY['administrador'])
  );

-- PERFILES MUSICALES: lectura equipo activo; escritura propia o Administrador
CREATE POLICY perfiles_select ON public.perfiles_musicales
  FOR SELECT TO authenticated
  USING (public.has_active_membership(team_id));

CREATE POLICY perfiles_write ON public.perfiles_musicales
  FOR ALL TO authenticated
  USING (
    membership_id = public.get_my_membership_id(team_id)
    OR public.has_team_role(team_id, ARRAY['administrador'])
  )
  WITH CHECK (
    membership_id = public.get_my_membership_id(team_id)
    OR public.has_team_role(team_id, ARRAY['administrador'])
  );

-- BIBLIOTECA MUSICAL (songs, arrangements, sections, lines, chords, tags, song_tags, resources)
-- Lectura: membresía activa; Escritura: Director musical o Administrador (Líder queda restringido hasta decisión de producto)
CREATE POLICY songs_select ON public.songs FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY songs_write ON public.songs FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY arr_select ON public.arrangements FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY arr_write ON public.arrangements FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY sec_select ON public.song_sections FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY sec_write ON public.song_sections FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY lines_select ON public.section_lines FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY lines_write ON public.section_lines FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY chords_select ON public.chord_placements FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY chords_write ON public.chord_placements FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY tags_select ON public.tags FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY tags_write ON public.tags FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY st_select ON public.song_tags FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY st_write ON public.song_tags FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY resources_select ON public.song_resources FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY resources_write ON public.song_resources FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

-- SETLISTS Y COLABORACIÓN
CREATE POLICY setlists_select ON public.setlists FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY setlists_write ON public.setlists FOR ALL TO authenticated
  USING (
    public.has_team_role(team_id, ARRAY['director_musical'])
    OR public.can_collaborate_setlist(id, ARRAY['editar_borrador'])
  )
  WITH CHECK (
    public.has_team_role(team_id, ARRAY['director_musical'])
    OR public.can_collaborate_setlist(id, ARRAY['editar_borrador'])
  );

CREATE POLICY sdi_select ON public.setlist_draft_items FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY sdi_write ON public.setlist_draft_items FOR ALL TO authenticated
  USING (
    public.has_team_role(team_id, ARRAY['director_musical'])
    OR public.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
  )
  WITH CHECK (
    public.has_team_role(team_id, ARRAY['director_musical'])
    OR public.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
  );

-- VERSIONES PUBLICADAS: solo lectura para miembros activos (creación exclusiva por RPC atómica)
CREATE POLICY sv_select ON public.setlist_versions FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY svi_select ON public.setlist_version_items FOR SELECT TO authenticated USING (public.has_active_membership(team_id));

CREATE POLICY sc_select ON public.setlist_collaborators FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY sc_write ON public.setlist_collaborators FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY cp_select ON public.change_proposals FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY cp_insert ON public.change_proposals FOR INSERT TO authenticated
  WITH CHECK (
    autor_membership_id = public.get_my_membership_id(team_id)
    AND (
      public.has_team_role(team_id, ARRAY['director_musical', 'administrador'])
      OR public.can_collaborate_setlist(setlist_id, ARRAY['proponer_cambios', 'editar_borrador'])
    )
  );

CREATE POLICY pde_select ON public.proposal_decision_events FOR SELECT TO authenticated USING (public.has_active_membership(team_id));

-- SERVICIOS, ASIGNACIONES Y PARTICIPACIÓN
CREATE POLICY svc_select ON public.services FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY svc_write ON public.services FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY asg_select ON public.assignments FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY asg_write ON public.assignments FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

-- PARTICIPACIÓN: cada integrante responde únicamente su propia asignación
CREATE POLICY part_select ON public.participations FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY part_insert_own ON public.participations FOR INSERT TO authenticated
  WITH CHECK (membership_id = public.get_my_membership_id(team_id));

-- ANUNCIOS, NOTIFICACIONES, AUDITORÍA Y CONFLICTOS
CREATE POLICY ann_select ON public.announcements FOR SELECT TO authenticated USING (public.has_active_membership(team_id));
CREATE POLICY ann_write ON public.announcements FOR ALL TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY notif_select ON public.notifications FOR SELECT TO authenticated
  USING (
    public.has_active_membership(team_id)
    AND (membership_id IS NULL OR membership_id = public.get_my_membership_id(team_id))
  );
CREATE POLICY notif_update_read ON public.notifications FOR UPDATE TO authenticated
  USING (
    public.has_active_membership(team_id)
    AND (membership_id IS NULL OR membership_id = public.get_my_membership_id(team_id))
  );

CREATE POLICY audit_select_admin ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador']));

CREATE POLICY receipts_select_team ON public.sync_operation_receipts FOR SELECT TO authenticated
  USING (public.has_active_membership(team_id));

CREATE POLICY conflicts_select_team ON public.sync_conflicts FOR SELECT TO authenticated
  USING (public.has_active_membership(team_id));
CREATE POLICY conflicts_update_authorized ON public.sync_conflicts FOR UPDATE TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (public.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

CREATE POLICY migration_batches_select_admin ON public.migration_batches FOR SELECT TO authenticated
  USING (public.has_team_role(team_id, ARRAY['administrador']));

-- ============================================================================
-- 4. BUCKET PRIVADO DE SUPABASE STORAGE PARA RECURSOS MUSICALES
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'song-resources',
  'song-resources',
  FALSE,
  52428800,
  ARRAY['application/pdf', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'text/plain', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO NOTHING;

-- La ruta debe iniciar con "<team_id>/..." para aislar los archivos por equipo
CREATE POLICY storage_song_resources_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.has_active_membership(((storage.foldername(name))[1])::UUID)
  );

CREATE POLICY storage_song_resources_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.has_team_role(((storage.foldername(name))[1])::UUID, ARRAY['administrador', 'director_musical'])
  );

CREATE POLICY storage_song_resources_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.has_team_role(((storage.foldername(name))[1])::UUID, ARRAY['administrador', 'director_musical'])
  );
