-- JN PLAY — Migración 20261218000100: Previsualización segura de invitaciones, visibilidad de equipos pendientes y gestión en Equipo
-- Aditiva y compatible con 000100..203800. Mantiene token_hash nunca expuesto, validación en servidor y mínimo privilegio.

-- ============================================================================
-- 1. POLÍTICAS RLS PARA VISIBILIDAD DE EQUIPO EN SOLICITUD PENDIENTE Y SOLICITANTES
-- ============================================================================

DROP POLICY IF EXISTS teams_select_active_member ON public.teams;
CREATE POLICY teams_select_active_member ON public.teams
  FOR SELECT TO authenticated
  USING (
    private.has_active_membership(id)
    OR EXISTS (
      SELECT 1
      FROM public.memberships m
      WHERE m.team_id = teams.id
        AND m.user_id = private.current_app_user_id()
        AND m.estado = 'pendiente'
    )
    OR EXISTS (
      SELECT 1
      FROM public.join_requests jr
      WHERE jr.team_id = teams.id
        AND jr.solicitante_user_id = private.current_app_user_id()
        AND jr.estado IN ('pendiente', 'aprobada', 'rechazada')
    )
  );

DROP POLICY IF EXISTS users_select_self_or_teammates ON public.users;
CREATE POLICY users_select_self_or_teammates ON public.users
  FOR SELECT TO authenticated
  USING (
    auth_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.memberships m_other
      WHERE m_other.user_id = users.id
        AND private.has_active_membership(m_other.team_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.join_requests jr
      WHERE jr.solicitante_user_id = users.id
        AND private.has_team_role(jr.team_id, ARRAY['administrador'])
    )
  );

