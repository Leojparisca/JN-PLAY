-- Emit notifications from authoritative writes. The idempotency key prevents repeats on retries.
CREATE FUNCTION private.notify_team_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  recipient uuid;
  heading text;
  body text;
  kind text;
  ref_type text;
  event_key text;
BEGIN
  IF TG_TABLE_NAME = 'assignments' THEN
    IF TG_OP = 'UPDATE' AND NEW.membership_id = OLD.membership_id
       AND NEW.funcion_musical = OLD.funcion_musical
       AND NEW.estado IS NOT DISTINCT FROM OLD.estado THEN RETURN NEW; END IF;
    recipient := NEW.membership_id;
    heading := CASE WHEN TG_OP = 'INSERT' THEN 'Nueva asignación' ELSE 'Asignación actualizada' END;
    body := NEW.funcion_musical;
    kind := 'asignacion'; ref_type := 'service';
    event_key := 'assignment:' || NEW.id || ':' || NEW.revision;
  ELSIF TG_TABLE_NAME = 'services' THEN
    IF TG_OP = 'UPDATE' AND (NEW.titulo, NEW.fecha, NEW.hora_inicio, NEW.ubicacion, NEW.estado, NEW.setlist_version_id)
      IS NOT DISTINCT FROM (OLD.titulo, OLD.fecha, OLD.hora_inicio, OLD.ubicacion, OLD.estado, OLD.setlist_version_id)
      THEN RETURN NEW; END IF;
    heading := CASE WHEN TG_OP = 'INSERT' THEN 'Nueva actividad' ELSE 'Actividad actualizada' END;
    body := NEW.titulo; kind := 'servicio'; ref_type := 'service';
    event_key := 'service:' || NEW.id || ':' || NEW.revision;
  ELSIF TG_TABLE_NAME = 'announcements' THEN
    IF NEW.estado <> 'activo' OR NOT NEW.activo OR NEW.visible_desde > now()
      OR (NEW.visible_hasta IS NOT NULL AND NEW.visible_hasta <= now()) THEN RETURN NEW; END IF;
    heading := NEW.titulo; body := 'Hay un aviso del equipo.';
    kind := 'anuncio'; ref_type := 'announcement';
    event_key := 'announcement:visible:' || NEW.id || ':r' || NEW.revision;
  ELSIF TG_TABLE_NAME = 'setlist_versions' THEN
    IF NEW.estado_publicacion <> 'publicada_oficial' THEN RETURN NEW; END IF;
    heading := 'Setlist publicado'; body := 'Hay una nueva versión disponible.';
    kind := 'propuesta'; ref_type := 'setlist';
    event_key := 'setlist-version:' || NEW.id;
  ELSIF TG_TABLE_NAME = 'join_requests' THEN
    IF TG_OP = 'INSERT' THEN
      FOR recipient IN SELECT id FROM public.memberships
        WHERE team_id = NEW.team_id AND estado = 'activa' AND rol = 'administrador'
      LOOP
        INSERT INTO public.notifications(id, team_id, membership_id, alcance, tipo, titulo, mensaje, referencia_tipo, referencia_id, clave_idempotencia)
        VALUES (pg_catalog.gen_random_uuid(), NEW.team_id, recipient, 'membresia', 'membresia',
          'Solicitud de ingreso', 'Hay una solicitud pendiente.', 'join_request', NEW.id,
          'join:' || NEW.id || ':' || recipient) ON CONFLICT DO NOTHING;
      END LOOP;
      RETURN NEW;
    END IF;
    IF NEW.estado = OLD.estado OR NEW.estado NOT IN ('aprobada','rechazada') THEN RETURN NEW; END IF;
    SELECT id INTO recipient FROM public.memberships WHERE team_id = NEW.team_id AND user_id = NEW.solicitante_user_id;
    IF recipient IS NULL THEN RETURN NEW; END IF;
    heading := CASE WHEN NEW.estado = 'aprobada' THEN 'Solicitud aprobada' ELSE 'Solicitud rechazada' END;
    body := 'Tu solicitud de ingreso fue revisada.';
    kind := 'membresia'; ref_type := 'join_request';
    event_key := 'join-result:' || NEW.id || ':' || NEW.estado;
  END IF;
  IF heading IS NOT NULL THEN
    INSERT INTO public.notifications(id, team_id, membership_id, alcance, tipo, titulo, mensaje, referencia_tipo, referencia_id, clave_idempotencia)
    VALUES (pg_catalog.gen_random_uuid(), NEW.team_id, recipient,
      CASE WHEN recipient IS NULL THEN 'equipo_local' ELSE 'membresia' END,
      kind, heading, body, ref_type, NEW.id, event_key) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_team_activity() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_assignment AFTER INSERT OR UPDATE ON public.assignments FOR EACH ROW EXECUTE FUNCTION private.notify_team_activity();
CREATE TRIGGER notify_service AFTER INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION private.notify_team_activity();
CREATE TRIGGER notify_announcement AFTER INSERT OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION private.notify_team_activity();
CREATE TRIGGER notify_setlist_version AFTER INSERT ON public.setlist_versions FOR EACH ROW EXECUTE FUNCTION private.notify_team_activity();
CREATE TRIGGER notify_join_request AFTER INSERT OR UPDATE ON public.join_requests FOR EACH ROW EXECUTE FUNCTION private.notify_team_activity();
