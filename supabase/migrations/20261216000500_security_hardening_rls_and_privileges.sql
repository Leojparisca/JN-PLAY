-- JN PLAY — Migración 20261216000500: Endurecimiento de privilegios, esquema privado RLS, identidad y columnas
-- Corrige hallazgos A, E, F, G y H + observaciones críticas/importantes de segunda revisión sin alterar 0001..0004.

-- ============================================================================
-- 1. ESQUEMA PRIVADO PARA HELPERS RLS, PRIVILEGIOS PREDETERMINADOS Y SECUENCIAS
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Evitar que futuras funciones creadas en public o private hereden EXECUTE para PUBLIC, anon o authenticated
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     AND pg_catalog.pg_has_role(current_user, 'postgres', 'MEMBER') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'supabase_admin')
     AND pg_catalog.pg_has_role(current_user, 'supabase_admin', 'MEMBER') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

-- Privilegio mínimo en secuencia de cursor: USAGE (nextval/currval), sin UPDATE (sin setval directo desde cliente)
REVOKE ALL ON SEQUENCE public.sync_change_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SEQUENCE public.sync_change_seq TO authenticated, service_role;

-- ============================================================================
-- 2. TRIGGERS CON search_path = '' Y PROTECCIÓN DE COLUMNAS SENSIBLES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.tg_touch_sync_metadata()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_at IS NULL THEN
      NEW.created_at := pg_catalog.now();
    END IF;
    NEW.updated_at := COALESCE(NEW.updated_at, pg_catalog.now());
  ELSE
    NEW.updated_at := pg_catalog.now();
  END IF;
  NEW.sync_cursor := pg_catalog.nextval('public.sync_change_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_touch_append_only_cursor()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.sync_cursor := pg_catalog.nextval('public.sync_change_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Los registros históricos (%) son inmutables (append-only).', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_protect_users_identity_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_setting('jnplay.trusted_rpc', TRUE) IS DISTINCT FROM '1' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.es_registro_local IS DISTINCT FROM OLD.es_registro_local
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'No está permitido modificar columnas de identidad protegidas directamente.';
    END IF;
  END IF;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_protect_users_identity_columns ON public.users;
CREATE TRIGGER tr_protect_users_identity_columns
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_users_identity_columns();

CREATE OR REPLACE FUNCTION public.tg_protect_setlists_publication_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- La publicación oficial (estado = 'publicado' o cambio de version_vigente_id)
  -- exige la bandera dedicada jnplay.allow_publish = '1', exclusiva de rpc_publish_setlist_version.
  IF pg_catalog.current_setting('jnplay.allow_publish', TRUE) IS DISTINCT FROM '1' THEN
    IF NEW.version_vigente_id IS DISTINCT FROM OLD.version_vigente_id
       OR (NEW.estado = 'publicado' AND OLD.estado IS DISTINCT FROM 'publicado') THEN
      RAISE EXCEPTION 'La publicación oficial de versiones del setlist solo puede ejecutarse mediante rpc_publish_setlist_version.';
    END IF;
  END IF;

  IF pg_catalog.current_setting('jnplay.trusted_rpc', TRUE) IS DISTINCT FROM '1' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.team_id IS DISTINCT FROM OLD.team_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Los campos estructurales del setlist no pueden alterarse directamente.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_protect_setlists_publication_columns ON public.setlists;
CREATE TRIGGER tr_protect_setlists_publication_columns
  BEFORE UPDATE ON public.setlists
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_setlists_publication_columns();

REVOKE ALL ON FUNCTION public.tg_touch_sync_metadata() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_touch_append_only_cursor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_reject_immutable_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_protect_users_identity_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_protect_setlists_publication_columns() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. FUNCIONES AUXILIARES RLS EN ESQUEMA INTERNO private (NO EXPUESTO EN PostgREST)
-- ============================================================================

CREATE OR REPLACE FUNCTION private.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM public.users WHERE auth_user_id = (SELECT auth.uid()) LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.has_active_membership(p_team_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.users u ON u.id = m.user_id
    WHERE u.auth_user_id = (SELECT auth.uid())
      AND m.team_id = p_team_id
      AND m.estado = 'activa'
      AND m.rol IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION private.has_team_role(p_team_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.users u ON u.id = m.user_id
    WHERE u.auth_user_id = (SELECT auth.uid())
      AND m.team_id = p_team_id
      AND m.estado = 'activa'
      AND m.rol = ANY(p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION private.get_my_membership_id(p_team_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.id
  FROM public.memberships m
  JOIN public.users u ON u.id = m.user_id
  WHERE u.auth_user_id = (SELECT auth.uid())
    AND m.team_id = p_team_id
    AND m.estado = 'activa'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.can_collaborate_setlist(p_setlist_id UUID, p_levels TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
      AND u.auth_user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION private.current_app_user_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_app_user_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.has_active_membership(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_active_membership(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.has_team_role(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_team_role(UUID, TEXT[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.get_my_membership_id(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_membership_id(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.can_collaborate_setlist(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_collaborate_setlist(UUID, TEXT[]) TO authenticated, service_role;

-- ============================================================================
-- 4. IDENTIDAD CONFIABLE DESDE auth.users, INVITACIONES, MEMBRESÍAS Y RPCs ONLINE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_ensure_app_user(
  p_nombre TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_email TEXT;
  v_email_confirmed TIMESTAMPTZ;
  v_verified_email TEXT;
  v_user public.users;
  v_resolved_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida.';
  END IF;

  -- Fuente confiable de identidad y correo: auth.users (ignora p_email del cliente)
  SELECT au.email, au.email_confirmed_at
  INTO v_auth_email, v_email_confirmed
  FROM auth.users au
  WHERE au.id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Identidad de autenticación no encontrada.';
  END IF;

  -- Nunca persistir un correo no confirmado como identidad verificada
  IF v_email_confirmed IS NOT NULL AND v_auth_email IS NOT NULL THEN
    v_verified_email := NULLIF(pg_catalog.lower(pg_catalog.btrim(v_auth_email)), '');
  ELSE
    v_verified_email := NULL;
  END IF;

  PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);

  SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid LIMIT 1;
  IF FOUND THEN
    IF v_verified_email IS NOT NULL
       AND pg_catalog.lower(COALESCE(v_user.email, '')) IS DISTINCT FROM v_verified_email THEN
      UPDATE public.users
      SET email = v_verified_email,
          es_registro_local = FALSE,
          updated_at = pg_catalog.now()
      WHERE id = v_user.id
      RETURNING * INTO v_user;
    END IF;
    RETURN v_user;
  END IF;

  v_resolved_name := COALESCE(
    NULLIF(pg_catalog.btrim(p_nombre), ''),
    pg_catalog.split_part(COALESCE(v_verified_email, 'Integrante'), '@', 1)
  );

  INSERT INTO public.users (id, auth_user_id, nombre, email, es_registro_local)
  VALUES (
    pg_catalog.gen_random_uuid(),
    v_uid,
    v_resolved_name,
    v_verified_email,
    FALSE
  )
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
SET search_path = ''
AS $$
DECLARE
  v_user public.users;
  v_team public.teams;
  v_membership public.memberships;
BEGIN
  v_user := public.rpc_ensure_app_user();

  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_nombre, ''))) = 0 THEN
    RAISE EXCEPTION 'El nombre del equipo es obligatorio.';
  END IF;

  INSERT INTO public.teams (id, nombre, descripcion, direccion, telefono, created_by)
  VALUES (
    COALESCE(p_team_id, pg_catalog.gen_random_uuid()),
    pg_catalog.btrim(p_nombre),
    NULLIF(pg_catalog.btrim(p_descripcion), ''),
    NULLIF(pg_catalog.btrim(p_direccion), ''),
    NULLIF(pg_catalog.btrim(p_telefono), ''),
    v_user.id
  )
  RETURNING * INTO v_team;

  INSERT INTO public.memberships (
    id, user_id, team_id, rol, estado, origen, aprobada_por, aprobada_en
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_user.id, v_team.id, 'administrador', 'activa', 'creador', v_user.id, pg_catalog.now()
  )
  RETURNING * INTO v_membership;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_team.id, v_user.id, v_membership.id, 'remoto',
    'equipo_creado_con_admin', 'team', v_team.id::TEXT,
    pg_catalog.jsonb_build_object('nombre', v_team.nombre, 'rol_inicial', 'administrador')
  );

  RETURN pg_catalog.jsonb_build_object('team', pg_catalog.to_jsonb(v_team), 'membership', pg_catalog.to_jsonb(v_membership));
END;
$$;

-- Operación en línea para administración del equipo con concurrencia optimista (sin LWW)
CREATE OR REPLACE FUNCTION public.rpc_update_team_settings(
  p_team_id UUID,
  p_nombre TEXT,
  p_descripcion TEXT DEFAULT NULL,
  p_direccion TEXT DEFAULT NULL,
  p_telefono TEXT DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := private.current_app_user_id();
  v_admin_membership_id UUID := private.get_my_membership_id(p_team_id);
  v_team public.teams;
BEGIN
  IF NOT private.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede modificar la configuración del equipo.';
  END IF;

  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_nombre, ''))) = 0 THEN
    RAISE EXCEPTION 'El nombre del equipo es obligatorio.';
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipo no encontrado.';
  END IF;

  IF p_expected_updated_at IS NOT NULL AND v_team.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'La configuración del equipo fue modificada por otro Administrador. Recarga antes de guardar.';
  END IF;

  UPDATE public.teams
  SET nombre = pg_catalog.btrim(p_nombre),
      descripcion = NULLIF(pg_catalog.btrim(p_descripcion), ''),
      direccion = NULLIF(pg_catalog.btrim(p_direccion), ''),
      telefono = NULLIF(pg_catalog.btrim(p_telefono), '')
  WHERE id = p_team_id
  RETURNING * INTO v_team;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), p_team_id, v_user_id, v_admin_membership_id, 'remoto',
    'equipo_configuracion_actualizada_remota', 'team', p_team_id::TEXT,
    pg_catalog.jsonb_build_object('nombre', v_team.nombre)
  );

  RETURN v_team;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cancel_service_official(
  p_service_id UUID,
  p_expected_revision INTEGER,
  p_motivo TEXT DEFAULT NULL
)
RETURNS public.services
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_svc public.services;
  v_user_id UUID := private.current_app_user_id();
  v_actor_membership_id UUID;
BEGIN
  SELECT * INTO v_svc FROM public.services WHERE id = p_service_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Servicio no encontrado.';
  END IF;

  IF NOT private.has_team_role(v_svc.team_id, ARRAY['administrador', 'director_musical']) THEN
    RAISE EXCEPTION 'Solo Administrador o Director musical activo pueden cancelar servicios oficialmente.';
  END IF;

  IF v_svc.estado = 'cancelado' THEN
    RETURN v_svc;
  END IF;

  IF p_expected_revision IS NOT NULL AND v_svc.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'El servicio cambió en el servidor (revisión %, esperada %). Sincroniza antes de cancelar.', v_svc.revision, p_expected_revision;
  END IF;

  v_actor_membership_id := private.get_my_membership_id(v_svc.team_id);

  UPDATE public.services
  SET estado = 'cancelado',
      cancelado_por = v_user_id,
      cancelado_en = pg_catalog.now(),
      motivo_cancelacion = NULLIF(pg_catalog.btrim(p_motivo), ''),
      revision = revision + 1
  WHERE id = v_svc.id
  RETURNING * INTO v_svc;

  -- Preserva assignments, participations y setlists intactos; registra auditoría oficial
  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_svc.team_id, v_user_id, v_actor_membership_id, 'remoto',
    'servicio_cancelado_oficial', 'service', v_svc.id::TEXT,
    pg_catalog.jsonb_build_object('revision', v_svc.revision, 'motivo', v_svc.motivo_cancelacion)
  );

  RETURN v_svc;
END;
$$;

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
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := private.current_app_user_id();
  v_admin_membership_id UUID := private.get_my_membership_id(p_team_id);
  v_inv public.invitations;
BEGIN
  IF NOT private.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede emitir invitaciones.';
  END IF;

  IF p_rol_sugerido NOT IN ('administrador', 'director_musical', 'lider', 'integrante') THEN
    RAISE EXCEPTION 'El rol sugerido "%" es inválido.', p_rol_sugerido;
  END IF;

  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_token_hash, ''))) < 16 THEN
    RAISE EXCEPTION 'El hash del token de invitación es inválido.';
  END IF;

  IF p_expira_en <= pg_catalog.now() THEN
    RAISE EXCEPTION 'La expiración de la invitación debe ser futura.';
  END IF;

  INSERT INTO public.invitations (
    id, team_id, invitado_por_membership_id, email_destino, rol_sugerido, token_hash, estado, expira_en
  )
  VALUES (
    pg_catalog.gen_random_uuid(), p_team_id, v_admin_membership_id, NULLIF(pg_catalog.lower(pg_catalog.btrim(p_email_destino)), ''),
    p_rol_sugerido, p_token_hash, 'pendiente', p_expira_en
  )
  RETURNING * INTO v_inv;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), p_team_id, v_user_id, v_admin_membership_id, 'remoto',
    'invitacion_emitida', 'invitation', v_inv.id::TEXT,
    pg_catalog.jsonb_build_object('rol_sugerido', p_rol_sugerido, 'expira_en', p_expira_en)
  );

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_revoke_invitation(
  p_invitation_id UUID
)
RETURNS public.invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inv public.invitations;
  v_user_id UUID := private.current_app_user_id();
  v_admin_membership_id UUID;
