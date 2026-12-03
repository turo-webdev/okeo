-- Internal coordination is private and unavailable to authenticated/anonymous REST clients.
CREATE TABLE private.ads_sync_state (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  lease_id uuid, locked_until timestamptz, last_checked_at timestamptz
);
ALTER TABLE private.ads_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ads_sync_state FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.ads_sync_state TO service_role;

CREATE FUNCTION public.claim_ads_sync_lease_rpc(p_org_id uuid,p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE token uuid;
BEGIN
  INSERT INTO private.ads_sync_state(organization_id) VALUES(p_org_id) ON CONFLICT DO NOTHING;
  UPDATE private.ads_sync_state SET lease_id=pg_catalog.gen_random_uuid(),locked_until=clock_timestamp()+interval '180 seconds'
  WHERE organization_id=p_org_id AND (locked_until IS NULL OR locked_until<clock_timestamp())
    AND (p_force OR last_checked_at IS NULL OR last_checked_at<clock_timestamp()-interval '10 minutes')
  RETURNING lease_id INTO token;
  IF token IS NOT NULL THEN RETURN jsonb_build_object('acquired',true,'leaseId',token); END IF;
  RETURN jsonb_build_object('acquired',false,'reason',CASE WHEN EXISTS(
    SELECT 1 FROM private.ads_sync_state WHERE organization_id=p_org_id AND locked_until>=clock_timestamp()
  ) THEN 'busy' ELSE 'fresh' END);
END $$;

CREATE FUNCTION public.renew_ads_sync_lease_rpc(p_org_id uuid,p_lease_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE changed integer;
BEGIN
  UPDATE private.ads_sync_state SET locked_until=clock_timestamp()+interval '180 seconds'
  WHERE organization_id=p_org_id AND lease_id=p_lease_id AND locked_until>=clock_timestamp();
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN changed=1;
END $$;

CREATE FUNCTION public.finish_ads_sync_lease_rpc(p_org_id uuid,p_lease_id uuid,p_success boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE changed integer;
BEGIN
  UPDATE private.ads_sync_state SET lease_id=NULL,locked_until=NULL,
    last_checked_at=CASE WHEN p_success THEN clock_timestamp() ELSE last_checked_at END
  WHERE organization_id=p_org_id AND lease_id=p_lease_id;
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN changed=1;
END $$;

CREATE FUNCTION public.list_ads_sync_targets_rpc(p_limit integer DEFAULT 25)
RETURNS TABLE(organization_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT o.id FROM public.organizations o LEFT JOIN private.ads_sync_state state ON state.organization_id=o.id
  WHERE o.subscription_status IN ('trialing','active','past_due')
    AND (state.last_checked_at IS NULL OR state.last_checked_at<now()-interval '10 minutes')
    AND (state.locked_until IS NULL OR state.locked_until<now())
    AND EXISTS(SELECT 1 FROM public.ad_campaigns c WHERE c.organization_id=o.id
      AND c.external_campaign_id IS NOT NULL AND c.status IN ('active','paused') AND NOT c.is_demo)
  ORDER BY state.last_checked_at ASC NULLS FIRST,o.id LIMIT least(100,greatest(1,p_limit))
$$;
REVOKE ALL ON FUNCTION public.claim_ads_sync_lease_rpc(uuid,boolean),public.renew_ads_sync_lease_rpc(uuid,uuid),
  public.finish_ads_sync_lease_rpc(uuid,uuid,boolean),public.list_ads_sync_targets_rpc(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ads_sync_lease_rpc(uuid,boolean),public.renew_ads_sync_lease_rpc(uuid,uuid),
  public.finish_ads_sync_lease_rpc(uuid,uuid,boolean),public.list_ads_sync_targets_rpc(integer) TO service_role;
