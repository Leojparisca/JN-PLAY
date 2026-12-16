-- JN PLAY — Migración 20261216203800: Índices de claves foráneas y RPC oficial de restauración de setlists
-- Optimiza consultas con joins/RLS (unindexed_foreign_keys) y provee rpc_restore_setlist_official para Categoría 3.

-- ============================================================================
-- 1. ÍNDICES DE COBERTURA PARA CLAVES FORÁNEAS
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_teams_created_by
  ON public.teams(created_by);

CREATE INDEX IF NOT EXISTS idx_memberships_aprobada_por
  ON public.memberships(aprobada_por);

CREATE INDEX IF NOT EXISTS idx_memberships_suspendida_por
  ON public.memberships(suspendida_por);

CREATE INDEX IF NOT EXISTS idx_memberships_finalizada_por
  ON public.memberships(finalizada_por);

CREATE INDEX IF NOT EXISTS idx_invitations_creator_membership
  ON public.invitations(invitado_por_membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_invitations_aceptada_por
  ON public.invitations(aceptada_por_user_id);

CREATE INDEX IF NOT EXISTS idx_invitations_revocada_por
  ON public.invitations(revocada_por);

CREATE INDEX IF NOT EXISTS idx_join_requests_team
  ON public.join_requests(team_id);

CREATE INDEX IF NOT EXISTS idx_join_requests_solicitante
  ON public.join_requests(solicitante_user_id);

CREATE INDEX IF NOT EXISTS idx_join_requests_invitation
  ON public.join_requests(invitation_id);

CREATE INDEX IF NOT EXISTS idx_join_requests_reviewer
  ON public.join_requests(revisada_por_membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_perfiles_membership
  ON public.perfiles_musicales(membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_arrangements_song_team
  ON public.arrangements(song_id, team_id);

CREATE INDEX IF NOT EXISTS idx_song_sections_arr_team
  ON public.song_sections(arrangement_id, team_id);

CREATE INDEX IF NOT EXISTS idx_section_lines_sec_team
  ON public.section_lines(section_id, team_id);

CREATE INDEX IF NOT EXISTS idx_chord_placements_line_team
  ON public.chord_placements(line_id, team_id);

CREATE INDEX IF NOT EXISTS idx_song_resources_song_team
  ON public.song_resources(song_id, team_id);

CREATE INDEX IF NOT EXISTS idx_song_resources_arr_song_team
  ON public.song_resources(arrangement_id, song_id, team_id);

CREATE INDEX IF NOT EXISTS idx_song_tags_tag_team
  ON public.song_tags(tag_id, team_id);

CREATE INDEX IF NOT EXISTS idx_setlists_vigente_version
  ON public.setlists(version_vigente_id, id, team_id);

CREATE INDEX IF NOT EXISTS idx_sdi_arr_song_team
  ON public.setlist_draft_items(arrangement_id, song_id, team_id);

CREATE INDEX IF NOT EXISTS idx_sv_prev_version
  ON public.setlist_versions(version_anterior_id, setlist_id, team_id);

CREATE INDEX IF NOT EXISTS idx_svi_version_setlist_team
  ON public.setlist_version_items(setlist_version_id, setlist_id, team_id);

CREATE INDEX IF NOT EXISTS idx_sc_membership_team
  ON public.setlist_collaborators(membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_cp_setlist_team
  ON public.change_proposals(setlist_id, team_id);

CREATE INDEX IF NOT EXISTS idx_cp_author_team
  ON public.change_proposals(autor_membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_pde_proposal_team
  ON public.proposal_decision_events(proposal_id, team_id);

CREATE INDEX IF NOT EXISTS idx_pde_actor_team
  ON public.proposal_decision_events(actor_membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_services_responsable
  ON public.services(responsable_membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_services_setlist_version
  ON public.services(setlist_version_id, setlist_id, team_id);

CREATE INDEX IF NOT EXISTS idx_assignments_service_team
  ON public.assignments(service_id, team_id);

CREATE INDEX IF NOT EXISTS idx_assignments_membership_team
  ON public.assignments(membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_participations_assignment_strict
  ON public.participations(assignment_id, service_id, team_id, membership_id);

CREATE INDEX IF NOT EXISTS idx_announcements_service_team
  ON public.announcements(service_id, team_id);

CREATE INDEX IF NOT EXISTS idx_notifications_membership_team
  ON public.notifications(membership_id, team_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user
  ON public.audit_logs(actor_user_id);

CREATE INDEX IF NOT EXISTS idx_sync_receipts_actor_user
  ON public.sync_operation_receipts(actor_user_id);

CREATE INDEX IF NOT EXISTS idx_migration_batches_team
  ON public.migration_batches(team_id);

CREATE INDEX IF NOT EXISTS idx_migration_batches_imported_by
  ON public.migration_batches(imported_by_user_id);

-- ============================================================================
-- 2. RESTAURACIÓN OFICIAL DE SETLIST ARCHIVADO (CATEGORÍA 3: SOLO EN LÍNEA)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_restore_setlist_official(
  p_setlist_id UUID,
  p_motivo TEXT DEFAULT NULL
)
RETURNS public.setlists
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sl public.setlists;
  v_actor_user_id UUID := private.current_app_user_id();
  v_actor_membership_id UUID;
  v_next_estado TEXT;
BEGIN
  SELECT * INTO v_sl FROM public.setlists WHERE id = p_setlist_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setlist no encontrado.';
  END IF;

  IF NOT private.has_team_role(v_sl.team_id, ARRAY['administrador', 'director_musical']) THEN
    RAISE EXCEPTION 'Solo Administrador o Director musical activo pueden restaurar un setlist archivado.';
  END IF;

  IF v_sl.estado <> 'archivado' THEN
    RETURN v_sl;
  END IF;

  v_actor_membership_id := private.get_my_membership_id(v_sl.team_id);
  v_next_estado := CASE WHEN v_sl.version_vigente_id IS NOT NULL THEN 'publicado' ELSE 'borrador' END;

  PERFORM pg_catalog.set_config('jnplay.trusted_rpc', '1', TRUE);
  IF v_next_estado = 'publicado' THEN
    PERFORM pg_catalog.set_config('jnplay.allow_publish', '1', TRUE);
  END IF;

  UPDATE public.setlists
  SET estado = v_next_estado,
      restored_by = v_actor_user_id,
      restored_at = pg_catalog.now(),
      revision_borrador = revision_borrador + 1
  WHERE id = v_sl.id
  RETURNING * INTO v_sl;

  INSERT INTO public.audit_logs (
    id, team_id, actor_user_id, actor_membership_id, origen_evento, accion, entidad_tipo, entidad_id, contexto
  )
  VALUES (
    pg_catalog.gen_random_uuid(), v_sl.team_id, v_actor_user_id, v_actor_membership_id, 'remoto',
    'setlist_restaurado_oficial', 'setlist', v_sl.id::TEXT,
    pg_catalog.jsonb_build_object(
      'estado_resultante', v_next_estado,
      'motivo', NULLIF(pg_catalog.btrim(p_motivo), '')
    )
  );

  RETURN v_sl;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_restore_setlist_official(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_restore_setlist_official(UUID, TEXT) TO authenticated, service_role;
