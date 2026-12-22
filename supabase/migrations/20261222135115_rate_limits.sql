CREATE TABLE private.rate_limit_events (
  scope_key text NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX rate_limit_events_scope_idx ON private.rate_limit_events(scope_key, action, created_at DESC);
REVOKE ALL ON private.rate_limit_events FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.enforce_rate_limit(p_action text, p_scope_key text, p_max_count int, p_window interval)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_now timestamptz;
BEGIN
  IF p_max_count < 1 OR p_window <= interval '0 seconds' THEN
    RAISE EXCEPTION 'Invalid rate limit';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_action || ':' || p_scope_key, 0));
  v_now := pg_catalog.clock_timestamp();
  DELETE FROM private.rate_limit_events
    WHERE scope_key = p_scope_key AND action = p_action AND created_at <= v_now - p_window;
  IF (SELECT count(*) FROM private.rate_limit_events
      WHERE scope_key = p_scope_key AND action = p_action AND created_at > v_now - p_window) >= p_max_count THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Demasiadas solicitudes, intenta de nuevo en unos minutos.';
  END IF;
  INSERT INTO private.rate_limit_events(scope_key, action, created_at) VALUES (p_scope_key, p_action, v_now);
END $$;
REVOKE ALL ON FUNCTION private.enforce_rate_limit(text, text, int, interval) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.limit_team_activity_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'announcements' THEN
    PERFORM private.enforce_rate_limit('announcement', NEW.team_id::text, 5, interval '1 hour');
  ELSIF TG_TABLE_NAME = 'invitations' THEN
    PERFORM private.enforce_rate_limit('invitation', NEW.team_id::text, 10, interval '1 hour');
  ELSIF TG_TABLE_NAME = 'join_requests' THEN
    PERFORM private.enforce_rate_limit('join_request', NEW.solicitante_user_id::text, 3, interval '1 hour');
  ELSIF TG_TABLE_NAME = 'participations' THEN
    PERFORM private.enforce_rate_limit('participation', NEW.membership_id::text || ':' || NEW.assignment_id::text, 12, interval '1 hour');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.limit_team_activity_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER rate_limit_announcements AFTER INSERT ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION private.limit_team_activity_insert();
CREATE TRIGGER rate_limit_invitations AFTER INSERT ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION private.limit_team_activity_insert();
CREATE TRIGGER rate_limit_join_requests AFTER INSERT ON public.join_requests
  FOR EACH ROW EXECUTE FUNCTION private.limit_team_activity_insert();
CREATE TRIGGER rate_limit_participations AFTER INSERT ON public.participations
  FOR EACH ROW EXECUTE FUNCTION private.limit_team_activity_insert();

-- Only the push worker may reserve delivery slots. The lock makes concurrent webhooks safe.
CREATE FUNCTION public.rpc_reserve_push_slots(p_team_id uuid, p_requested int)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count int; v_slots int; v_now timestamptz;
BEGIN
  IF p_requested <= 0 THEN RETURN 0; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('push:' || p_team_id::text, 0));
  v_now := pg_catalog.clock_timestamp();
  DELETE FROM private.rate_limit_events WHERE scope_key = p_team_id::text AND action = 'push'
    AND created_at <= v_now - interval '1 minute';
  SELECT count(*) INTO v_count FROM private.rate_limit_events
    WHERE scope_key = p_team_id::text AND action = 'push' AND created_at > v_now - interval '1 minute';
  v_slots := greatest(0, least(p_requested, 20 - v_count));
  INSERT INTO private.rate_limit_events(scope_key, action, created_at)
    SELECT p_team_id::text, 'push', v_now FROM pg_catalog.generate_series(1, v_slots);
  RETURN v_slots;
END $$;
REVOKE ALL ON FUNCTION public.rpc_reserve_push_slots(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reserve_push_slots(uuid, int) TO service_role;

-- Isolate a throttled operation so other offline changes in the batch can still sync.
ALTER FUNCTION public.rpc_sync_push_batch(uuid, jsonb) RENAME TO rpc_sync_push_batch_before_rate_limits;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch_before_rate_limits(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.rpc_sync_push_batch(p_team_id uuid, p_operations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE op jsonb; result jsonb; results jsonb := '[]'::jsonb;
BEGIN
  IF p_operations IS NULL OR pg_catalog.jsonb_typeof(p_operations) <> 'array' THEN
    RAISE EXCEPTION 'p_operations debe ser un arreglo';
  END IF;
  FOR op IN SELECT * FROM pg_catalog.jsonb_array_elements(p_operations) LOOP
    BEGIN
      result := public.rpc_sync_push_batch_before_rate_limits(p_team_id, pg_catalog.jsonb_build_array(op))->'results';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'RATE_LIMIT_EXCEEDED:%' THEN RAISE; END IF;
      result := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'operation_id', op->>'id', 'outcome', 'rate_limited', 'persisted', false,
        'error', 'Demasiadas solicitudes. Tu cambio se conserva y se reintentará más tarde.'
      ));
    END;
    results := results || result;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('results', results);
END $$;
REVOKE ALL ON FUNCTION public.rpc_sync_push_batch(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_push_batch(uuid, jsonb) TO authenticated, service_role;
