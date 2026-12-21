-- Incremental activity data. Existing services remain confirmed.
ALTER TABLE public.services ADD COLUMN estado_planificacion text NOT NULL DEFAULT 'confirmado'
  CHECK (estado_planificacion IN ('propuesta','confirmado'));
ALTER TABLE public.assignments ADD COLUMN reemplaza_a_assignment_id uuid
  REFERENCES public.assignments(id);

CREATE TABLE public.monthly_schedule_proposals (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES public.teams(id),
  mes_iso text NOT NULL CHECK (mes_iso ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','publicada','cerrada')),
  publicada_en timestamptz, publicada_por uuid REFERENCES public.memberships(id),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  sync_cursor bigint NOT NULL DEFAULT nextval('public.sync_change_seq'), UNIQUE(team_id,mes_iso)
);
CREATE TABLE public.rehearsal_attendance (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES public.teams(id),
  service_id uuid NOT NULL, membership_id uuid NOT NULL,
  estado text NOT NULL CHECK (estado IN ('presente','tardanza','justificado','ausente')),
  nota text, registrado_por uuid REFERENCES public.memberships(id), registrado_en timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  sync_cursor bigint NOT NULL DEFAULT nextval('public.sync_change_seq'),
  UNIQUE(service_id,membership_id),
  FOREIGN KEY(service_id,team_id) REFERENCES public.services(id,team_id),
  FOREIGN KEY(membership_id,team_id) REFERENCES public.memberships(id,team_id)
);
CREATE TABLE public.song_practice_checks (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES public.teams(id),
  service_id uuid NOT NULL, song_id uuid NOT NULL, membership_id uuid NOT NULL,
  practicada boolean NOT NULL DEFAULT false, practicada_en timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  sync_cursor bigint NOT NULL DEFAULT nextval('public.sync_change_seq'),
  UNIQUE(service_id,song_id,membership_id),
  FOREIGN KEY(service_id,team_id) REFERENCES public.services(id,team_id),
  FOREIGN KEY(song_id,team_id) REFERENCES public.songs(id,team_id) ON DELETE CASCADE,
  FOREIGN KEY(membership_id,team_id) REFERENCES public.memberships(id,team_id)
);
ALTER TABLE public.monthly_schedule_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rehearsal_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_practice_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY monthly_read ON public.monthly_schedule_proposals FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id) AND (estado <> 'borrador' OR private.has_team_role(team_id,ARRAY['administrador','director_musical'])));
CREATE POLICY attendance_read ON public.rehearsal_attendance FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id) AND
    (private.has_team_role(team_id,ARRAY['administrador','lider','director_musical']) OR membership_id = private.get_my_membership_id(team_id)));
CREATE POLICY practice_read ON public.song_practice_checks FOR SELECT TO authenticated
  USING (private.has_active_membership(team_id) AND
    (private.has_team_role(team_id,ARRAY['administrador','lider','director_musical']) OR membership_id = private.get_my_membership_id(team_id)));
REVOKE ALL ON TABLE public.monthly_schedule_proposals, public.rehearsal_attendance, public.song_practice_checks FROM PUBLIC, anon;
GRANT SELECT ON public.monthly_schedule_proposals, public.rehearsal_attendance, public.song_practice_checks TO authenticated, service_role;
CREATE POLICY activity_conflict_privacy ON public.sync_conflicts AS RESTRICTIVE FOR SELECT TO authenticated USING (
  entidad_tipo NOT IN ('rehearsal_attendance','song_practice_check','monthly_schedule_proposal') OR
  (private.has_active_membership(team_id) AND (actor_membership_id=private.get_my_membership_id(team_id) OR
    private.has_team_role(team_id,ARRAY['administrador','lider','director_musical'])))
);
CREATE TRIGGER monthly_sync BEFORE INSERT OR UPDATE ON public.monthly_schedule_proposals
  FOR EACH ROW EXECUTE FUNCTION public.tg_touch_sync_metadata();
CREATE TRIGGER attendance_sync BEFORE INSERT OR UPDATE ON public.rehearsal_attendance
  FOR EACH ROW EXECUTE FUNCTION public.tg_touch_sync_metadata();
CREATE TRIGGER practice_sync BEFORE INSERT OR UPDATE ON public.song_practice_checks
  FOR EACH ROW EXECUTE FUNCTION public.tg_touch_sync_metadata();
CREATE INDEX attendance_team_cursor ON public.rehearsal_attendance(team_id,sync_cursor);
CREATE INDEX practice_team_cursor ON public.song_practice_checks(team_id,sync_cursor);
CREATE INDEX monthly_team_cursor ON public.monthly_schedule_proposals(team_id,sync_cursor);

