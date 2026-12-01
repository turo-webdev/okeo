-- Okeo MiniPM Core Schema: Content Posts, Ad Campaigns, Public Comments, Reviews & Origin Chain

-- 1. Workspace IANA timezone (default America/Mexico_City)
ALTER TABLE public.organizations
	ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Mexico_City';

-- 2. Content Posts
CREATE TABLE public.content_posts (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	title text NOT NULL,
	caption text NOT NULL DEFAULT '',
	channel_ids uuid[] NOT NULL DEFAULT '{}',
	platform text NOT NULL DEFAULT 'instagram'
		CHECK (platform IN ('instagram', 'facebook', 'whatsapp')),
	media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
	status text NOT NULL DEFAULT 'draft'
		CHECK (status IN ('draft', 'scheduled', 'published', 'failed')),
	scheduled_at timestamptz,
	published_at timestamptz,
	timezone text NOT NULL DEFAULT 'America/Mexico_City',
	external_post_id text,
	is_demo boolean NOT NULL DEFAULT false,
	created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, id)
);

CREATE INDEX content_posts_org_status_idx
	ON public.content_posts (organization_id, status, scheduled_at);
CREATE INDEX content_posts_created_by_idx
	ON public.content_posts (created_by);

CREATE TRIGGER content_posts_set_updated_at
	BEFORE UPDATE ON public.content_posts
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

-- 3. Ad Campaigns
CREATE TABLE public.ad_campaigns (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	source_post_id uuid,
	name text NOT NULL,
	platform text NOT NULL DEFAULT 'instagram'
		CHECK (platform IN ('instagram', 'facebook')),
	objective text NOT NULL DEFAULT 'messages'
		CHECK (objective IN ('messages', 'traffic', 'engagement')),
	currency text NOT NULL DEFAULT 'MXN'
		CHECK (currency IN ('MXN', 'USD')),
	daily_budget_cents bigint NOT NULL DEFAULT 0 CHECK (daily_budget_cents >= 0),
	duration_days integer NOT NULL DEFAULT 7 CHECK (duration_days >= 1 AND duration_days <= 365),
	status text NOT NULL DEFAULT 'draft'
		CHECK (status IN ('draft', 'active', 'paused', 'completed', 'error')),
	external_campaign_id text,
	metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
	starts_at timestamptz,
	ends_at timestamptz,
	is_demo boolean NOT NULL DEFAULT false,
	created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, id),
	FOREIGN KEY (organization_id, source_post_id)
		REFERENCES public.content_posts(organization_id, id) ON DELETE SET NULL (source_post_id)
);

CREATE INDEX ad_campaigns_org_status_idx
	ON public.ad_campaigns (organization_id, status, created_at DESC);
CREATE INDEX ad_campaigns_org_post_idx
	ON public.ad_campaigns (organization_id, source_post_id);
CREATE INDEX ad_campaigns_created_by_idx
	ON public.ad_campaigns (created_by);

CREATE TRIGGER ad_campaigns_set_updated_at
	BEFORE UPDATE ON public.ad_campaigns
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

-- 4. Public Comments (distinct public stream linked to Content posts and optional DM conversation)
CREATE TABLE public.public_comments (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	channel_id uuid,
	post_id uuid,
	contact_id uuid,
	dm_conversation_id uuid,
	external_comment_id text,
	platform text NOT NULL DEFAULT 'instagram'
		CHECK (platform IN ('instagram', 'facebook')),
	author_name text NOT NULL,
	author_handle text NOT NULL DEFAULT '',
	body text NOT NULL,
	public_reply text,
	public_reply_status text NOT NULL DEFAULT 'none'
		CHECK (public_reply_status IN ('none', 'queued', 'published', 'failed', 'demo_local')),
	public_replied_at timestamptz,
	status text NOT NULL DEFAULT 'open'
		CHECK (status IN ('open', 'resolved')),
	assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
	is_demo boolean NOT NULL DEFAULT false,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, id),
	FOREIGN KEY (organization_id, channel_id)
		REFERENCES public.connected_channels(organization_id, id) ON DELETE SET NULL (channel_id),
	FOREIGN KEY (organization_id, post_id)
		REFERENCES public.content_posts(organization_id, id) ON DELETE SET NULL (post_id),
	FOREIGN KEY (organization_id, contact_id)
		REFERENCES public.contacts(organization_id, id) ON DELETE SET NULL (contact_id),
	FOREIGN KEY (organization_id, dm_conversation_id)
		REFERENCES public.conversations(organization_id, id) ON DELETE SET NULL (dm_conversation_id)
);

