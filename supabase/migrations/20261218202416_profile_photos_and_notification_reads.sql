-- Private photos belong to the authenticated user. Reads are restricted to the owner.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos', 'profile-photos', false, 2097152, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY profile_photo_select ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY profile_photo_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY profile_photo_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Each member reads a team announcement independently across devices.
CREATE TABLE public.notification_reads (
  membership_id uuid NOT NULL REFERENCES public.memberships(id),
  notification_id uuid NOT NULL REFERENCES public.notifications(id),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, notification_id)
);
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.notification_reads TO authenticated;
CREATE POLICY notification_reads_select ON public.notification_reads FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.memberships m
  WHERE m.id = notification_reads.membership_id AND m.id = private.get_my_membership_id(m.team_id)
    AND private.has_active_membership(m.team_id)
));
CREATE POLICY notification_reads_insert ON public.notification_reads FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.memberships m JOIN public.notifications n ON n.team_id = m.team_id
  WHERE m.id = notification_reads.membership_id AND m.id = private.get_my_membership_id(m.team_id)
    AND private.has_active_membership(m.team_id) AND n.id = notification_reads.notification_id
    AND (n.membership_id IS NULL OR n.membership_id = m.id)
));