BEGIN
  SELECT * INTO v_inv FROM public.invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada.';
  END IF;

  IF NOT private.has_team_role(v_inv.team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede revocar invitaciones.';
  END IF;

  IF v_inv.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Solo se pueden revocar invitaciones pendientes.';
  END IF;

  v_admin_membership_id := private.get_my_membership_id(v_inv.team_id);

  UPDATE public.invitations
  SET estado = 'revocada',
      revocada_por = v_user_id,
      revocada_en = pg_catalog.now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_inv.team_id, v_user_id, v_admin_membership_id, 'remoto',
    'invitacion_revocada', 'invitation', v_inv.id::TEXT, '{}'::jsonb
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
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_email TEXT;
  v_email_confirmed TIMESTAMPTZ;
  v_user public.users;
  v_inv public.invitations;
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

  -- Bloqueo explícito de re-incorporación accidental si ya tiene membresía activa/suspendida/revocada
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

  -- Token de un solo uso: un reintento sobre una invitación ya aceptada se rechaza
  -- sin crear solicitudes ni membresías duplicadas.
  IF v_inv.estado = 'aceptada' THEN
    RAISE EXCEPTION 'La invitación ya fue consumida anteriormente.';
  END IF;

  IF v_inv.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La invitación ya no está vigente (estado: %).', v_inv.estado;
  END IF;

  -- Persistir expiración sin revertir la transacción mediante respuesta estructurada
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
      'membership', NULL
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

  -- Evitar JoinRequest pendiente duplicada para el mismo usuario/equipo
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
    -- Solo llega aquí si estaba 'pendiente' o 'retirada'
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
    'membership', pg_catalog.to_jsonb(v_membership)
  );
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
SET search_path = ''
AS $$
DECLARE
  v_req public.join_requests;
  v_admin_user_id UUID := private.current_app_user_id();
  v_admin_membership_id UUID;
  v_membership public.memberships;
  v_existing_mem public.memberships;
