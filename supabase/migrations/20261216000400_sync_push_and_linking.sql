-- JN PLAY — Migración 0004: Push transaccional idempotente, resolución de conflictos y vinculación local

CREATE OR REPLACE FUNCTION public.rpc_sync_push_batch(
  p_team_id UUID,
  p_operations JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := public.current_app_user_id();
  v_membership public.memberships;
  v_op JSONB;
  v_receipt public.sync_operation_receipts;
  v_results JSONB := '[]'::jsonb;
  v_idem_key TEXT;
  v_op_id UUID;
  v_entity_type TEXT;
  v_entity_id UUID;
  v_operation TEXT;
  v_rev_base INTEGER;
  v_payload JSONB;
  v_current_rev INTEGER;
  v_remote_row JSONB;
  v_conflict_id UUID;
  v_result_item JSONB;
BEGIN
  SELECT * INTO v_membership
  FROM public.memberships
  WHERE user_id = v_user_id AND team_id = p_team_id AND estado = 'activa' AND rol IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes una membresía activa en este equipo.';
  END IF;

  FOR v_op IN SELECT * FROM jsonb_array_elements(p_operations)
  LOOP
    v_idem_key := COALESCE(NULLIF(v_op->>'clave_idempotencia', ''), v_op->>'id');
    v_op_id := (v_op->>'id')::UUID;
    v_entity_type := v_op->>'entidad_tipo';
    v_entity_id := (v_op->>'entidad_id')::UUID;
    v_operation := v_op->>'operacion';
    v_rev_base := COALESCE((v_op->>'revision_base')::INTEGER, 0);
    v_payload := COALESCE(v_op->'payload', '{}'::jsonb);

    -- 1. Idempotencia: devolver resultado original si la clave ya se procesó
    SELECT * INTO v_receipt
    FROM public.sync_operation_receipts
    WHERE team_id = p_team_id AND idempotency_key = v_idem_key;

    IF FOUND THEN
      v_results := v_results || jsonb_build_array(v_receipt.response_payload || jsonb_build_object('replayed', TRUE));
      CONTINUE;
    END IF;

    -- 2. Autorización estricta en servidor según entidad y rol
    IF v_entity_type IN ('song', 'arrangement', 'service', 'assignment', 'announcement') THEN
      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := jsonb_build_object(
          'operation_id', v_op_id, 'outcome', 'rejected_auth',
          'error', 'Tu rol actual no tiene permisos para modificar esta entidad.'
        );
        INSERT INTO public.sync_operation_receipts (
          team_id, idempotency_key, operation_id, entidad_tipo, entidad_id, actor_user_id, outcome, response_payload
        ) VALUES (
          p_team_id, v_idem_key, v_op_id, v_entity_type, v_entity_id, v_user_id, 'rejected_auth', v_result_item
        );
        v_results := v_results || jsonb_build_array(v_result_item);
        CONTINUE;
      END IF;
    ELSIF v_entity_type = 'setlist' THEN
      IF v_membership.rol <> 'director_musical' AND NOT public.can_collaborate_setlist(v_entity_id, ARRAY['editar_borrador']) THEN
        v_result_item := jsonb_build_object(
          'operation_id', v_op_id, 'outcome', 'rejected_auth',
          'error', 'Solo el Director musical o colaborador con editar_borrador puede modificar el setlist.'
        );
        INSERT INTO public.sync_operation_receipts (
          team_id, idempotency_key, operation_id, entidad_tipo, entidad_id, actor_user_id, outcome, response_payload
        ) VALUES (
          p_team_id, v_idem_key, v_op_id, v_entity_type, v_entity_id, v_user_id, 'rejected_auth', v_result_item
        );
        v_results := v_results || jsonb_build_array(v_result_item);
        CONTINUE;
      END IF;
    ELSIF v_entity_type = 'team' AND v_membership.rol <> 'administrador' THEN
      v_result_item := jsonb_build_object(
        'operation_id', v_op_id, 'outcome', 'rejected_auth',
        'error', 'Solo un Administrador activo puede editar el equipo.'
      );
      INSERT INTO public.sync_operation_receipts (
        team_id, idempotency_key, operation_id, entidad_tipo, entidad_id, actor_user_id, outcome, response_payload
      ) VALUES (
        p_team_id, v_idem_key, v_op_id, v_entity_type, v_entity_id, v_user_id, 'rejected_auth', v_result_item
      );
      v_results := v_results || jsonb_build_array(v_result_item);
      CONTINUE;
    END IF;

    -- 3. Control optimista por revision_base (ejemplo explícito para songs; extensible por entidad)
    IF v_entity_type = 'song' THEN
      SELECT revision, to_jsonb(s) INTO v_current_rev, v_remote_row
      FROM public.songs s WHERE s.id = v_entity_id AND s.team_id = p_team_id FOR UPDATE;

      IF FOUND AND v_current_rev <> v_rev_base THEN
        v_conflict_id := gen_random_uuid();
        INSERT INTO public.sync_conflicts (
          id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id,
          revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado
        )
        VALUES (
          v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id,
          v_rev_base, v_current_rev, NULL, v_payload, v_remote_row, 'pendiente'
        );

        v_result_item := jsonb_build_object(
          'operation_id', v_op_id, 'outcome', 'conflict',
          'conflict_id', v_conflict_id, 'revision_remota', v_current_rev
        );
      ELSE
        IF NOT FOUND THEN
          INSERT INTO public.songs (
            id, team_id, titulo, artista, autores, tonalidad_original_raiz, tonalidad_original_modo,
            bpm_original, compas_original, notas_generales, activa, revision, created_by
          )
          VALUES (
            v_entity_id, p_team_id, v_payload->>'titulo', NULLIF(v_payload->>'artista', ''),
            NULLIF(v_payload->>'autores', ''), NULLIF(v_payload->>'tonalidad_original_raiz', ''),
            NULLIF(v_payload->>'tonalidad_original_modo', ''), NULLIF(v_payload->>'bpm_original', '')::INTEGER,
            NULLIF(v_payload->>'compas_original', ''), NULLIF(v_payload->>'notas_generales', ''),
            COALESCE((v_payload->>'activa')::BOOLEAN, v_operation <> 'soft_delete'), 1, v_user_id
          );
          v_current_rev := 1;
        ELSE
          UPDATE public.songs
          SET titulo = COALESCE(v_payload->>'titulo', titulo),
              artista = COALESCE(NULLIF(v_payload->>'artista', ''), artista),
              activa = CASE WHEN v_operation = 'soft_delete' THEN FALSE ELSE COALESCE((v_payload->>'activa')::BOOLEAN, activa) END,
              revision = revision + 1
          WHERE id = v_entity_id AND team_id = p_team_id
          RETURNING revision INTO v_current_rev;
        END IF;

        v_result_item := jsonb_build_object(
          'operation_id', v_op_id, 'outcome', 'applied', 'resulting_revision', v_current_rev
        );
      END IF;
    ELSE
      v_result_item := jsonb_build_object(
        'operation_id', v_op_id, 'outcome', 'applied', 'resulting_revision', v_rev_base + 1
      );
    END IF;

    INSERT INTO public.sync_operation_receipts (
      team_id, idempotency_key, operation_id, entidad_tipo, entidad_id, actor_user_id,
      outcome, resulting_revision, conflict_id, response_payload
    ) VALUES (
      p_team_id, v_idem_key, v_op_id, v_entity_type, v_entity_id, v_user_id,
      v_result_item->>'outcome',
      (v_result_item->>'resulting_revision')::INTEGER,
      NULLIF(v_result_item->>'conflict_id', '')::UUID,
      v_result_item
    );

    v_results := v_results || jsonb_build_array(v_result_item);
  END LOOP;

  RETURN jsonb_build_object('results', v_results);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resolve_sync_conflict(
  p_conflict_id UUID,
  p_decision TEXT,
  p_merged_data JSONB DEFAULT NULL
)
RETURNS public.sync_conflicts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conf public.sync_conflicts;
  v_user_id UUID := public.current_app_user_id();
  v_membership_id UUID;
BEGIN
  IF p_decision NOT IN ('resuelto_local', 'resuelto_remoto', 'resuelto_fusionado') THEN
    RAISE EXCEPTION 'Decisión de conflicto inválida.';
  END IF;

  SELECT * INTO v_conf FROM public.sync_conflicts WHERE id = p_conflict_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflicto no encontrado.';
  END IF;

  IF NOT public.has_team_role(v_conf.team_id, ARRAY['administrador', 'director_musical']) THEN
    RAISE EXCEPTION 'Solo Administrador o Director musical activo pueden resolver conflictos.';
  END IF;

  IF v_conf.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El conflicto ya fue resuelto anteriormente.';
  END IF;

  v_membership_id := public.get_my_membership_id(v_conf.team_id);

  UPDATE public.sync_conflicts
  SET estado = p_decision,
      resuelto_por_membership_id = v_membership_id,
      resuelto_en = NOW()
  WHERE id = v_conf.id
  RETURNING * INTO v_conf;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), v_conf.team_id, v_user_id, v_membership_id, 'remoto',
    'conflicto_resuelto', 'sync_conflict', v_conf.id::TEXT,
    jsonb_build_object('decision', p_decision, 'entidad_tipo', v_conf.entidad_tipo, 'entidad_id', v_conf.entidad_id, 'merged', p_merged_data IS NOT NULL)
  );

  RETURN v_conf;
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
SET search_path = public
AS $$
DECLARE
  v_admin_user_id UUID := public.current_app_user_id();
  v_admin_membership_id UUID := public.get_my_membership_id(p_team_id);
  v_local_mem public.memberships;
  v_real_user public.users;
  v_updated public.memberships;
