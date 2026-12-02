-- Content Media Library: private Supabase Storage bucket + media_assets catalog

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('content-media', 'content-media', false, 26214400)
ON CONFLICT (id) DO UPDATE
	SET public = false,
		file_size_limit = EXCLUDED.file_size_limit;

CREATE POLICY content_media_select_authenticated
ON storage.objects
FOR SELECT
TO authenticated
USING (
	bucket_id = 'content-media'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND ((storage.foldername(name))[1])::uuid IN (SELECT private.user_org_ids('viewer'))
);

CREATE POLICY content_media_insert_authenticated
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
	bucket_id = 'content-media'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND ((storage.foldername(name))[1])::uuid IN (SELECT private.user_org_ids('agent'))
);

CREATE POLICY content_media_update_authenticated
ON storage.objects
FOR UPDATE
TO authenticated
USING (
	bucket_id = 'content-media'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND ((storage.foldername(name))[1])::uuid IN (SELECT private.user_org_ids('agent'))
)
WITH CHECK (
	bucket_id = 'content-media'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND ((storage.foldername(name))[1])::uuid IN (SELECT private.user_org_ids('agent'))
);

CREATE POLICY content_media_delete_authenticated
ON storage.objects
FOR DELETE
TO authenticated
USING (
	bucket_id = 'content-media'
	AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	AND ((storage.foldername(name))[1])::uuid IN (SELECT private.user_org_ids('agent'))
);

CREATE TABLE public.media_assets (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	storage_path text NOT NULL,
	file_name text NOT NULL,
	mime_type text NOT NULL,
	media_kind text NOT NULL CHECK (media_kind IN ('image', 'video')),
	size_bytes integer NOT NULL CHECK (size_bytes >= 0),
	original_size_bytes integer CHECK (original_size_bytes IS NULL OR original_size_bytes >= 0),
	width integer CHECK (width IS NULL OR width > 0),
	height integer CHECK (height IS NULL OR height > 0),
	created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, storage_path)
);

CREATE INDEX idx_media_assets_org_created
ON public.media_assets (organization_id, created_at DESC);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

CREATE POLICY media_assets_select_authenticated
ON public.media_assets
FOR SELECT
TO authenticated
USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY media_assets_insert_authenticated
ON public.media_assets
FOR INSERT
TO authenticated
WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY media_assets_update_authenticated
ON public.media_assets
FOR UPDATE
TO authenticated
USING (organization_id IN (SELECT private.user_org_ids('agent')))
WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY media_assets_delete_authenticated
ON public.media_assets
FOR DELETE
TO authenticated
USING (organization_id IN (SELECT private.user_org_ids('agent')));

ALTER PUBLICATION supabase_realtime ADD TABLE public.media_assets;
