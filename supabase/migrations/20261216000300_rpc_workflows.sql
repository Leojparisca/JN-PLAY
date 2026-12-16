-- JN PLAY — Migración 0003: Funciones RPC atómicas y reglas de negocio en servidor

-- ============================================================================
-- 1. IDENTIDAD Y CREACIÓN DE EQUIPO CON ADMINISTRADOR INICIAL
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_ensure_app_user(
  p_nombre TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user public.users;
  v_resolved_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida.';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid LIMIT 1;
  IF FOUND THEN
    RETURN v_user;
  END IF;

  v_resolved_name := COALESCE(NULLIF(btrim(p_nombre), ''), split_part(COALESCE(p_email, 'Integrante'), '@', 1));

  INSERT INTO public.users (id, auth_user_id, nombre, email, es_registro_local)
  VALUES (gen_random_uuid(), v_uid, v_resolved_name, NULLIF(btrim(p_email), ''), FALSE)
  RETURNING * INTO v_user;

  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_team_with_admin(
  p_team_id UUID,
  p_nombre TEXT,
  p_descripcion TEXT DEFAULT NULL,
  p_direccion TEXT DEFAULT NULL,
  p_telefono TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_team public.teams;
  v_membership public.memberships;
BEGIN
  v_user := public.rpc_ensure_app_user();

  IF char_length(btrim(COALESCE(p_nombre, ''))) = 0 THEN
    RAISE EXCEPTION 'El nombre del equipo es obligatorio.';
  END IF;

  INSERT INTO public.teams (id, nombre, descripcion, direccion, telefono, created_by)
  VALUES (
    COALESCE(p_team_id, gen_random_uuid()),
    btrim(p_nombre),
    NULLIF(btrim(p_descripcion), ''),
    NULLIF(btrim(p_direccion), ''),
    NULLIF(btrim(p_telefono), ''),
    v_user.id
  )
  RETURNING * INTO v_team;

  INSERT INTO public.memberships (
    id, user_id, team_id, rol, estado, origen, aprobada_por, aprobada_en
  )
  VALUES (
    gen_random_uuid(), v_user.id, v_team.id, 'administrador', 'activa', 'creador', v_user.id, NOW()
  )
  RETURNING * INTO v_membership;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_team.id, v_user.id, v_membership.id, 'remoto',
    'equipo_creado_con_admin', 'team', v_team.id::TEXT,
    jsonb_build_object('nombre', v_team.nombre, 'rol_inicial', 'administrador')
  );

  RETURN jsonb_build_object('team', to_jsonb(v_team), 'membership', to_jsonb(v_membership));
END;
$$;

-- ============================================================================
-- 2. INVITACIONES, SOLICITUDES Y REGLA ATÓMICA DE ÚLTIMO ADMINISTRADOR
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_invitation(
  p_team_id UUID,
  p_token_hash TEXT,
  p_rol_sugerido TEXT,
  p_expira_en TIMESTAMPTZ,
  p_email_destino TEXT DEFAULT NULL
)
RETURNS public.invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := public.current_app_user_id();
  v_admin_membership_id UUID := public.get_my_membership_id(p_team_id);
  v_inv public.invitations;
BEGIN
  IF NOT public.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede emitir invitaciones.';
  END IF;

  IF p_expira_en <= NOW() THEN
    RAISE EXCEPTION 'La expiración de la invitación debe ser futura.';
  END IF;

  INSERT INTO public.invitations (
    id, team_id, invitado_por_membership_id, email_destino, rol_sugerido, token_hash, estado, expira_en
  )
  VALUES (
    gen_random_uuid(), p_team_id, v_admin_membership_id, NULLIF(lower(btrim(p_email_destino)), ''),
    p_rol_sugerido, p_token_hash, 'pendiente', p_expira_en
  )
  RETURNING * INTO v_inv;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), p_team_id, v_user_id, v_admin_membership_id, 'remoto',
    'invitacion_emitida', 'invitation', v_inv.id::TEXT,
    jsonb_build_object('rol_sugerido', p_rol_sugerido, 'expira_en', p_expira_en)
  );

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(
  p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_inv public.invitations;
  v_join_req public.join_requests;
  v_membership public.memberships;
BEGIN
  v_user := public.rpc_ensure_app_user();

  SELECT * INTO v_inv
  FROM public.invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada o token inválido.';
  END IF;

  IF v_inv.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La invitación ya no está vigente (estado: %).', v_inv.estado;
  END IF;

  IF v_inv.expira_en <= NOW() THEN
    UPDATE public.invitations SET estado = 'expirada' WHERE id = v_inv.id;
    RAISE EXCEPTION 'La invitación ha expirado.';
  END IF;

  IF v_inv.email_destino IS NOT NULL AND lower(COALESCE(v_user.email, '')) <> lower(v_inv.email_destino) THEN
    RAISE EXCEPTION 'Esta invitación está restringida a otro correo electrónico.';
  END IF;

  UPDATE public.invitations
  SET estado = 'aceptada', aceptada_por_user_id = v_user.id, aceptada_en = NOW()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  INSERT INTO public.join_requests (
    id, team_id, solicitante_user_id, invitation_id, estado
  )
  VALUES (
    gen_random_uuid(), v_inv.team_id, v_user.id, v_inv.id, 'pendiente'
  )
  RETURNING * INTO v_join_req;

  INSERT INTO public.memberships (
    id, user_id, team_id, rol, estado, origen, invitation_id, join_request_id
  )
  VALUES (
    gen_random_uuid(), v_user.id, v_inv.team_id, NULL, 'pendiente', 'invitacion', v_inv.id, v_join_req.id
  )
  ON CONFLICT (user_id, team_id) DO UPDATE
    SET invitation_id = EXCLUDED.invitation_id,
        join_request_id = EXCLUDED.join_request_id
  RETURNING * INTO v_membership;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_inv.team_id, v_user.id, v_membership.id, 'remoto',
    'invitacion_aceptada_pendiente_aprobacion', 'invitation', v_inv.id::TEXT,
    jsonb_build_object('join_request_id', v_join_req.id, 'membership_id', v_membership.id)
  );

  RETURN jsonb_build_object('invitation', to_jsonb(v_inv), 'join_request', to_jsonb(v_join_req), 'membership', to_jsonb(v_membership));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_review_join_request(
  p_join_request_id UUID,
  p_approve BOOLEAN,
  p_rol_asignado TEXT DEFAULT 'integrante',
  p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.join_requests;
  v_admin_user_id UUID := public.current_app_user_id();
  v_admin_membership_id UUID;
  v_membership public.memberships;
BEGIN
  SELECT * INTO v_req FROM public.join_requests WHERE id = p_join_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solicitud de ingreso no encontrada.';
  END IF;

  IF NOT public.has_team_role(v_req.team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede revisar solicitudes de ingreso.';
  END IF;

  IF v_req.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La solicitud ya fue procesada.';
  END IF;

  v_admin_membership_id := public.get_my_membership_id(v_req.team_id);

  UPDATE public.join_requests
  SET estado = CASE WHEN p_approve THEN 'aprobada' ELSE 'rechazada' END,
      revisada_por_membership_id = v_admin_membership_id,
      revisada_en = NOW(),
      rol_asignado = CASE WHEN p_approve THEN p_rol_asignado ELSE NULL END,
      motivo_decision = NULLIF(btrim(p_motivo), '')
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  IF p_approve THEN
    INSERT INTO public.memberships (
      id, user_id, team_id, rol, estado, origen, invitation_id, join_request_id, aprobada_por, aprobada_en
    )
    VALUES (
      gen_random_uuid(), v_req.solicitante_user_id, v_req.team_id, p_rol_asignado, 'activa',
      CASE WHEN v_req.invitation_id IS NOT NULL THEN 'invitacion' ELSE 'solicitud_directa' END,
      v_req.invitation_id, v_req.id, v_admin_user_id, NOW()
    )
    ON CONFLICT (user_id, team_id) DO UPDATE
      SET rol = EXCLUDED.rol,
          estado = 'activa',
          aprobada_por = v_admin_user_id,
          aprobada_en = NOW(),
          revision = public.memberships.revision + 1
    RETURNING * INTO v_membership;
  END IF;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_req.team_id, v_admin_user_id, v_admin_membership_id, 'remoto',
    CASE WHEN p_approve THEN 'solicitud_ingreso_aprobada' ELSE 'solicitud_ingreso_rechazada' END,
    'join_request', v_req.id::TEXT,
    jsonb_build_object('rol_asignado', p_rol_asignado, 'aprobada', p_approve)
  );

  RETURN jsonb_build_object('join_request', to_jsonb(v_req), 'membership', to_jsonb(v_membership));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_membership_access(
  p_membership_id UUID,
  p_new_rol TEXT,
  p_new_estado TEXT,
  p_motivo TEXT DEFAULT NULL
)
RETURNS public.memberships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.memberships;
  v_actor_user_id UUID := public.current_app_user_id();
  v_actor_membership_id UUID;
  v_other_admins INTEGER;
BEGIN
  SELECT * INTO v_target FROM public.memberships WHERE id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membresía no encontrada.';
  END IF;

  v_actor_membership_id := public.get_my_membership_id(v_target.team_id);

  -- Permitir retirada voluntaria propia o gestión administrativa
  IF p_new_estado = 'retirada' AND v_target.user_id = v_actor_user_id THEN
    NULL;
  ELSIF NOT public.has_team_role(v_target.team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'No autorizado para modificar roles o estados de membresía.';
  END IF;

  -- Proteger al último Administrador activo de forma atómica
  IF v_target.estado = 'activa' AND v_target.rol = 'administrador'
     AND (p_new_estado <> 'activa' OR p_new_rol <> 'administrador') THEN
    SELECT COUNT(*) INTO v_other_admins
    FROM public.memberships
    WHERE team_id = v_target.team_id
      AND id <> v_target.id
      AND estado = 'activa'
      AND rol = 'administrador';
    IF v_other_admins = 0 THEN
      RAISE EXCEPTION 'No se puede suspender, rebajar ni retirar al último Administrador activo del equipo.';
    END IF;
  END IF;

  UPDATE public.memberships
  SET rol = p_new_rol,
      estado = p_new_estado,
      motivo_estado = NULLIF(btrim(p_motivo), ''),
      suspendida_por = CASE WHEN p_new_estado = 'suspendida' THEN v_actor_user_id ELSE suspendida_por END,
      suspendida_en = CASE WHEN p_new_estado = 'suspendida' THEN NOW() ELSE suspendida_en END,
      finalizada_por = CASE WHEN p_new_estado IN ('retirada', 'revocada') THEN v_actor_user_id ELSE finalizada_por END,
      finalizada_en = CASE WHEN p_new_estado IN ('retirada', 'revocada') THEN NOW() ELSE finalizada_en END,
      revision = revision + 1
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  IF p_new_estado IN ('revocada', 'retirada') THEN
    UPDATE public.setlist_collaborators
    SET estado = 'revocado', revoked_at = NOW()
    WHERE membership_id = v_target.id AND estado = 'activo';
  END IF;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_target.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    'membresia_actualizada', 'membership', v_target.id::TEXT,
    jsonb_build_object('rol', p_new_rol, 'estado', p_new_estado)
  );

  RETURN v_target;
END;
$$;

-- ============================================================================
-- 3. PUBLICACIÓN ATÓMICA DE SETLIST Y REVISIÓN CONSERVADORA DE PROPUESTAS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_publish_setlist_version(
  p_setlist_id UUID,
  p_version_id UUID,
  p_snapshot_completo JSONB,
  p_items JSONB,
  p_notas_publicacion TEXT DEFAULT NULL
)
RETURNS public.setlist_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_setlist public.setlists;
  v_actor_user_id UUID := public.current_app_user_id();
  v_actor_membership_id UUID;
  v_next_num INTEGER;
  v_version public.setlist_versions;
  v_item JSONB;
BEGIN
  SELECT * INTO v_setlist FROM public.setlists WHERE id = p_setlist_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setlist no encontrado.';
  END IF;

  IF NOT public.has_team_role(v_setlist.team_id, ARRAY['director_musical']) THEN
    RAISE EXCEPTION 'Solo un Director musical activo puede publicar una versión oficial.';
  END IF;

  v_actor_membership_id := public.get_my_membership_id(v_setlist.team_id);

  SELECT COALESCE(MAX(numero_version), 0) + 1 INTO v_next_num
  FROM public.setlist_versions
  WHERE setlist_id = p_setlist_id;

  INSERT INTO public.setlist_versions (
    id, setlist_id, team_id, numero_version, version_anterior_id, estado_publicacion,
    publicada_por, publicada_en, notas_publicacion, snapshot_completo
  )
  VALUES (
    COALESCE(p_version_id, gen_random_uuid()), p_setlist_id, v_setlist.team_id, v_next_num,
    v_setlist.version_vigente_id, 'publicada_oficial',
    v_actor_membership_id, NOW(), NULLIF(btrim(p_notas_publicacion), ''), p_snapshot_completo
  )
  RETURNING * INTO v_version;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.setlist_version_items (
      id, setlist_version_id, setlist_id, team_id, song_id, arrangement_id, posicion,
      tonalidad_raiz, tonalidad_modo, bpm, notas_interpretacion, snapshot_contenido_musical
    )
    VALUES (
      (v_item->>'id')::UUID,
      v_version.id,
      v_setlist.id,
      v_setlist.team_id,
      (v_item->>'song_id')::UUID,
      (v_item->>'arrangement_id')::UUID,
      (v_item->>'posicion')::INTEGER,
      v_item->>'tonalidad_raiz',
      v_item->>'tonalidad_modo',
      NULLIF(v_item->>'bpm', '')::INTEGER,
      NULLIF(v_item->>'notas_interpretacion', ''),
      v_item->'snapshot_contenido_musical'
    );
  END LOOP;

  UPDATE public.setlists
  SET version_vigente_id = v_version.id,
      estado = 'publicado',
      revision_borrador = revision_borrador + 1
  WHERE id = v_setlist.id;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_setlist.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    'setlist_version_publicada', 'setlist_version', v_version.id::TEXT,
    jsonb_build_object('setlist_id', v_setlist.id, 'numero_version', v_next_num)
  );

  RETURN v_version;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_review_change_proposal(
  p_proposal_id UUID,
  p_approve BOOLEAN,
  p_comentario TEXT DEFAULT NULL
)
RETURNS public.change_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prop public.change_proposals;
  v_setlist public.setlists;
  v_actor_user_id UUID := public.current_app_user_id();
  v_actor_membership_id UUID;
  v_next_state TEXT;
