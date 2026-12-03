-- Disposable local fixture database after optimization-roi.sql.
\set ON_ERROR_STOP on
ALTER TABLE organizations ADD COLUMN subscription_status text DEFAULT 'active';
CREATE TABLE ad_campaigns(id uuid,organization_id uuid,external_campaign_id text,status text,is_demo boolean);
INSERT INTO ad_campaigns VALUES (pg_catalog.gen_random_uuid(),'11111111-1111-4111-8111-111111111111','campaign','active',false);
\ir ../migrations/20261203193000_ads_sync_leases.sql
DO $$ DECLARE first jsonb; second jsonb; token uuid; BEGIN
  first:=public.claim_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',true);
  token:=(first->>'leaseId')::uuid;
  IF NOT (first->>'acquired')::boolean THEN RAISE EXCEPTION 'First lease failed'; END IF;
  second:=public.claim_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',true);
  IF (second->>'acquired')::boolean OR second->>'reason'<>'busy' THEN RAISE EXCEPTION 'Concurrent lease admitted'; END IF;
  IF public.finish_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',pg_catalog.gen_random_uuid(),true) THEN RAISE EXCEPTION 'Stale owner released lease'; END IF;
  IF NOT public.renew_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',token) THEN RAISE EXCEPTION 'Renew failed'; END IF;
  PERFORM public.finish_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',token,true);
  second:=public.claim_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',false);
  IF (second->>'acquired')::boolean OR second->>'reason'<>'fresh' THEN RAISE EXCEPTION 'Freshness ignored'; END IF;
  second:=public.claim_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',true);
  IF NOT (second->>'acquired')::boolean THEN RAISE EXCEPTION 'Explicit refresh blocked by freshness'; END IF;
  UPDATE private.ads_sync_state SET locked_until=now()-interval '1 second' WHERE organization_id='11111111-1111-4111-8111-111111111111';
  IF public.renew_ads_sync_lease_rpc('11111111-1111-4111-8111-111111111111',(second->>'leaseId')::uuid) THEN RAISE EXCEPTION 'Expired lease revived'; END IF;
  IF has_function_privilege('authenticated','public.claim_ads_sync_lease_rpc(uuid,boolean)','execute')
    OR has_table_privilege('authenticated','private.ads_sync_state','select') THEN RAISE EXCEPTION 'Client can coordinate server jobs'; END IF;
  RAISE NOTICE 'Ads sync: exclusive claim, owner check, expiry, forced refresh, freshness and permissions passed';
END $$;