-- ============================================================================
-- 2. PREVISUALIZACIÓN SEGURA DE INVITACIÓN SIN EXPONER DATOS SENSIBLES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_preview_invitation(
  p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_id UUID;
  v_inv public.invitations;
  v_team public.teams;
  v_mem public.memberships;
  v_req public.join_requests;
BEGIN
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_token_hash, ''))) < 16 THEN
    RETURN pg_catalog.jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO v_inv
  FROM public.invitations
  WHERE token_hash = pg_catalog.btrim(p_token_hash)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = v_inv.team_id
  LIMIT 1;

  IF v_uid IS NOT NULL THEN
    SELECT id INTO v_user_id
    FROM public.users
    WHERE auth_user_id = v_uid
    LIMIT 1;
  END IF;

  IF v_user_id IS NOT NULL THEN
    SELECT * INTO v_mem
    FROM public.memberships
    WHERE user_id = v_user_id AND team_id = v_inv.team_id
    LIMIT 1;

    SELECT * INTO v_req
    FROM public.join_requests
    WHERE solicitante_user_id = v_user_id AND team_id = v_inv.team_id
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  -- Usuario autenticado ya tiene membresía activa o restringida
  IF v_mem.id IS NOT NULL THEN
    IF v_mem.estado = 'activa' THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'already_active',
        'team_id', v_team.id,
        'team_nombre', v_team.nombre,
        'membership_estado', v_mem.estado,
        'rol_asignado', v_mem.rol
      );
    END IF;
    IF v_mem.estado IN ('suspendida', 'revocada') THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'restricted_state',
        'team_id', v_team.id,
        'team_nombre', v_team.nombre,
        'membership_estado', v_mem.estado
      );
    END IF;
  END IF;

  -- Invitación ya consumida anteriormente
  IF v_inv.estado = 'aceptada' THEN
    IF v_user_id IS NOT NULL AND v_inv.aceptada_por_user_id = v_user_id THEN
      IF v_req.id IS NOT NULL AND v_req.estado = 'rechazada' THEN
        RETURN pg_catalog.jsonb_build_object(
          'status', 'request_rejected',
          'team_id', v_team.id,
          'team_nombre', v_team.nombre,
          'join_request_estado', v_req.estado
        );
      END IF;
      RETURN pg_catalog.jsonb_build_object(
        'status', 'used_by_me',
        'team_id', v_team.id,
        'team_nombre', v_team.nombre,
        'rol_sugerido', v_inv.rol_sugerido,
        'join_request_estado', COALESCE(v_req.estado, 'pendiente'),
        'membership_estado', COALESCE(v_mem.estado, 'pendiente')
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object('status', 'used_by_other');
  END IF;

  IF v_inv.estado = 'revocada' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'revoked');
  END IF;

  IF v_inv.estado = 'expirada' OR v_inv.expira_en <= pg_catalog.now() THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'expired',
      'expira_en', v_inv.expira_en
    );
  END IF;

  -- Usuario autenticado ya tiene una solicitud pendiente previa por otro canal en el mismo equipo
  IF v_req.id IS NOT NULL AND v_req.estado = 'pendiente' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'used_by_me',
      'team_id', v_team.id,
      'team_nombre', v_team.nombre,
      'rol_sugerido', v_inv.rol_sugerido,
      'join_request_estado', 'pendiente',
      'membership_estado', COALESCE(v_mem.estado, 'pendiente')
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'valid',
    'team_id', v_team.id,
    'team_nombre', v_team.nombre,
    'rol_sugerido', v_inv.rol_sugerido,
    'expira_en', v_inv.expira_en,
    'requires_email_match', (v_inv.email_destino IS NOT NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_preview_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_preview_invitation(TEXT) TO anon, authenticated, service_role;

-- ============================================================================
-- 3. ACTUALIZAR rpc_accept_invitation PARA INCLUIR METADATOS DE EQUIPO
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(
  p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_email TEXT;
  v_email_confirmed TIMESTAMPTZ;
  v_user public.users;
  v_inv public.invitations;
  v_team public.teams;
  v_join_req public.join_requests;
  v_membership public.memberships;
  v_existing_mem public.memberships;
BEGIN
  v_user := public.rpc_ensure_app_user();

  SELECT au.email, au.email_confirmed_at
  INTO v_auth_email, v_email_confirmed
  FROM auth.users au
  WHERE au.id = v_uid;

  SELECT * INTO v_inv
  FROM public.invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada o token inválido.';
  END IF;

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = v_inv.team_id
  LIMIT 1;

  SELECT * INTO v_existing_mem
  FROM public.memberships
  WHERE user_id = v_user.id AND team_id = v_inv.team_id
  FOR UPDATE;

  IF FOUND AND v_existing_mem.estado = 'activa' AND NOT (v_inv.estado = 'aceptada' AND v_inv.aceptada_por_user_id = v_user.id) THEN
    RAISE EXCEPTION 'Ya tienes una membresía activa en este equipo.';
  END IF;

  IF FOUND AND v_existing_mem.estado IN ('revocada', 'suspendida') THEN
    RAISE EXCEPTION 'Tu membresía en este equipo se encuentra % y no puede reactivarse mediante invitación.', v_existing_mem.estado;
  END IF;

  IF v_inv.estado = 'aceptada' THEN
    RAISE EXCEPTION 'La invitación ya fue consumida anteriormente.';
  END IF;

  IF v_inv.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La invitación ya no está vigente (estado: %).', v_inv.estado;
  END IF;

  IF v_inv.expira_en <= pg_catalog.now() THEN
    UPDATE public.invitations
    SET estado = 'expirada'
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;

    INSERT INTO public.audit_logs (
      id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
    )
    VALUES (
      pg_catalog.gen_random_uuid(), v_inv.team_id, v_user.id, NULL, 'remoto',
      'invitacion_expirada', 'invitation', v_inv.id::TEXT,
      pg_catalog.jsonb_build_object('expira_en', v_inv.expira_en)
    );

    RETURN pg_catalog.jsonb_build_object(
      'accepted', FALSE,
      'expired', TRUE,
      'error', 'La invitación ha expirado.',
      'invitation', pg_catalog.to_jsonb(v_inv),
      'join_request', NULL,
      'membership', NULL,
      'team', pg_catalog.jsonb_build_object('id', v_team.id, 'nombre', v_team.nombre, 'descripcion', v_team.descripcion)
    );
  END IF;

  IF v_inv.email_destino IS NOT NULL THEN
    IF v_email_confirmed IS NULL THEN
      RAISE EXCEPTION 'Debes verificar tu correo electrónico antes de aceptar una invitación nominativa.';
    END IF;
    IF pg_catalog.lower(COALESCE(v_auth_email, '')) <> pg_catalog.lower(v_inv.email_destino) THEN
      RAISE EXCEPTION 'Esta invitación está restringida a otro correo electrónico.';
    END IF;
  END IF;

  UPDATE public.invitations
  SET estado = 'aceptada', aceptada_por_user_id = v_user.id, aceptada_en = pg_catalog.now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  SELECT * INTO v_join_req
  FROM public.join_requests
  WHERE team_id = v_inv.team_id
    AND solicitante_user_id = v_user.id
    AND estado = 'pendiente'
  FOR UPDATE
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.join_requests
    SET invitation_id = COALESCE(invitation_id, v_inv.id)
    WHERE id = v_join_req.id
    RETURNING * INTO v_join_req;
  ELSE
    INSERT INTO public.join_requests (
      id, team_id, solicitante_user_id, invitation_id, estado
    )
    VALUES (
      pg_catalog.gen_random_uuid(), v_inv.team_id, v_user.id, v_inv.id, 'pendiente'
    )
    RETURNING * INTO v_join_req;
  END IF;

  IF v_existing_mem.id IS NOT NULL THEN
    UPDATE public.memberships
    SET rol = NULL,
        estado = 'pendiente',
        origen = 'invitacion',
        invitation_id = v_inv.id,
        join_request_id = v_join_req.id,
        revision = revision + 1
    WHERE id = v_existing_mem.id
    RETURNING * INTO v_membership;
  ELSE
    INSERT INTO public.memberships (
      id, user_id, team_id, rol, estado, origen, invitation_id, join_request_id
    )
    VALUES (
      pg_catalog.gen_random_uuid(), v_user.id, v_inv.team_id, NULL, 'pendiente', 'invitacion', v_inv.id, v_join_req.id
    )
    RETURNING * INTO v_membership;
  END IF;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_inv.team_id, v_user.id, v_membership.id, 'remoto',
    'invitacion_aceptada_pendiente_aprobacion', 'invitation', v_inv.id::TEXT,
    pg_catalog.jsonb_build_object('join_request_id', v_join_req.id, 'membership_id', v_membership.id)
  );

  RETURN pg_catalog.jsonb_build_object(
    'accepted', TRUE,
    'replayed', FALSE,
    'invitation', pg_catalog.to_jsonb(v_inv),
    'join_request', pg_catalog.to_jsonb(v_join_req),
    'membership', pg_catalog.to_jsonb(v_membership),
    'team', pg_catalog.jsonb_build_object('id', v_team.id, 'nombre', v_team.nombre, 'descripcion', v_team.descripcion)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_accept_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_accept_invitation(TEXT) TO authenticated, service_role;

-- ============================================================================
-- 4. RPC DE LECTURA EN VIVO PARA EQUIPO, SOLICITUDES E INVITACIONES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_list_team_governance(
  p_team_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin BOOLEAN;
BEGIN
  IF NOT private.has_active_membership(p_team_id) THEN
    RAISE EXCEPTION 'Acceso denegado: no posees una membresía activa en este equipo.';
  END IF;

  v_is_admin := private.has_team_role(p_team_id, ARRAY['administrador']);

  RETURN pg_catalog.jsonb_build_object(
    'members', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'membership', pg_catalog.to_jsonb(m),
        'user', pg_catalog.jsonb_build_object(
          'id', u.id,
          'nombre', u.nombre,
          'email', u.email,
          'telefono', u.telefono,
          'imagen_perfil', u.avatar_url,
          'es_registro_local', u.es_registro_local,
          'created_at', u.created_at,
          'updated_at', u.updated_at
        ),
        'perfiles', COALESCE((
          SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pm) ORDER BY pm.es_principal DESC, pm.instrumento ASC)
          FROM public.perfiles_musicales pm
          WHERE pm.membership_id = m.id AND pm.team_id = p_team_id
        ), '[]'::jsonb)
      ) ORDER BY m.created_at ASC)
      FROM public.memberships m
      JOIN public.users u ON u.id = m.user_id
      WHERE m.team_id = p_team_id
    ), '[]'::jsonb),
    'invitations', CASE WHEN v_is_admin THEN COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(i) || pg_catalog.jsonb_build_object('token_hash', 'sha256:redacted')
        ORDER BY i.created_at DESC
      )
      FROM public.invitations i
      WHERE i.team_id = p_team_id
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'join_requests', CASE WHEN v_is_admin THEN COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'request', pg_catalog.to_jsonb(jr),
        'solicitante_nombre', u.nombre,
        'solicitante_email', u.email
      ) ORDER BY jr.created_at DESC)
      FROM public.join_requests jr
      JOIN public.users u ON u.id = jr.solicitante_user_id
      WHERE jr.team_id = p_team_id
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_team_governance(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_team_governance(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_list_my_join_requests()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user public.users;
BEGIN
  v_user := public.rpc_ensure_app_user();

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'request', pg_catalog.to_jsonb(jr),
      'team_nombre', t.nombre,
      'team_descripcion', t.descripcion,
      'membership_estado', m.estado,
      'membership_rol', m.rol
    ) ORDER BY jr.created_at DESC)
    FROM public.join_requests jr
    JOIN public.teams t ON t.id = jr.team_id
    LEFT JOIN public.memberships m ON m.user_id = v_user.id AND m.team_id = jr.team_id
    WHERE jr.solicitante_user_id = v_user.id
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_my_join_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_my_join_requests() TO authenticated, service_role;

