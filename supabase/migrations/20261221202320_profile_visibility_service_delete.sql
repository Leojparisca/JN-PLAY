-- Profile photos remain private to the owner and active teammates.
DROP POLICY IF EXISTS profile_photo_select ON storage.objects;
CREATE POLICY profile_photo_select ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'profile-photos' AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text OR EXISTS (
      SELECT 1 FROM public.users u JOIN public.memberships m ON m.user_id = u.id
      WHERE u.auth_user_id::text = (storage.foldername(name))[1]
        AND m.estado = 'activa' AND private.has_active_membership(m.team_id)
    )
  )
);

ALTER TABLE public.sync_deletions DROP CONSTRAINT sync_deletions_entidad_tipo_check;
ALTER TABLE public.sync_deletions ADD CONSTRAINT sync_deletions_entidad_tipo_check
  CHECK (entidad_tipo IN ('song','setlist','service'));

-- All callers go through the batch RPC, including permission and revision checks.
CREATE FUNCTION private.sync_delete_service(p_team uuid, p_op jsonb) RETURNS jsonb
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
    INSERT INTO public.audit_logs(team_id,actor_user_id,actor_membership_id,origen_evento,accion,entidad_tipo,entidad_id,contexto)
    VALUES(p_team,v_user,v_member,'remoto','service_eliminado_permanente','service',v_id::text,
      pg_catalog.jsonb_build_object('operation_id',v_op,'revision_base',v_base,'titulo',v_service.titulo));
    v_result := pg_catalog.jsonb_build_object('operation_id',v_op,'outcome','applied','persisted',true,'resulting_revision',v_base);
  END IF;
  INSERT INTO public.sync_operation_receipts(team_id,idempotency_key,operation_id,entidad_tipo,entidad_id,actor_user_id,outcome,resulting_revision,conflict_id,response_payload)
  VALUES(p_team,v_key,v_op,'service',v_id,v_user,v_result->>'outcome',(v_result->>'resulting_revision')::integer,v_conflict,v_result);
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION private.sync_delete_service(uuid,jsonb) FROM PUBLIC,anon,authenticated;

ALTER FUNCTION public.rpc_sync_push_batch(uuid,jsonb) RENAME TO rpc_sync_push_batch_before_service_delete;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch_before_service_delete(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.rpc_sync_push_batch(p_team_id uuid,p_operations jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE op jsonb; result jsonb; results jsonb := '[]'::jsonb;
BEGIN
  IF p_operations IS NULL OR pg_catalog.jsonb_typeof(p_operations) <> 'array' THEN
    RAISE EXCEPTION 'p_operations debe ser un arreglo';
  END IF;
  FOR op IN SELECT * FROM pg_catalog.jsonb_array_elements(p_operations) LOOP
    IF op->>'entidad_tipo'='service' AND op->>'operacion'='permanent_delete' THEN
      result := pg_catalog.jsonb_build_array(private.sync_delete_service(p_team_id,op));
    ELSIF op->>'entidad_tipo'='service' AND EXISTS (
      SELECT 1 FROM public.sync_deletions WHERE team_id=p_team_id AND entidad_tipo='service' AND entidad_id=(op->>'entidad_id')::uuid
    ) THEN
      result := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('operation_id',op->>'id',
        'outcome','rejected_unsupported','persisted',false,'error','El servicio fue eliminado permanentemente.'));
    ELSE
      result := public.rpc_sync_push_batch_before_service_delete(p_team_id,pg_catalog.jsonb_build_array(op))->'results';
    END IF;
    results := results || result;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('results',results);
END $$;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_push_batch(uuid,jsonb) TO authenticated,service_role;
-- rpc_sync_pull_changes already returns all team tombstones from sync_deletions.
