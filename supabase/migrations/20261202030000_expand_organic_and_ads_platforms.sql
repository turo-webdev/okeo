ALTER TABLE public.connected_channels
	DROP CONSTRAINT IF EXISTS connected_channels_platform_check;
ALTER TABLE public.connected_channels
	ADD CONSTRAINT connected_channels_platform_check
	CHECK (platform IN (
		'whatsapp', 'instagram', 'facebook', 'googlebusiness',
		'tiktok', 'youtube', 'linkedin',
		'metaads', 'googleads', 'tiktokads'
	));

ALTER TABLE public.channel_connect_sessions
	DROP CONSTRAINT IF EXISTS channel_connect_sessions_platform_check;
ALTER TABLE public.channel_connect_sessions
	ADD CONSTRAINT channel_connect_sessions_platform_check
	CHECK (platform IN (
		'whatsapp', 'instagram', 'facebook', 'googlebusiness',
		'tiktok', 'youtube', 'linkedin',
		'metaads', 'googleads', 'tiktokads'
	));

ALTER TABLE public.content_posts
	DROP CONSTRAINT IF EXISTS content_posts_platform_check;
ALTER TABLE public.content_posts
	ADD CONSTRAINT content_posts_platform_check
	CHECK (platform IN (
		'instagram', 'facebook', 'whatsapp', 'tiktok', 'youtube', 'linkedin', 'googlebusiness'
	));

ALTER TABLE public.public_comments
	DROP CONSTRAINT IF EXISTS public_comments_platform_check;
ALTER TABLE public.public_comments
	ADD CONSTRAINT public_comments_platform_check
	CHECK (platform IN ('instagram', 'facebook', 'tiktok', 'youtube', 'linkedin'));

ALTER TABLE public.ad_campaigns
	DROP CONSTRAINT IF EXISTS ad_campaigns_platform_check;
ALTER TABLE public.ad_campaigns
	ADD CONSTRAINT ad_campaigns_platform_check
	CHECK (platform IN ('instagram', 'facebook', 'metaads', 'googleads', 'tiktokads'));