ALTER FUNCTION public.rpc_sync_pull_changes(uuid,bigint) RENAME TO rpc_sync_pull_changes_v6;
ALTER FUNCTION public.rpc_sync_push_batch(uuid,jsonb) RENAME TO rpc_sync_push_batch_v6;
REVOKE ALL ON FUNCTION public.rpc_sync_pull_changes_v6(uuid,bigint), public.rpc_sync_push_batch_v6(uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.rpc_sync_pull_changes(p_team_id uuid, p_cursor bigint DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb; me uuid; manage boolean; read_all boolean;
BEGIN
  IF NOT private.has_active_membership(p_team_id) THEN RAISE EXCEPTION 'Acceso denegado'; END IF;
  me := private.get_my_membership_id(p_team_id);
  manage := private.has_team_role(p_team_id, ARRAY['administrador','director_musical']);
  read_all := private.has_team_role(p_team_id, ARRAY['administrador','lider','director_musical']);
  result := public.rpc_sync_pull_changes_v6(p_team_id,p_cursor);
  RETURN result || pg_catalog.jsonb_build_object(
    'sync_conflicts', COALESCE((SELECT pg_catalog.jsonb_agg(c) FROM pg_catalog.jsonb_array_elements(result->'sync_conflicts') c
      WHERE c->>'entidad_tipo' NOT IN ('rehearsal_attendance','song_practice_check','monthly_schedule_proposal')
        OR (c->>'actor_membership_id')::uuid=me OR read_all), '[]'::jsonb),
    'monthly_schedule_proposals', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.monthly_schedule_proposals t WHERE t.team_id=p_team_id AND t.sync_cursor>p_cursor
      AND (manage OR t.estado <> 'borrador')), '[]'::jsonb),
    'rehearsal_attendance', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.rehearsal_attendance t WHERE t.team_id=p_team_id AND t.sync_cursor>p_cursor
      AND (read_all OR t.membership_id=me)), '[]'::jsonb),
    'song_practice_checks', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t))
      FROM public.song_practice_checks t WHERE t.team_id=p_team_id AND t.sync_cursor>p_cursor
      AND (read_all OR t.membership_id=me)), '[]'::jsonb));
END $$;