BEGIN
  SELECT * INTO v_req FROM public.join_requests WHERE id = p_join_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solicitud de ingreso no encontrada.';
  END IF;

  IF NOT private.has_team_role(v_req.team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede revisar solicitudes de ingreso.';
  END IF;

  IF v_req.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La solicitud ya fue procesada.';
  END IF;

  IF p_approve AND (p_rol_asignado IS NULL OR p_rol_asignado NOT IN ('administrador', 'director_musical', 'lider', 'integrante')) THEN
    RAISE EXCEPTION 'El rol asignado "%" es inválido.', p_rol_asignado;
  END IF;

  v_admin_membership_id := private.get_my_membership_id(v_req.team_id);

  UPDATE public.join_requests
  SET estado = CASE WHEN p_approve THEN 'aprobada' ELSE 'rechazada' END,
      revisada_por_membership_id = v_admin_membership_id,
      revisada_en = pg_catalog.now(),
      rol_asignado = CASE WHEN p_approve THEN p_rol_asignado ELSE NULL END,
      motivo_decision = NULLIF(pg_catalog.btrim(p_motivo), '')
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  SELECT * INTO v_existing_mem
  FROM public.memberships
  WHERE user_id = v_req.solicitante_user_id AND team_id = v_req.team_id
  FOR UPDATE;

  IF p_approve THEN
    IF FOUND AND v_existing_mem.estado IN ('revocada', 'suspendida') THEN
      RAISE EXCEPTION 'La membresía previa está %; reactívala explícitamente mediante gestión de acceso.', v_existing_mem.estado;
    END IF;

    INSERT INTO public.memberships (
      id, user_id, team_id, rol, estado, origen, invitation_id, join_request_id, aprobada_por, aprobada_en
    )
    VALUES (
      pg_catalog.gen_random_uuid(), v_req.solicitante_user_id, v_req.team_id, p_rol_asignado, 'activa',
      CASE WHEN v_req.invitation_id IS NOT NULL THEN 'invitacion' ELSE 'solicitud_directa' END,
      v_req.invitation_id, v_req.id, v_admin_user_id, pg_catalog.now()
    )
    ON CONFLICT (user_id, team_id) DO UPDATE
      SET rol = EXCLUDED.rol,
          estado = 'activa',
          origen = EXCLUDED.origen,
          invitation_id = EXCLUDED.invitation_id,
          join_request_id = EXCLUDED.join_request_id,
          aprobada_por = v_admin_user_id,
          aprobada_en = pg_catalog.now(),
          revision = public.memberships.revision + 1
    RETURNING * INTO v_membership;
  ELSE
    -- Si la solicitud rechazada provenía de invitación y creó membresía pendiente sin activar, limpiarla
    IF FOUND AND v_existing_mem.estado = 'pendiente' THEN
      DELETE FROM public.memberships
      WHERE id = v_existing_mem.id AND estado = 'pendiente';
    END IF;
    v_membership := NULL;
  END IF;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_req.team_id, v_admin_user_id, v_admin_membership_id, 'remoto',
    CASE WHEN p_approve THEN 'solicitud_ingreso_aprobada' ELSE 'solicitud_ingreso_rechazada' END,
    'join_request', v_req.id::TEXT,
    pg_catalog.jsonb_build_object('rol_asignado', CASE WHEN p_approve THEN p_rol_asignado ELSE NULL END, 'aprobada', p_approve)
  );

  RETURN pg_catalog.jsonb_build_object('join_request', pg_catalog.to_jsonb(v_req), 'membership', pg_catalog.to_jsonb(v_membership));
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
SET search_path = ''
AS $$
DECLARE
  v_target public.memberships;
  v_actor_user_id UUID := private.current_app_user_id();
  v_actor_membership_id UUID;
  v_is_admin BOOLEAN;
  v_effective_rol TEXT;
  v_other_admins INTEGER;
