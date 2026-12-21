-- Run as a database administrator on a test project. All fixtures are rolled back.
DO $$
DECLARE
  admin_auth uuid := gen_random_uuid();
  member_auth uuid := gen_random_uuid();
  outsider_auth uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  member_user uuid := gen_random_uuid();
  outsider_user uuid := gen_random_uuid();
  team uuid := gen_random_uuid();
  other_team uuid := gen_random_uuid();
  sl uuid := gen_random_uuid();
  song uuid := gen_random_uuid();
  arrangement uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  next_version uuid := gen_random_uuid();
  snapshot jsonb;
  items jsonb;
  result jsonb;
  published public.setlist_versions;
BEGIN
  BEGIN
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
      (admin_auth,admin_auth::text || '@example.invalid',now()),
      (member_auth,member_auth::text || '@example.invalid',now()),
      (outsider_auth,outsider_auth::text || '@example.invalid',now());
    INSERT INTO public.users(id,auth_user_id,nombre) VALUES
      (admin_user,admin_auth,'Test admin'), (member_user,member_auth,'Test member'),
      (outsider_user,outsider_auth,'Test outsider');
    INSERT INTO public.teams(id,nombre,created_by) VALUES
      (team,'Test setlists',admin_user),(other_team,'Other test team',outsider_user);
    INSERT INTO public.memberships(id,user_id,team_id,rol,estado,origen) VALUES
      (gen_random_uuid(),admin_user,team,'administrador','activa','creador'),
      (gen_random_uuid(),member_user,team,'integrante','activa','invitacion'),
      (gen_random_uuid(),outsider_user,other_team,'integrante','activa','invitacion');
    INSERT INTO public.songs(id,team_id,titulo) VALUES (song,team,'Test song');
    INSERT INTO public.arrangements(id,song_id,team_id,nombre,tonalidad_base_raiz,tonalidad_base_modo)
      VALUES (arrangement,song,team,'Test arrangement','C','mayor');
    PERFORM set_config('request.jwt.claim.sub',admin_auth::text,true);
    result := public.rpc_sync_push_batch(team,jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'entidad_tipo','setlist','entidad_id',sl,'operacion','create',
      'revision_base',0,'payload',jsonb_build_object('nombre','Test setlist','estado','borrador'))));
    IF result->'results'->0->>'outcome' IS DISTINCT FROM 'applied' THEN
      RAISE EXCEPTION 'Admin create failed: %',result;
    END IF;
    result := public.rpc_sync_push_batch(team,jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'entidad_tipo','setlist','entidad_id',sl,'operacion','update',
      'revision_base',1,'payload',jsonb_build_object('action','add_item','item',
        jsonb_build_object('id',gen_random_uuid(),'song_id',song,'arrangement_id',arrangement,
          'tonalidad_raiz','C','tonalidad_modo','mayor')))));
    IF result->'results'->0->>'outcome' IS DISTINCT FROM 'applied' THEN
      RAISE EXCEPTION 'Admin edit failed: %',result;
    END IF;
    IF EXISTS (SELECT 1 FROM public.notifications WHERE team_id=team AND referencia_id=sl) THEN
      RAISE EXCEPTION 'Draft generated notification';
    END IF;
    snapshot := jsonb_build_object('setlist_id',sl,'team_id',team,'nombre','Test setlist',
      'revision_borrador_origen',2,'items_count',1);
    items := jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'song_id',song,
      'arrangement_id',arrangement,'posicion',0,'tonalidad_raiz','C','tonalidad_modo','mayor',
      'snapshot_contenido_musical',jsonb_build_object('song_id',song)));
    published := public.rpc_publish_setlist_version(sl,version_id,snapshot,items);
    IF published.id <> version_id THEN RAISE EXCEPTION 'Publication failed'; END IF;
    PERFORM public.rpc_publish_setlist_version(sl,version_id,snapshot,items);
    IF (SELECT count(*) FROM public.notifications WHERE team_id=team AND referencia_id=version_id) <> 1 THEN
      RAISE EXCEPTION 'Duplicate or missing notification';
    END IF;
    snapshot := jsonb_set(snapshot,'{revision_borrador_origen}','3');
    items := jsonb_set(items,'{0,id}',to_jsonb(gen_random_uuid()));
    PERFORM public.rpc_publish_setlist_version(sl,next_version,snapshot,items);
    IF (SELECT count(*) FROM public.notifications WHERE team_id=team AND referencia_id=next_version) <> 1 THEN
      RAISE EXCEPTION 'Missing update notification';
    END IF;
    PERFORM set_config('request.jwt.claim.sub',member_auth::text,true);
    result := public.rpc_sync_push_batch(team,jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'entidad_tipo','setlist','entidad_id',gen_random_uuid(),
      'operacion','create','revision_base',0,'payload',jsonb_build_object('nombre','Denied'))));
    IF result->'results'->0->>'outcome' IS DISTINCT FROM 'rejected_auth' THEN
      RAISE EXCEPTION 'Member created setlist without authorization';
    END IF;
    result := public.rpc_sync_pull_changes(team,0);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'setlist_versions') v
      WHERE v->'version'->>'id'=next_version::text) THEN RAISE EXCEPTION 'Member cannot sync version'; END IF;
    BEGIN
      PERFORM public.rpc_publish_setlist_version(sl,gen_random_uuid(),snapshot,items);
      RAISE EXCEPTION 'Member published without authorization';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Member published without authorization' THEN RAISE; END IF;
    END;
    PERFORM set_config('request.jwt.claim.sub',outsider_auth::text,true);
    BEGIN
      PERFORM public.rpc_sync_pull_changes(team,0);
      RAISE EXCEPTION 'Outsider accessed team';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Outsider accessed team' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='Rollback test fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    NULL;
  END;
END;
$$;
