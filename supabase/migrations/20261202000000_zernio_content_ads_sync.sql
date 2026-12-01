-- Zernio sync columns & partial indexes for Content Posts and Ad Campaigns
ALTER TABLE public.content_posts
	ADD COLUMN IF NOT EXISTS publish_error text;

CREATE INDEX IF NOT EXISTS content_posts_external_post_id_idx
	ON public.content_posts (external_post_id)
	WHERE external_post_id IS NOT NULL;

ALTER TABLE public.ad_campaigns
	ADD COLUMN IF NOT EXISTS external_ad_id text,
	ADD COLUMN IF NOT EXISTS external_ad_account_id text,
	ADD COLUMN IF NOT EXISTS external_account_id text;

CREATE INDEX IF NOT EXISTS ad_campaigns_external_campaign_id_idx
	ON public.ad_campaigns (external_campaign_id)
	WHERE external_campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ad_campaigns_external_ad_id_idx
	ON public.ad_campaigns (external_ad_id)
	WHERE external_ad_id IS NOT NULL;