CREATE INDEX public_comments_org_created_idx
	ON public.public_comments (organization_id, status, created_at DESC);
CREATE INDEX public_comments_org_channel_idx
	ON public.public_comments (organization_id, channel_id);
CREATE INDEX public_comments_org_post_idx
	ON public.public_comments (organization_id, post_id);
CREATE INDEX public_comments_org_contact_idx
	ON public.public_comments (organization_id, contact_id);
CREATE INDEX public_comments_org_dm_conv_idx
	ON public.public_comments (organization_id, dm_conversation_id);
CREATE INDEX public_comments_assigned_to_idx
	ON public.public_comments (assigned_to);

CREATE TRIGGER public_comments_set_updated_at
	BEFORE UPDATE ON public.public_comments
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

-- 5. Reviews (dedicated public review stream, separate from post comments)
CREATE TABLE public.reviews (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	channel_id uuid,
	external_review_id text,
	provider_platform text NOT NULL DEFAULT 'google'
		CHECK (provider_platform IN ('google', 'facebook')),
	author_name text NOT NULL,
	rating smallint NOT NULL CHECK (rating >= 1 AND rating <= 5),
	body text NOT NULL DEFAULT '',
	public_reply text,
	reply_status text NOT NULL DEFAULT 'unanswered'
		CHECK (reply_status IN ('unanswered', 'published', 'failed', 'demo_local')),
	replied_at timestamptz,
	replied_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
	is_demo boolean NOT NULL DEFAULT false,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, id),
	FOREIGN KEY (organization_id, channel_id)
		REFERENCES public.connected_channels(organization_id, id) ON DELETE SET NULL (channel_id)
);

CREATE INDEX reviews_org_created_idx
	ON public.reviews (organization_id, reply_status, created_at DESC);
CREATE INDEX reviews_org_channel_idx
	ON public.reviews (organization_id, channel_id);
CREATE INDEX reviews_replied_by_idx
	ON public.reviews (replied_by);

CREATE TRIGGER reviews_set_updated_at
	BEFORE UPDATE ON public.reviews
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

-- 6. Origin-chain columns on conversations and deals
ALTER TABLE public.conversations
	ADD COLUMN IF NOT EXISTS source_post_id uuid,
	ADD COLUMN IF NOT EXISTS source_ad_id uuid,
	ADD COLUMN IF NOT EXISTS source_comment_id uuid,
	ADD COLUMN IF NOT EXISTS origin_type text NOT NULL DEFAULT 'direct'
		CHECK (origin_type IN ('direct', 'ad', 'comment', 'post')),
	ADD COLUMN IF NOT EXISTS origin_label text;

ALTER TABLE public.conversations
	ADD CONSTRAINT conversations_org_source_post_fkey
		FOREIGN KEY (organization_id, source_post_id)
		REFERENCES public.content_posts(organization_id, id) ON DELETE SET NULL (source_post_id),
	ADD CONSTRAINT conversations_org_source_ad_fkey
		FOREIGN KEY (organization_id, source_ad_id)
		REFERENCES public.ad_campaigns(organization_id, id) ON DELETE SET NULL (source_ad_id),
	ADD CONSTRAINT conversations_org_source_comment_fkey
		FOREIGN KEY (organization_id, source_comment_id)
		REFERENCES public.public_comments(organization_id, id) ON DELETE SET NULL (source_comment_id);

