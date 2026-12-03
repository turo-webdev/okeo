-- Best-of-Both-Worlds Conversion Tracking:
-- 1) ad_tracking_sites (Zernio 1st-party customHostname + Okeo zero-DNS pixel p.js)
-- 2) ad_sales_sources (Stripe Connect read-only, Inbound Sale Webhook, Shopify)
-- 3) attribution jsonb on contacts & conversations (ctwa_clid, fbc, fbp, gclid, visitor_id, utm_*)
-- 4) action_source, match_signals, attribution_payload on ad_conversion_events

-- 1. Tracking Sites por organización
CREATE TABLE IF NOT EXISTS public.ad_tracking_sites (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	mode text NOT NULL DEFAULT 'okeo_pixel' CHECK (mode IN ('custom_domain', 'okeo_pixel')),
	domain text NOT NULL,
	allowed_domains text[] NOT NULL DEFAULT '{}'::text[],
	public_key text NOT NULL UNIQUE,
	zernio_site_id text,
	zernio_site_key text,
	custom_hostname text,
	custom_hostname_status text CHECK (
		custom_hostname_status IS NULL OR custom_hostname_status IN ('pending', 'active', 'failed')
	),
	dns_cname_name text,
	dns_cname_target text,
	install_snippet text,
	setup_status text NOT NULL DEFAULT 'pending' CHECK (setup_status IN ('pending', 'ready', 'failed')),
	checks jsonb NOT NULL DEFAULT '[]'::jsonb,
	capture_forms boolean NOT NULL DEFAULT true,
	is_active boolean NOT NULL DEFAULT true,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, domain)
);

CREATE INDEX IF NOT EXISTS ad_tracking_sites_org_active_idx
	ON public.ad_tracking_sites (organization_id, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS ad_tracking_sites_public_key_idx
	ON public.ad_tracking_sites (public_key);

CREATE TRIGGER ad_tracking_sites_set_updated_at
	BEFORE UPDATE ON public.ad_tracking_sites
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

REVOKE ALL ON TABLE public.ad_tracking_sites FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ad_tracking_sites TO authenticated;
GRANT ALL ON TABLE public.ad_tracking_sites TO service_role;

ALTER TABLE public.ad_tracking_sites ENABLE ROW LEVEL SECURITY;

CREATE POLICY ad_tracking_sites_select_member
	ON public.ad_tracking_sites FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY ad_tracking_sites_insert_admin
	ON public.ad_tracking_sites FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_tracking_sites_update_admin
	ON public.ad_tracking_sites FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_tracking_sites_delete_admin
	ON public.ad_tracking_sites FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- 2. Fuentes de venta no-mensajería (no consumen cupos de canales)
CREATE TABLE IF NOT EXISTS public.ad_sales_sources (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	source_type text NOT NULL CHECK (source_type IN ('stripe', 'webhook', 'shopify')),
	label text NOT NULL DEFAULT '',
	external_account_id text,
	webhook_token_hash text UNIQUE,
	webhook_token_prefix text,
	is_active boolean NOT NULL DEFAULT true,
	metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, source_type)
);

CREATE INDEX IF NOT EXISTS ad_sales_sources_org_active_idx
	ON public.ad_sales_sources (organization_id, is_active);

CREATE TRIGGER ad_sales_sources_set_updated_at
	BEFORE UPDATE ON public.ad_sales_sources
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

REVOKE ALL ON TABLE public.ad_sales_sources FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ad_sales_sources TO authenticated;
GRANT ALL ON TABLE public.ad_sales_sources TO service_role;

ALTER TABLE public.ad_sales_sources ENABLE ROW LEVEL SECURITY;

CREATE POLICY ad_sales_sources_select_member
	ON public.ad_sales_sources FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY ad_sales_sources_insert_admin
	ON public.ad_sales_sources FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_sales_sources_update_admin
	ON public.ad_sales_sources FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_sales_sources_delete_admin
	ON public.ad_sales_sources FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- 3. Atribución persistente en contacts & conversations (ctwa_clid, clickIds, UTMs)
ALTER TABLE public.contacts
	ADD COLUMN IF NOT EXISTS attribution jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.conversations
	ADD COLUMN IF NOT EXISTS attribution jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 4. Telemetría extendida en ad_conversion_events
ALTER TABLE public.ad_conversion_events
	ADD COLUMN IF NOT EXISTS action_source text NOT NULL DEFAULT 'crm'
	CHECK (action_source IN ('web', 'app', 'offline', 'crm', 'phone_call', 'system_generated', 'business_messaging'));

ALTER TABLE public.ad_conversion_events
	ADD COLUMN IF NOT EXISTS match_signals jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.ad_conversion_events
	ADD COLUMN IF NOT EXISTS attribution_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