CREATE FUNCTION public.rpc_sync_push_batch(p_team_id uuid, p_operations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  op jsonb; payload jsonb; result jsonb := '[]'::jsonb; response jsonb; prior jsonb;
  me uuid; actor uuid; entity uuid; opid uuid; typ text; idem text; base integer; rev integer;
  allowed boolean; exists_row boolean; remote_row jsonb; conflict public.sync_conflicts; stamp timestamptz := pg_catalog.now();
BEGIN
  me := private.get_my_membership_id(p_team_id);
  actor := private.current_app_user_id();
  IF me IS NULL OR NOT private.has_active_membership(p_team_id) THEN RAISE EXCEPTION 'Acceso denegado'; END IF;
  IF pg_catalog.jsonb_typeof(p_operations) <> 'array' THEN RAISE EXCEPTION 'Operaciones inválidas'; END IF;
  FOR op IN SELECT * FROM pg_catalog.jsonb_array_elements(p_operations) LOOP
    typ := op->>'entidad_tipo';
    IF typ NOT IN ('rehearsal_attendance','song_practice_check','monthly_schedule_proposal') THEN
      IF typ='assignment' AND NULLIF(op->'payload'->>'reemplaza_a_assignment_id','') IS NOT NULL THEN
        PERFORM 1 FROM public.assignments a WHERE a.id=(op->'payload'->>'reemplaza_a_assignment_id')::uuid
          AND a.team_id=p_team_id AND a.service_id=(op->'payload'->>'service_id')::uuid AND a.estado='rechazada' FOR UPDATE;
        IF NOT private.has_team_role(p_team_id,ARRAY['administrador','director_musical']) OR NOT FOUND OR EXISTS (
          SELECT 1 FROM public.assignments a WHERE a.reemplaza_a_assignment_id=(op->'payload'->>'reemplaza_a_assignment_id')::uuid
          AND a.id<>(op->>'entidad_id')::uuid AND a.estado NOT IN ('rechazada','cancelada_admin')
        ) THEN RAISE EXCEPTION 'Reemplazo inválido o ya cubierto'; END IF;
      END IF;
      response := public.rpc_sync_push_batch_v6(p_team_id,pg_catalog.jsonb_build_array(op));
      IF typ='service' AND response->'results'->0->>'outcome'='applied'
        AND COALESCE(response->'results'->0->>'replayed','false') <> 'true'
        AND op->'payload'->>'estado_planificacion' IN ('propuesta','confirmado') THEN
        UPDATE public.services SET estado_planificacion=op->'payload'->>'estado_planificacion'
          WHERE id=(op->>'entidad_id')::uuid AND team_id=p_team_id
          AND estado_planificacion IS DISTINCT FROM op->'payload'->>'estado_planificacion';
      END IF;
      IF typ='assignment' AND response->'results'->0->>'outcome'='applied'
        AND NULLIF(op->'payload'->>'reemplaza_a_assignment_id','') IS NOT NULL THEN
        UPDATE public.assignments SET reemplaza_a_assignment_id=(op->'payload'->>'reemplaza_a_assignment_id')::uuid
          WHERE id=(op->>'entidad_id')::uuid AND team_id=p_team_id AND reemplaza_a_assignment_id IS NULL;
      END IF;
      result := result || (response->'results');
      CONTINUE;
    END IF;
    opid := (op->>'id')::uuid; entity := (op->>'entidad_id')::uuid;
    idem := COALESCE(NULLIF(op->>'clave_idempotencia',''),opid::text);
    payload := op->'payload'; base := COALESCE((op->>'revision_base')::integer,0);
    SELECT response_payload INTO prior FROM public.sync_operation_receipts
      WHERE team_id=p_team_id AND idempotency_key=idem AND actor_user_id=actor;
    IF FOUND THEN result := result || pg_catalog.jsonb_build_array(prior || pg_catalog.jsonb_build_object('replayed',true)); CONTINUE; END IF;
    allowed := CASE typ
      WHEN 'rehearsal_attendance' THEN private.has_team_role(p_team_id,ARRAY['administrador','lider'])
      WHEN 'monthly_schedule_proposal' THEN private.has_team_role(p_team_id,ARRAY['administrador','director_musical'])
      ELSE (payload->>'membership_id')::uuid = me END;
    IF NOT COALESCE(allowed,false) OR op->>'operacion' NOT IN ('create','update') THEN
      response := pg_catalog.jsonb_build_object('operation_id',opid,'outcome','rejected_auth','persisted',false);
    ELSE
      rev := NULL;
      remote_row := NULL;
      IF typ='rehearsal_attendance' THEN
        SELECT pg_catalog.to_jsonb(t) INTO remote_row FROM public.rehearsal_attendance t
          WHERE team_id=p_team_id AND (id=entity OR (service_id=(payload->>'service_id')::uuid AND membership_id=(payload->>'membership_id')::uuid)) FOR UPDATE;
      ELSIF typ='song_practice_check' THEN
        SELECT pg_catalog.to_jsonb(t) INTO remote_row FROM public.song_practice_checks t
          WHERE team_id=p_team_id AND membership_id=me AND (id=entity OR
            (service_id=(payload->>'service_id')::uuid AND song_id=(payload->>'song_id')::uuid)) FOR UPDATE;
      ELSE
        SELECT pg_catalog.to_jsonb(t) INTO remote_row FROM public.monthly_schedule_proposals t
          WHERE team_id=p_team_id AND (id=entity OR mes_iso=payload->>'mes_iso') FOR UPDATE;
      END IF;
      rev := (remote_row->>'revision')::integer;
      exists_row := rev IS NOT NULL;
      IF exists_row AND (remote_row->>'id')::uuid=entity AND (
        (typ IN ('rehearsal_attendance','song_practice_check') AND
          (remote_row->>'service_id' IS DISTINCT FROM payload->>'service_id' OR remote_row->>'membership_id' IS DISTINCT FROM payload->>'membership_id')) OR
        (typ='song_practice_check' AND remote_row->>'song_id' IS DISTINCT FROM payload->>'song_id') OR
        (typ='monthly_schedule_proposal' AND remote_row->>'mes_iso' IS DISTINCT FROM payload->>'mes_iso')
      ) THEN RAISE EXCEPTION 'La identidad del registro no puede cambiar'; END IF;
      IF NOT exists_row AND base<>0 THEN RAISE EXCEPTION 'El registro remoto ya no existe'; END IF;
      IF COALESCE(rev,0) <> base OR (exists_row AND (remote_row->>'id')::uuid <> entity) THEN
        INSERT INTO public.sync_conflicts(id,pending_operation_id,team_id,entidad_tipo,entidad_id,actor_membership_id,
          revision_base,revision_remota,datos_locales,datos_remotos)
        VALUES(pg_catalog.gen_random_uuid(),opid,p_team_id,typ,(remote_row->>'id')::uuid,me,base,rev,payload,remote_row)
        RETURNING * INTO conflict;
        response := pg_catalog.jsonb_build_object('operation_id',opid,'outcome','conflict',
          'persisted',false,'revision_remota',rev,'conflict_id',conflict.id,'conflict',pg_catalog.to_jsonb(conflict));
      ELSE
        IF typ='rehearsal_attendance' THEN
          IF NOT EXISTS (SELECT 1 FROM public.services WHERE id=(payload->>'service_id')::uuid AND team_id=p_team_id AND tipo_evento='ensayo') THEN
            RAISE EXCEPTION 'El servicio no es un ensayo del equipo';
          END IF;
          IF exists_row THEN
            UPDATE public.rehearsal_attendance SET estado=payload->>'estado',nota=payload->>'nota',
              registrado_por=me,registrado_en=stamp,revision=revision+1 WHERE id=entity AND team_id=p_team_id;
          ELSE
            INSERT INTO public.rehearsal_attendance(id,team_id,service_id,membership_id,estado,nota,registrado_por)
            VALUES(entity,p_team_id,(payload->>'service_id')::uuid,(payload->>'membership_id')::uuid,payload->>'estado',payload->>'nota',me);
          END IF;
        ELSIF typ='song_practice_check' THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.services s JOIN public.setlist_versions v ON v.id=s.setlist_version_id AND v.team_id=s.team_id
            JOIN public.setlist_version_items i ON i.setlist_version_id=v.id AND i.team_id=s.team_id
            JOIN public.assignments a ON a.service_id=s.id AND a.team_id=s.team_id
            WHERE s.id=(payload->>'service_id')::uuid AND s.team_id=p_team_id AND v.estado_publicacion='publicada_oficial'
              AND i.song_id=(payload->>'song_id')::uuid AND a.membership_id=me AND a.estado NOT IN ('rechazada','cancelada_admin')
          ) THEN RAISE EXCEPTION 'Canción o servicio no asignado'; END IF;
          IF exists_row THEN
            UPDATE public.song_practice_checks SET practicada=(payload->>'practicada')::boolean,
              practicada_en=CASE WHEN (payload->>'practicada')::boolean THEN stamp ELSE NULL END,revision=revision+1
            WHERE id=entity AND team_id=p_team_id AND membership_id=me;
            IF NOT FOUND THEN RAISE EXCEPTION 'Acceso denegado'; END IF;
          ELSE
            INSERT INTO public.song_practice_checks(id,team_id,service_id,song_id,membership_id,practicada,practicada_en)
            VALUES(entity,p_team_id,(payload->>'service_id')::uuid,(payload->>'song_id')::uuid,me,
              (payload->>'practicada')::boolean,CASE WHEN (payload->>'practicada')::boolean THEN stamp ELSE NULL END);
          END IF;
        ELSE
          IF exists_row AND NOT EXISTS (SELECT 1 FROM public.monthly_schedule_proposals
            WHERE id=entity AND team_id=p_team_id AND mes_iso=payload->>'mes_iso') THEN
            RAISE EXCEPTION 'El mes de una propuesta no se puede modificar';
          END IF;
          IF exists_row THEN
            UPDATE public.monthly_schedule_proposals SET estado=payload->>'estado',
              publicada_en=CASE WHEN payload->>'estado'='publicada' THEN COALESCE(publicada_en,stamp) ELSE publicada_en END,
              publicada_por=CASE WHEN payload->>'estado'='publicada' THEN me ELSE publicada_por END,revision=revision+1
            WHERE id=entity AND team_id=p_team_id;
          ELSE
            INSERT INTO public.monthly_schedule_proposals(id,team_id,mes_iso,estado,publicada_en,publicada_por)
            VALUES(entity,p_team_id,payload->>'mes_iso',payload->>'estado',
              CASE WHEN payload->>'estado'='publicada' THEN stamp END,
              CASE WHEN payload->>'estado'='publicada' THEN me END);
          END IF;
        END IF;
        rev := COALESCE(rev,0)+1;
        response := pg_catalog.jsonb_build_object('operation_id',opid,'outcome','applied','persisted',true,'resulting_revision',rev);
        INSERT INTO public.audit_logs(id,team_id,actor_user_id,actor_membership_id,origen_evento,accion,entidad_tipo,entidad_id,contexto)
        VALUES(pg_catalog.gen_random_uuid(),p_team_id,actor,me,'remoto',typ || '_sync',typ,entity::text,
          pg_catalog.jsonb_build_object('revision',rev));
      END IF;
    END IF;
    INSERT INTO public.sync_operation_receipts(team_id,idempotency_key,operation_id,entidad_tipo,entidad_id,
      actor_user_id,outcome,resulting_revision,response_payload)
    VALUES(p_team_id,idem,opid,typ,entity,actor,response->>'outcome',
      (response->>'resulting_revision')::integer,response);
    result := result || pg_catalog.jsonb_build_array(response);
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('results',result);
END $$;
REVOKE ALL ON FUNCTION public.rpc_sync_pull_changes(uuid,bigint), public.rpc_sync_push_batch(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_pull_changes(uuid,bigint), public.rpc_sync_push_batch(uuid,jsonb) TO authenticated, service_role;

ALTER FUNCTION public.rpc_resolve_sync_conflict(uuid,text,jsonb) RENAME TO rpc_resolve_sync_conflict_v6;
REVOKE ALL ON FUNCTION public.rpc_resolve_sync_conflict_v6(uuid,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.rpc_resolve_sync_conflict(p_conflict_id uuid, p_decision text, p_merged_data jsonb DEFAULT NULL)
RETURNS public.sync_conflicts LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.sync_conflicts; me uuid; target jsonb; rev integer; permitted boolean;
BEGIN
  SELECT * INTO c FROM public.sync_conflicts WHERE id=p_conflict_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conflicto no encontrado'; END IF;
  IF c.entidad_tipo NOT IN ('rehearsal_attendance','song_practice_check','monthly_schedule_proposal') THEN
    RETURN public.rpc_resolve_sync_conflict_v6(p_conflict_id,p_decision,p_merged_data);
  END IF;
  me := private.get_my_membership_id(c.team_id);
  permitted := CASE c.entidad_tipo
    WHEN 'rehearsal_attendance' THEN private.has_team_role(c.team_id,ARRAY['administrador','lider'])
    WHEN 'monthly_schedule_proposal' THEN private.has_team_role(c.team_id,ARRAY['administrador','director_musical'])
    ELSE me=(c.datos_remotos->>'membership_id')::uuid END;
  IF NOT private.has_active_membership(c.team_id) OR NOT COALESCE(permitted,false) OR c.estado<>'pendiente' THEN
    RAISE EXCEPTION 'Acceso denegado';
  END IF;
  IF p_decision NOT IN ('resuelto_local','resuelto_remoto','resuelto_fusionado') OR
    (p_decision='resuelto_fusionado' AND pg_catalog.jsonb_typeof(p_merged_data) IS DISTINCT FROM 'object') THEN
    RAISE EXCEPTION 'Decisión inválida';
  END IF;
  target := CASE p_decision WHEN 'resuelto_local' THEN c.datos_locales WHEN 'resuelto_remoto' THEN c.datos_remotos ELSE p_merged_data END;
  IF c.entidad_tipo='rehearsal_attendance' THEN
    SELECT revision INTO rev FROM public.rehearsal_attendance WHERE id=c.entidad_id AND team_id=c.team_id FOR UPDATE;
    IF rev=c.revision_remota AND p_decision<>'resuelto_remoto' THEN
      UPDATE public.rehearsal_attendance SET estado=target->>'estado', nota=target->>'nota', registrado_por=me,
        registrado_en=pg_catalog.now(),revision=revision+1 WHERE id=c.entidad_id AND team_id=c.team_id;
    END IF;
  ELSIF c.entidad_tipo='song_practice_check' THEN
    SELECT revision INTO rev FROM public.song_practice_checks WHERE id=c.entidad_id AND team_id=c.team_id AND membership_id=me FOR UPDATE;
    IF rev=c.revision_remota AND p_decision<>'resuelto_remoto' THEN
      UPDATE public.song_practice_checks SET practicada=(target->>'practicada')::boolean,
        practicada_en=CASE WHEN (target->>'practicada')::boolean THEN pg_catalog.now() END,
        revision=revision+1 WHERE id=c.entidad_id AND team_id=c.team_id AND membership_id=me;
    END IF;
  ELSE
    SELECT revision INTO rev FROM public.monthly_schedule_proposals WHERE id=c.entidad_id AND team_id=c.team_id FOR UPDATE;
    IF rev=c.revision_remota AND p_decision<>'resuelto_remoto' THEN
      UPDATE public.monthly_schedule_proposals SET estado=target->>'estado', revision=revision+1,
        publicada_en=CASE WHEN target->>'estado'='publicada' THEN COALESCE(publicada_en,pg_catalog.now()) ELSE publicada_en END,
        publicada_por=CASE WHEN target->>'estado'='publicada' THEN me ELSE publicada_por END
        WHERE id=c.entidad_id AND team_id=c.team_id;
    END IF;
  END IF;
  IF rev IS DISTINCT FROM c.revision_remota THEN RAISE EXCEPTION 'El registro cambió nuevamente'; END IF;
  UPDATE public.sync_conflicts SET estado=p_decision,resuelto_por_membership_id=me,resuelto_en=pg_catalog.now()
    WHERE id=c.id RETURNING * INTO c;
  INSERT INTO public.audit_logs(id,team_id,actor_user_id,actor_membership_id,origen_evento,accion,entidad_tipo,entidad_id,contexto)
    VALUES(pg_catalog.gen_random_uuid(),c.team_id,private.current_app_user_id(),me,'remoto','conflicto_resuelto','sync_conflict',c.id::text,
      pg_catalog.jsonb_build_object('decision',p_decision,'entidad_tipo',c.entidad_tipo));
  RETURN c;
END $$;
REVOKE ALL ON FUNCTION public.rpc_resolve_sync_conflict(uuid,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_sync_conflict(uuid,text,jsonb) TO authenticated, service_role;

CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  endpoint text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh text NOT NULL, auth text NOT NULL, user_agent text, activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(membership_id,team_id) REFERENCES public.memberships(id,team_id) ON DELETE CASCADE
);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_push ON public.push_subscriptions FOR ALL TO authenticated
  USING (user_id=auth.uid())
  WITH CHECK (user_id=auth.uid() AND membership_id=private.get_my_membership_id(team_id)
    AND private.has_active_membership(team_id));
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

CREATE FUNCTION private.notify_rejected_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE recipient uuid; member_name text; service_date date;
BEGIN
  IF NEW.estado <> 'rechazada' OR OLD.estado = 'rechazada' THEN RETURN NEW; END IF;
  SELECT u.nombre INTO member_name FROM public.memberships m JOIN public.users u ON u.id=m.user_id
    WHERE m.id=NEW.membership_id;
  SELECT fecha INTO service_date FROM public.services WHERE id=NEW.service_id AND team_id=NEW.team_id;
  FOR recipient IN SELECT id FROM public.memberships WHERE team_id=NEW.team_id AND estado='activa'
    AND rol IN ('administrador','director_musical') LOOP
    INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
    VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,recipient,'membresia','asignacion','Necesita reemplazo',
      member_name || ' no puede el ' || service_date || ' para ' || NEW.funcion_musical,
      'service',NEW.service_id,'assignment-rejected:' || NEW.id || ':' || NEW.revision || ':' || recipient)
    ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_rejected_assignment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_rejected_assignment AFTER UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION private.notify_rejected_assignment();

CREATE FUNCTION private.notify_monthly_proposal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.estado='publicada' AND (TG_OP='INSERT' OR OLD.estado IS DISTINCT FROM NEW.estado) THEN
    INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
    VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,NULL,'equipo_local','servicio','Propuesta mensual publicada',
      'Ya puedes confirmar tus fechas del mes ' || NEW.mes_iso,'monthly_proposal',NEW.id,
      'monthly-proposal:' || NEW.team_id || ':' || NEW.mes_iso) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_monthly_proposal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_monthly_proposal AFTER INSERT OR UPDATE ON public.monthly_schedule_proposals
  FOR EACH ROW EXECUTE FUNCTION private.notify_monthly_proposal();