BEGIN
  SELECT * INTO v_prop FROM public.change_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propuesta no encontrada.';
  END IF;

  IF NOT public.has_team_role(v_prop.team_id, ARRAY['director_musical']) THEN
    RAISE EXCEPTION 'Solo un Director musical activo puede aprobar o rechazar propuestas.';
  END IF;

  v_actor_membership_id := public.get_my_membership_id(v_prop.team_id);

  -- Política conservadora vigente mientras la autoaprobación siga pendiente de decisión
  IF p_approve AND v_prop.autor_membership_id = v_actor_membership_id THEN
    RAISE EXCEPTION 'La autoaprobación de propuestas propias está deshabilitada hasta aprobación de producto.';
  END IF;

  IF v_prop.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La propuesta ya no está pendiente.';
  END IF;

  SELECT * INTO v_setlist FROM public.setlists WHERE id = v_prop.setlist_id FOR UPDATE;
  v_next_state := CASE WHEN p_approve THEN 'aprobada' ELSE 'rechazada' END;

  UPDATE public.change_proposals
  SET estado = v_next_state
  WHERE id = v_prop.id
  RETURNING * INTO v_prop;

  INSERT INTO public.proposal_decision_events (
    id, proposal_id, team_id, actor_membership_id, accion, estado_resultante, comentario, revision_borrador_momento
  )
  VALUES (
    gen_random_uuid(), v_prop.id, v_prop.team_id, v_actor_membership_id,
    v_next_state, v_next_state, NULLIF(btrim(p_comentario), ''), v_setlist.revision_borrador
  );

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_prop.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    CASE WHEN p_approve THEN 'propuesta_aprobada' ELSE 'propuesta_rechazada' END,
    'change_proposal', v_prop.id::TEXT,
    jsonb_build_object('setlist_id', v_prop.setlist_id)
  );

  RETURN v_prop;