-- ============================================================================
-- 5. INCLUIR SOLICITANTES DE join_requests EN EL PULL DE ADMINISTRADORES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_sync_pull_changes(
  p_team_id UUID,
  p_cursor BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := private.current_app_user_id();
  v_max_cursor BIGINT;
  v_my_membership_id UUID;
BEGIN
  IF NOT private.has_active_membership(p_team_id) THEN
    RAISE EXCEPTION 'Acceso denegado: no posees una membresía activa en este equipo.';
  END IF;

  v_my_membership_id := private.get_my_membership_id(p_team_id);

  SELECT COALESCE(last_value, 0) INTO v_max_cursor FROM public.sync_change_seq;

  RETURN pg_catalog.jsonb_build_object(
    'next_cursor', v_max_cursor,
    'teams', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.teams t
      WHERE t.id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'users', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', u.id,
        'nombre', u.nombre,
        'email', u.email,
        'telefono', u.telefono,
        'imagen_perfil', u.avatar_url,
        'es_registro_local', u.es_registro_local,
        'created_at', u.created_at,
        'updated_at', u.updated_at
      ))
      FROM (
        SELECT DISTINCT u.*
        FROM public.users u
        WHERE EXISTS (
          SELECT 1 FROM public.memberships m
          WHERE m.user_id = u.id AND m.team_id = p_team_id
        )
        OR (
          private.has_team_role(p_team_id, ARRAY['administrador'])
          AND EXISTS (
            SELECT 1 FROM public.join_requests jr
            WHERE jr.solicitante_user_id = u.id AND jr.team_id = p_team_id
          )
        )
      ) u
    ), '[]'::jsonb),
    'memberships', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.memberships t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'perfiles_musicales', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.perfiles_musicales t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'songs', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.songs t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'arrangements', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(t) || pg_catalog.jsonb_build_object('nombre_arreglo', t.nombre)
      )
      FROM public.arrangements t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'song_sections', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', s.id,
        'arrangement_id', s.arrangement_id,
        'orden', GREATEST(s.orden - 1, 0),
        'tipo_seccion', s.tipo,
        'etiqueta_seccion', s.nombre,
        'indicaciones_seccion', s.indicaciones,
        'created_at', s.created_at,
        'updated_at', s.updated_at
      ) ORDER BY s.arrangement_id, s.orden)
      FROM public.song_sections s
      JOIN public.arrangements a ON a.id = s.arrangement_id AND a.team_id = s.team_id
      WHERE s.team_id = p_team_id AND a.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'section_lines', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', l.id,
        'section_id', l.section_id,
        'orden', GREATEST(l.orden - 1, 0),
        'tipo_linea', l.tipo_linea,
        'texto_letra', l.texto_letra,
        'compases_texto', l.compases_texto,
        'created_at', l.created_at
      ) ORDER BY l.section_id, l.orden)
      FROM public.section_lines l
      JOIN public.song_sections s ON s.id = l.section_id AND s.team_id = l.team_id
      JOIN public.arrangements a ON a.id = s.arrangement_id AND a.team_id = s.team_id
      WHERE l.team_id = p_team_id AND a.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'chord_placements', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', c.id,
        'line_id', c.line_id,
        'posicion_caracter', c.posicion_caracter,
        'orden_en_linea', c.orden_en_linea,
        'beat_posicion', c.beat_posicion,
        'raiz', c.raiz,
        'calidad', c.calidad,
        'extensiones', c.extensiones,
        'alteraciones', c.alteraciones,
        'bajo_raiz', c.bajo_raiz,
        'simbolo_display_override', c.simbolo_display_override,
        'notas_acorde', c.notas_acorde,
        'created_at', c.created_at
      ) ORDER BY c.line_id, c.orden_en_linea)
      FROM public.chord_placements c
      JOIN public.section_lines l ON l.id = c.line_id AND l.team_id = c.team_id
      JOIN public.song_sections s ON s.id = l.section_id AND s.team_id = l.team_id
      JOIN public.arrangements a ON a.id = s.arrangement_id AND a.team_id = s.team_id
      WHERE c.team_id = p_team_id AND a.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'tags', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.tags t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'song_tags', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', st.id,
        'song_id', st.song_id,
        'tag_id', st.tag_id,
        'created_at', st.created_at
      ))
      FROM public.song_tags st
      JOIN public.songs s ON s.id = st.song_id AND s.team_id = st.team_id
      JOIN public.tags tg ON tg.id = st.tag_id AND tg.team_id = st.team_id
      WHERE st.team_id = p_team_id AND (s.sync_cursor > p_cursor OR tg.sync_cursor > p_cursor)
    ), '[]'::jsonb),
    'song_resources', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(r) || pg_catalog.jsonb_build_object('estado_subida', 'subido', 'descargado_offline', FALSE)
      )
      FROM public.song_resources r
      WHERE r.team_id = p_team_id AND r.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'setlists', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.setlists t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'setlist_draft_items', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', d.id,
        'setlist_id', d.setlist_id,
        'song_id', d.song_id,
        'arrangement_id', d.arrangement_id,
        'posicion', GREATEST(d.posicion - 1, 0),
        'tonalidad_raiz', d.tonalidad_raiz,
        'tonalidad_modo', d.tonalidad_modo,
        'bpm', d.bpm,
        'notas', d.notas,
        'updated_by', d.updated_by,
        'updated_at', d.updated_at
      ) ORDER BY d.setlist_id, d.posicion)
      FROM public.setlist_draft_items d
      JOIN public.setlists sl ON sl.id = d.setlist_id AND sl.team_id = d.team_id
      WHERE d.team_id = p_team_id AND sl.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'setlist_versions', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', pg_catalog.to_jsonb(sv),
        'items', COALESCE((
          SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', svi.id,
            'setlist_version_id', svi.setlist_version_id,
            'song_id', svi.song_id,
            'arrangement_id', svi.arrangement_id,
            'posicion', GREATEST(svi.posicion - 1, 0),
            'tonalidad_raiz', svi.tonalidad_raiz,
            'tonalidad_modo', svi.tonalidad_modo,
            'bpm', svi.bpm,
            'notas_interpretacion', svi.notas_interpretacion,
            'snapshot_contenido_musical', svi.snapshot_contenido_musical
          ) ORDER BY svi.posicion)
          FROM public.setlist_version_items svi
          WHERE svi.setlist_version_id = sv.id AND svi.team_id = p_team_id
        ), '[]'::jsonb)
      ) ORDER BY sv.setlist_id, sv.numero_version)
      FROM public.setlist_versions sv
      WHERE sv.team_id = p_team_id AND sv.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'setlist_collaborators', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.setlist_collaborators t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'change_proposals', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.change_proposals t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'proposal_decision_events', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.proposal_decision_events t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'invitations', CASE WHEN private.has_team_role(p_team_id, ARRAY['administrador']) THEN COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(t) || pg_catalog.jsonb_build_object('token_hash', 'sha256:redacted')
      )
      FROM public.invitations t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'join_requests', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.join_requests t
      WHERE t.team_id = p_team_id
        AND t.sync_cursor > p_cursor
        AND (t.solicitante_user_id = v_user_id OR private.has_team_role(p_team_id, ARRAY['administrador']))
    ), '[]'::jsonb),
    'services', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.services t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'assignments', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.assignments t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'participations', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.participations t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'announcements', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.announcements t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb),
    'notifications', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.notifications t
      WHERE t.team_id = p_team_id
        AND t.sync_cursor > p_cursor
        AND (t.membership_id IS NULL OR t.membership_id = v_my_membership_id)
    ), '[]'::jsonb),
    'sync_conflicts', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.sync_conflicts t
      WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_pull_changes(UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_pull_changes(UUID, BIGINT) TO authenticated, service_role;
