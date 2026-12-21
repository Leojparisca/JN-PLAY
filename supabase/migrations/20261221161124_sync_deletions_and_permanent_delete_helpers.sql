-- Migración aditiva (parte 1/2): tombstones de borrado permanente y helpers privados
-- Mantiene SET search_path = '', SECURITY DEFINER y políticas RLS restrictivas.

CREATE TABLE IF NOT EXISTS public.sync_deletions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  entidad_tipo TEXT NOT NULL CHECK (entidad_tipo IN ('song', 'setlist')),
  entidad_id UUID NOT NULL,
  deleted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  sync_cursor BIGINT NOT NULL DEFAULT pg_catalog.nextval('public.sync_change_seq'),
  CONSTRAINT uq_sync_deletions_entity UNIQUE (team_id, entidad_tipo, entidad_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_deletions_team_cursor
  ON public.sync_deletions(team_id, sync_cursor);

ALTER TABLE public.sync_deletions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sync_deletions_select ON public.sync_deletions;
CREATE POLICY sync_deletions_select ON public.sync_deletions
  FOR SELECT
  USING (private.has_active_membership(team_id));

REVOKE ALL ON TABLE public.sync_deletions FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.sync_deletions TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME IN ('setlist_versions', 'setlist_version_items', 'proposal_decision_events')
     AND pg_catalog.current_setting('jnplay.allow_permanent_delete', TRUE) = '1' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Los registros históricos (%) son inmutables (append-only).', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION private.permanent_delete_song(
  p_team_id UUID,
  p_song_id UUID,
  p_user_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_song_rev INTEGER := 1;
  v_affected_setlist_id UUID;
BEGIN
  SELECT s.revision INTO v_song_rev
  FROM public.songs s
  WHERE s.id = p_song_id AND s.team_id = p_team_id
  FOR UPDATE;

  IF FOUND THEN
    FOR v_affected_setlist_id IN
      SELECT DISTINCT d.setlist_id
      FROM public.setlist_draft_items d
      WHERE d.song_id = p_song_id AND d.team_id = p_team_id
    LOOP
      DELETE FROM public.setlist_draft_items
      WHERE setlist_id = v_affected_setlist_id
        AND song_id = p_song_id
        AND team_id = p_team_id;

      UPDATE public.setlist_draft_items
      SET posicion = posicion + 1000000
      WHERE setlist_id = v_affected_setlist_id AND team_id = p_team_id;

      WITH renumbered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY posicion ASC) AS new_pos
        FROM public.setlist_draft_items
        WHERE setlist_id = v_affected_setlist_id AND team_id = p_team_id
      )
      UPDATE public.setlist_draft_items d
      SET posicion = r.new_pos::INTEGER,
          updated_by = p_user_id,
          updated_at = pg_catalog.now()
      FROM renumbered r
      WHERE d.id = r.id;

      UPDATE public.setlists
      SET revision_borrador = revision_borrador + 1
      WHERE id = v_affected_setlist_id AND team_id = p_team_id;
    END LOOP;

    DELETE FROM public.song_resources WHERE song_id = p_song_id AND team_id = p_team_id;
    DELETE FROM public.song_tags WHERE song_id = p_song_id AND team_id = p_team_id;
    DELETE FROM public.chord_placements
    WHERE line_id IN (
      SELECT l.id
      FROM public.section_lines l
      JOIN public.song_sections sc ON sc.id = l.section_id
      JOIN public.arrangements ar ON ar.id = sc.arrangement_id
      WHERE ar.song_id = p_song_id AND ar.team_id = p_team_id
    );
    DELETE FROM public.section_lines
    WHERE section_id IN (
      SELECT sc.id
      FROM public.song_sections sc
      JOIN public.arrangements ar ON ar.id = sc.arrangement_id
      WHERE ar.song_id = p_song_id AND ar.team_id = p_team_id
    );
    DELETE FROM public.song_sections
    WHERE arrangement_id IN (
      SELECT ar.id FROM public.arrangements ar
      WHERE ar.song_id = p_song_id AND ar.team_id = p_team_id
    );
    DELETE FROM public.arrangements WHERE song_id = p_song_id AND team_id = p_team_id;
    DELETE FROM public.songs WHERE id = p_song_id AND team_id = p_team_id;
  ELSE
    v_song_rev := 1;
  END IF;

  INSERT INTO public.sync_deletions (team_id, entidad_tipo, entidad_id, deleted_by, deleted_at, sync_cursor)
  VALUES (p_team_id, 'song', p_song_id, p_user_id, pg_catalog.now(), pg_catalog.nextval('public.sync_change_seq'))
  ON CONFLICT (team_id, entidad_tipo, entidad_id) DO UPDATE
    SET deleted_by = EXCLUDED.deleted_by,
        deleted_at = EXCLUDED.deleted_at,
        sync_cursor = pg_catalog.nextval('public.sync_change_seq');

  RETURN COALESCE(v_song_rev, 1);
