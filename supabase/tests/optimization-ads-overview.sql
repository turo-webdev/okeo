-- Disposable local fixture only, after optimization-sync.sql.
\set ON_ERROR_STOP on
ALTER TABLE public.ad_campaigns ADD COLUMN source_post_id uuid, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.content_posts ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.deals ADD COLUMN source_ad_id uuid;
CREATE TABLE public.ad_capi_destinations(id uuid, organization_id uuid, is_active boolean);
ALTER TABLE public.ad_capi_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON public.ad_campaigns FOR SELECT TO authenticated USING(private.is_org_member(organization_id));
CREATE POLICY tenant_read ON public.ad_capi_destinations FOR SELECT TO authenticated USING(private.is_org_member(organization_id));
GRANT SELECT ON public.ad_campaigns, public.ad_capi_destinations TO authenticated;
INSERT INTO public.ad_campaigns(id,organization_id,status,external_campaign_id) VALUES
('00000000-0000-4000-8000-000000000097','11111111-1111-4111-8111-111111111111','active','real-campaign');
UPDATE public.conversations SET source_ad_id='00000000-0000-4000-8000-000000000097' WHERE organization_id='11111111-1111-4111-8111-111111111111';
UPDATE public.deals SET source_ad_id='00000000-0000-4000-8000-000000000097' WHERE organization_id='11111111-1111-4111-8111-111111111111';
INSERT INTO public.ad_capi_destinations VALUES ('00000000-0000-4000-8000-000000000096','11111111-1111-4111-8111-111111111111',true);
\ir ../migrations/20261203195000_ads_overview_aggregate.sql
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$ DECLARE result jsonb; expected integer; BEGIN
  result := public.get_ads_overview_rpc('11111111-1111-4111-8111-111111111111');
  SELECT count(*) INTO expected FROM public.conversations WHERE organization_id='11111111-1111-4111-8111-111111111111';
  IF (result->>'totalAttributedConversations')::integer <> expected OR result->>'totalAttributedDeals' <> '3'
    OR result->>'activeCapiDestinationCount' <> '1'
    OR (result->'campaignStats'->'00000000-0000-4000-8000-000000000097'->>'conversations')::integer <> expected
    OR result ? 'conversations' OR result ? 'deals' OR result ? 'contacts'
  THEN RAISE EXCEPTION 'Incorrect aggregate: %',result; END IF;
  BEGIN
    PERFORM public.get_ads_overview_rpc('22222222-2222-4222-8222-222222222222');
    RAISE EXCEPTION 'Cross-tenant overview accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'Ads overview: complete counts, compact payload and tenant isolation passed';
END $$;
RESET ROLE;
DO $$ BEGIN IF has_function_privilege('anon','public.get_ads_overview_rpc(uuid)','execute') THEN RAISE EXCEPTION 'Anonymous access'; END IF; END $$;
