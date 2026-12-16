-- JN PLAY — Migración 20261216000600: Privacidad en pull, contratos reales de push, cursors en UPDATE y resolución completa de conflictos
-- Corrige hallazgos B, C y D y los hallazgos críticos/importantes de la revisión técnica sin alterar 0001..0004.

ALTER TABLE public.sync_operation_receipts
  DROP CONSTRAINT IF EXISTS sync_operation_receipts_outcome_check;

ALTER TABLE public.sync_operation_receipts
  ADD CONSTRAINT sync_operation_receipts_outcome_check
  CHECK (outcome IN ('applied', 'conflict', 'rejected_auth', 'rejected_unsupported'));

-- ============================================================================
-- 1. CURSORES DE SINCRONIZACIÓN TAMBIÉN EN UPDATE (participations y notifications)
-- ============================================================================

DROP TRIGGER IF EXISTS tr_sync_cursor_participations ON public.participations;
CREATE TRIGGER tr_sync_cursor_participations
  BEFORE INSERT OR UPDATE ON public.participations
  FOR EACH ROW EXECUTE FUNCTION public.tg_touch_append_only_cursor();

DROP TRIGGER IF EXISTS tr_sync_cursor_notifications ON public.notifications;
CREATE TRIGGER tr_sync_cursor_notifications
  BEFORE INSERT OR UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.tg_touch_append_only_cursor();

-- ============================================================================
-- 2. PULL INCREMENTAL CON PRIVACIDAD DE NOTIFICACIONES Y HELPERS EN private.*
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
        JOIN public.memberships m ON m.user_id = u.id
        WHERE m.team_id = p_team_id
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

