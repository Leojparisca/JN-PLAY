-- Team deletion is an explicit, administrator-confirmed transaction.
CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME IN ('setlist_versions','setlist_version_items','proposal_decision_events')
     AND pg_catalog.current_setting('jnplay.allow_permanent_delete',true) = '1' THEN RETURN OLD; END IF;
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'audit_logs'
     AND pg_catalog.current_setting('jnplay.allow_team_delete',true) = '1'
     AND private.has_team_role(OLD.team_id,ARRAY['administrador']) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Los registros históricos (%) son inmutables (append-only).', TG_TABLE_NAME;
END $$;

CREATE FUNCTION public.rpc_delete_team_permanent(p_team_id uuid, p_confirm_name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_name text; tbl text;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.has_team_role(p_team_id,ARRAY['administrador']) THEN
    RAISE EXCEPTION 'Solo un administrador activo puede eliminar este equipo.' USING ERRCODE='42501';
  END IF;
  SELECT nombre INTO v_name FROM public.teams WHERE id=p_team_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Equipo no encontrado'; END IF;
  IF lower(btrim(COALESCE(p_confirm_name,''))) <> lower(btrim(v_name)) THEN
    RAISE EXCEPTION 'El nombre de confirmación no coincide.';
  END IF;
  PERFORM pg_catalog.set_config('jnplay.allow_team_delete','1',true);
  PERFORM pg_catalog.set_config('jnplay.allow_permanent_delete','1',true);
  PERFORM pg_catalog.set_config('jnplay.allow_publish','1',true);
  -- Reads have no team_id of their own.
  IF pg_catalog.to_regclass('public.notification_reads') IS NOT NULL THEN
    DELETE FROM public.notification_reads WHERE membership_id IN (SELECT id FROM public.memberships WHERE team_id=p_team_id)
      OR notification_id IN (SELECT id FROM public.notifications WHERE team_id=p_team_id);
  END IF;
  -- Child-first order follows the foreign keys. Optional tables are skipped on older installations.
  FOREACH tbl IN ARRAY ARRAY[
    'announcement_reads','notification_reads','push_subscriptions','proposal_decision_events','change_proposals',
    'setlist_collaborators','setlist_draft_items','participations','rehearsal_attendance','song_practice_checks',
    'assignments','announcements','services','setlist_version_items'
  ] LOOP
    IF tbl <> 'notification_reads' AND pg_catalog.to_regclass('public.'||tbl) IS NOT NULL THEN
      EXECUTE pg_catalog.format('DELETE FROM public.%I WHERE team_id=$1',tbl) USING p_team_id;
    END IF;
  END LOOP;
  UPDATE public.setlists SET version_vigente_id=NULL WHERE team_id=p_team_id;
  DELETE FROM public.setlist_versions WHERE team_id=p_team_id;
  DELETE FROM public.setlists WHERE team_id=p_team_id;
  FOREACH tbl IN ARRAY ARRAY[
    'chord_placements','section_lines','song_sections','song_resources','song_tags','arrangements','tags','songs',
    'monthly_schedule_proposals','notifications','perfiles_musicales','join_requests','invitations',
    'sync_conflicts','sync_operation_receipts','sync_deletions','migration_batches','audit_logs','memberships'
  ] LOOP
    IF pg_catalog.to_regclass('public.'||tbl) IS NOT NULL THEN
      EXECUTE pg_catalog.format('DELETE FROM public.%I WHERE team_id=$1',tbl) USING p_team_id;
    END IF;
  END LOOP;
  DELETE FROM public.teams WHERE id=p_team_id;
  PERFORM pg_catalog.set_config('jnplay.allow_team_delete','0',true);
  PERFORM pg_catalog.set_config('jnplay.allow_permanent_delete','0',true);
  PERFORM pg_catalog.set_config('jnplay.allow_publish','0',true);
  RETURN pg_catalog.jsonb_build_object('deleted',true,'team_id',p_team_id,'team_name',v_name);
END $$;
REVOKE ALL ON FUNCTION public.rpc_delete_team_permanent(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_team_permanent(uuid,text) TO authenticated;