END;
$$;

-- ============================================================================
-- 4. SINCRONIZACIÓN BIDIRECCIONAL IDEMPOTENTE Y DETECCIÓN DE CONFLICTOS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_sync_pull_changes(
  p_team_id UUID,
  p_cursor BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max_cursor BIGINT;
BEGIN
  IF NOT public.has_active_membership(p_team_id) THEN
    RAISE EXCEPTION 'Acceso denegado: no posees una membresía activa en este equipo.';
  END IF;

  SELECT COALESCE(last_value, 0) INTO v_max_cursor FROM public.sync_change_seq;

  RETURN jsonb_build_object(
    'next_cursor', v_max_cursor,
    'songs', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.songs t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'arrangements', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.arrangements t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'setlists', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.setlists t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'setlist_versions', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.setlist_versions t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'services', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.services t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'assignments', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.assignments t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'participations', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.participations t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'announcements', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.announcements t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'notifications', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.notifications t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb),
    'sync_conflicts', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sync_conflicts t WHERE t.team_id = p_team_id AND t.sync_cursor > p_cursor), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_import_local_workspace_batch(
  p_batch_id UUID,
  p_team_id UUID,
  p_summary JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := public.current_app_user_id();
  v_existing public.migration_batches;
BEGIN
  IF NOT public.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede registrar lotes de importación local.';
  END IF;

  SELECT * INTO v_existing FROM public.migration_batches WHERE id = p_batch_id;
  IF FOUND THEN
    RETURN jsonb_build_object('batch_id', p_batch_id, 'already_imported', TRUE);
  END IF;

  INSERT INTO public.migration_batches (id, team_id, imported_by_user_id, summary)
  VALUES (p_batch_id, p_team_id, v_user_id, p_summary);

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), p_team_id, v_user_id, public.get_my_membership_id(p_team_id), 'remoto',
    'migracion_local_importada', 'migration_batch', p_batch_id::TEXT, p_summary
  );

  RETURN jsonb_build_object('batch_id', p_batch_id, 'already_imported', FALSE);
END;
$$;