-- ============================================================================
-- 3. PUSH TRANSACCIONAL REAL POR CONTRATO DE CLIENTE Y AUDITORÍA UNIFORME
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_sync_push_batch(
  p_team_id UUID,
  p_operations JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := private.current_app_user_id();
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
  v_rows INTEGER;
  v_changed BOOLEAN;

  -- Variables auxiliares por entidad
  v_arr_payload JSONB;
  v_song_id UUID;
  v_arr_id UUID;
  v_arr_nombre TEXT;
  v_arr_raiz TEXT;
  v_arr_modo TEXT;
  v_arr_pref TEXT;
  v_arr_bpm INTEGER;
  v_arr_compas TEXT;
  v_arr_pred BOOLEAN;
  v_arr_notas TEXT;
  v_arr_activo BOOLEAN;

  v_setlist_row public.setlists;
  v_setlist_action TEXT;
  v_item_id UUID;
  v_item_obj JSONB;
  v_next_pos INTEGER;
  v_order_len INTEGER;
  v_order_count INTEGER;

  v_target_membership_id UUID;
  v_perfil_row public.perfiles_musicales;
  v_service_row public.services;
  v_assignment public.assignments;
  v_ann_row public.announcements;
  v_next_asg_status TEXT;
  v_setlist_id UUID;
  v_existing_prop public.change_proposals;
  v_audit_action TEXT;

  v_cand_titulo TEXT;
  v_cand_artista TEXT;
  v_cand_autores TEXT;
  v_cand_raiz TEXT;
  v_cand_modo TEXT;
  v_cand_bpm INTEGER;
  v_cand_compas TEXT;
  v_cand_notas TEXT;
  v_cand_activa BOOLEAN;
BEGIN
  IF p_operations IS NULL OR pg_catalog.jsonb_typeof(p_operations) <> 'array' THEN
    RAISE EXCEPTION 'p_operations debe ser un arreglo JSON válido.';
  END IF;

  SELECT * INTO v_membership
  FROM public.memberships
  WHERE user_id = v_user_id AND team_id = p_team_id AND estado = 'activa' AND rol IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes una membresía activa en este equipo.';
  END IF;

  -- Permite a RPCs de borrador editar metadatos estructurales sin conceder jnplay.allow_publish
  PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);

  FOR v_op IN SELECT * FROM pg_catalog.jsonb_array_elements(p_operations)
  LOOP
    v_idem_key := COALESCE(NULLIF(v_op->>'clave_idempotencia', ''), v_op->>'id');
    v_op_id := (v_op->>'id')::UUID;
    v_entity_type := v_op->>'entidad_tipo';
    v_entity_id := (v_op->>'entidad_id')::UUID;
    v_operation := v_op->>'operacion';
    v_rev_base := COALESCE((v_op->>'revision_base')::INTEGER, 0);
    v_payload := COALESCE(v_op->'payload', '{}'::jsonb);

    -- 1. Idempotencia estricta: no promover recibos heredados sin persisted: true
    SELECT * INTO v_receipt
    FROM public.sync_operation_receipts
    WHERE team_id = p_team_id AND idempotency_key = v_idem_key;

    IF FOUND THEN
      IF v_receipt.outcome = 'applied' AND COALESCE((v_receipt.response_payload->>'persisted')::BOOLEAN, FALSE) = FALSE THEN
        v_results := v_results || pg_catalog.jsonb_build_array(
          v_receipt.response_payload || pg_catalog.jsonb_build_object(
            'replayed', TRUE,
            'legacy_receipt_unverified', TRUE
          )
        );
      ELSE
        v_results := v_results || pg_catalog.jsonb_build_array(
          v_receipt.response_payload || pg_catalog.jsonb_build_object('replayed', TRUE)
        );
      END IF;
      CONTINUE;
    END IF;

    v_result_item := NULL;
    v_audit_action := NULL;

    -- ========================================================================
    -- 2A. SONG
    -- ========================================================================
    IF v_entity_type = 'song' THEN
      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Tu rol actual no permite modificar canciones.');
      ELSIF EXISTS (SELECT 1 FROM public.songs s_other WHERE s_other.id = v_entity_id AND s_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Identificador de canción pertenece a otro equipo.');
      ELSE
        SELECT revision, pg_catalog.to_jsonb(s) INTO v_current_rev, v_remote_row
        FROM public.songs s WHERE s.id = v_entity_id AND s.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_current_rev <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_current_rev, NULL, v_payload, v_remote_row, 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_current_rev);
        ELSIF NOT FOUND THEN
          IF v_operation = 'soft_delete' OR pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'titulo', ''))) = 0 THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La canción requiere un título válido para crearse.');
          ELSE
            INSERT INTO public.songs (id, team_id, titulo, artista, autores, tonalidad_original_raiz, tonalidad_original_modo, bpm_original, compas_original, notas_generales, activa, revision, created_by)
            VALUES (
              v_entity_id, p_team_id, pg_catalog.btrim(v_payload->>'titulo'), NULLIF(pg_catalog.btrim(v_payload->>'artista'), ''),
              NULLIF(pg_catalog.btrim(v_payload->>'autores'), ''), NULLIF(v_payload->>'tonalidad_original_raiz', ''),
              NULLIF(v_payload->>'tonalidad_original_modo', ''), NULLIF(v_payload->>'bpm_original', '')::INTEGER,
              NULLIF(pg_catalog.btrim(v_payload->>'compas_original'), ''), NULLIF(pg_catalog.btrim(v_payload->>'notas_generales'), ''),
              COALESCE((v_payload->>'activa')::BOOLEAN, TRUE), 1, v_user_id
            );
            v_audit_action := 'song_creada_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        ELSE
          v_cand_titulo := CASE WHEN v_payload ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'titulo') ELSE v_remote_row->>'titulo' END;
          v_cand_artista := CASE WHEN v_payload ? 'artista' THEN NULLIF(pg_catalog.btrim(v_payload->>'artista'), '') ELSE v_remote_row->>'artista' END;
          v_cand_autores := CASE WHEN v_payload ? 'autores' THEN NULLIF(pg_catalog.btrim(v_payload->>'autores'), '') ELSE v_remote_row->>'autores' END;
          v_cand_raiz := CASE WHEN v_payload ? 'tonalidad_original_raiz' THEN NULLIF(v_payload->>'tonalidad_original_raiz', '') ELSE v_remote_row->>'tonalidad_original_raiz' END;
          v_cand_modo := CASE WHEN v_payload ? 'tonalidad_original_modo' THEN NULLIF(v_payload->>'tonalidad_original_modo', '') ELSE v_remote_row->>'tonalidad_original_modo' END;
          v_cand_bpm := CASE WHEN v_payload ? 'bpm_original' THEN NULLIF(v_payload->>'bpm_original', '')::INTEGER ELSE (v_remote_row->>'bpm_original')::INTEGER END;
          v_cand_compas := CASE WHEN v_payload ? 'compas_original' THEN NULLIF(pg_catalog.btrim(v_payload->>'compas_original'), '') ELSE v_remote_row->>'compas_original' END;
          v_cand_notas := CASE WHEN v_payload ? 'notas_generales' THEN NULLIF(pg_catalog.btrim(v_payload->>'notas_generales'), '') ELSE v_remote_row->>'notas_generales' END;
          v_cand_activa := CASE WHEN v_operation = 'soft_delete' THEN FALSE WHEN v_payload ? 'activa' THEN COALESCE((v_payload->>'activa')::BOOLEAN, (v_remote_row->>'activa')::BOOLEAN) ELSE (v_remote_row->>'activa')::BOOLEAN END;

          v_changed := (
            v_cand_titulo IS DISTINCT FROM (v_remote_row->>'titulo')
            OR v_cand_artista IS DISTINCT FROM (v_remote_row->>'artista')
            OR v_cand_autores IS DISTINCT FROM (v_remote_row->>'autores')
            OR v_cand_raiz IS DISTINCT FROM (v_remote_row->>'tonalidad_original_raiz')
            OR v_cand_modo IS DISTINCT FROM (v_remote_row->>'tonalidad_original_modo')
            OR v_cand_bpm IS DISTINCT FROM ((v_remote_row->>'bpm_original')::INTEGER)
            OR v_cand_compas IS DISTINCT FROM (v_remote_row->>'compas_original')
            OR v_cand_notas IS DISTINCT FROM (v_remote_row->>'notas_generales')
            OR v_cand_activa IS DISTINCT FROM ((v_remote_row->>'activa')::BOOLEAN)
          );

          IF v_changed THEN
            UPDATE public.songs
            SET titulo = v_cand_titulo,
                artista = v_cand_artista,
                autores = v_cand_autores,
                tonalidad_original_raiz = v_cand_raiz,
                tonalidad_original_modo = v_cand_modo,
                bpm_original = v_cand_bpm,
                compas_original = v_cand_compas,
                notas_generales = v_cand_notas,
                activa = v_cand_activa,
                revision = revision + 1
            WHERE id = v_entity_id AND team_id = p_team_id
            RETURNING revision INTO v_current_rev;
            GET DIAGNOSTICS v_rows = ROW_COUNT;
            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se actualizó ninguna fila de canción.');
            ELSE
              v_audit_action := CASE WHEN v_operation = 'soft_delete' THEN 'song_archivada_sync' ELSE 'song_actualizada_sync' END;
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          ELSE
            v_audit_action := 'song_sin_cambios_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev, 'unchanged', TRUE);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2B. ARRANGEMENT (soporta payload.arrangement + estructura sections/lines/chords)
    -- ========================================================================
    ELSIF v_entity_type = 'arrangement' THEN
      v_arr_payload := CASE
        WHEN pg_catalog.jsonb_typeof(v_payload->'arrangement') = 'object' THEN v_payload->'arrangement'
        ELSE v_payload
      END;

      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Tu rol actual no permite modificar arreglos.');
      ELSIF EXISTS (SELECT 1 FROM public.arrangements a_other WHERE a_other.id = v_entity_id AND a_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El arreglo pertenece a otro equipo.');
      ELSIF NOT (v_payload ? 'sections') AND COALESCE(NULLIF(v_payload->>'sections_count', '')::INTEGER, 0) > 0 THEN
        -- Nunca confirmar parcialmente una estructura musical incompleta
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El arreglo declara secciones musicales que no fueron incluidas en el payload.');
      ELSIF (v_payload ? 'sections') AND pg_catalog.jsonb_typeof(v_payload->'sections') <> 'array' THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El campo sections del arreglo debe ser un arreglo.');
      ELSE
        SELECT revision, pg_catalog.to_jsonb(a) INTO v_current_rev, v_remote_row
        FROM public.arrangements a WHERE a.id = v_entity_id AND a.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_current_rev <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_current_rev, NULL, v_payload, v_remote_row, 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_current_rev);
        ELSIF NOT FOUND THEN
          v_song_id := NULLIF(v_arr_payload->>'song_id', '')::UUID;
          v_arr_nombre := COALESCE(NULLIF(pg_catalog.btrim(v_arr_payload->>'nombre_arreglo'), ''), NULLIF(pg_catalog.btrim(v_arr_payload->>'nombre'), ''));
          v_arr_raiz := NULLIF(v_arr_payload->>'tonalidad_base_raiz', '');
          v_arr_modo := NULLIF(v_arr_payload->>'tonalidad_base_modo', '');

          IF v_song_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.songs s WHERE s.id = v_song_id AND s.team_id = p_team_id) THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La canción padre del arreglo no existe en el equipo.');
          ELSIF v_arr_nombre IS NULL OR v_arr_raiz IS NULL OR v_arr_modo IS NULL THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'Faltan campos obligatorios del arreglo (nombre_arreglo, tonalidad_base_raiz o tonalidad_base_modo).');
          ELSE
            INSERT INTO public.arrangements (id, song_id, team_id, nombre, tonalidad_base_raiz, tonalidad_base_modo, preferencia_alteraciones, bpm_referencia, compas, es_predeterminado, notas_musicales, activo, revision, created_by)
            VALUES (
              v_entity_id, v_song_id, p_team_id,
              v_arr_nombre, v_arr_raiz, v_arr_modo,
              COALESCE(NULLIF(v_arr_payload->>'preferencia_alteraciones', ''), 'auto'),
              NULLIF(v_arr_payload->>'bpm_referencia', '')::INTEGER,
              NULLIF(pg_catalog.btrim(v_arr_payload->>'compas'), ''),
              COALESCE((v_arr_payload->>'es_predeterminado')::BOOLEAN, FALSE),
              NULLIF(pg_catalog.btrim(v_arr_payload->>'notas_musicales'), ''),
              v_operation <> 'soft_delete', 1, v_user_id
            );

            IF v_payload ? 'sections' THEN
              INSERT INTO public.song_sections (id, arrangement_id, team_id, orden, tipo, nombre, indicaciones)
              SELECT
                COALESCE(NULLIF(sec->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                v_entity_id,
                p_team_id,
                s_ord::INTEGER,
                COALESCE(NULLIF(sec->>'tipo_seccion', ''), NULLIF(sec->>'tipo', ''), 'otro'),
                COALESCE(NULLIF(pg_catalog.btrim(sec->>'etiqueta_seccion'), ''), NULLIF(pg_catalog.btrim(sec->>'nombre'), ''), 'Sección'),
                NULLIF(pg_catalog.btrim(COALESCE(sec->>'indicaciones_seccion', sec->>'indicaciones')), '')
              FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord);

              INSERT INTO public.section_lines (id, section_id, team_id, orden, tipo_linea, texto_letra, compases_texto)
              SELECT
                COALESCE(NULLIF(ln->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                COALESCE(NULLIF(sec->>'id', '')::UUID, s_db.id),
                p_team_id,
                l_ord::INTEGER,
                COALESCE(NULLIF(ln->>'tipo_linea', ''), 'letra'),
                ln->>'texto_letra',
                ln->>'compases_texto'
              FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord)
              JOIN public.song_sections s_db ON s_db.arrangement_id = v_entity_id AND s_db.team_id = p_team_id AND s_db.orden = s_ord::INTEGER
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord);

              INSERT INTO public.chord_placements (id, line_id, team_id, posicion_caracter, orden_en_linea, beat_posicion, raiz, calidad, extensiones, alteraciones, bajo_raiz, simbolo_display_override, notas_acorde)
              SELECT
                COALESCE(NULLIF(ch->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                l_db.id,
                p_team_id,
                GREATEST(COALESCE((ch->>'posicion_caracter')::INTEGER, 0), 0),
                c_ord::INTEGER,
                NULLIF(ch->>'beat_posicion', '')::NUMERIC(6,2),
                ch->>'raiz',
                ch->>'calidad',
                NULLIF(ch->>'extensiones', ''),
                NULLIF(ch->>'alteraciones', ''),
                NULLIF(ch->>'bajo_raiz', ''),
                NULLIF(ch->>'simbolo_display_override', ''),
                NULLIF(ch->>'notas_acorde', '')
              FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord)
              JOIN public.song_sections s_db ON s_db.arrangement_id = v_entity_id AND s_db.team_id = p_team_id AND s_db.orden = s_ord::INTEGER
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord)
              JOIN public.section_lines l_db ON l_db.section_id = s_db.id AND l_db.team_id = p_team_id AND l_db.orden = l_ord::INTEGER
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(ln->'acordes', ln->'chords', '[]'::jsonb)) WITH ORDINALITY AS c(ch, c_ord);
            END IF;

            v_audit_action := 'arrangement_creado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        ELSE
          v_arr_nombre := COALESCE(NULLIF(pg_catalog.btrim(v_arr_payload->>'nombre_arreglo'), ''), NULLIF(pg_catalog.btrim(v_arr_payload->>'nombre'), ''), v_remote_row->>'nombre');
          v_arr_raiz := COALESCE(NULLIF(v_arr_payload->>'tonalidad_base_raiz', ''), v_remote_row->>'tonalidad_base_raiz');
          v_arr_modo := COALESCE(NULLIF(v_arr_payload->>'tonalidad_base_modo', ''), v_remote_row->>'tonalidad_base_modo');
          v_arr_pref := COALESCE(NULLIF(v_arr_payload->>'preferencia_alteraciones', ''), v_remote_row->>'preferencia_alteraciones');
          v_arr_bpm := CASE WHEN v_arr_payload ? 'bpm_referencia' THEN NULLIF(v_arr_payload->>'bpm_referencia', '')::INTEGER ELSE (v_remote_row->>'bpm_referencia')::INTEGER END;
          v_arr_compas := CASE WHEN v_arr_payload ? 'compas' THEN NULLIF(pg_catalog.btrim(v_arr_payload->>'compas'), '') ELSE v_remote_row->>'compas' END;
          v_arr_pred := COALESCE((v_arr_payload->>'es_predeterminado')::BOOLEAN, (v_remote_row->>'es_predeterminado')::BOOLEAN);
          v_arr_notas := CASE WHEN v_arr_payload ? 'notas_musicales' THEN NULLIF(pg_catalog.btrim(v_arr_payload->>'notas_musicales'), '') ELSE v_remote_row->>'notas_musicales' END;
          v_arr_activo := CASE WHEN v_operation = 'soft_delete' THEN FALSE WHEN v_arr_payload ? 'activo' THEN COALESCE((v_arr_payload->>'activo')::BOOLEAN, (v_remote_row->>'activo')::BOOLEAN) ELSE (v_remote_row->>'activo')::BOOLEAN END;

          v_changed := (
            (v_payload ? 'sections')
            OR v_arr_nombre IS DISTINCT FROM (v_remote_row->>'nombre')
            OR v_arr_raiz IS DISTINCT FROM (v_remote_row->>'tonalidad_base_raiz')
            OR v_arr_modo IS DISTINCT FROM (v_remote_row->>'tonalidad_base_modo')
            OR v_arr_pref IS DISTINCT FROM (v_remote_row->>'preferencia_alteraciones')
            OR v_arr_bpm IS DISTINCT FROM ((v_remote_row->>'bpm_referencia')::INTEGER)
            OR v_arr_compas IS DISTINCT FROM (v_remote_row->>'compas')
            OR v_arr_pred IS DISTINCT FROM ((v_remote_row->>'es_predeterminado')::BOOLEAN)
            OR v_arr_notas IS DISTINCT FROM (v_remote_row->>'notas_musicales')
            OR v_arr_activo IS DISTINCT FROM ((v_remote_row->>'activo')::BOOLEAN)
          );

          IF v_changed THEN
            UPDATE public.arrangements
            SET nombre = v_arr_nombre,
                tonalidad_base_raiz = v_arr_raiz,
                tonalidad_base_modo = v_arr_modo,
                preferencia_alteraciones = v_arr_pref,
                bpm_referencia = v_arr_bpm,
                compas = v_arr_compas,
                es_predeterminado = v_arr_pred,
                notas_musicales = v_arr_notas,
                activo = v_arr_activo,
                revision = revision + 1
            WHERE id = v_entity_id AND team_id = p_team_id
            RETURNING revision INTO v_current_rev;
            GET DIAGNOSTICS v_rows = ROW_COUNT;

            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se actualizó ninguna fila del arreglo.');
            ELSE
              IF v_payload ? 'sections' THEN
                DELETE FROM public.song_sections WHERE arrangement_id = v_entity_id AND team_id = p_team_id;

                INSERT INTO public.song_sections (id, arrangement_id, team_id, orden, tipo, nombre, indicaciones)
                SELECT
                  COALESCE(NULLIF(sec->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                  v_entity_id,
                  p_team_id,
                  s_ord::INTEGER,
                  COALESCE(NULLIF(sec->>'tipo_seccion', ''), NULLIF(sec->>'tipo', ''), 'otro'),
                  COALESCE(NULLIF(pg_catalog.btrim(sec->>'etiqueta_seccion'), ''), NULLIF(pg_catalog.btrim(sec->>'nombre'), ''), 'Sección'),
                  NULLIF(pg_catalog.btrim(COALESCE(sec->>'indicaciones_seccion', sec->>'indicaciones')), '')
                FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord);

                INSERT INTO public.section_lines (id, section_id, team_id, orden, tipo_linea, texto_letra, compases_texto)
                SELECT
                  COALESCE(NULLIF(ln->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                  s_db.id,
                  p_team_id,
                  l_ord::INTEGER,
                  COALESCE(NULLIF(ln->>'tipo_linea', ''), 'letra'),
                  ln->>'texto_letra',
                  ln->>'compases_texto'
                FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord)
                JOIN public.song_sections s_db ON s_db.arrangement_id = v_entity_id AND s_db.team_id = p_team_id AND s_db.orden = s_ord::INTEGER
                CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord);

                INSERT INTO public.chord_placements (id, line_id, team_id, posicion_caracter, orden_en_linea, beat_posicion, raiz, calidad, extensiones, alteraciones, bajo_raiz, simbolo_display_override, notas_acorde)
                SELECT
                  COALESCE(NULLIF(ch->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                  l_db.id,
                  p_team_id,
                  GREATEST(COALESCE((ch->>'posicion_caracter')::INTEGER, 0), 0),
                  c_ord::INTEGER,
                  NULLIF(ch->>'beat_posicion', '')::NUMERIC(6,2),
                  ch->>'raiz',
                  ch->>'calidad',
                  NULLIF(ch->>'extensiones', ''),
                  NULLIF(ch->>'alteraciones', ''),
                  NULLIF(ch->>'bajo_raiz', ''),
                  NULLIF(ch->>'simbolo_display_override', ''),
                  NULLIF(ch->>'notas_acorde', '')
                FROM pg_catalog.jsonb_array_elements(v_payload->'sections') WITH ORDINALITY AS s(sec, s_ord)
                JOIN public.song_sections s_db ON s_db.arrangement_id = v_entity_id AND s_db.team_id = p_team_id AND s_db.orden = s_ord::INTEGER
                CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord)
                JOIN public.section_lines l_db ON l_db.section_id = s_db.id AND l_db.team_id = p_team_id AND l_db.orden = l_ord::INTEGER
                CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(ln->'acordes', ln->'chords', '[]'::jsonb)) WITH ORDINALITY AS c(ch, c_ord);
              END IF;

              v_audit_action := 'arrangement_actualizado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          ELSE
            v_audit_action := 'arrangement_sin_cambios_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev, 'unchanged', TRUE);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2C. SETLIST Y SETLIST_DRAFT_ITEMS (nunca publica ni restaura archivados)
    -- ========================================================================
    ELSIF v_entity_type = 'setlist' THEN
      IF v_membership.rol <> 'director_musical' AND NOT private.can_collaborate_setlist(v_entity_id, ARRAY['editar_borrador']) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo el Director musical o colaborador autorizado puede editar borradores.');
      ELSIF v_payload->>'estado' = 'publicado'
         OR (v_payload ? 'version_vigente_id' AND NULLIF(v_payload->>'version_vigente_id', '') IS NOT NULL)
         OR v_payload->>'action' = 'publish_official' THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La publicación oficial solo puede ejecutarse mediante rpc_publish_setlist_version.');
      ELSIF EXISTS (SELECT 1 FROM public.setlists sl_other WHERE sl_other.id = v_entity_id AND sl_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El setlist pertenece a otro equipo.');
      ELSE
        SELECT * INTO v_setlist_row
        FROM public.setlists sl WHERE sl.id = v_entity_id AND sl.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_setlist_row.revision_borrador <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_setlist_row.revision_borrador, NULL, v_payload, pg_catalog.to_jsonb(v_setlist_row), 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_setlist_row.revision_borrador);
        ELSIF NOT FOUND THEN
          IF v_membership.rol <> 'director_musical' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo el Director musical puede crear un nuevo setlist.');
          ELSIF pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'nombre', ''))) = 0 THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El setlist requiere nombre.');
          ELSE
            INSERT INTO public.setlists (id, team_id, nombre, descripcion, estado, revision_borrador, created_by)
            VALUES (v_entity_id, p_team_id, pg_catalog.btrim(v_payload->>'nombre'), NULLIF(pg_catalog.btrim(v_payload->>'descripcion'), ''), 'borrador', 1, v_user_id);

            IF (v_payload ? 'items') AND pg_catalog.jsonb_typeof(v_payload->'items') = 'array' THEN
              INSERT INTO public.setlist_draft_items (
                id, setlist_id, team_id, song_id, arrangement_id, posicion, tonalidad_raiz, tonalidad_modo, bpm, notas, updated_by
              )
              SELECT
                COALESCE(NULLIF(it->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
                v_entity_id,
                p_team_id,
                (it->>'song_id')::UUID,
                (it->>'arrangement_id')::UUID,
                i_ord::INTEGER,
                it->>'tonalidad_raiz',
                it->>'tonalidad_modo',
                NULLIF(it->>'bpm', '')::INTEGER,
                NULLIF(pg_catalog.btrim(it->>'notas'), ''),
                v_user_id
              FROM pg_catalog.jsonb_array_elements(v_payload->'items') WITH ORDINALITY AS x(it, i_ord);
            END IF;

            v_audit_action := 'setlist_creado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        ELSIF v_setlist_row.estado = 'archivado' THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Un setlist archivado no puede modificarse ni restaurarse mediante sincronización genérica.');
        ELSIF v_payload ? 'action' THEN
          v_setlist_action := v_payload->>'action';
          IF v_setlist_row.estado NOT IN ('borrador', 'en_revision') THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se pueden editar ítems de un setlist en estado publicado o archivado.');
          ELSIF v_setlist_action = 'add_item' THEN
            v_item_obj := v_payload->'item';
            v_item_id := COALESCE(NULLIF(v_item_obj->>'id', '')::UUID, NULLIF(v_payload->>'item_id', '')::UUID);
            IF pg_catalog.jsonb_typeof(v_item_obj) <> 'object' OR v_item_id IS NULL THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'add_item requiere el objeto item completo.');
            ELSIF NOT EXISTS (
              SELECT 1 FROM public.arrangements a
              WHERE a.id = (v_item_obj->>'arrangement_id')::UUID
                AND a.song_id = (v_item_obj->>'song_id')::UUID
                AND a.team_id = p_team_id
            ) THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La canción o arreglo del ítem no pertenece al equipo.');
            ELSE
              SELECT COALESCE(MAX(posicion), 0) + 1 INTO v_next_pos
              FROM public.setlist_draft_items
              WHERE setlist_id = v_entity_id AND team_id = p_team_id;

              INSERT INTO public.setlist_draft_items (
                id, setlist_id, team_id, song_id, arrangement_id, posicion, tonalidad_raiz, tonalidad_modo, bpm, notas, updated_by
              ) VALUES (
                v_item_id, v_entity_id, p_team_id,
                (v_item_obj->>'song_id')::UUID,
                (v_item_obj->>'arrangement_id')::UUID,
                v_next_pos,
                v_item_obj->>'tonalidad_raiz',
                v_item_obj->>'tonalidad_modo',
                NULLIF(v_item_obj->>'bpm', '')::INTEGER,
                NULLIF(pg_catalog.btrim(v_item_obj->>'notas'), ''),
                v_user_id
              );

              UPDATE public.setlists
              SET revision_borrador = revision_borrador + 1
              WHERE id = v_entity_id AND team_id = p_team_id
              RETURNING revision_borrador INTO v_current_rev;

              v_audit_action := 'setlist_item_agregado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;

          ELSIF v_setlist_action = 'update_item' THEN
            v_item_obj := v_payload->'item';
            v_item_id := COALESCE(NULLIF(v_payload->>'item_id', '')::UUID, NULLIF(v_item_obj->>'id', '')::UUID);
            IF pg_catalog.jsonb_typeof(v_item_obj) <> 'object' OR v_item_id IS NULL THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'update_item requiere el objeto item completo.');
            ELSIF NOT EXISTS (
              SELECT 1 FROM public.arrangements a
              WHERE a.id = (v_item_obj->>'arrangement_id')::UUID
                AND a.song_id = (v_item_obj->>'song_id')::UUID
                AND a.team_id = p_team_id
            ) THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La canción o arreglo del ítem no pertenece al equipo.');
            ELSE
              UPDATE public.setlist_draft_items
              SET song_id = (v_item_obj->>'song_id')::UUID,
                  arrangement_id = (v_item_obj->>'arrangement_id')::UUID,
                  tonalidad_raiz = v_item_obj->>'tonalidad_raiz',
                  tonalidad_modo = v_item_obj->>'tonalidad_modo',
                  bpm = NULLIF(v_item_obj->>'bpm', '')::INTEGER,
                  notas = NULLIF(pg_catalog.btrim(v_item_obj->>'notas'), ''),
                  updated_by = v_user_id,
                  updated_at = pg_catalog.now()
              WHERE id = v_item_id AND setlist_id = v_entity_id AND team_id = p_team_id;
              GET DIAGNOSTICS v_rows = ROW_COUNT;

              IF v_rows = 0 THEN
                v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El ítem de borrador a actualizar no existe en servidor.');
              ELSE
                UPDATE public.setlists
                SET revision_borrador = revision_borrador + 1
                WHERE id = v_entity_id AND team_id = p_team_id
                RETURNING revision_borrador INTO v_current_rev;

                v_audit_action := 'setlist_item_actualizado_sync';
                v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
              END IF;
            END IF;

          ELSIF v_setlist_action = 'reorder' THEN
            IF pg_catalog.jsonb_typeof(v_payload->'order') <> 'array' THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'reorder requiere un arreglo order válido.');
            ELSE
              v_order_len := pg_catalog.jsonb_array_length(v_payload->'order');
              SELECT COUNT(*) INTO v_order_count
              FROM public.setlist_draft_items
              WHERE setlist_id = v_entity_id AND team_id = p_team_id;

              IF v_order_len <> v_order_count OR EXISTS (
                SELECT 1
                FROM pg_catalog.jsonb_array_elements_text(v_payload->'order') AS o(id_txt)
                LEFT JOIN public.setlist_draft_items d
                  ON d.id = o.id_txt::UUID AND d.setlist_id = v_entity_id AND d.team_id = p_team_id
                WHERE d.id IS NULL
              ) THEN
                v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La lista order no coincide con los ítems existentes en el borrador.');
              ELSE
                -- Desplazamiento positivo seguro respetando CHECK (posicion >= 1) y UNIQUE (setlist_id, posicion)
                UPDATE public.setlist_draft_items
                SET posicion = posicion + 1000000
                WHERE setlist_id = v_entity_id AND team_id = p_team_id;

                UPDATE public.setlist_draft_items d
                SET posicion = o.ord::INTEGER,
                    updated_by = v_user_id,
                    updated_at = pg_catalog.now()
                FROM pg_catalog.jsonb_array_elements_text(v_payload->'order') WITH ORDINALITY AS o(id_txt, ord)
                WHERE d.id = o.id_txt::UUID AND d.setlist_id = v_entity_id AND d.team_id = p_team_id;
                GET DIAGNOSTICS v_rows = ROW_COUNT;

                IF v_rows <> v_order_len THEN
                  RAISE EXCEPTION 'Inconsistencia al reordenar ítems del setlist.';
                END IF;

                UPDATE public.setlists
                SET revision_borrador = revision_borrador + 1
                WHERE id = v_entity_id AND team_id = p_team_id
                RETURNING revision_borrador INTO v_current_rev;

                v_audit_action := 'setlist_reordenado_sync';
                v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
              END IF;
            END IF;

          ELSIF v_setlist_action = 'remove_item' THEN
            v_item_id := NULLIF(v_payload->>'item_id', '')::UUID;
            DELETE FROM public.setlist_draft_items
            WHERE id = v_item_id AND setlist_id = v_entity_id AND team_id = p_team_id;
            GET DIAGNOSTICS v_rows = ROW_COUNT;

            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El ítem indicado para eliminar no existe en servidor.');
            ELSE
              UPDATE public.setlist_draft_items
              SET posicion = posicion + 1000000
              WHERE setlist_id = v_entity_id AND team_id = p_team_id;

              WITH renumbered AS (
                SELECT id, ROW_NUMBER() OVER (ORDER BY posicion ASC) AS new_pos
                FROM public.setlist_draft_items
                WHERE setlist_id = v_entity_id AND team_id = p_team_id
              )
              UPDATE public.setlist_draft_items d
              SET posicion = r.new_pos::INTEGER,
                  updated_by = v_user_id,
                  updated_at = pg_catalog.now()
              FROM renumbered r
              WHERE d.id = r.id;

              UPDATE public.setlists
              SET revision_borrador = revision_borrador + 1
              WHERE id = v_entity_id AND team_id = p_team_id
              RETURNING revision_borrador INTO v_current_rev;

              v_audit_action := 'setlist_item_eliminado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          ELSE
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', pg_catalog.format('Acción de borrador "%s" no soportada.', v_setlist_action));
          END IF;

        ELSE
          -- Edición de cabecera o archivado lógico (solo Director musical)
          IF v_membership.rol <> 'director_musical' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo el Director musical puede modificar metadatos o archivar el setlist.');
          ELSIF v_operation = 'soft_delete' THEN
            UPDATE public.setlists
            SET estado = 'archivado',
                archived_by = v_user_id,
                archived_at = pg_catalog.now(),
                revision_borrador = revision_borrador + 1
            WHERE id = v_entity_id AND team_id = p_team_id AND estado <> 'archivado'
            RETURNING revision_borrador INTO v_current_rev;
            GET DIAGNOSTICS v_rows = ROW_COUNT;

            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El setlist ya estaba archivado o no se modificó.');
            ELSE
              v_audit_action := 'setlist_archivado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          ELSIF v_setlist_row.estado NOT IN ('borrador', 'en_revision') THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se pueden editar metadatos de un setlist ya publicado mediante lote offline.');
          ELSIF (v_payload ? 'estado') AND (v_payload->>'estado') NOT IN ('borrador', 'en_revision') THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Transición de estado reservada a operaciones oficiales en línea.');
          ELSE
            UPDATE public.setlists
            SET nombre = CASE WHEN v_payload ? 'nombre' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'nombre', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'nombre') ELSE nombre END,
                descripcion = CASE WHEN v_payload ? 'descripcion' THEN NULLIF(pg_catalog.btrim(v_payload->>'descripcion'), '') ELSE descripcion END,
                estado = CASE WHEN v_payload ? 'estado' THEN COALESCE(NULLIF(v_payload->>'estado', ''), estado) ELSE estado END,
                revision_borrador = revision_borrador + 1
            WHERE id = v_entity_id AND team_id = p_team_id AND estado IN ('borrador', 'en_revision')
            RETURNING revision_borrador INTO v_current_rev;
            GET DIAGNOSTICS v_rows = ROW_COUNT;

            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se actualizó ninguna fila del setlist.');
            ELSE
              v_audit_action := 'setlist_actualizado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2D. TEAM (administración exige conexión; nunca LWW en cola genérica)
    -- ========================================================================
    ELSIF v_entity_type = 'team' THEN
      v_result_item := pg_catalog.jsonb_build_object(
        'operation_id', v_op_id,
        'outcome', 'rejected_unsupported',
        'persisted', FALSE,
        'error', 'La administración del equipo exige conexión mediante rpc_update_team_settings; rechazada en lote genérico para evitar LWW.'
      );

    -- ========================================================================
    -- 2E. PERFIL_MUSICAL (sin INSERT inválido cuando soft_delete no existe)
    -- ========================================================================
    ELSIF v_entity_type = 'perfil_musical' THEN
      v_target_membership_id := COALESCE(NULLIF(v_payload->>'membership_id', '')::UUID, v_membership.id);
      IF v_operation <> 'soft_delete' AND v_target_membership_id <> v_membership.id AND v_membership.rol <> 'administrador' THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo puedes modificar tu propio perfil musical.');
      ELSIF EXISTS (SELECT 1 FROM public.perfiles_musicales pm_other WHERE pm_other.id = v_entity_id AND pm_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El perfil musical pertenece a otro equipo.');
      ELSE
        SELECT * INTO v_perfil_row
        FROM public.perfiles_musicales pm WHERE pm.id = v_entity_id AND pm.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_perfil_row.membership_id <> v_membership.id AND v_membership.rol <> 'administrador' THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo puedes eliminar tu propio perfil musical.');
        ELSIF FOUND AND v_perfil_row.revision <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_perfil_row.revision, NULL, v_payload, pg_catalog.to_jsonb(v_perfil_row), 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_perfil_row.revision);
        ELSIF v_operation = 'soft_delete' THEN
          IF NOT FOUND THEN
            -- Nunca hacer INSERT con instrumento NULL ni confirmar persisted: true sin escritura real
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El perfil musical no existe en el servidor (registro local nunca sincronizado); no requiere eliminación remota.');
          ELSE
            DELETE FROM public.perfiles_musicales WHERE id = v_entity_id AND team_id = p_team_id;
            GET DIAGNOSTICS v_rows = ROW_COUNT;
            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se eliminó ningún perfil musical.');
            ELSE
              v_audit_action := 'perfil_musical_eliminado_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_perfil_row.revision);
            END IF;
          END IF;
        ELSIF NOT FOUND THEN
          IF NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.id = v_target_membership_id AND m.team_id = p_team_id) THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La membresía del perfil musical no existe en el equipo.');
          ELSIF pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'instrumento', ''))) = 0 THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El perfil musical requiere instrumento.');
          ELSE
            INSERT INTO public.perfiles_musicales (id, membership_id, team_id, instrumento, habilidad_nivel, funcion, es_principal, notas, revision)
            VALUES (v_entity_id, v_target_membership_id, p_team_id, pg_catalog.btrim(v_payload->>'instrumento'), NULLIF(v_payload->>'habilidad_nivel', ''), NULLIF(pg_catalog.btrim(v_payload->>'funcion'), ''), COALESCE((v_payload->>'es_principal')::BOOLEAN, FALSE), NULLIF(pg_catalog.btrim(v_payload->>'notas'), ''), 1);
            v_audit_action := 'perfil_musical_creado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        ELSE
          v_changed := (
            (CASE WHEN v_payload ? 'instrumento' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'instrumento', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'instrumento') ELSE v_perfil_row.instrumento END) IS DISTINCT FROM v_perfil_row.instrumento
            OR (CASE WHEN v_payload ? 'habilidad_nivel' THEN NULLIF(v_payload->>'habilidad_nivel', '') ELSE v_perfil_row.habilidad_nivel END) IS DISTINCT FROM v_perfil_row.habilidad_nivel
            OR (CASE WHEN v_payload ? 'funcion' THEN NULLIF(pg_catalog.btrim(v_payload->>'funcion'), '') ELSE v_perfil_row.funcion END) IS DISTINCT FROM v_perfil_row.funcion
            OR (CASE WHEN v_payload ? 'es_principal' THEN COALESCE((v_payload->>'es_principal')::BOOLEAN, v_perfil_row.es_principal) ELSE v_perfil_row.es_principal END) IS DISTINCT FROM v_perfil_row.es_principal
            OR (CASE WHEN v_payload ? 'notas' THEN NULLIF(pg_catalog.btrim(v_payload->>'notas'), '') ELSE v_perfil_row.notas END) IS DISTINCT FROM v_perfil_row.notas
          );

          IF v_changed THEN
            UPDATE public.perfiles_musicales
            SET instrumento = CASE WHEN v_payload ? 'instrumento' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'instrumento', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'instrumento') ELSE instrumento END,
                habilidad_nivel = CASE WHEN v_payload ? 'habilidad_nivel' THEN NULLIF(v_payload->>'habilidad_nivel', '') ELSE habilidad_nivel END,
                funcion = CASE WHEN v_payload ? 'funcion' THEN NULLIF(pg_catalog.btrim(v_payload->>'funcion'), '') ELSE funcion END,
                es_principal = CASE WHEN v_payload ? 'es_principal' THEN COALESCE((v_payload->>'es_principal')::BOOLEAN, es_principal) ELSE es_principal END,
                notas = CASE WHEN v_payload ? 'notas' THEN NULLIF(pg_catalog.btrim(v_payload->>'notas'), '') ELSE notas END,
                revision = revision + 1
            WHERE id = v_entity_id AND team_id = p_team_id
            RETURNING revision INTO v_current_rev;
            v_audit_action := 'perfil_musical_actualizado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
          ELSE
            v_audit_action := 'perfil_musical_sin_cambios_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_perfil_row.revision, 'unchanged', TRUE);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2F. SERVICE (todos los campos; cancelación oficial solo online)
    -- ========================================================================
    ELSIF v_entity_type = 'service' THEN
      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Tu rol actual no permite modificar servicios.');
      ELSIF v_operation = 'soft_delete' OR v_payload->>'estado' = 'cancelado' THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La cancelación oficial de un servicio exige conexión mediante rpc_cancel_service_official.');
      ELSIF EXISTS (SELECT 1 FROM public.services sv_other WHERE sv_other.id = v_entity_id AND sv_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El servicio pertenece a otro equipo.');
      ELSE
        SELECT * INTO v_service_row
        FROM public.services sv WHERE sv.id = v_entity_id AND sv.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_service_row.estado = 'cancelado' THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Un servicio cancelado es histórico y no puede modificarse.');
        ELSIF FOUND AND v_service_row.revision <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_service_row.revision, NULL, v_payload, pg_catalog.to_jsonb(v_service_row), 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_service_row.revision);
        ELSIF NULLIF(v_payload->>'responsable_membership_id', '') IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.id = (v_payload->>'responsable_membership_id')::UUID AND m.team_id = p_team_id) THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El responsable indicado no pertenece al equipo.');
        ELSIF NULLIF(v_payload->>'setlist_version_id', '') IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM public.setlist_versions sv
             WHERE sv.id = (v_payload->>'setlist_version_id')::UUID
               AND sv.setlist_id = NULLIF(v_payload->>'setlist_id', '')::UUID
               AND sv.team_id = p_team_id
           ) THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La versión de setlist asociada no existe en el servidor (publica la versión antes de referenciarla remotamente).');
        ELSIF v_service_row.id IS NULL THEN
          INSERT INTO public.services (id, team_id, tipo_evento, titulo, fecha, hora_inicio, hora_fin, ubicacion, responsable_membership_id, setlist_id, setlist_version_id, funciones_requeridas, estado, descripcion, notas, revision, created_by)
          VALUES (
            v_entity_id, p_team_id, v_payload->>'tipo_evento', pg_catalog.btrim(v_payload->>'titulo'), (v_payload->>'fecha')::DATE,
            v_payload->>'hora_inicio', NULLIF(pg_catalog.btrim(v_payload->>'hora_fin'), ''), NULLIF(pg_catalog.btrim(v_payload->>'ubicacion'), ''),
            NULLIF(v_payload->>'responsable_membership_id', '')::UUID, NULLIF(v_payload->>'setlist_id', '')::UUID,
            NULLIF(v_payload->>'setlist_version_id', '')::UUID,
            CASE WHEN v_payload ? 'funciones_requeridas' AND pg_catalog.jsonb_typeof(v_payload->'funciones_requeridas') = 'array' THEN v_payload->'funciones_requeridas' ELSE '[]'::jsonb END,
            COALESCE(NULLIF(v_payload->>'estado', ''), 'planificado'), NULLIF(pg_catalog.btrim(v_payload->>'descripcion'), ''), NULLIF(pg_catalog.btrim(v_payload->>'notas'), ''), 1, v_user_id
          );
          v_audit_action := 'service_creado_sync';
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
        ELSE
          UPDATE public.services
          SET titulo = CASE WHEN v_payload ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'titulo') ELSE titulo END,
              tipo_evento = CASE WHEN v_payload ? 'tipo_evento' THEN COALESCE(NULLIF(v_payload->>'tipo_evento', ''), tipo_evento) ELSE tipo_evento END,
              fecha = CASE WHEN v_payload ? 'fecha' THEN COALESCE(NULLIF(v_payload->>'fecha', '')::DATE, fecha) ELSE fecha END,
              hora_inicio = CASE WHEN v_payload ? 'hora_inicio' THEN COALESCE(NULLIF(v_payload->>'hora_inicio', ''), hora_inicio) ELSE hora_inicio END,
              hora_fin = CASE WHEN v_payload ? 'hora_fin' THEN NULLIF(pg_catalog.btrim(v_payload->>'hora_fin'), '') ELSE hora_fin END,
              ubicacion = CASE WHEN v_payload ? 'ubicacion' THEN NULLIF(pg_catalog.btrim(v_payload->>'ubicacion'), '') ELSE ubicacion END,
              responsable_membership_id = CASE WHEN v_payload ? 'responsable_membership_id' THEN NULLIF(v_payload->>'responsable_membership_id', '')::UUID ELSE responsable_membership_id END,
              setlist_id = CASE WHEN v_payload ? 'setlist_id' THEN NULLIF(v_payload->>'setlist_id', '')::UUID ELSE setlist_id END,
              setlist_version_id = CASE WHEN v_payload ? 'setlist_version_id' THEN NULLIF(v_payload->>'setlist_version_id', '')::UUID ELSE setlist_version_id END,
              funciones_requeridas = CASE WHEN v_payload ? 'funciones_requeridas' AND pg_catalog.jsonb_typeof(v_payload->'funciones_requeridas') = 'array' THEN v_payload->'funciones_requeridas' ELSE funciones_requeridas END,
              estado = CASE WHEN v_payload ? 'estado' THEN COALESCE(NULLIF(v_payload->>'estado', ''), estado) ELSE estado END,
              descripcion = CASE WHEN v_payload ? 'descripcion' THEN NULLIF(pg_catalog.btrim(v_payload->>'descripcion'), '') ELSE descripcion END,
              notas = CASE WHEN v_payload ? 'notas' THEN NULLIF(pg_catalog.btrim(v_payload->>'notas'), '') ELSE notas END,
              revision = revision + 1
          WHERE id = v_entity_id AND team_id = p_team_id AND estado <> 'cancelado'
          RETURNING revision INTO v_current_rev;
          GET DIAGNOSTICS v_rows = ROW_COUNT;

          IF v_rows = 0 THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se actualizó el servicio.');
          ELSE
            v_audit_action := 'service_actualizado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2G. ASSIGNMENT (función, estado, notas; protege servicios cancelados)
    -- ========================================================================
    ELSIF v_entity_type = 'assignment' THEN
      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Tu rol actual no permite gestionar asignaciones.');
      ELSIF EXISTS (SELECT 1 FROM public.assignments a_other WHERE a_other.id = v_entity_id AND a_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La asignación pertenece a otro equipo.');
      ELSE
        SELECT * INTO v_assignment
        FROM public.assignments a WHERE a.id = v_entity_id AND a.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_assignment.revision <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_assignment.revision, NULL, v_payload, pg_catalog.to_jsonb(v_assignment), 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_assignment.revision);
        ELSIF NOT FOUND THEN
          SELECT * INTO v_service_row FROM public.services WHERE id = (v_payload->>'service_id')::UUID AND team_id = p_team_id FOR UPDATE;
          IF NOT FOUND THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El servicio padre de la asignación no existe en el equipo.');
          ELSIF v_service_row.estado = 'cancelado' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se pueden crear asignaciones en un servicio cancelado.');
          ELSIF NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.id = (v_payload->>'membership_id')::UUID AND m.team_id = p_team_id AND m.estado = 'activa') THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La membresía asignada debe estar activa dentro del equipo.');
          ELSE
            INSERT INTO public.assignments (id, service_id, team_id, membership_id, funcion_musical, estado, notas, creado_por, revision)
            VALUES (v_entity_id, v_service_row.id, p_team_id, (v_payload->>'membership_id')::UUID, pg_catalog.btrim(v_payload->>'funcion_musical'), COALESCE(NULLIF(v_payload->>'estado', ''), 'pendiente'), NULLIF(pg_catalog.btrim(v_payload->>'notas'), ''), v_user_id, 1);
            v_audit_action := 'assignment_creada_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        ELSE
          SELECT * INTO v_service_row FROM public.services WHERE id = v_assignment.service_id AND team_id = p_team_id;
          IF v_service_row.estado = 'cancelado' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se pueden modificar asignaciones de un servicio cancelado.');
          ELSE
            UPDATE public.assignments
            SET funcion_musical = CASE WHEN v_payload ? 'funcion_musical' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'funcion_musical', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'funcion_musical') ELSE funcion_musical END,
                estado = CASE WHEN v_payload ? 'estado' THEN COALESCE(NULLIF(v_payload->>'estado', ''), estado) ELSE estado END,
                notas = CASE WHEN v_payload ? 'notas' THEN NULLIF(pg_catalog.btrim(v_payload->>'notas'), '') ELSE notas END,
                revision = revision + 1
            WHERE id = v_entity_id AND team_id = p_team_id
            RETURNING revision INTO v_current_rev;
            GET DIAGNOSTICS v_rows = ROW_COUNT;
            IF v_rows = 0 THEN
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se actualizó la asignación.');
            ELSE
              v_audit_action := 'assignment_actualizada_sync';
              v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
            END IF;
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2H. PARTICIPATION (valida servicio activo, asignación vigente y actor propio)
    -- ========================================================================
    ELSIF v_entity_type = 'participation' THEN
      IF NULLIF(v_payload->>'membership_id', '')::UUID IS DISTINCT FROM v_membership.id THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Solo puedes registrar respuesta para tu propia asignación.');
      ELSIF EXISTS (SELECT 1 FROM public.participations p_other WHERE p_other.id = v_entity_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El identificador de respuesta de participación ya existe.');
      ELSIF (v_payload->>'respuesta') NOT IN ('aceptado', 'rechazado', 'disponible_tentativa') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'Respuesta de participación inválida.');
      ELSE
        SELECT * INTO v_assignment FROM public.assignments WHERE id = (v_payload->>'assignment_id')::UUID AND team_id = p_team_id FOR UPDATE;
        IF NOT FOUND OR v_assignment.membership_id <> v_membership.id OR v_assignment.service_id <> (v_payload->>'service_id')::UUID THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La asignación no coincide con tu membresía, equipo o servicio.');
        ELSE
          SELECT * INTO v_service_row FROM public.services WHERE id = v_assignment.service_id AND team_id = p_team_id FOR UPDATE;
          IF NOT FOUND OR v_service_row.estado = 'cancelado' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No se puede responder a una convocatoria de un servicio cancelado.');
          ELSIF v_assignment.estado = 'cancelada_admin' THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La asignación fue cancelada administrativamente y no puede reactivarse.');
          ELSE
            UPDATE public.participations SET es_respuesta_vigente = FALSE WHERE assignment_id = v_assignment.id AND es_respuesta_vigente = TRUE;
            INSERT INTO public.participations (id, assignment_id, service_id, team_id, membership_id, respuesta, comentario, es_respuesta_vigente)
            VALUES (v_entity_id, v_assignment.id, v_assignment.service_id, p_team_id, v_membership.id, v_payload->>'respuesta', NULLIF(pg_catalog.btrim(v_payload->>'comentario'), ''), TRUE);
            v_next_asg_status := CASE v_payload->>'respuesta' WHEN 'aceptado' THEN 'aceptada' WHEN 'rechazado' THEN 'rechazada' ELSE 'tentativa' END;
            UPDATE public.assignments SET estado = v_next_asg_status, revision = revision + 1 WHERE id = v_assignment.id;
            v_audit_action := 'participacion_registrada_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2I. ANNOUNCEMENT (todos los campos; bloquea desarchivar por lote genérico)
    -- ========================================================================
    ELSIF v_entity_type = 'announcement' THEN
      IF v_membership.rol NOT IN ('administrador', 'director_musical') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'Tu rol actual no permite gestionar anuncios.');
      ELSIF EXISTS (SELECT 1 FROM public.announcements an_other WHERE an_other.id = v_entity_id AND an_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El anuncio pertenece a otro equipo.');
      ELSE
        SELECT * INTO v_ann_row
        FROM public.announcements a WHERE a.id = v_entity_id AND a.team_id = p_team_id FOR UPDATE;

        IF FOUND AND v_ann_row.estado = 'archivado' AND (v_operation <> 'soft_delete' OR COALESCE(v_payload->>'estado', 'archivado') <> 'archivado') THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La restauración de un anuncio archivado requiere autorización administrativa en línea.');
        ELSIF FOUND AND v_ann_row.revision <> v_rev_base THEN
          v_conflict_id := pg_catalog.gen_random_uuid();
          INSERT INTO public.sync_conflicts (id, pending_operation_id, team_id, entidad_tipo, entidad_id, actor_membership_id, revision_base, revision_remota, datos_base, datos_locales, datos_remotos, estado)
          VALUES (v_conflict_id, v_op_id, p_team_id, v_entity_type, v_entity_id, v_membership.id, v_rev_base, v_ann_row.revision, NULL, v_payload, pg_catalog.to_jsonb(v_ann_row), 'pendiente');
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'conflict', 'persisted', FALSE, 'conflict_id', v_conflict_id, 'revision_remota', v_ann_row.revision);
        ELSIF NULLIF(v_payload->>'service_id', '') IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.services s WHERE s.id = (v_payload->>'service_id')::UUID AND s.team_id = p_team_id) THEN
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'El servicio vinculado al anuncio no pertenece al equipo.');
        ELSIF v_ann_row.id IS NULL THEN
          INSERT INTO public.announcements (id, team_id, service_id, titulo, contenido, prioridad, estado, creado_por, visible_desde, visible_hasta, activo, revision)
          VALUES (
            v_entity_id, p_team_id, NULLIF(v_payload->>'service_id', '')::UUID,
            pg_catalog.btrim(v_payload->>'titulo'), pg_catalog.btrim(v_payload->>'contenido'),
            COALESCE(NULLIF(v_payload->>'prioridad', ''), 'normal'),
            COALESCE(NULLIF(v_payload->>'estado', ''), 'activo'),
            v_user_id, (v_payload->>'visible_desde')::TIMESTAMPTZ,
            NULLIF(v_payload->>'visible_hasta', '')::TIMESTAMPTZ,
            COALESCE((v_payload->>'activo')::BOOLEAN, TRUE), 1
          );
          v_audit_action := 'announcement_creado_sync';
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
        ELSE
          UPDATE public.announcements
          SET service_id = CASE WHEN v_payload ? 'service_id' THEN NULLIF(v_payload->>'service_id', '')::UUID ELSE service_id END,
              titulo = CASE WHEN v_payload ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'titulo') ELSE titulo END,
              contenido = CASE WHEN v_payload ? 'contenido' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_payload->>'contenido', ''))) > 0 THEN pg_catalog.btrim(v_payload->>'contenido') ELSE contenido END,
              prioridad = CASE WHEN v_payload ? 'prioridad' THEN COALESCE(NULLIF(v_payload->>'prioridad', ''), prioridad) ELSE prioridad END,
              visible_desde = CASE WHEN v_payload ? 'visible_desde' THEN COALESCE(NULLIF(v_payload->>'visible_desde', '')::TIMESTAMPTZ, visible_desde) ELSE visible_desde END,
              visible_hasta = CASE WHEN v_payload ? 'visible_hasta' THEN NULLIF(v_payload->>'visible_hasta', '')::TIMESTAMPTZ ELSE visible_hasta END,
              estado = CASE WHEN v_operation = 'soft_delete' THEN 'archivado' WHEN v_payload ? 'estado' THEN COALESCE(NULLIF(v_payload->>'estado', ''), estado) ELSE estado END,
              activo = CASE WHEN v_operation = 'soft_delete' THEN FALSE WHEN v_payload ? 'activo' THEN COALESCE((v_payload->>'activo')::BOOLEAN, activo) ELSE activo END,
              revision = revision + 1
          WHERE id = v_entity_id AND team_id = p_team_id
          RETURNING revision INTO v_current_rev;
          GET DIAGNOSTICS v_rows = ROW_COUNT;

          IF v_rows = 0 THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'No se actualizó el anuncio.');
          ELSE
            v_audit_action := 'announcement_actualizado_sync';
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', v_current_rev);
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2J. CHANGE_PROPOSAL (comprueba ROW_COUNT real en INSERT ON CONFLICT DO NOTHING)
    -- ========================================================================
    ELSIF v_entity_type = 'change_proposal' THEN
      v_setlist_id := NULLIF(v_payload->>'setlist_id', '')::UUID;
      IF v_setlist_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.setlists sl WHERE sl.id = v_setlist_id AND sl.team_id = p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'El setlist de la propuesta no pertenece al equipo.');
      ELSIF NULLIF(v_payload->>'autor_membership_id', '')::UUID IS DISTINCT FROM v_membership.id
         OR (v_membership.rol NOT IN ('director_musical', 'administrador') AND NOT private.can_collaborate_setlist(v_setlist_id, ARRAY['proponer_cambios', 'editar_borrador'])) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'No autorizado para registrar propuesta sobre este setlist.');
      ELSIF (v_payload->>'estado') IN ('aprobada', 'rechazada') THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La aprobación o rechazo de propuestas exige rpc_review_change_proposal en línea.');
      ELSIF EXISTS (SELECT 1 FROM public.change_proposals cp_other WHERE cp_other.id = v_entity_id AND cp_other.team_id <> p_team_id) THEN
        v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_auth', 'persisted', FALSE, 'error', 'La propuesta pertenece a otro equipo.');
      ELSE
        INSERT INTO public.change_proposals (id, setlist_id, team_id, revision_borrador_base, autor_membership_id, tipo_cambio, elemento_objetivo_tipo, elemento_objetivo_id, valor_anterior, valor_propuesto, comentario_autor, estado)
        VALUES (
          v_entity_id, v_setlist_id, p_team_id,
          (v_payload->>'revision_borrador_base')::INTEGER, v_membership.id,
          v_payload->>'tipo_cambio', v_payload->>'elemento_objetivo_tipo',
          NULLIF(v_payload->>'elemento_objetivo_id', '')::UUID,
          v_payload->'valor_anterior', v_payload->'valor_propuesto',
          NULLIF(pg_catalog.btrim(v_payload->>'comentario_autor'), ''), 'pendiente'
        )
        ON CONFLICT (id) DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;

        IF v_rows = 1 THEN
          IF v_payload ? 'event' THEN
            INSERT INTO public.proposal_decision_events (id, proposal_id, team_id, actor_membership_id, accion, estado_resultante, comentario, revision_borrador_momento)
            VALUES (((v_payload->'event')->>'id')::UUID, v_entity_id, p_team_id, v_membership.id, 'creada', 'pendiente', NULLIF((v_payload->'event')->>'comentario', ''), ((v_payload->'event')->>'revision_borrador_momento')::INTEGER)
            ON CONFLICT (id) DO NOTHING;
          END IF;
          v_audit_action := 'change_proposal_creada_sync';
          v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1);
        ELSE
          -- Verificar si el registro existente coincide exactamente y ya tuvo recibo confirmado
          SELECT * INTO v_existing_prop
          FROM public.change_proposals cp
          WHERE cp.id = v_entity_id AND cp.team_id = p_team_id;

          IF FOUND
             AND v_existing_prop.setlist_id = v_setlist_id
             AND v_existing_prop.autor_membership_id = v_membership.id
             AND v_existing_prop.tipo_cambio = v_payload->>'tipo_cambio'
             AND v_existing_prop.valor_propuesto IS NOT DISTINCT FROM (v_payload->'valor_propuesto')
             AND EXISTS (
               SELECT 1 FROM public.sync_operation_receipts prev_r
               WHERE prev_r.team_id = p_team_id
                 AND prev_r.entidad_tipo = 'change_proposal'
                 AND prev_r.entidad_id = v_entity_id
                 AND prev_r.outcome = 'applied'
                 AND COALESCE((prev_r.response_payload->>'persisted')::BOOLEAN, FALSE) = TRUE
             ) THEN
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'applied', 'persisted', TRUE, 'resulting_revision', 1, 'replayed', TRUE);
          ELSE
            v_result_item := pg_catalog.jsonb_build_object('operation_id', v_op_id, 'outcome', 'rejected_unsupported', 'persisted', FALSE, 'error', 'La propuesta ya existía con datos distintos o sin confirmación previa; no se realizó escritura.');
          END IF;
        END IF;
      END IF;

    -- ========================================================================
    -- 2K. CUALQUIER OTRA ENTIDAD U OPERACIÓN ONLINE-ONLY
    -- ========================================================================
    ELSE
      v_result_item := pg_catalog.jsonb_build_object(
        'operation_id', v_op_id,
        'outcome', 'rejected_unsupported',
        'persisted', FALSE,
        'error', pg_catalog.format('La sincronización por lotes no soporta "%s"; utiliza su operación dedicada en línea.', v_entity_type)
      );
    END IF;

    -- 3. Auditoría uniforme para toda operación persistida efectivamente
    IF v_audit_action IS NOT NULL AND COALESCE((v_result_item->>'persisted')::BOOLEAN, FALSE) = TRUE THEN
      INSERT INTO public.audit_logs (
        id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
      )
      VALUES (
        pg_catalog.gen_random_uuid(), p_team_id, v_user_id, v_membership.id, 'remoto',
        v_audit_action, v_entity_type, v_entity_id::TEXT,
        pg_catalog.jsonb_build_object(
          'operation_id', v_op_id,
          'operacion', v_operation,
          'revision_base', v_rev_base,
          'resulting_revision', v_result_item->'resulting_revision'
        )
      );
    END IF;

    -- 4. Recibo idempotente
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

    v_results := v_results || pg_catalog.jsonb_build_array(v_result_item);
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('results', v_results);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_push_batch(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_push_batch(UUID, JSONB) TO authenticated, service_role;

-- ============================================================================
-- 4. RESOLUCIÓN COMPLETA DE CONFLICTOS PARA TODAS LAS ENTIDADES CONFLICTABLE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_resolve_sync_conflict(
  p_conflict_id UUID,
  p_decision TEXT,
  p_merged_data JSONB DEFAULT NULL
)
RETURNS public.sync_conflicts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conf public.sync_conflicts;
  v_user_id UUID := private.current_app_user_id();
  v_membership_id UUID;
  v_target_data JSONB;
  v_arr_target JSONB;
  v_current_rev INTEGER;
  v_new_rev INTEGER;
  v_rows INTEGER;
  v_svc_estado TEXT;
  v_asg_estado TEXT;
  v_ann_estado TEXT;
  v_sl_estado TEXT;
  v_pm_owner UUID;
BEGIN
  IF p_decision NOT IN ('resuelto_local', 'resuelto_remoto', 'resuelto_fusionado') THEN
    RAISE EXCEPTION 'Decisión de conflicto inválida.';
  END IF;

  SELECT * INTO v_conf FROM public.sync_conflicts WHERE id = p_conflict_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflicto no encontrado.';
  END IF;

  IF NOT private.has_active_membership(v_conf.team_id) THEN
    RAISE EXCEPTION 'Acceso denegado: no posees membresía activa en este equipo.';
  END IF;

  v_membership_id := private.get_my_membership_id(v_conf.team_id);

  -- Autorización diferenciada por entidad (Administrador NO adquiere permisos de Director sobre setlists)
  IF v_conf.entidad_tipo = 'setlist' THEN
    IF NOT private.has_team_role(v_conf.team_id, ARRAY['director_musical']) THEN
      RAISE EXCEPTION 'Solo un Director musical activo puede resolver conflictos de setlists.';
    END IF;
  ELSIF v_conf.entidad_tipo = 'perfil_musical' THEN
    SELECT membership_id INTO v_pm_owner
    FROM public.perfiles_musicales
    WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id;
    IF NOT private.has_team_role(v_conf.team_id, ARRAY['administrador']) AND v_pm_owner IS DISTINCT FROM v_membership_id THEN
      RAISE EXCEPTION 'Solo el Administrador o el dueño del perfil musical puede resolver este conflicto.';
    END IF;
  ELSIF NOT private.has_team_role(v_conf.team_id, ARRAY['administrador', 'director_musical']) THEN
    RAISE EXCEPTION 'Solo Administrador o Director musical activo pueden resolver conflictos de esta entidad.';
  END IF;

  IF v_conf.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El conflicto ya fue resuelto anteriormente.';
  END IF;

  IF p_decision = 'resuelto_fusionado' AND (p_merged_data IS NULL OR pg_catalog.jsonb_typeof(p_merged_data) <> 'object') THEN
    RAISE EXCEPTION 'La decisión "resuelto_fusionado" requiere un objeto p_merged_data válido.';
  END IF;

  v_target_data := CASE
    WHEN p_decision = 'resuelto_local' THEN v_conf.datos_locales
    WHEN p_decision = 'resuelto_remoto' THEN v_conf.datos_remotos
    ELSE p_merged_data
  END;

  PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);

  -- 4A. SONG
  IF v_conf.entidad_tipo = 'song' THEN
    SELECT revision INTO v_current_rev FROM public.songs WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'La canción no existe o cambió nuevamente en el servidor (revisión actual %, esperada %).', v_current_rev, v_conf.revision_remota;
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      UPDATE public.songs
      SET titulo = CASE WHEN v_target_data ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'titulo') ELSE titulo END,
          artista = CASE WHEN v_target_data ? 'artista' THEN NULLIF(pg_catalog.btrim(v_target_data->>'artista'), '') ELSE artista END,
          autores = CASE WHEN v_target_data ? 'autores' THEN NULLIF(pg_catalog.btrim(v_target_data->>'autores'), '') ELSE autores END,
          tonalidad_original_raiz = CASE WHEN v_target_data ? 'tonalidad_original_raiz' THEN NULLIF(v_target_data->>'tonalidad_original_raiz', '') ELSE tonalidad_original_raiz END,
          tonalidad_original_modo = CASE WHEN v_target_data ? 'tonalidad_original_modo' THEN NULLIF(v_target_data->>'tonalidad_original_modo', '') ELSE tonalidad_original_modo END,
          bpm_original = CASE WHEN v_target_data ? 'bpm_original' THEN NULLIF(v_target_data->>'bpm_original', '')::INTEGER ELSE bpm_original END,
          compas_original = CASE WHEN v_target_data ? 'compas_original' THEN NULLIF(pg_catalog.btrim(v_target_data->>'compas_original'), '') ELSE compas_original END,
          notas_generales = CASE WHEN v_target_data ? 'notas_generales' THEN NULLIF(pg_catalog.btrim(v_target_data->>'notas_generales'), '') ELSE notas_generales END,
          activa = CASE WHEN v_target_data ? 'activa' THEN COALESCE((v_target_data->>'activa')::BOOLEAN, activa) ELSE activa END,
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en song.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4B. ARRANGEMENT (anidado o plano + sections)
  ELSIF v_conf.entidad_tipo = 'arrangement' THEN
    SELECT revision INTO v_current_rev FROM public.arrangements WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'El arreglo no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      v_arr_target := CASE
        WHEN pg_catalog.jsonb_typeof(v_target_data->'arrangement') = 'object' THEN v_target_data->'arrangement'
        ELSE v_target_data
      END;

      UPDATE public.arrangements
      SET nombre = COALESCE(NULLIF(pg_catalog.btrim(v_arr_target->>'nombre_arreglo'), ''), NULLIF(pg_catalog.btrim(v_arr_target->>'nombre'), ''), nombre),
          tonalidad_base_raiz = COALESCE(NULLIF(v_arr_target->>'tonalidad_base_raiz', ''), tonalidad_base_raiz),
          tonalidad_base_modo = COALESCE(NULLIF(v_arr_target->>'tonalidad_base_modo', ''), tonalidad_base_modo),
          preferencia_alteraciones = COALESCE(NULLIF(v_arr_target->>'preferencia_alteraciones', ''), preferencia_alteraciones),
          bpm_referencia = CASE WHEN v_arr_target ? 'bpm_referencia' THEN NULLIF(v_arr_target->>'bpm_referencia', '')::INTEGER ELSE bpm_referencia END,
          compas = CASE WHEN v_arr_target ? 'compas' THEN NULLIF(pg_catalog.btrim(v_arr_target->>'compas'), '') ELSE compas END,
          es_predeterminado = COALESCE((v_arr_target->>'es_predeterminado')::BOOLEAN, es_predeterminado),
          notas_musicales = CASE WHEN v_arr_target ? 'notas_musicales' THEN NULLIF(pg_catalog.btrim(v_arr_target->>'notas_musicales'), '') ELSE notas_musicales END,
          activo = COALESCE((v_arr_target->>'activo')::BOOLEAN, activo),
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en arrangement.'; END IF;

      IF (v_target_data ? 'sections') AND pg_catalog.jsonb_typeof(v_target_data->'sections') = 'array' THEN
        DELETE FROM public.song_sections WHERE arrangement_id = v_conf.entidad_id AND team_id = v_conf.team_id;

        INSERT INTO public.song_sections (id, arrangement_id, team_id, orden, tipo, nombre, indicaciones)
        SELECT
          COALESCE(NULLIF(sec->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
          v_conf.entidad_id,
          v_conf.team_id,
          s_ord::INTEGER,
          COALESCE(NULLIF(sec->>'tipo_seccion', ''), NULLIF(sec->>'tipo', ''), 'otro'),
          COALESCE(NULLIF(pg_catalog.btrim(sec->>'etiqueta_seccion'), ''), NULLIF(pg_catalog.btrim(sec->>'nombre'), ''), 'Sección'),
          NULLIF(pg_catalog.btrim(COALESCE(sec->>'indicaciones_seccion', sec->>'indicaciones')), '')
        FROM pg_catalog.jsonb_array_elements(v_target_data->'sections') WITH ORDINALITY AS s(sec, s_ord);

        INSERT INTO public.section_lines (id, section_id, team_id, orden, tipo_linea, texto_letra, compases_texto)
        SELECT
          COALESCE(NULLIF(ln->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
          s_db.id,
          v_conf.team_id,
          l_ord::INTEGER,
          COALESCE(NULLIF(ln->>'tipo_linea', ''), 'letra'),
          ln->>'texto_letra',
          ln->>'compases_texto'
        FROM pg_catalog.jsonb_array_elements(v_target_data->'sections') WITH ORDINALITY AS s(sec, s_ord)
        JOIN public.song_sections s_db ON s_db.arrangement_id = v_conf.entidad_id AND s_db.team_id = v_conf.team_id AND s_db.orden = s_ord::INTEGER
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord);

        INSERT INTO public.chord_placements (id, line_id, team_id, posicion_caracter, orden_en_linea, beat_posicion, raiz, calidad, extensiones, alteraciones, bajo_raiz, simbolo_display_override, notas_acorde)
        SELECT
          COALESCE(NULLIF(ch->>'id', '')::UUID, pg_catalog.gen_random_uuid()),
          l_db.id,
          v_conf.team_id,
          GREATEST(COALESCE((ch->>'posicion_caracter')::INTEGER, 0), 0),
          c_ord::INTEGER,
          NULLIF(ch->>'beat_posicion', '')::NUMERIC(6,2),
          ch->>'raiz',
          ch->>'calidad',
          NULLIF(ch->>'extensiones', ''),
          NULLIF(ch->>'alteraciones', ''),
          NULLIF(ch->>'bajo_raiz', ''),
          NULLIF(ch->>'simbolo_display_override', ''),
          NULLIF(ch->>'notas_acorde', '')
        FROM pg_catalog.jsonb_array_elements(v_target_data->'sections') WITH ORDINALITY AS s(sec, s_ord)
        JOIN public.song_sections s_db ON s_db.arrangement_id = v_conf.entidad_id AND s_db.team_id = v_conf.team_id AND s_db.orden = s_ord::INTEGER
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(sec->'lineas', sec->'lines', '[]'::jsonb)) WITH ORDINALITY AS l(ln, l_ord)
        JOIN public.section_lines l_db ON l_db.section_id = s_db.id AND l_db.team_id = v_conf.team_id AND l_db.orden = l_ord::INTEGER
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(ln->'acordes', ln->'chords', '[]'::jsonb)) WITH ORDINALITY AS c(ch, c_ord);
      END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4C. SETLIST (solo Director musical; nunca modifica version_vigente_id ni publica)
  ELSIF v_conf.entidad_tipo = 'setlist' THEN
    SELECT revision_borrador, estado INTO v_current_rev, v_sl_estado
    FROM public.setlists WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'El borrador del setlist no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      IF v_target_data->>'estado' = 'publicado' OR (v_target_data ? 'version_vigente_id' AND NULLIF(v_target_data->>'version_vigente_id', '') IS NOT NULL) THEN
        RAISE EXCEPTION 'No se puede publicar ni alterar version_vigente_id desde resolución de conflictos.';
      END IF;
      UPDATE public.setlists
      SET nombre = CASE WHEN v_target_data ? 'nombre' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'nombre', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'nombre') ELSE nombre END,
          descripcion = CASE WHEN v_target_data ? 'descripcion' THEN NULLIF(pg_catalog.btrim(v_target_data->>'descripcion'), '') ELSE descripcion END,
          estado = CASE WHEN v_sl_estado = 'publicado' THEN estado WHEN v_target_data ? 'estado' AND (v_target_data->>'estado') IN ('borrador', 'en_revision', 'archivado') THEN v_target_data->>'estado' ELSE estado END,
          revision_borrador = revision_borrador + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision_borrador INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en setlist.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4D. PERFIL_MUSICAL
  ELSIF v_conf.entidad_tipo = 'perfil_musical' THEN
    SELECT revision INTO v_current_rev FROM public.perfiles_musicales WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'El perfil musical no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      UPDATE public.perfiles_musicales
      SET instrumento = CASE WHEN v_target_data ? 'instrumento' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'instrumento', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'instrumento') ELSE instrumento END,
          habilidad_nivel = CASE WHEN v_target_data ? 'habilidad_nivel' THEN NULLIF(v_target_data->>'habilidad_nivel', '') ELSE habilidad_nivel END,
          funcion = CASE WHEN v_target_data ? 'funcion' THEN NULLIF(pg_catalog.btrim(v_target_data->>'funcion'), '') ELSE funcion END,
          es_principal = CASE WHEN v_target_data ? 'es_principal' THEN COALESCE((v_target_data->>'es_principal')::BOOLEAN, es_principal) ELSE es_principal END,
          notas = CASE WHEN v_target_data ? 'notas' THEN NULLIF(pg_catalog.btrim(v_target_data->>'notas'), '') ELSE notas END,
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en perfil_musical.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4E. SERVICE (todos los campos editables; protege servicios cancelados)
  ELSIF v_conf.entidad_tipo = 'service' THEN
    SELECT revision, estado INTO v_current_rev, v_svc_estado
    FROM public.services WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'El servicio no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      IF v_svc_estado = 'cancelado' OR v_target_data->>'estado' = 'cancelado' THEN
        RAISE EXCEPTION 'Un servicio cancelado no puede editarse ni cancelarse mediante resolución de conflictos.';
      END IF;
      IF NULLIF(v_target_data->>'responsable_membership_id', '') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.id = (v_target_data->>'responsable_membership_id')::UUID AND m.team_id = v_conf.team_id) THEN
        RAISE EXCEPTION 'El responsable seleccionado no pertenece al equipo.';
      END IF;
      UPDATE public.services
      SET tipo_evento = CASE WHEN v_target_data ? 'tipo_evento' THEN COALESCE(NULLIF(v_target_data->>'tipo_evento', ''), tipo_evento) ELSE tipo_evento END,
          titulo = CASE WHEN v_target_data ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'titulo') ELSE titulo END,
          fecha = CASE WHEN v_target_data ? 'fecha' THEN COALESCE(NULLIF(v_target_data->>'fecha', '')::DATE, fecha) ELSE fecha END,
          hora_inicio = CASE WHEN v_target_data ? 'hora_inicio' THEN COALESCE(NULLIF(v_target_data->>'hora_inicio', ''), hora_inicio) ELSE hora_inicio END,
          hora_fin = CASE WHEN v_target_data ? 'hora_fin' THEN NULLIF(pg_catalog.btrim(v_target_data->>'hora_fin'), '') ELSE hora_fin END,
          ubicacion = CASE WHEN v_target_data ? 'ubicacion' THEN NULLIF(pg_catalog.btrim(v_target_data->>'ubicacion'), '') ELSE ubicacion END,
          responsable_membership_id = CASE WHEN v_target_data ? 'responsable_membership_id' THEN NULLIF(v_target_data->>'responsable_membership_id', '')::UUID ELSE responsable_membership_id END,
          setlist_id = CASE WHEN v_target_data ? 'setlist_id' THEN NULLIF(v_target_data->>'setlist_id', '')::UUID ELSE setlist_id END,
          setlist_version_id = CASE WHEN v_target_data ? 'setlist_version_id' THEN NULLIF(v_target_data->>'setlist_version_id', '')::UUID ELSE setlist_version_id END,
          funciones_requeridas = CASE WHEN v_target_data ? 'funciones_requeridas' AND pg_catalog.jsonb_typeof(v_target_data->'funciones_requeridas') = 'array' THEN v_target_data->'funciones_requeridas' ELSE funciones_requeridas END,
          estado = CASE WHEN v_target_data ? 'estado' AND (v_target_data->>'estado') IN ('planificado', 'confirmado', 'en_curso', 'finalizado') THEN v_target_data->>'estado' ELSE estado END,
          descripcion = CASE WHEN v_target_data ? 'descripcion' THEN NULLIF(pg_catalog.btrim(v_target_data->>'descripcion'), '') ELSE descripcion END,
          notas = CASE WHEN v_target_data ? 'notas' THEN NULLIF(pg_catalog.btrim(v_target_data->>'notas'), '') ELSE notas END,
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id AND estado <> 'cancelado'
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en service.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4F. ASSIGNMENT
  ELSIF v_conf.entidad_tipo = 'assignment' THEN
    SELECT a.revision, a.estado, s.estado
    INTO v_current_rev, v_asg_estado, v_svc_estado
    FROM public.assignments a
    JOIN public.services s ON s.id = a.service_id AND s.team_id = a.team_id
    WHERE a.id = v_conf.entidad_id AND a.team_id = v_conf.team_id
    FOR UPDATE OF a;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'La asignación no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      IF v_svc_estado = 'cancelado' THEN
        RAISE EXCEPTION 'No se puede modificar una asignación perteneciente a un servicio cancelado.';
      END IF;
      UPDATE public.assignments
      SET funcion_musical = CASE WHEN v_target_data ? 'funcion_musical' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'funcion_musical', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'funcion_musical') ELSE funcion_musical END,
          estado = CASE WHEN v_target_data ? 'estado' AND (v_target_data->>'estado') IN ('pendiente', 'aceptada', 'rechazada', 'tentativa', 'cancelada_admin') THEN v_target_data->>'estado' ELSE estado END,
          notas = CASE WHEN v_target_data ? 'notas' THEN NULLIF(pg_catalog.btrim(v_target_data->>'notas'), '') ELSE notas END,
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en assignment.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  -- 4G. ANNOUNCEMENT (todos los campos; bloquea desarchivar)
  ELSIF v_conf.entidad_tipo = 'announcement' THEN
    SELECT revision, estado INTO v_current_rev, v_ann_estado
    FROM public.announcements WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id FOR UPDATE;
    IF NOT FOUND OR v_current_rev <> v_conf.revision_remota THEN
      RAISE EXCEPTION 'El anuncio no existe o su revisión cambió en el servidor.';
    END IF;
    IF p_decision <> 'resuelto_remoto' THEN
      IF v_ann_estado = 'archivado' AND COALESCE(v_target_data->>'estado', 'archivado') <> 'archivado' THEN
        RAISE EXCEPTION 'Un anuncio archivado no puede restaurarse desde resolución de conflictos.';
      END IF;
      IF NULLIF(v_target_data->>'service_id', '') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.services s WHERE s.id = (v_target_data->>'service_id')::UUID AND s.team_id = v_conf.team_id) THEN
        RAISE EXCEPTION 'El servicio vinculado al anuncio no pertenece al equipo.';
      END IF;
      UPDATE public.announcements
      SET service_id = CASE WHEN v_target_data ? 'service_id' THEN NULLIF(v_target_data->>'service_id', '')::UUID ELSE service_id END,
          titulo = CASE WHEN v_target_data ? 'titulo' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'titulo', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'titulo') ELSE titulo END,
          contenido = CASE WHEN v_target_data ? 'contenido' AND pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_target_data->>'contenido', ''))) > 0 THEN pg_catalog.btrim(v_target_data->>'contenido') ELSE contenido END,
          prioridad = CASE WHEN v_target_data ? 'prioridad' THEN COALESCE(NULLIF(v_target_data->>'prioridad', ''), prioridad) ELSE prioridad END,
          estado = CASE WHEN v_target_data ? 'estado' AND (v_target_data->>'estado') IN ('borrador', 'activo', 'archivado') THEN v_target_data->>'estado' ELSE estado END,
          visible_desde = CASE WHEN v_target_data ? 'visible_desde' THEN COALESCE(NULLIF(v_target_data->>'visible_desde', '')::TIMESTAMPTZ, visible_desde) ELSE visible_desde END,
          visible_hasta = CASE WHEN v_target_data ? 'visible_hasta' THEN NULLIF(v_target_data->>'visible_hasta', '')::TIMESTAMPTZ ELSE visible_hasta END,
          activo = CASE WHEN v_target_data ? 'activo' THEN COALESCE((v_target_data->>'activo')::BOOLEAN, activo) ELSE activo END,
          revision = revision + 1
      WHERE id = v_conf.entidad_id AND team_id = v_conf.team_id
      RETURNING revision INTO v_new_rev;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN RAISE EXCEPTION 'Fallo al persistir resolución en announcement.'; END IF;
    ELSE
      v_new_rev := v_current_rev;
    END IF;

  ELSE
    RAISE EXCEPTION 'La resolución segura de conflictos para "%" no está soportada; el conflicto permanece pendiente.', v_conf.entidad_tipo;
  END IF;

  UPDATE public.sync_conflicts
  SET estado = p_decision,
      resuelto_por_membership_id = v_membership_id,
      resuelto_en = pg_catalog.now()
  WHERE id = v_conf.id
  RETURNING * INTO v_conf;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_conf.team_id, v_user_id, v_membership_id, 'remoto',
    'conflicto_resuelto', 'sync_conflict', v_conf.id::TEXT,
    pg_catalog.jsonb_build_object(
      'decision', p_decision,
      'entidad_tipo', v_conf.entidad_tipo,
      'entidad_id', v_conf.entidad_id,
      'revision_resultante', v_new_rev,
      'datos_aplicados', v_target_data
    )
  );

  RETURN v_conf;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_resolve_sync_conflict(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_sync_conflict(UUID, TEXT, JSONB) TO authenticated, service_role;
