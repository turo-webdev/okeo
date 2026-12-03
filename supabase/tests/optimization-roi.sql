-- Run only in an empty, disposable local PostgreSQL database, never in the project database.
\set ON_ERROR_STOP on
DO $$ BEGIN IF to_regclass('public.organizations') IS NOT NULL THEN
  RAISE EXCEPTION 'Use an empty disposable database'; END IF; END $$;
DO $$ DECLARE name text; BEGIN FOREACH name IN ARRAY ARRAY['authenticated','anon','service_role'] LOOP
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname=name) THEN EXECUTE format('CREATE ROLE %I',name); END IF;
END LOOP; END $$;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TABLE public.organizations(id uuid PRIMARY KEY, currency text);
CREATE TABLE public.organization_members(organization_id uuid, user_id uuid, role text);
CREATE FUNCTION private.is_org_member(target_org_id uuid, min_role text DEFAULT 'viewer')
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=target_org_id AND user_id=(SELECT auth.uid())
    AND (CASE role WHEN 'owner' THEN 4 WHEN 'admin' THEN 3 WHEN 'agent' THEN 2 ELSE 1 END) >=
      (CASE min_role WHEN 'owner' THEN 4 WHEN 'admin' THEN 3 WHEN 'agent' THEN 2 ELSE 1 END))
$$;
CREATE TABLE public.org_usage_periods(id bigint GENERATED ALWAYS AS IDENTITY, organization_id uuid, period_start timestamptz, period_end timestamptz);
CREATE TABLE public.conversations(id uuid PRIMARY KEY, organization_id uuid, contact_id uuid, ai_reply_count int, ai_paused boolean, ai_pause_source text, followup_count int, followup_sent_at timestamptz, last_inbound_at timestamptz, origin_type text);
CREATE TABLE public.pipeline_stages(id uuid PRIMARY KEY, organization_id uuid, name text, slug text, is_terminal boolean, terminal_outcome text);
CREATE TABLE public.deals(id uuid PRIMARY KEY, organization_id uuid, contact_id uuid, conversation_id uuid, stage_id uuid, value_cents bigint);
CREATE TABLE public.ai_usage_ledger(id bigint GENERATED ALWAYS AS IDENTITY, organization_id uuid, agent_role text, billable_units int, created_at timestamptz);
GRANT USAGE ON SCHEMA public,private,auth TO authenticated,service_role;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated,service_role;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['org_usage_periods','conversations','pipeline_stages','deals','ai_usage_ledger'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT TO authenticated USING (private.is_org_member(organization_id))', t);
  END LOOP;
END $$;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON public.organizations FOR SELECT TO authenticated USING (private.is_org_member(id));
\ir ../migrations/20261203190000_ai_roi_aggregate.sql

INSERT INTO organizations VALUES ('11111111-1111-4111-8111-111111111111','MXN'),('22222222-2222-4222-8222-222222222222','USD');
INSERT INTO organization_members VALUES ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','viewer');
INSERT INTO org_usage_periods(organization_id,period_start,period_end) VALUES ('11111111-1111-4111-8111-111111111111',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
INSERT INTO conversations VALUES
('00000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,false,null,1,now()-interval '2 hours',now()-interval '1 hour','ad'),
('00000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,true,null,0,null,now(),'direct'),
('00000000-0000-4000-8000-000000000003','22222222-2222-4222-8222-222222222222','dddddddd-dddd-4ddd-8ddd-dddddddddddd',10,false,null,0,null,now(),'ad');
INSERT INTO pipeline_stages VALUES
('00000000-0000-4000-8000-000000000010','11111111-1111-4111-8111-111111111111','Ganado','won',true,'won'),
('00000000-0000-4000-8000-000000000011','11111111-1111-4111-8111-111111111111','Cliente perdido','cliente',true,'lost'),
('00000000-0000-4000-8000-000000000012','11111111-1111-4111-8111-111111111111','Nuevo','new',false,null);
INSERT INTO deals VALUES
('00000000-0000-4000-8000-000000000020','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010',500),
('00000000-0000-4000-8000-000000000021','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc',null,'00000000-0000-4000-8000-000000000012',100),
('00000000-0000-4000-8000-000000000022','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc',null,'00000000-0000-4000-8000-000000000011',900);
INSERT INTO ai_usage_ledger(organization_id,agent_role,billable_units,created_at)
SELECT '11111111-1111-4111-8111-111111111111','nook',1,now() FROM generate_series(1,1501);
INSERT INTO ai_usage_ledger(organization_id,agent_role,billable_units,created_at) VALUES
('11111111-1111-4111-8111-111111111111','pebble',4,now()),
('11111111-1111-4111-8111-111111111111','kindred',99,date_trunc('month',now())-interval '1 second'),
('11111111-1111-4111-8111-111111111111','kindred',99,date_trunc('month',now())+interval '1 month'),
('22222222-2222-4222-8222-222222222222','nook',333,now());

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$ DECLARE result jsonb; metrics jsonb; BEGIN
  result := public.get_ai_roi_metrics_rpc('11111111-1111-4111-8111-111111111111');
  metrics := result->'metrics';
  IF metrics->>'totalAiConversations' <> '2' OR metrics->>'aiResolutionRatePct' <> '50'
    OR metrics->>'aiTouchedWonDealsCount' <> '1' OR metrics->>'aiTouchedWonRevenueCents' <> '500'
    OR metrics->>'aiTouchedOpenPipelineCents' <> '100' OR metrics->>'followupsRecoveredCount' <> '1'
    OR metrics->'usageByAgent'->>'nook' <> '1501' OR metrics->'usageByAgent'->>'pebble' <> '4'
    OR metrics->'usageByAgent'->>'kindred' <> '0'
    OR metrics->'handoffBySource'->>'manual_human' <> '1'
    OR metrics->'originBreakdown'->1->>'wonRevenueCents' <> '500'
  THEN RAISE EXCEPTION 'Incorrect ROI totals: %',result; END IF;
  BEGIN
    PERFORM public.get_ai_roi_metrics_rpc('22222222-2222-4222-8222-222222222222');
    RAISE EXCEPTION 'Cross-tenant RPC unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'ROI: 1501 usage rows, period boundaries, terminal outcomes, attribution, and tenant isolation passed';
END $$;
RESET ROLE;
DO $$ BEGIN
  IF has_function_privilege('anon','public.get_ai_roi_metrics_rpc(uuid)','execute') THEN
    RAISE EXCEPTION 'Anonymous execute unexpectedly allowed'; END IF;
END $$;
