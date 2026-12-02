-- QW-5 & Deep Dive 3C: Ads CAPI Destinations, Stage Conversion Mapping & Round-Trip Conversion Log

-- 1. Mapeo opcional de etapa de pipeline hacia evento estándar de Conversions API
ALTER TABLE public.pipeline_stages
	ADD COLUMN IF NOT EXISTS capi_event_name text
	CHECK (capi_event_name IS NULL OR capi_event_name IN ('Lead', 'QualifiedLead', 'Purchase', 'Disqualified'));

UPDATE public.pipeline_stages
SET capi_event_name = CASE
	WHEN lower(slug) IN ('nuevo', 'new', 'lead') THEN 'Lead'
	WHEN lower(slug) IN ('calificado', 'qualified', 'cotizacion', 'propuesta') THEN 'QualifiedLead'
	WHEN terminal_outcome = 'won'
		OR lower(slug) IN ('won', 'ganado', 'cliente', 'closed_won') THEN 'Purchase'
	WHEN terminal_outcome = 'lost'
		OR lower(slug) IN ('lost', 'perdido', 'disqualified', 'closed_lost') THEN 'Disqualified'
	ELSE capi_event_name
END
WHERE capi_event_name IS NULL;

-- 2. Asegurar UNIQUE (organization_id, id) en deals para FK compuesta desde ad_conversion_events
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'deals_organization_id_id_key'
			AND conrelid = 'public.deals'::regclass
	) THEN
		ALTER TABLE public.deals
			ADD CONSTRAINT deals_organization_id_id_key UNIQUE (organization_id, id);
	END IF;
END
$$;

-- 3. Destinos CAPI configurados por organización (Meta Pixel / Google Conversion Action / TikTok Pixel)
CREATE TABLE IF NOT EXISTS public.ad_capi_destinations (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	channel_id uuid,
	platform text NOT NULL CHECK (platform IN ('metaads', 'googleads', 'tiktokads')),
	external_account_id text NOT NULL,
	destination_id text NOT NULL,
	label text NOT NULL DEFAULT '',
	is_active boolean NOT NULL DEFAULT true,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, platform, destination_id),
	FOREIGN KEY (organization_id, channel_id)
		REFERENCES public.connected_channels(organization_id, id)
		ON DELETE SET NULL (channel_id)
);

CREATE INDEX IF NOT EXISTS ad_capi_destinations_org_active_idx
	ON public.ad_capi_destinations (organization_id, is_active);

CREATE INDEX IF NOT EXISTS ad_capi_destinations_org_channel_idx
	ON public.ad_capi_destinations (organization_id, channel_id)
	WHERE channel_id IS NOT NULL;

CREATE TRIGGER ad_capi_destinations_set_updated_at
	BEFORE UPDATE ON public.ad_capi_destinations
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

REVOKE ALL ON TABLE public.ad_capi_destinations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ad_capi_destinations TO authenticated;
GRANT ALL ON TABLE public.ad_capi_destinations TO service_role;

ALTER TABLE public.ad_capi_destinations ENABLE ROW LEVEL SECURITY;

CREATE POLICY ad_capi_destinations_select_member
	ON public.ad_capi_destinations FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY ad_capi_destinations_insert_admin
	ON public.ad_capi_destinations FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_capi_destinations_update_admin
	ON public.ad_capi_destinations FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY ad_capi_destinations_delete_admin
	ON public.ad_capi_destinations FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- 4. Registro append-only e idempotente de eventos CAPI enviados/encolados por oportunidad
CREATE TABLE IF NOT EXISTS public.ad_conversion_events (
	id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	deal_id uuid,
	contact_id uuid,
	ad_campaign_id uuid,
	event_id text NOT NULL,
	event_name text NOT NULL CHECK (event_name IN ('Lead', 'QualifiedLead', 'Purchase', 'Disqualified')),
	value_cents bigint NOT NULL DEFAULT 0 CHECK (value_cents >= 0),
	currency text NOT NULL DEFAULT 'MXN',
	status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
	destination_results jsonb NOT NULL DEFAULT '[]'::jsonb,
	error_detail text,
	sent_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, event_id),
	FOREIGN KEY (organization_id, deal_id)
		REFERENCES public.deals(organization_id, id)
		ON DELETE SET NULL (deal_id),
	FOREIGN KEY (organization_id, contact_id)
		REFERENCES public.contacts(organization_id, id)
		ON DELETE SET NULL (contact_id),
	FOREIGN KEY (organization_id, ad_campaign_id)
		REFERENCES public.ad_campaigns(organization_id, id)
		ON DELETE SET NULL (ad_campaign_id)
);

CREATE INDEX IF NOT EXISTS ad_conversion_events_org_created_idx
	ON public.ad_conversion_events (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ad_conversion_events_org_deal_idx
	ON public.ad_conversion_events (organization_id, deal_id)
	WHERE deal_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ad_conversion_events_org_status_idx
	ON public.ad_conversion_events (organization_id, status);

REVOKE ALL ON TABLE public.ad_conversion_events FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.ad_conversion_events TO authenticated;
GRANT ALL ON TABLE public.ad_conversion_events TO service_role;

ALTER TABLE public.ad_conversion_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY ad_conversion_events_select_member
	ON public.ad_conversion_events FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));