BEGIN
  IF p_new_estado NOT IN ('pendiente', 'activa', 'suspendida', 'retirada', 'revocada') THEN
    RAISE EXCEPTION 'El estado de membresía "%" es inválido.', p_new_estado;
  END IF;

  IF p_new_rol IS NOT NULL AND p_new_rol NOT IN ('administrador', 'director_musical', 'lider', 'integrante') THEN
    RAISE EXCEPTION 'El rol "%" es inválido.', p_new_rol;
  END IF;

  IF p_new_estado = 'activa' AND p_new_rol IS NULL THEN
    RAISE EXCEPTION 'Una membresía activa debe tener un rol asignado.';
  END IF;

  SELECT * INTO v_target FROM public.memberships WHERE id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membresía no encontrada.';
  END IF;

  v_actor_membership_id := private.get_my_membership_id(v_target.team_id);
  v_is_admin := private.has_team_role(v_target.team_id, ARRAY['administrador']);

  IF p_new_estado = 'retirada' AND v_target.user_id = v_actor_user_id THEN
    IF NOT v_is_admin AND p_new_rol IS DISTINCT FROM v_target.rol THEN
      RAISE EXCEPTION 'No está permitido alterar el rol durante una retirada voluntaria.';
    END IF;
    v_effective_rol := v_target.rol;
  ELSIF NOT v_is_admin THEN
    RAISE EXCEPTION 'No autorizado para modificar roles o estados de membresía.';
  ELSE
    v_effective_rol := p_new_rol;
  END IF;

  IF v_target.estado = 'activa' AND v_target.rol = 'administrador'
     AND (p_new_estado <> 'activa' OR v_effective_rol <> 'administrador') THEN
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
  SET rol = v_effective_rol,
      estado = p_new_estado,
      motivo_estado = NULLIF(pg_catalog.btrim(p_motivo), ''),
      suspendida_por = CASE WHEN p_new_estado = 'suspendida' THEN v_actor_user_id ELSE suspendida_por END,
      suspendida_en = CASE WHEN p_new_estado = 'suspendida' THEN pg_catalog.now() ELSE suspendida_en END,
      finalizada_por = CASE WHEN p_new_estado IN ('retirada', 'revocada') THEN v_actor_user_id ELSE finalizada_por END,
      finalizada_en = CASE WHEN p_new_estado IN ('retirada', 'revocada') THEN pg_catalog.now() ELSE finalizada_en END,
      revision = revision + 1
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  IF p_new_estado IN ('revocada', 'retirada') THEN
    UPDATE public.setlist_collaborators
    SET estado = 'revocado', revoked_at = pg_catalog.now()
    WHERE membership_id = v_target.id AND estado = 'activo';
  END IF;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_target.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    'membresia_actualizada', 'membership', v_target.id::TEXT,
    pg_catalog.jsonb_build_object('rol', v_effective_rol, 'estado', p_new_estado)
  );

  RETURN v_target;
END;
$$;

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
SET search_path = ''
AS $$
DECLARE
  v_setlist public.setlists;
  v_actor_user_id UUID := private.current_app_user_id();
  v_actor_membership_id UUID;
  v_next_num INTEGER;
  v_version public.setlist_versions;
  v_item JSONB;