CREATE INDEX conversations_org_source_post_idx
	ON public.conversations (organization_id, source_post_id);
CREATE INDEX conversations_org_source_ad_idx
	ON public.conversations (organization_id, source_ad_id);
CREATE INDEX conversations_org_source_comment_idx
	ON public.conversations (organization_id, source_comment_id);

ALTER TABLE public.deals
	ADD COLUMN IF NOT EXISTS source_post_id uuid,
	ADD COLUMN IF NOT EXISTS source_ad_id uuid,
	ADD COLUMN IF NOT EXISTS source_comment_id uuid;

ALTER TABLE public.deals
	ADD CONSTRAINT deals_org_source_post_fkey
		FOREIGN KEY (organization_id, source_post_id)
		REFERENCES public.content_posts(organization_id, id) ON DELETE SET NULL (source_post_id),
	ADD CONSTRAINT deals_org_source_ad_fkey
		FOREIGN KEY (organization_id, source_ad_id)
		REFERENCES public.ad_campaigns(organization_id, id) ON DELETE SET NULL (source_ad_id),
	ADD CONSTRAINT deals_org_source_comment_fkey
		FOREIGN KEY (organization_id, source_comment_id)
		REFERENCES public.public_comments(organization_id, id) ON DELETE SET NULL (source_comment_id);

CREATE INDEX deals_org_source_post_idx
	ON public.deals (organization_id, source_post_id);
CREATE INDEX deals_org_source_ad_idx
	ON public.deals (organization_id, source_ad_id);
CREATE INDEX deals_org_source_comment_idx
	ON public.deals (organization_id, source_comment_id);

-- 7. Grants & RLS (AGENTS.md §3)
REVOKE ALL ON TABLE
	public.content_posts,
	public.ad_campaigns,
	public.public_comments,
	public.reviews
FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
	public.content_posts,
	public.ad_campaigns,
	public.public_comments,
	public.reviews
TO authenticated;

GRANT ALL ON TABLE
	public.content_posts,
	public.ad_campaigns,
	public.public_comments,
	public.reviews
TO service_role;

ALTER TABLE public.content_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- content_posts policies
CREATE POLICY content_posts_select_member
	ON public.content_posts FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY content_posts_insert_agent
	ON public.content_posts FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY content_posts_update_agent
	ON public.content_posts FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('agent')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY content_posts_delete_admin
	ON public.content_posts FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- ad_campaigns policies
CREATE POLICY ad_campaigns_select_member
	ON public.ad_campaigns FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY ad_campaigns_insert_agent
	ON public.ad_campaigns FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY ad_campaigns_update_agent
	ON public.ad_campaigns FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('agent')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY ad_campaigns_delete_admin
	ON public.ad_campaigns FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- public_comments policies
CREATE POLICY public_comments_select_member
	ON public.public_comments FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY public_comments_insert_agent
	ON public.public_comments FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY public_comments_update_agent
	ON public.public_comments FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('agent')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY public_comments_delete_admin
	ON public.public_comments FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- reviews policies
CREATE POLICY reviews_select_member
	ON public.reviews FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY reviews_insert_agent
	ON public.reviews FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY reviews_update_agent
	ON public.reviews FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('agent')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('agent')));

CREATE POLICY reviews_delete_admin
	ON public.reviews FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- 8. Add new tables to Supabase Realtime publication
DO $$
DECLARE
	v_tbl text;
	v_tables text[] := ARRAY['public_comments', 'reviews', 'content_posts', 'ad_campaigns'];
BEGIN
	IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
		FOREACH v_tbl IN ARRAY v_tables LOOP
			IF NOT EXISTS (
				SELECT 1
				FROM pg_publication_tables
				WHERE pubname = 'supabase_realtime'
				  AND schemaname = 'public'
				  AND tablename = v_tbl
			) THEN
				EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
			END IF;
		END LOOP;
	END IF;
END;
$$;
