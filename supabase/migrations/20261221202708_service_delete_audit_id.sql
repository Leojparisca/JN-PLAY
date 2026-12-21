CREATE OR REPLACE FUNCTION private.sync_delete_service(p_team uuid, p_op jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := private.current_app_user_id();
  v_member uuid := private.get_my_membership_id(p_team);
  v_id uuid := (p_op->>'entidad_id')::uuid;
  v_op uuid := (p_op->>'id')::uuid;
  v_key text := COALESCE(NULLIF(p_op->>'clave_idempotencia',''),p_op->>'id');
  v_base integer := COALESCE((p_op->>'revision_base')::integer,0);
  v_service public.services;
  v_receipt public.sync_operation_receipts;
  v_result jsonb;
  v_conflict uuid;
BEGIN
  IF NOT private.has_team_role(p_team, ARRAY['administrador','director_musical']) THEN
    RETURN pg_catalog.jsonb_build_object('operation_id',v_op,'outcome','rejected_auth','persisted',false,'error','Tu rol no permite eliminar servicios.');
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_team::text || ':' || v_key,0));
  SELECT * INTO v_receipt FROM public.sync_operation_receipts WHERE team_id=p_team AND idempotency_key=v_key;
  IF FOUND THEN
    IF v_receipt.entidad_tipo <> 'service' OR v_receipt.entidad_id <> v_id THEN
      RAISE EXCEPTION 'Clave de idempotencia inválida';
    END IF;
    RETURN v_receipt.response_payload || pg_catalog.jsonb_build_object('replayed',true);
  END IF;
  SELECT * INTO v_service FROM public.services WHERE id=v_id AND team_id=p_team FOR UPDATE;
  IF NOT FOUND THEN
    v_result := pg_catalog.jsonb_build_object('operation_id',v_op,'outcome','rejected_unsupported','persisted',false,'error','El servicio ya no existe en el equipo.');
  ELSIF v_service.revision <> v_base THEN
    v_conflict := pg_catalog.gen_random_uuid();
    INSERT INTO public.sync_conflicts(id,pending_operation_id,team_id,entidad_tipo,entidad_id,actor_membership_id,revision_base,revision_remota,datos_locales,datos_remotos,estado)
    VALUES(v_conflict,v_op,p_team,'service',v_id,v_member,v_base,v_service.revision,COALESCE(p_op->'payload','{}'::jsonb),pg_catalog.to_jsonb(v_service),'pendiente');
    v_result := pg_catalog.jsonb_build_object('operation_id',v_op,'outcome','conflict','persisted',false,'conflict_id',v_conflict,'revision_remota',v_service.revision);
  ELSE
    UPDATE public.announcements SET service_id=NULL WHERE team_id=p_team AND service_id=v_id;
    DELETE FROM public.rehearsal_attendance WHERE team_id=p_team AND service_id=v_id;
    DELETE FROM public.song_practice_checks WHERE team_id=p_team AND service_id=v_id;
    DELETE FROM public.participations WHERE team_id=p_team AND service_id=v_id;
    UPDATE public.assignments SET reemplaza_a_assignment_id=NULL
      WHERE team_id=p_team AND reemplaza_a_assignment_id IN (SELECT id FROM public.assignments WHERE team_id=p_team AND service_id=v_id);
    DELETE FROM public.assignments WHERE team_id=p_team AND service_id=v_id;
    DELETE FROM public.services WHERE id=v_id AND team_id=p_team;
    INSERT INTO public.sync_deletions(team_id,entidad_tipo,entidad_id,deleted_by)
    VALUES(p_team,'service',v_id,v_user)
    ON CONFLICT (team_id,entidad_tipo,entidad_id) DO UPDATE SET deleted_by=EXCLUDED.deleted_by,
      deleted_at=pg_catalog.now(),sync_cursor=pg_catalog.nextval('public.sync_change_seq');
    INSERT INTO public.audit_logs(id,team_id,actor_user_id,actor_membership_id,origen_evento,accion,entidad_tipo,entidad_id,contexto)
    VALUES(pg_catalog.gen_random_uuid(),p_team,v_user,v_member,'remoto','service_eliminado_permanente','service',v_id::text,
      pg_catalog.jsonb_build_object('operation_id',v_op,'revision_base',v_base,'titulo',v_service.titulo));
    v_result := pg_catalog.jsonb_build_object('operation_id',v_op,'outcome','applied','persisted',true,'resulting_revision',v_base);
  END IF;
  INSERT INTO public.sync_operation_receipts(team_id,idempotency_key,operation_id,entidad_tipo,entidad_id,actor_user_id,outcome,resulting_revision,conflict_id,response_payload)
  VALUES(p_team,v_key,v_op,'service',v_id,v_user,v_result->>'outcome',(v_result->>'resulting_revision')::integer,v_conflict,v_result);
  RETURN v_result;
END $$;
