-- Allow resolving a sync_conflict with 'resuelto_remoto' ("Usar versión del equipo")
-- even when the underlying entity has since advanced beyond c.revision_remota,
-- while keeping strict revision checks for 'resuelto_local' and 'resuelto_fusionado'.

CREATE OR REPLACE FUNCTION public.rpc_resolve_sync_conflict(
  p_conflict_id uuid,
  p_decision text,
  p_merged_data jsonb DEFAULT NULL
)
RETURNS public.sync_conflicts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c public.sync_conflicts;
  me uuid;
  target jsonb;
  rev integer;
  permitted boolean;
  pm_owner uuid;
BEGIN
  SELECT * INTO c FROM public.sync_conflicts WHERE id = p_conflict_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflicto no encontrado';
  END IF;
  IF c.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El conflicto ya fue resuelto anteriormente.';
  END IF;
  IF p_decision NOT IN ('resuelto_local', 'resuelto_remoto', 'resuelto_fusionado') THEN
    RAISE EXCEPTION 'Decisión inválida';
  END IF;

  IF NOT private.has_active_membership(c.team_id) THEN
    RAISE EXCEPTION 'Acceso denegado: no posees membresía activa en este equipo.';
  END IF;
  me := private.get_my_membership_id(c.team_id);

  IF p_decision = 'resuelto_remoto' THEN
    IF c.entidad_tipo = 'perfil_musical' THEN
      SELECT pm.membership_id INTO pm_owner
      FROM public.perfiles_musicales pm
      WHERE pm.id = c.entidad_id AND pm.team_id = c.team_id;
    END IF;

    permitted := CASE c.entidad_tipo
      WHEN 'rehearsal_attendance' THEN private.has_team_role(c.team_id, ARRAY['administrador', 'lider'])
      WHEN 'song_practice_check' THEN me = (c.datos_remotos->>'membership_id')::uuid
      WHEN 'perfil_musical' THEN private.has_team_role(c.team_id, ARRAY['administrador', 'director_musical'])
        OR COALESCE(pm_owner, (c.datos_remotos->>'membership_id')::uuid) = me
      WHEN 'setlist' THEN private.has_team_role(c.team_id, ARRAY['administrador', 'director_musical'])
        OR private.can_collaborate_setlist(c.entidad_id, ARRAY['editar_borrador'])
      ELSE private.has_team_role(c.team_id, ARRAY['administrador', 'director_musical'])
    END;

    IF NOT COALESCE(permitted, false) THEN
      RAISE EXCEPTION 'Acceso denegado';
    END IF;

    PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);

    UPDATE public.sync_conflicts
    SET estado = 'resuelto_remoto',
        resuelto_por_membership_id = me,
        resuelto_en = pg_catalog.now()
    WHERE id = c.id
    RETURNING * INTO c;

    INSERT INTO public.audit_logs (
      id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
    )
    VALUES (
      pg_catalog.gen_random_uuid(), c.team_id, private.current_app_user_id(), me,
      'remoto', 'conflicto_resuelto', 'sync_conflict', c.id::text,
      pg_catalog.jsonb_build_object(
        'decision', p_decision,
        'entidad_tipo', c.entidad_tipo,
        'entidad_id', c.entidad_id,
        'stale_remote_bypass', true
      )
    );
    RETURN c;
  END IF;

  IF c.entidad_tipo NOT IN ('rehearsal_attendance', 'song_practice_check', 'monthly_schedule_proposal') THEN
    RETURN public.rpc_resolve_sync_conflict_v6(p_conflict_id, p_decision, p_merged_data);
  END IF;

  permitted := CASE c.entidad_tipo
    WHEN 'rehearsal_attendance' THEN private.has_team_role(c.team_id, ARRAY['administrador', 'lider'])
    WHEN 'monthly_schedule_proposal' THEN private.has_team_role(c.team_id, ARRAY['administrador', 'director_musical'])
    ELSE me = (c.datos_remotos->>'membership_id')::uuid
  END;

  IF NOT COALESCE(permitted, false) THEN
    RAISE EXCEPTION 'Acceso denegado';
  END IF;
  IF p_decision = 'resuelto_fusionado' AND pg_catalog.jsonb_typeof(p_merged_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Decisión inválida';
  END IF;

  target := CASE p_decision WHEN 'resuelto_local' THEN c.datos_locales ELSE p_merged_data END;

  IF c.entidad_tipo = 'rehearsal_attendance' THEN
    SELECT revision INTO rev
    FROM public.rehearsal_attendance
    WHERE id = c.entidad_id AND team_id = c.team_id
    FOR UPDATE;
    IF rev = c.revision_remota THEN
      UPDATE public.rehearsal_attendance
      SET estado = target->>'estado',
          nota = target->>'nota',
          registrado_por = me,
          registrado_en = pg_catalog.now(),
          revision = revision + 1
      WHERE id = c.entidad_id AND team_id = c.team_id;
    END IF;
  ELSIF c.entidad_tipo = 'song_practice_check' THEN
    SELECT revision INTO rev
    FROM public.song_practice_checks
    WHERE id = c.entidad_id AND team_id = c.team_id AND membership_id = me
    FOR UPDATE;
    IF rev = c.revision_remota THEN
      UPDATE public.song_practice_checks
      SET practicada = (target->>'practicada')::boolean,
          practicada_en = CASE WHEN (target->>'practicada')::boolean THEN pg_catalog.now() END,
          revision = revision + 1
      WHERE id = c.entidad_id AND team_id = c.team_id AND membership_id = me;
    END IF;
  ELSE
    SELECT revision INTO rev
    FROM public.monthly_schedule_proposals
    WHERE id = c.entidad_id AND team_id = c.team_id
    FOR UPDATE;
    IF rev = c.revision_remota THEN
      UPDATE public.monthly_schedule_proposals
      SET estado = target->>'estado',
          revision = revision + 1,
          publicada_en = CASE WHEN target->>'estado' = 'publicada' THEN COALESCE(publicada_en, pg_catalog.now()) ELSE publicada_en END,
          publicada_por = CASE WHEN target->>'estado' = 'publicada' THEN me ELSE publicada_por END
      WHERE id = c.entidad_id AND team_id = c.team_id;
    END IF;
  END IF;

  IF rev IS DISTINCT FROM c.revision_remota THEN
    RAISE EXCEPTION 'El registro cambió nuevamente';
  END IF;

  UPDATE public.sync_conflicts
  SET estado = p_decision,
      resuelto_por_membership_id = me,
      resuelto_en = pg_catalog.now()
  WHERE id = c.id
  RETURNING * INTO c;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), c.team_id, private.current_app_user_id(), me, 'remoto',
    'conflicto_resuelto', 'sync_conflict', c.id::text,
    pg_catalog.jsonb_build_object('decision', p_decision, 'entidad_tipo', c.entidad_tipo)
  );

  RETURN c;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_resolve_sync_conflict(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_sync_conflict(uuid, text, jsonb) TO authenticated, service_role;
