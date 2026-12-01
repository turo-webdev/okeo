-- 1. Enable Google Business Profile in connected_channels and channel_connect_sessions
ALTER TABLE public.connected_channels
	DROP CONSTRAINT IF EXISTS connected_channels_platform_check;
ALTER TABLE public.connected_channels
	ADD CONSTRAINT connected_channels_platform_check
	CHECK (platform IN ('whatsapp', 'instagram', 'facebook', 'googlebusiness'));

ALTER TABLE public.channel_connect_sessions
	DROP CONSTRAINT IF EXISTS channel_connect_sessions_platform_check;
ALTER TABLE public.channel_connect_sessions
	ADD CONSTRAINT channel_connect_sessions_platform_check
	CHECK (platform IN ('whatsapp', 'instagram', 'facebook', 'googlebusiness'));

-- 2. Store external_post_id on public_comments & add unique dedupe indexes for comments/reviews
ALTER TABLE public.public_comments
	ADD COLUMN IF NOT EXISTS external_post_id text;

CREATE UNIQUE INDEX IF NOT EXISTS public_comments_org_ext_comment_uniq
	ON public.public_comments (organization_id, external_comment_id)
	WHERE external_comment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reviews_org_ext_review_uniq
	ON public.reviews (organization_id, external_review_id)
	WHERE external_review_id IS NOT NULL;

-- 3. Add missing covering indexes flagged by Supabase Performance Advisor on channel_connect_sessions
CREATE INDEX IF NOT EXISTS channel_connect_sessions_connected_channel_idx
	ON public.channel_connect_sessions (organization_id, connected_channel_id)
	WHERE connected_channel_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS channel_connect_sessions_target_channel_idx
	ON public.channel_connect_sessions (organization_id, target_channel_id)
	WHERE target_channel_id IS NOT NULL;
