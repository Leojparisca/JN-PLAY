-- Local database only. All fixtures and changes are rolled back.
BEGIN;
DO $$
DECLARE
  team uuid := gen_random_uuid(); other_team uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid(); leader_user uuid := gen_random_uuid(); member_user uuid := gen_random_uuid(); director_user uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid(); leader_id uuid := gen_random_uuid(); member_id uuid := gen_random_uuid(); director_id uuid := gen_random_uuid();
  rehearsal uuid := gen_random_uuid(); service uuid := gen_random_uuid(); song uuid := gen_random_uuid(); arrangement uuid := gen_random_uuid();
  setlist uuid := gen_random_uuid(); version uuid := gen_random_uuid(); attendance_id uuid := gen_random_uuid(); check_id uuid := gen_random_uuid(); proposal uuid := gen_random_uuid();
  op jsonb; res jsonb; op_id uuid; conflict_id uuid; original_assignment uuid; replacement_id uuid; announcement uuid;
BEGIN
  PERFORM set_config('jnplay.trusted_rpc','1',true);
  INSERT INTO auth.users(id,email) VALUES (admin_user,admin_user::text||'@example.test'),(leader_user,leader_user::text||'@example.test'),
    (member_user,member_user::text||'@example.test'),(director_user,director_user::text||'@example.test');
  INSERT INTO public.users(id,auth_user_id,nombre) VALUES (admin_user,admin_user,'Admin'),(leader_user,leader_user,'Líder'),
    (member_user,member_user,'Integrante'),(director_user,director_user,'Director');
  INSERT INTO public.teams(id,nombre) VALUES(team,'Equipo prueba'),(other_team,'Otro equipo');
  INSERT INTO public.memberships(id,user_id,team_id,rol,estado,origen) VALUES
    (admin_id,admin_user,team,'administrador','activa','creador'),(leader_id,leader_user,team,'lider','activa','invitacion'),
    (member_id,member_user,team,'integrante','activa','invitacion'),(director_id,director_user,team,'director_musical','activa','invitacion');
  INSERT INTO public.songs(id,team_id,titulo) VALUES(song,team,'Canción');
  INSERT INTO public.arrangements(id,song_id,team_id,nombre,tonalidad_base_raiz,tonalidad_base_modo) VALUES(arrangement,song,team,'Base','C','mayor');
  INSERT INTO public.setlists(id,team_id,nombre) VALUES(setlist,team,'Repertorio');
  INSERT INTO public.setlist_versions(id,setlist_id,team_id,numero_version,snapshot_completo) VALUES(version,setlist,team,1,'{}');
  INSERT INTO public.setlist_version_items(id,setlist_version_id,setlist_id,team_id,song_id,arrangement_id,posicion,tonalidad_raiz,tonalidad_modo,snapshot_contenido_musical)
    VALUES(gen_random_uuid(),version,setlist,team,song,arrangement,1,'C','mayor','{}');
  INSERT INTO public.services(id,team_id,tipo_evento,titulo,fecha,hora_inicio,setlist_id,setlist_version_id) VALUES
    (rehearsal,team,'ensayo','Ensayo',CURRENT_DATE,'10:00',NULL,NULL),(service,team,'servicio','Servicio',CURRENT_DATE,'12:00',setlist,version);
  original_assignment := gen_random_uuid();
  INSERT INTO public.assignments(id,service_id,team_id,membership_id,funcion_musical) VALUES(original_assignment,service,team,member_id,'Piano');
  PERFORM set_config('jnplay.trusted_rpc','0',true);

  op_id := gen_random_uuid();
  op := jsonb_build_object('id',op_id,'entidad_tipo','rehearsal_attendance','entidad_id',attendance_id,'operacion','create','revision_base',0,
    'payload',jsonb_build_object('service_id',rehearsal,'membership_id',member_id,'estado','presente'));
  PERFORM set_config('request.jwt.claim.sub',director_user::text,true);
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'rejected_auth' THEN RAISE EXCEPTION 'Director pudo registrar asistencia: %',res; END IF;
  op := jsonb_set(op,'{id}',to_jsonb(gen_random_uuid()));
  PERFORM set_config('request.jwt.claim.sub',leader_user::text,true);
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' THEN RAISE EXCEPTION 'Líder no pudo registrar asistencia: %',res; END IF;
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'replayed'<>'true' THEN RAISE EXCEPTION 'Falta idempotencia: %',res; END IF;

  op := jsonb_build_object('id',gen_random_uuid(),'entidad_tipo','monthly_schedule_proposal','entidad_id',proposal,'operacion','create','revision_base',0,
    'payload',jsonb_build_object('mes_iso',to_char(CURRENT_DATE,'YYYY-MM'),'estado','publicada'));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'rejected_auth' THEN RAISE EXCEPTION 'Líder publicó propuesta: %',res; END IF;
  PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
  op := jsonb_set(op,'{id}',to_jsonb(gen_random_uuid()));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' THEN RAISE EXCEPTION 'No se publicó propuesta: %',res; END IF;
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF (SELECT count(*) FROM public.notifications WHERE team_id=team AND clave_idempotencia LIKE 'monthly-proposal:%')<>1 THEN
    RAISE EXCEPTION 'Notificación mensual duplicada'; END IF;

  INSERT INTO public.rehearsal_attendance(id,team_id,service_id,membership_id,estado,registrado_por)
    VALUES(gen_random_uuid(),team,rehearsal,leader_id,'tardanza',admin_id);
  PERFORM set_config('request.jwt.claim.sub',member_user::text,true);
  op := jsonb_build_object('id',gen_random_uuid(),'entidad_tipo','song_practice_check','entidad_id',check_id,'operacion','create','revision_base',0,
    'payload',jsonb_build_object('service_id',service,'song_id',song,'membership_id',member_id,'practicada',true));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' THEN RAISE EXCEPTION 'No se guardó práctica: %',res; END IF;
  IF (SELECT count(*) FROM public.notifications WHERE team_id=team AND membership_id=member_id AND titulo='Repertorio listo')<>1 THEN
    RAISE EXCEPTION 'Falta aviso de repertorio'; END IF;
  op := jsonb_set(op,'{id}',to_jsonb(gen_random_uuid()));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'conflict' THEN RAISE EXCEPTION 'Falta conflicto de revisión: %',res; END IF;
  conflict_id := (res->'results'->0->>'conflict_id')::uuid;
  PERFORM public.rpc_resolve_sync_conflict(conflict_id,'resuelto_remoto',NULL);
  res := public.rpc_sync_pull_changes(team,0);
  IF jsonb_array_length(res->'song_practice_checks')<>1 OR jsonb_array_length(res->'rehearsal_attendance')<>1
    OR res->'rehearsal_attendance'->0->>'membership_id'<>member_id::text THEN
    RAISE EXCEPTION 'Visibilidad incorrecta para integrante'; END IF;
  IF EXISTS(SELECT 1 FROM public.notifications WHERE team_id=other_team) THEN RAISE EXCEPTION 'Aviso a otro equipo'; END IF;
  PERFORM public.rpc_emit_team_insights(team,jsonb_build_array(jsonb_build_object('kind','quick_response','subject',to_char(CURRENT_DATE,'YYYY-MM'))));
  PERFORM public.rpc_emit_team_insights(team,jsonb_build_array(
    jsonb_build_object('kind','practice','subject',service),jsonb_build_object('kind','confirm','subject',service),
    jsonb_build_object('kind','consistency','subject',to_char(CURRENT_DATE,'YYYY-MM')),
    jsonb_build_object('kind','support','subject',to_char(CURRENT_DATE,'YYYY-MM'))));
  PERFORM public.rpc_emit_team_insights(team,jsonb_build_array(jsonb_build_object('kind','confirm','subject',service)));
  IF (SELECT count(*) FROM public.notifications WHERE team_id=team AND membership_id=member_id
    AND clave_idempotencia='insight:'||team||':'||member_id||':confirm:'||service)<>1 THEN
    RAISE EXCEPTION 'El aviso de confirmación no es idempotente'; END IF;
  PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
  PERFORM public.rpc_emit_team_insights(team,jsonb_build_array(
    jsonb_build_object('kind','vacancy','subject',service),
    jsonb_build_object('kind','overload','subject',to_char(CURRENT_DATE,'YYYY-MM')||':'||member_id),
    jsonb_build_object('kind','rotation','subject',to_char(CURRENT_DATE,'YYYY-MM')||':'||member_id)));
  PERFORM set_config('request.jwt.claim.sub',member_user::text,true);
  op := jsonb_build_object('id',gen_random_uuid(),'entidad_tipo','participation','entidad_id',gen_random_uuid(),'operacion','create','revision_base',0,
    'payload',jsonb_build_object('assignment_id',original_assignment,'service_id',service,'membership_id',member_id,'respuesta','rechazado'));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' THEN RAISE EXCEPTION 'No se registró rechazo: %',res; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.notifications WHERE team_id=team AND membership_id=admin_id AND titulo='Necesita reemplazo en Piano') THEN
    RAISE EXCEPTION 'Falta aviso de rechazo'; END IF;
  PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
  replacement_id := gen_random_uuid();
  op := jsonb_build_object('id',gen_random_uuid(),'entidad_tipo','assignment','entidad_id',replacement_id,'operacion','create','revision_base',0,
    'payload',jsonb_build_object('service_id',service,'membership_id',leader_id,'funcion_musical','Piano','reemplaza_a_assignment_id',original_assignment));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' OR NOT EXISTS(SELECT 1 FROM public.assignments WHERE id=replacement_id AND reemplaza_a_assignment_id=original_assignment) THEN
    RAISE EXCEPTION 'No se vinculó reemplazo: %',res; END IF;
  announcement := gen_random_uuid();
  op := jsonb_build_object('id',gen_random_uuid(),'entidad_tipo','announcement','entidad_id',announcement,'operacion','create','revision_base',0,
    'payload',jsonb_build_object('titulo','Ensayo del viernes','contenido','Traer partituras para el ensayo.',
      'categoria','ensayo','prioridad','normal','estado','activo','visible_desde',now()));
  res := public.rpc_sync_push_batch(team,jsonb_build_array(op));
  IF res->'results'->0->>'outcome'<>'applied' OR NOT EXISTS(SELECT 1 FROM public.announcements WHERE id=announcement AND categoria='ensayo') THEN
    RAISE EXCEPTION 'No se guardó categoría: %',res; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.notifications WHERE team_id=team AND referencia_id=announcement AND mensaje='Traer partituras para el ensayo.') THEN
    RAISE EXCEPTION 'El anuncio no tiene mensaje contextual'; END IF;
  PERFORM set_config('request.jwt.claim.sub',member_user::text,true);
  PERFORM public.rpc_ack_announcement(team,announcement,1);
  PERFORM public.rpc_ack_announcement(team,announcement,1);
  IF (SELECT count(*) FROM public.announcement_reads WHERE announcement_id=announcement AND membership_id=member_id)<>1 THEN
    RAISE EXCEPTION 'Confirmación duplicada'; END IF;
END $$;
ROLLBACK;
