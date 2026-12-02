-- QW-4: Private Storage bucket for user profile avatars (2 MB limit)

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('user-avatars', 'user-avatars', false, 2097152)
ON CONFLICT (id) DO UPDATE
	SET public = false,
		file_size_limit = EXCLUDED.file_size_limit;

CREATE POLICY user_avatars_select_own_or_coworker
ON storage.objects
FOR SELECT
TO authenticated
USING (
	bucket_id = 'user-avatars'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND (
		((storage.foldername(name))[1])::uuid = (select auth.uid())
		OR ((storage.foldername(name))[1])::uuid IN (
			SELECT om.user_id
			FROM public.organization_members om
			WHERE om.organization_id IN (SELECT private.user_org_ids('viewer'))
		)
	)
);

CREATE POLICY user_avatars_insert_own
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
	bucket_id = 'user-avatars'
	AND (storage.foldername(name))[1] = (select auth.uid())::text
);

CREATE POLICY user_avatars_update_own
ON storage.objects
FOR UPDATE
TO authenticated
USING (
	bucket_id = 'user-avatars'
	AND (storage.foldername(name))[1] = (select auth.uid())::text
)
WITH CHECK (
	bucket_id = 'user-avatars'
	AND (storage.foldername(name))[1] = (select auth.uid())::text
);

CREATE POLICY user_avatars_delete_own
ON storage.objects
FOR DELETE
TO authenticated
USING (
	bucket_id = 'user-avatars'
	AND (storage.foldername(name))[1] = (select auth.uid())::text
);