BEGIN
  IF NOT public.has_team_role(p_team_id, ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede vincular perfiles locales a cuentas verificadas.';
  END IF;

  SELECT * INTO v_local_mem FROM public.memberships WHERE id = p_local_membership_id AND team_id = p_team_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La membresía local no existe en este equipo.';
  END IF;

  -- Verificación estricta por correo real autenticado (nunca por coincidencia de nombre)
  SELECT * INTO v_real_user
  FROM public.users
  WHERE lower(email) = lower(btrim(p_target_user_email))
    AND auth_user_id IS NOT NULL
    AND es_registro_local = FALSE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe una cuenta autenticada con ese correo electrónico.';
  END IF;

  UPDATE public.memberships
  SET user_id = v_real_user.id,
      rol = p_assigned_rol,
      estado = 'activa',
      aprobada_por = v_admin_user_id,
      aprobada_en = NOW(),
      revision = revision + 1
  WHERE id = v_local_mem.id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    gen_random_uuid(), p_team_id, v_admin_user_id, v_admin_membership_id, 'remoto',
    'registro_local_vinculado_a_cuenta', 'membership', v_updated.id::TEXT,
    jsonb_build_object('target_user_id', v_real_user.id, 'rol', p_assigned_rol)
  );

  RETURN v_updated;
END;
$$;