BEGIN
  SELECT * INTO v_setlist FROM public.setlists WHERE id = p_setlist_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setlist no encontrado.';
  END IF;

  IF NOT private.has_team_role(v_setlist.team_id, ARRAY['director_musical']) THEN
    RAISE EXCEPTION 'Solo un Director musical activo puede publicar una versión oficial.';
  END IF;

  IF v_setlist.estado = 'archivado' THEN
    RAISE EXCEPTION 'No se puede publicar un setlist archivado.';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La publicación oficial requiere al menos una canción en el setlist.';
  END IF;

  v_actor_membership_id := private.get_my_membership_id(v_setlist.team_id);

  SELECT COALESCE(MAX(numero_version), 0) + 1 INTO v_next_num
  FROM public.setlist_versions
  WHERE setlist_id = p_setlist_id;

  INSERT INTO public.setlist_versions (
    id, setlist_id, team_id, numero_version, version_anterior_id, estado_publicacion,
    publicada_por, publicada_en, notas_publicacion, snapshot_completo
  )
  VALUES (
    COALESCE(p_version_id, pg_catalog.gen_random_uuid()), p_setlist_id, v_setlist.team_id, v_next_num,
    v_setlist.version_vigente_id, 'publicada_oficial',
    v_actor_membership_id, pg_catalog.now(), NULLIF(pg_catalog.btrim(p_notas_publicacion), ''), p_snapshot_completo
  )
  RETURNING * INTO v_version;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_items)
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
      GREATEST((v_item->>'posicion')::INTEGER, 1),
      v_item->>'tonalidad_raiz',
      v_item->>'tonalidad_modo',
      NULLIF(v_item->>'bpm', '')::INTEGER,
      NULLIF(v_item->>'notas_interpretacion', ''),
      v_item->'snapshot_contenido_musical'
    );
  END LOOP;

  PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);
  PERFORM pg_catalog.set_config('jnplay.allow_publish', '1', TRUE);

  UPDATE public.setlists
  SET version_vigente_id = v_version.id,
      estado = 'publicado',
      revision_borrador = revision_borrador + 1
  WHERE id = v_setlist.id;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_setlist.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    'setlist_version_publicada', 'setlist_version', v_version.id::TEXT,
    pg_catalog.jsonb_build_object('setlist_id', v_setlist.id, 'numero_version', v_next_num)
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
SET search_path = ''
AS $$
DECLARE
  v_prop public.change_proposals;
  v_setlist public.setlists;
  v_actor_user_id UUID := private.current_app_user_id();
  v_actor_membership_id UUID;
  v_next_state TEXT;
BEGIN
  SELECT * INTO v_prop FROM public.change_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propuesta no encontrada.';
  END IF;

  IF NOT private.has_team_role(v_prop.team_id, ARRAY['director_musical']) THEN
    RAISE EXCEPTION 'Solo un Director musical activo puede aprobar o rechazar propuestas.';
  END IF;

  v_actor_membership_id := private.get_my_membership_id(v_prop.team_id);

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
    pg_catalog.gen_random_uuid(), v_prop.id, v_prop.team_id, v_actor_membership_id,
    v_next_state, v_next_state, NULLIF(pg_catalog.btrim(p_comentario), ''), v_setlist.revision_borrador
  );

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_prop.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    CASE WHEN p_approve THEN 'propuesta_aprobada' ELSE 'propuesta_rechazada' END,
    'change_proposal', v_prop.id::TEXT,
    pg_catalog.jsonb_build_object('setlist_id', v_prop.setlist_id)
  );

  RETURN v_prop;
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
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := private.current_app_user_id();
  v_existing public.migration_batches;