END;
$$;

CREATE OR REPLACE FUNCTION private.permanent_delete_setlist(
  p_team_id UUID,
  p_setlist_id UUID,
  p_user_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rev INTEGER := 1;
  v_ver RECORD;
BEGIN
  SELECT sl.revision_borrador INTO v_rev
  FROM public.setlists sl
  WHERE sl.id = p_setlist_id AND sl.team_id = p_team_id
  FOR UPDATE;

  IF FOUND THEN
    PERFORM pg_catalog.set_config('jnplay.allow_publish', '1', TRUE);
    PERFORM pg_catalog.set_config('jnplay.allow_permanent_delete', '1', TRUE);

    UPDATE public.services
    SET setlist_id = NULL,
        setlist_version_id = NULL,
        revision = revision + 1
    WHERE team_id = p_team_id
      AND (
        setlist_id = p_setlist_id
        OR setlist_version_id IN (
          SELECT sv.id FROM public.setlist_versions sv
          WHERE sv.setlist_id = p_setlist_id AND sv.team_id = p_team_id
        )
      );

    UPDATE public.setlists
    SET version_vigente_id = NULL
    WHERE id = p_setlist_id AND team_id = p_team_id;

    DELETE FROM public.proposal_decision_events
    WHERE team_id = p_team_id
      AND proposal_id IN (
        SELECT cp.id FROM public.change_proposals cp
        WHERE cp.setlist_id = p_setlist_id AND cp.team_id = p_team_id
      );
    DELETE FROM public.change_proposals WHERE setlist_id = p_setlist_id AND team_id = p_team_id;
    DELETE FROM public.setlist_collaborators WHERE setlist_id = p_setlist_id AND team_id = p_team_id;
    DELETE FROM public.setlist_draft_items WHERE setlist_id = p_setlist_id AND team_id = p_team_id;

    FOR v_ver IN
      SELECT sv.id
      FROM public.setlist_versions sv
      WHERE sv.setlist_id = p_setlist_id AND sv.team_id = p_team_id
      ORDER BY sv.numero_version DESC
    LOOP
      DELETE FROM public.setlist_version_items
      WHERE setlist_version_id = v_ver.id AND team_id = p_team_id;

      DELETE FROM public.setlist_versions
      WHERE id = v_ver.id AND team_id = p_team_id;
    END LOOP;

    DELETE FROM public.setlists WHERE id = p_setlist_id AND team_id = p_team_id;
  ELSE
    v_rev := 1;
  END IF;

  INSERT INTO public.sync_deletions (team_id, entidad_tipo, entidad_id, deleted_by, deleted_at, sync_cursor)
  VALUES (p_team_id, 'setlist', p_setlist_id, p_user_id, pg_catalog.now(), pg_catalog.nextval('public.sync_change_seq'))
  ON CONFLICT (team_id, entidad_tipo, entidad_id) DO UPDATE
    SET deleted_by = EXCLUDED.deleted_by,
        deleted_at = EXCLUDED.deleted_at,
        sync_cursor = pg_catalog.nextval('public.sync_change_seq');

  RETURN COALESCE(v_rev, 1);
END;
$$;

REVOKE ALL ON FUNCTION private.permanent_delete_song(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.permanent_delete_setlist(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.permanent_delete_song(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION private.permanent_delete_setlist(UUID, UUID, UUID) TO service_role;