CREATE FUNCTION private.notify_practice_ready() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE version_id uuid;
BEGIN
  IF NOT NEW.practicada THEN RETURN NEW; END IF;
  SELECT setlist_version_id INTO version_id FROM public.services WHERE id=NEW.service_id AND team_id=NEW.team_id;
  IF version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.setlist_version_items i WHERE i.setlist_version_id=version_id AND i.team_id=NEW.team_id
      AND NOT EXISTS (SELECT 1 FROM public.song_practice_checks c WHERE c.service_id=NEW.service_id
        AND c.membership_id=NEW.membership_id AND c.song_id=i.song_id AND c.practicada)
  ) THEN
    INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
    VALUES(pg_catalog.gen_random_uuid(),NEW.team_id,NEW.membership_id,'membresia','servicio','Repertorio listo',
      'Completaste la preparación de tu repertorio. ¡Gracias por prepararte!','service',NEW.service_id,
      'practice-ready:' || NEW.service_id || ':' || NEW.membership_id || ':' || version_id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_practice_ready() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_practice_ready AFTER INSERT OR UPDATE ON public.song_practice_checks
  FOR EACH ROW EXECUTE FUNCTION private.notify_practice_ready();

-- Client-calculated insights are hints only. Recheck facts and recipient on the server.
CREATE FUNCTION public.rpc_emit_team_insights(p_team_id uuid, p_alerts jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid; a jsonb; kind text; subject text; month_key text; target uuid; valid boolean;
  heading text; body text; ref uuid; staff boolean; key text; member_name text;
BEGIN
  me := private.get_my_membership_id(p_team_id);
  IF me IS NULL OR NOT private.has_active_membership(p_team_id) OR pg_catalog.jsonb_typeof(p_alerts)<>'array'
    OR pg_catalog.jsonb_array_length(p_alerts)>100 THEN RAISE EXCEPTION 'Acceso o datos inválidos'; END IF;
  staff := private.has_team_role(p_team_id,ARRAY['administrador','lider','director_musical']);
  month_key := pg_catalog.to_char(pg_catalog.now(),'YYYY-MM');
  FOR a IN SELECT * FROM pg_catalog.jsonb_array_elements(p_alerts) LOOP
    kind := a->>'kind'; subject := a->>'subject'; valid := false; ref := NULL; heading := NULL; body := NULL;
    IF kind IS NULL OR subject IS NULL THEN CONTINUE; END IF;
    IF kind IN ('practice','confirm','vacancy') THEN
      IF subject !~ '^[0-9a-fA-F-]{36}$' THEN CONTINUE; END IF;
      ref := subject::uuid;
      IF kind='practice' THEN
        SELECT EXISTS(SELECT 1 FROM public.services s JOIN public.assignments x ON x.service_id=s.id AND x.team_id=s.team_id
          JOIN public.setlist_version_items i ON i.setlist_version_id=s.setlist_version_id AND i.team_id=s.team_id
          WHERE s.id=ref AND s.team_id=p_team_id AND x.membership_id=me AND x.estado NOT IN ('rechazada','cancelada_admin')
          AND (s.fecha+s.hora_inicio::time) BETWEEN pg_catalog.now()::timestamp AND pg_catalog.now()::timestamp+interval '48 hours'
          AND NOT EXISTS(SELECT 1 FROM public.song_practice_checks c WHERE c.service_id=s.id AND c.song_id=i.song_id
            AND c.membership_id=me AND c.practicada)) INTO valid;
        heading := 'Preparación del repertorio'; body := 'Tu próximo servicio tiene canciones por practicar.';
      ELSIF kind='confirm' THEN
        SELECT EXISTS(SELECT 1 FROM public.services s JOIN public.assignments x ON x.service_id=s.id AND x.team_id=s.team_id
          JOIN public.monthly_schedule_proposals p ON p.team_id=s.team_id AND p.mes_iso=pg_catalog.to_char(s.fecha,'YYYY-MM')
          WHERE s.id=ref AND s.team_id=p_team_id AND x.membership_id=me AND x.estado='pendiente' AND p.estado='publicada'
            AND s.fecha>=CURRENT_DATE) INTO valid;
        heading := 'Fecha pendiente'; body := 'Tienes una fecha pendiente de confirmar.';
      ELSE
        SELECT staff AND EXISTS(SELECT 1 FROM public.services s JOIN public.assignments x ON x.service_id=s.id AND x.team_id=s.team_id
          WHERE s.id=ref AND s.team_id=p_team_id AND s.fecha BETWEEN CURRENT_DATE AND CURRENT_DATE+7 AND x.estado='rechazada'
          AND NOT EXISTS(SELECT 1 FROM public.assignments r WHERE r.reemplaza_a_assignment_id=x.id AND r.estado NOT IN ('rechazada','cancelada_admin')))
          INTO valid;
        heading := 'Vacante por cubrir'; body := 'Hay una asignación que necesita reemplazo en los próximos días.';
      END IF;
    ELSIF kind IN ('consistency','support','quick_response','overload','rotation') THEN
      IF pg_catalog.split_part(subject,':',1)<>month_key THEN CONTINUE; END IF;
      target := me;
      IF kind IN ('overload','rotation') THEN
        IF NOT staff OR subject !~ '^[0-9]{4}-[0-9]{2}:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CONTINUE; END IF;
        target := pg_catalog.split_part(subject,':',2)::uuid;
        IF NOT EXISTS(SELECT 1 FROM public.memberships WHERE id=target AND team_id=p_team_id AND estado='activa') THEN CONTINUE; END IF;
        SELECT u.nombre INTO member_name FROM public.memberships m JOIN public.users u ON u.id=m.user_id WHERE m.id=target;
      ELSIF subject<>month_key THEN CONTINUE; END IF;
      IF kind='support' THEN
        SELECT EXISTS(SELECT 1 FROM public.assignments x JOIN public.services s ON s.id=x.service_id AND s.team_id=x.team_id
          WHERE x.team_id=p_team_id AND x.membership_id=target AND x.reemplaza_a_assignment_id IS NOT NULL
          AND x.estado NOT IN ('rechazada','cancelada_admin') AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key) INTO valid;
        heading := 'Apoyo al equipo'; body := 'Gracias por apoyar al equipo con un reemplazo.';
      ELSIF kind='quick_response' THEN
        SELECT EXISTS(SELECT 1 FROM public.assignments x JOIN public.services s ON s.id=x.service_id AND s.team_id=x.team_id
          WHERE x.team_id=p_team_id AND x.membership_id=target AND x.estado<>'cancelada_admin' AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key)
          AND NOT EXISTS(SELECT 1 FROM public.assignments x JOIN public.services s ON s.id=x.service_id AND s.team_id=x.team_id
          WHERE x.team_id=p_team_id AND x.membership_id=target AND x.estado NOT IN ('aceptada','cancelada_admin') AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key) INTO valid;
        heading := 'Gracias por confirmar'; body := 'Gracias por confirmar tus asignaciones del mes.';
      ELSIF kind='consistency' THEN
        SELECT count(*)>=2 AND count(*)=count(*) FILTER (WHERE EXISTS(SELECT 1 FROM public.rehearsal_attendance r
          WHERE r.service_id=s.id AND r.membership_id=target AND r.estado IN ('presente','tardanza'))) INTO valid
          FROM public.services s WHERE s.team_id=p_team_id AND s.tipo_evento='ensayo' AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key
          AND EXISTS(SELECT 1 FROM public.assignments x WHERE x.service_id=s.id AND x.membership_id=target AND x.estado NOT IN ('rechazada','cancelada_admin'));
        heading := 'Constancia en ensayos'; body := 'Gracias por tu constancia en los ensayos este mes.';
      ELSIF kind='rotation' THEN
        SELECT EXISTS(SELECT 1 FROM public.services s WHERE s.team_id=p_team_id AND s.tipo_evento='servicio' AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key)
          AND NOT EXISTS(SELECT 1 FROM public.assignments x JOIN public.services s ON s.id=x.service_id AND s.team_id=x.team_id
            WHERE x.team_id=p_team_id AND x.membership_id=target AND x.estado NOT IN ('rechazada','cancelada_admin')
            AND s.tipo_evento='servicio' AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key) INTO valid;
        heading := 'Rotación del equipo'; body := COALESCE(member_name,'Un integrante') || ' aún no tiene servicios asignados este mes.';
      ELSE
        WITH ordered AS (SELECT s.id,pg_catalog.row_number() OVER (ORDER BY s.fecha,s.hora_inicio,s.id) n FROM public.services s
          WHERE s.team_id=p_team_id AND s.tipo_evento='servicio' AND s.estado<>'cancelado' AND pg_catalog.to_char(s.fecha,'YYYY-MM')=month_key),
        assigned AS (SELECT n, n-pg_catalog.row_number() OVER (ORDER BY n) grp FROM ordered o WHERE EXISTS(
          SELECT 1 FROM public.assignments x WHERE x.service_id=o.id AND x.membership_id=target AND x.estado NOT IN ('rechazada','cancelada_admin')))
        SELECT EXISTS(SELECT 1 FROM assigned GROUP BY grp HAVING count(*)>=3) INTO valid;
        heading := 'Balance de carga'; body := COALESCE(member_name,'Un integrante') || ' tiene tres servicios consecutivos. Considera una rotación.';
      END IF;
    END IF;
    IF valid AND heading IS NOT NULL THEN
      key := 'insight:' || p_team_id || ':' || me || ':' || kind || ':' || subject;
      INSERT INTO public.notifications(id,team_id,membership_id,alcance,tipo,titulo,mensaje,referencia_tipo,referencia_id,clave_idempotencia)
      VALUES(pg_catalog.gen_random_uuid(),p_team_id,me,'membresia','servicio',heading,body,
        CASE WHEN ref IS NOT NULL THEN 'service' END,ref,key) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.rpc_emit_team_insights(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_emit_team_insights(uuid,jsonb) TO authenticated, service_role;