BEGIN
  IF NOT private.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede registrar lotes de importación local.';
  END IF;

  SELECT * INTO v_existing FROM public.migration_batches WHERE id = p_batch_id;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object('batch_id', p_batch_id, 'already_imported', TRUE);
  END IF;

  INSERT INTO public.migration_batches (id, team_id, imported_by_user_id, summary)
  VALUES (p_batch_id, p_team_id, v_user_id, p_summary);

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), p_team_id, v_user_id, private.get_my_membership_id(p_team_id), 'remoto',
    'migracion_local_importada', 'migration_batch', p_batch_id::TEXT, p_summary
  );

  RETURN pg_catalog.jsonb_build_object('batch_id', p_batch_id, 'already_imported', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_link_local_member_account(
  p_team_id UUID,
  p_local_membership_id UUID,
  p_target_user_email TEXT,
  p_assigned_rol TEXT DEFAULT 'integrante'
)
RETURNS public.memberships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_user_id UUID := private.current_app_user_id();
  v_admin_membership_id UUID := private.get_my_membership_id(p_team_id);
  v_local_mem public.memberships;
  v_real_user public.users;
  v_updated public.memberships;
BEGIN
  IF NOT private.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede vincular perfiles locales a cuentas verificadas.';
  END IF;

  IF p_assigned_rol IS NULL OR p_assigned_rol NOT IN ('administrador', 'director_musical', 'lider', 'integrante') THEN
    RAISE EXCEPTION 'El rol asignado "%" es inválido.', p_assigned_rol;
  END IF;

  SELECT * INTO v_local_mem FROM public.memberships WHERE id = p_local_membership_id AND team_id = p_team_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La membresía local no existe en este equipo.';
  END IF;

  IF v_local_mem.origen <> 'registro_local' THEN
    RAISE EXCEPTION 'Solo los registros locales sin cuenta verificada pueden vincularse por este flujo.';
  END IF;

  SELECT u.* INTO v_real_user
  FROM public.users u
  JOIN auth.users au ON au.id = u.auth_user_id
  WHERE pg_catalog.lower(au.email) = pg_catalog.lower(pg_catalog.btrim(p_target_user_email))
    AND au.email_confirmed_at IS NOT NULL
    AND u.es_registro_local = FALSE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe una cuenta verificada con ese correo electrónico en Supabase Auth.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.memberships m_dup
    WHERE m_dup.user_id = v_real_user.id AND m_dup.team_id = p_team_id AND m_dup.id <> v_local_mem.id
  ) THEN
    RAISE EXCEPTION 'La cuenta verificada ya posee una membresía en este equipo.';
  END IF;

  UPDATE public.memberships
  SET user_id = v_real_user.id,
      rol = p_assigned_rol,
      estado = 'activa',
      aprobada_por = v_admin_user_id,
      aprobada_en = pg_catalog.now(),
      revision = revision + 1
  WHERE id = v_local_mem.id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), p_team_id, v_admin_user_id, v_admin_membership_id, 'remoto',
    'registro_local_vinculado_a_cuenta', 'membership', v_updated.id::TEXT,
    pg_catalog.jsonb_build_object('target_user_id', v_real_user.id, 'rol', p_assigned_rol)
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_ensure_app_user(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ensure_app_user(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_create_team_with_admin(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_team_with_admin(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_update_team_settings(UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_team_settings(UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_cancel_service_official(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_service_official(UUID, INTEGER, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_create_invitation(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_invitation(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_revoke_invitation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_revoke_invitation(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_accept_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_accept_invitation(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_review_join_request(UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_review_join_request(UUID, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_update_membership_access(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_membership_access(UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_publish_setlist_version(UUID, UUID, JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_publish_setlist_version(UUID, UUID, JSONB, JSONB, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_review_change_proposal(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_review_change_proposal(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_import_local_workspace_batch(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_import_local_workspace_batch(UUID, UUID, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_link_local_member_account(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_link_local_member_account(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 5. PRIVILEGIOS POR COLUMNA Y POLÍTICAS RLS IDEMPOTENTES CON private.*
-- ============================================================================

-- USERS
REVOKE INSERT, UPDATE, DELETE ON public.users FROM PUBLIC, anon, authenticated;
GRANT UPDATE (nombre, telefono, avatar_url) ON public.users TO authenticated;

DROP POLICY IF EXISTS users_select_self_or_teammates ON public.users;
CREATE POLICY users_select_self_or_teammates ON public.users
  FOR SELECT TO authenticated
  USING (
    auth_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.memberships m_other
      WHERE m_other.user_id = users.id
        AND private.has_active_membership(m_other.team_id)
    )
  );

DROP POLICY IF EXISTS users_update_self_only ON public.users;
CREATE POLICY users_update_self_only ON public.users
  FOR UPDATE TO authenticated
  USING (auth_user_id = (SELECT auth.uid()))
  WITH CHECK (auth_user_id = (SELECT auth.uid()));

-- TEAMS
REVOKE INSERT, UPDATE, DELETE ON public.teams FROM PUBLIC, anon, authenticated;
GRANT UPDATE (nombre, descripcion, direccion, telefono) ON public.teams TO authenticated;

DROP POLICY IF EXISTS teams_select_active_member ON public.teams;
CREATE POLICY teams_select_active_member ON public.teams
  FOR SELECT TO authenticated
  USING (private.has_active_membership(id));

DROP POLICY IF EXISTS teams_update_admin ON public.teams;
CREATE POLICY teams_update_admin ON public.teams
  FOR UPDATE TO authenticated
  USING (private.has_team_role(id, ARRAY['administrador']))
  WITH CHECK (private.has_team_role(id, ARRAY['administrador']));

-- TABLAS SIN MUTACIÓN DIRECTA DESDE CLIENTE
REVOKE INSERT, UPDATE, DELETE ON public.memberships FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.invitations FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.setlist_versions FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.setlist_version_items FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.proposal_decision_events FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.sync_operation_receipts FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.sync_conflicts FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.migration_batches FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS conflicts_update_authorized ON public.sync_conflicts;

DROP POLICY IF EXISTS memberships_select_team_or_own ON public.memberships;
CREATE POLICY memberships_select_team_or_own ON public.memberships
  FOR SELECT TO authenticated
  USING (
    private.has_active_membership(team_id)
    OR user_id = private.current_app_user_id()
  );

DROP POLICY IF EXISTS invitations_select_admin ON public.invitations;
CREATE POLICY invitations_select_admin ON public.invitations
  FOR SELECT TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador']));

-- JOIN REQUESTS
REVOKE UPDATE, DELETE ON public.join_requests FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS join_requests_select ON public.join_requests;
CREATE POLICY join_requests_select ON public.join_requests
  FOR SELECT TO authenticated
  USING (
    solicitante_user_id = private.current_app_user_id()
    OR private.has_team_role(team_id, ARRAY['administrador'])
  );

DROP POLICY IF EXISTS join_requests_insert_self ON public.join_requests;
CREATE POLICY join_requests_insert_self ON public.join_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    solicitante_user_id = private.current_app_user_id()
    AND estado = 'pendiente'
    AND invitation_id IS NULL
    AND revisada_por_membership_id IS NULL
    AND revisada_en IS NULL
    AND rol_asignado IS NULL
    AND motivo_decision IS NULL
  );

-- PERFILES MUSICALES
DROP POLICY IF EXISTS perfiles_select ON public.perfiles_musicales;
CREATE POLICY perfiles_select ON public.perfiles_musicales
  FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS perfiles_write ON public.perfiles_musicales;
DROP POLICY IF EXISTS perfiles_insert ON public.perfiles_musicales;
CREATE POLICY perfiles_insert ON public.perfiles_musicales FOR INSERT TO authenticated
  WITH CHECK (membership_id = private.get_my_membership_id(team_id) OR private.has_team_role(team_id, ARRAY['administrador']));
DROP POLICY IF EXISTS perfiles_update ON public.perfiles_musicales;
CREATE POLICY perfiles_update ON public.perfiles_musicales FOR UPDATE TO authenticated
  USING (membership_id = private.get_my_membership_id(team_id) OR private.has_team_role(team_id, ARRAY['administrador']))
  WITH CHECK (membership_id = private.get_my_membership_id(team_id) OR private.has_team_role(team_id, ARRAY['administrador']));
DROP POLICY IF EXISTS perfiles_delete ON public.perfiles_musicales;
CREATE POLICY perfiles_delete ON public.perfiles_musicales FOR DELETE TO authenticated
  USING (membership_id = private.get_my_membership_id(team_id) OR private.has_team_role(team_id, ARRAY['administrador']));

-- BIBLIOTECA MUSICAL
DROP POLICY IF EXISTS songs_select ON public.songs;
CREATE POLICY songs_select ON public.songs FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS songs_write ON public.songs;
DROP POLICY IF EXISTS songs_insert ON public.songs;
CREATE POLICY songs_insert ON public.songs FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS songs_update ON public.songs;
CREATE POLICY songs_update ON public.songs FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS arr_select ON public.arrangements;
CREATE POLICY arr_select ON public.arrangements FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS arr_write ON public.arrangements;
DROP POLICY IF EXISTS arr_insert ON public.arrangements;
CREATE POLICY arr_insert ON public.arrangements FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS arr_update ON public.arrangements;
CREATE POLICY arr_update ON public.arrangements FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS sec_select ON public.song_sections;
CREATE POLICY sec_select ON public.song_sections FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS sec_write ON public.song_sections;
DROP POLICY IF EXISTS sec_insert ON public.song_sections;
CREATE POLICY sec_insert ON public.song_sections FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS sec_update ON public.song_sections;
CREATE POLICY sec_update ON public.song_sections FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS sec_delete ON public.song_sections;
CREATE POLICY sec_delete ON public.song_sections FOR DELETE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS lines_select ON public.section_lines;
CREATE POLICY lines_select ON public.section_lines FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS lines_write ON public.section_lines;
DROP POLICY IF EXISTS lines_insert ON public.section_lines;
CREATE POLICY lines_insert ON public.section_lines FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS lines_update ON public.section_lines;
CREATE POLICY lines_update ON public.section_lines FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS lines_delete ON public.section_lines;
CREATE POLICY lines_delete ON public.section_lines FOR DELETE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS chords_select ON public.chord_placements;
CREATE POLICY chords_select ON public.chord_placements FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS chords_write ON public.chord_placements;
DROP POLICY IF EXISTS chords_insert ON public.chord_placements;
CREATE POLICY chords_insert ON public.chord_placements FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS chords_update ON public.chord_placements;
CREATE POLICY chords_update ON public.chord_placements FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS chords_delete ON public.chord_placements;
CREATE POLICY chords_delete ON public.chord_placements FOR DELETE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS tags_select ON public.tags;
CREATE POLICY tags_select ON public.tags FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS tags_write ON public.tags;
DROP POLICY IF EXISTS tags_insert ON public.tags;
CREATE POLICY tags_insert ON public.tags FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS tags_update ON public.tags;
CREATE POLICY tags_update ON public.tags FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS st_select ON public.song_tags;
CREATE POLICY st_select ON public.song_tags FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS st_write ON public.song_tags;
DROP POLICY IF EXISTS st_insert ON public.song_tags;
CREATE POLICY st_insert ON public.song_tags FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS st_delete ON public.song_tags;
CREATE POLICY st_delete ON public.song_tags FOR DELETE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS resources_select ON public.song_resources;
CREATE POLICY resources_select ON public.song_resources FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS resources_write ON public.song_resources;
DROP POLICY IF EXISTS resources_insert ON public.song_resources;
CREATE POLICY resources_insert ON public.song_resources FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS resources_update ON public.song_resources;
CREATE POLICY resources_update ON public.song_resources FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

-- SETLISTS, VERSIONES Y COLABORADORES
REVOKE DELETE ON public.setlists FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS setlists_select ON public.setlists;
CREATE POLICY setlists_select ON public.setlists FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS setlists_write ON public.setlists;
DROP POLICY IF EXISTS setlists_insert_director ON public.setlists;
CREATE POLICY setlists_insert_director ON public.setlists
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_team_role(team_id, ARRAY['director_musical'])
    AND estado = 'borrador'
    AND version_vigente_id IS NULL
  );

DROP POLICY IF EXISTS setlists_update_director ON public.setlists;
CREATE POLICY setlists_update_director ON public.setlists
  FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['director_musical']));

DROP POLICY IF EXISTS sdi_select ON public.setlist_draft_items;
CREATE POLICY sdi_select ON public.setlist_draft_items FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS sdi_write ON public.setlist_draft_items;
DROP POLICY IF EXISTS sdi_insert ON public.setlist_draft_items;
CREATE POLICY sdi_insert ON public.setlist_draft_items
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.setlists s
      WHERE s.id = setlist_id
        AND s.team_id = setlist_draft_items.team_id
        AND s.estado IN ('borrador', 'en_revision')
    )
    AND (
      private.has_team_role(team_id, ARRAY['director_musical'])
      OR private.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
    )
  );

DROP POLICY IF EXISTS sdi_update ON public.setlist_draft_items;
CREATE POLICY sdi_update ON public.setlist_draft_items
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.setlists s
      WHERE s.id = setlist_id
        AND s.team_id = setlist_draft_items.team_id
        AND s.estado IN ('borrador', 'en_revision')
    )
    AND (
      private.has_team_role(team_id, ARRAY['director_musical'])
      OR private.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.setlists s
      WHERE s.id = setlist_id
        AND s.team_id = setlist_draft_items.team_id
        AND s.estado IN ('borrador', 'en_revision')
    )
    AND (
      private.has_team_role(team_id, ARRAY['director_musical'])
      OR private.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
    )
  );

DROP POLICY IF EXISTS sdi_delete ON public.setlist_draft_items;
CREATE POLICY sdi_delete ON public.setlist_draft_items
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.setlists s
      WHERE s.id = setlist_id
        AND s.team_id = setlist_draft_items.team_id
        AND s.estado IN ('borrador', 'en_revision')
    )
    AND (
      private.has_team_role(team_id, ARRAY['director_musical'])
      OR private.can_collaborate_setlist(setlist_id, ARRAY['editar_borrador'])
    )
  );

DROP POLICY IF EXISTS sv_select ON public.setlist_versions;
CREATE POLICY sv_select ON public.setlist_versions FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS svi_select ON public.setlist_version_items;
CREATE POLICY svi_select ON public.setlist_version_items FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS sc_select ON public.setlist_collaborators;
CREATE POLICY sc_select ON public.setlist_collaborators FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS sc_write ON public.setlist_collaborators;
DROP POLICY IF EXISTS sc_insert ON public.setlist_collaborators;
CREATE POLICY sc_insert ON public.setlist_collaborators FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS sc_update ON public.setlist_collaborators;
CREATE POLICY sc_update ON public.setlist_collaborators FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS cp_select ON public.change_proposals;
CREATE POLICY cp_select ON public.change_proposals FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS cp_insert ON public.change_proposals;
CREATE POLICY cp_insert ON public.change_proposals FOR INSERT TO authenticated
  WITH CHECK (
    autor_membership_id = private.get_my_membership_id(team_id)
    AND (
      private.has_team_role(team_id, ARRAY['director_musical', 'administrador'])
      OR private.can_collaborate_setlist(setlist_id, ARRAY['proponer_cambios', 'editar_borrador'])
    )
  );

DROP POLICY IF EXISTS pde_select ON public.proposal_decision_events;
CREATE POLICY pde_select ON public.proposal_decision_events FOR SELECT TO authenticated USING (private.has_active_membership(team_id));

-- SERVICIOS, ASIGNACIONES Y PARTICIPACIÓN
DROP POLICY IF EXISTS svc_select ON public.services;
CREATE POLICY svc_select ON public.services FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS svc_write ON public.services;
DROP POLICY IF EXISTS svc_insert ON public.services;
CREATE POLICY svc_insert ON public.services FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS svc_update ON public.services;
CREATE POLICY svc_update ON public.services FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS asg_select ON public.assignments;
CREATE POLICY asg_select ON public.assignments FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS asg_write ON public.assignments;
DROP POLICY IF EXISTS asg_insert ON public.assignments;
CREATE POLICY asg_insert ON public.assignments FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS asg_update ON public.assignments;
CREATE POLICY asg_update ON public.assignments FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

DROP POLICY IF EXISTS part_select ON public.participations;
CREATE POLICY part_select ON public.participations FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS part_insert_own ON public.participations;
CREATE POLICY part_insert_own ON public.participations FOR INSERT TO authenticated
  WITH CHECK (membership_id = private.get_my_membership_id(team_id));

-- ANUNCIOS, NOTIFICACIONES, AUDITORÍA, RECIBOS, CONFLICTOS Y LOTES
DROP POLICY IF EXISTS ann_select ON public.announcements;
CREATE POLICY ann_select ON public.announcements FOR SELECT TO authenticated USING (private.has_active_membership(team_id));
DROP POLICY IF EXISTS ann_write ON public.announcements;
DROP POLICY IF EXISTS ann_insert ON public.announcements;
CREATE POLICY ann_insert ON public.announcements FOR INSERT TO authenticated
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));
DROP POLICY IF EXISTS ann_update ON public.announcements;
CREATE POLICY ann_update ON public.announcements FOR UPDATE TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
  WITH CHECK (private.has_team_role(team_id, ARRAY['administrador', 'director_musical']));

REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT UPDATE (leida, leida_en) ON public.notifications TO authenticated;

DROP POLICY IF EXISTS notif_select ON public.notifications;
CREATE POLICY notif_select ON public.notifications FOR SELECT TO authenticated
  USING (
    private.has_active_membership(team_id)
    AND (membership_id IS NULL OR membership_id = private.get_my_membership_id(team_id))
  );

DROP POLICY IF EXISTS notif_update_read ON public.notifications;
CREATE POLICY notif_update_read ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    private.has_active_membership(team_id)
    AND (
      membership_id = private.get_my_membership_id(team_id)
      OR (membership_id IS NULL AND private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
    )
  )
  WITH CHECK (
    private.has_active_membership(team_id)
    AND (
      membership_id = private.get_my_membership_id(team_id)
      OR (membership_id IS NULL AND private.has_team_role(team_id, ARRAY['administrador', 'director_musical']))
    )
  );

DROP POLICY IF EXISTS audit_select_admin ON public.audit_logs;
CREATE POLICY audit_select_admin ON public.audit_logs FOR SELECT TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador']));

DROP POLICY IF EXISTS receipts_select_team ON public.sync_operation_receipts;
CREATE POLICY receipts_select_team ON public.sync_operation_receipts FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS conflicts_select_team ON public.sync_conflicts;
CREATE POLICY conflicts_select_team ON public.sync_conflicts FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id));

DROP POLICY IF EXISTS migration_batches_select_admin ON public.migration_batches;
CREATE POLICY migration_batches_select_admin ON public.migration_batches FOR SELECT TO authenticated
  USING (private.has_team_role(team_id, ARRAY['administrador']));

-- STORAGE PRIVADO DE RECURSOS MUSICALES
DROP POLICY IF EXISTS storage_song_resources_select ON storage.objects;
CREATE POLICY storage_song_resources_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND private.has_active_membership(((storage.foldername(name))[1])::UUID)
  );

DROP POLICY IF EXISTS storage_song_resources_insert ON storage.objects;
CREATE POLICY storage_song_resources_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND private.has_team_role(((storage.foldername(name))[1])::UUID, ARRAY['administrador', 'director_musical'])
  );

DROP POLICY IF EXISTS storage_song_resources_delete ON storage.objects;
CREATE POLICY storage_song_resources_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'song-resources'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND private.has_team_role(((storage.foldername(name))[1])::UUID, ARRAY['administrador', 'director_musical'])
  );

-- ============================================================================
-- 6. RETIRAR HELPERS RLS ANTIGUOS DE public TRAS MIGRAR TODAS LAS POLÍTICAS
-- ============================================================================

DROP FUNCTION IF EXISTS public.current_app_user_id();
DROP FUNCTION IF EXISTS public.has_active_membership(UUID);
DROP FUNCTION IF EXISTS public.has_team_role(UUID, TEXT[]);
DROP FUNCTION IF EXISTS public.get_my_membership_id(UUID);
DROP FUNCTION IF EXISTS public.can_collaborate_setlist(UUID, TEXT[]);
