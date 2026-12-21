ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS categoria text NOT NULL DEFAULT 'general'
  CHECK (categoria IN ('general','ensayo','uniforme','urgente'));
ALTER TABLE public.announcements ADD CONSTRAINT announcements_id_team_unique UNIQUE(id,team_id);

CREATE TABLE public.announcement_reads (
  announcement_id uuid NOT NULL, team_id uuid NOT NULL, membership_id uuid NOT NULL,
  revision integer NOT NULL, read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id,membership_id,revision),
  FOREIGN KEY (announcement_id,team_id) REFERENCES public.announcements(id,team_id),
  FOREIGN KEY (membership_id,team_id) REFERENCES public.memberships(id,team_id)
);
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY announcement_reads_select ON public.announcement_reads FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id) AND (membership_id=private.get_my_membership_id(team_id)
    OR private.has_team_role(team_id,ARRAY['administrador','lider','director_musical'])));
GRANT SELECT ON public.announcement_reads TO authenticated;
CREATE FUNCTION public.rpc_ack_announcement(p_team_id uuid,p_announcement_id uuid,p_revision integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid := private.get_my_membership_id(p_team_id);
BEGIN
  IF me IS NULL OR NOT private.has_active_membership(p_team_id) OR NOT EXISTS (
    SELECT 1 FROM public.announcements WHERE id=p_announcement_id AND team_id=p_team_id
      AND revision=p_revision AND activo AND estado='activo' AND visible_desde<=pg_catalog.now()
      AND (visible_hasta IS NULL OR visible_hasta>pg_catalog.now())
  ) THEN RAISE EXCEPTION 'Anuncio no disponible'; END IF;
  INSERT INTO public.announcement_reads(announcement_id,team_id,membership_id,revision)
    SELECT id,p_team_id,me,revision FROM public.announcements WHERE id=p_announcement_id AND team_id=p_team_id
    ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.rpc_ack_announcement(uuid,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ack_announcement(uuid,uuid,integer) TO authenticated,service_role;

ALTER FUNCTION public.rpc_sync_push_batch(uuid,jsonb) RENAME TO rpc_sync_push_batch_activity;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch_activity(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.rpc_sync_push_batch(p_team_id uuid,p_operations jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE op jsonb; response jsonb; results jsonb := '[]'; cat text;
BEGIN
  IF pg_catalog.jsonb_typeof(p_operations) <> 'array' THEN RAISE EXCEPTION 'Operaciones inválidas'; END IF;
  FOR op IN SELECT * FROM pg_catalog.jsonb_array_elements(p_operations) LOOP
    response := public.rpc_sync_push_batch_activity(p_team_id,pg_catalog.jsonb_build_array(op));
    cat := op->'payload'->>'categoria';
    IF op->>'entidad_tipo'='announcement' AND response->'results'->0->>'outcome'='applied'
      AND COALESCE(response->'results'->0->>'replayed','false')<>'true'
      AND cat IN ('general','ensayo','uniforme','urgente') THEN
      UPDATE public.announcements SET categoria=cat WHERE id=(op->>'entidad_id')::uuid AND team_id=p_team_id
        AND categoria IS DISTINCT FROM cat;
    END IF;
    results := results || (response->'results');
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('results',results);
END $$;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_push_batch(uuid,jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION private.notify_team_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE recipient uuid; heading text; body text; kind text; ref_type text; ref_id uuid; event_key text;
  service_title text; service_date date; list_name text;
BEGIN
  IF TG_TABLE_NAME='assignments' THEN
    IF TG_OP='UPDATE' AND NEW.membership_id=OLD.membership_id AND NEW.funcion_musical=OLD.funcion_musical
      AND NEW.estado IS NOT DISTINCT FROM OLD.estado THEN RETURN NEW; END IF;
    IF NEW.estado IN ('rechazada','cancelada_admin') THEN RETURN NEW; END IF;
    SELECT titulo,fecha INTO service_title,service_date FROM public.services WHERE id=NEW.service_id AND team_id=NEW.team_id;
    recipient:=NEW.membership_id; heading:='Te toca en '||NEW.funcion_musical;
    body:=service_title||' ('||pg_catalog.to_char(service_date,'DD/MM/YYYY')||'). Toca para confirmar.';
    kind:='asignacion'; ref_type:='service'; ref_id:=NEW.service_id; event_key:='assignment:'||NEW.id||':'||NEW.revision;
  ELSIF TG_TABLE_NAME='services' THEN
    IF TG_OP='UPDATE' AND (NEW.titulo,NEW.fecha,NEW.hora_inicio,NEW.ubicacion,NEW.estado,NEW.setlist_version_id)
      IS NOT DISTINCT FROM (OLD.titulo,OLD.fecha,OLD.hora_inicio,OLD.ubicacion,OLD.estado,OLD.setlist_version_id) THEN RETURN NEW; END IF;
    heading:=CASE WHEN TG_OP='INSERT' THEN 'Nueva actividad' ELSE 'Actividad actualizada' END;
    body:=NEW.titulo; kind:='servicio'; ref_type:='service'; ref_id:=NEW.id; event_key:='service:'||NEW.id||':'||NEW.revision;
  ELSIF TG_TABLE_NAME='announcements' THEN
    IF NEW.estado<>'activo' OR NOT NEW.activo OR NEW.visible_desde>now() OR (NEW.visible_hasta IS NOT NULL AND NEW.visible_hasta<=now()) THEN RETURN NEW; END IF;
    heading:=NEW.titulo; body:=pg_catalog.left(pg_catalog.regexp_replace(pg_catalog.btrim(NEW.contenido),'[[:space:]]+',' ','g'),120);
    kind:='anuncio'; ref_type:='announcement'; ref_id:=NEW.id; event_key:='announcement:visible:'||NEW.id||':r'||NEW.revision;
  ELSIF TG_TABLE_NAME='setlist_versions' THEN
    IF NEW.estado_publicacion<>'publicada_oficial' THEN RETURN NEW; END IF;
    SELECT nombre INTO list_name FROM public.setlists WHERE id=NEW.setlist_id AND team_id=NEW.team_id;
    heading:='Setlist publicado'; body:=coalesce(list_name,'Repertorio')||' ya está disponible.';
    kind:='propuesta'; ref_type:='setlist'; ref_id:=NEW.id; event_key:='setlist-version:'||NEW.id;
  ELSIF TG_TABLE_NAME='join_requests' THEN
    IF TG_OP='INSERT' THEN
      FOR recipient IN SELECT id FROM public.memberships WHERE team_id=NEW.team_id AND estado='activa' AND rol='administrador' LOOP
        INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
        VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,recipient,'membresia','membresia','Solicitud de ingreso','Hay una solicitud pendiente.',
          'join_request',NEW.id,'join:'||NEW.id||':'||recipient) ON CONFLICT DO NOTHING;
      END LOOP;
      RETURN NEW;
    END IF;
    IF NEW.estado=OLD.estado OR NEW.estado NOT IN ('aprobada','rechazada') THEN RETURN NEW; END IF;
    SELECT id INTO recipient FROM public.memberships WHERE team_id=NEW.team_id AND user_id=NEW.solicitante_user_id;
    IF recipient IS NULL THEN RETURN NEW; END IF;
    heading:=CASE WHEN NEW.estado='aprobada' THEN 'Solicitud aprobada' ELSE 'Solicitud rechazada' END;
    body:='Tu solicitud de ingreso fue revisada.'; kind:='membresia'; ref_type:='join_request'; ref_id:=NEW.id; event_key:='join-result:'||NEW.id||':'||NEW.estado;
  END IF;
  IF heading IS NOT NULL THEN
    INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
    VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,recipient,CASE WHEN recipient IS NULL THEN 'equipo_local' ELSE 'membresia' END,
      kind,heading,coalesce(body,''),ref_type,ref_id,event_key) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION private.notify_rejected_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE recipient uuid; member_name text; service_title text; service_date date;
BEGIN
  IF NEW.estado<>'rechazada' OR OLD.estado='rechazada' THEN RETURN NEW; END IF;
  SELECT u.nombre INTO member_name FROM public.memberships m JOIN public.users u ON u.id=m.user_id WHERE m.id=NEW.membership_id;
  SELECT titulo,fecha INTO service_title,service_date FROM public.services WHERE id=NEW.service_id AND team_id=NEW.team_id;
  FOR recipient IN SELECT id FROM public.memberships WHERE team_id=NEW.team_id AND estado='activa' AND rol IN ('administrador','director_musical') LOOP
    INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
    VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,recipient,'membresia','asignacion','Necesita reemplazo en '||NEW.funcion_musical,
      member_name||' no puede asistir a '||service_title||' ('||pg_catalog.to_char(service_date,'DD/MM/YYYY')||').',
      'service',NEW.service_id,'assignment-rejected:'||NEW.id||':'||NEW.revision||':'||recipient) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
