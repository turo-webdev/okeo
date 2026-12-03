-- Overview transports aggregate attribution, never full CRM records.
CREATE OR REPLACE FUNCTION public.get_ads_overview_rpc(p_org_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_org_member(p_org_id, 'viewer') THEN
    RAISE EXCEPTION 'Insufficient workspace permissions' USING ERRCODE = '42501';
  END IF;
  WITH campaigns AS (
    SELECT * FROM public.ad_campaigns WHERE organization_id = p_org_id ORDER BY created_at DESC, id DESC LIMIT 50
  ), posts AS (
    SELECT * FROM public.content_posts WHERE organization_id = p_org_id
    AND (id IN (SELECT source_post_id FROM campaigns) OR id IN (
      SELECT id FROM public.content_posts WHERE organization_id = p_org_id ORDER BY created_at DESC, id DESC LIMIT 50
    ))
  ), conv_counts AS (
    SELECT source_ad_id, count(*) AS total FROM public.conversations
    WHERE organization_id = p_org_id AND source_ad_id IS NOT NULL GROUP BY source_ad_id
  ), deal_counts AS (
    SELECT source_ad_id, count(*) AS total FROM public.deals
    WHERE organization_id = p_org_id AND source_ad_id IS NOT NULL GROUP BY source_ad_id
  )
  SELECT pg_catalog.jsonb_build_object(
    'campaigns', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) ORDER BY c.created_at DESC, c.id DESC) FROM campaigns c), '[]'::jsonb),
    'posts', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) ORDER BY p.created_at DESC, p.id DESC) FROM posts p), '[]'::jsonb),
    'totalAttributedConversations', coalesce((SELECT sum(total) FROM conv_counts), 0),
    'totalAttributedDeals', coalesce((SELECT sum(total) FROM deal_counts), 0),
    'campaignStats', coalesce((SELECT pg_catalog.jsonb_object_agg(c.id::text, pg_catalog.jsonb_build_object(
      'conversations', coalesce(v.total, 0), 'deals', coalesce(d.total, 0)))
      FROM campaigns c LEFT JOIN conv_counts v ON v.source_ad_id=c.id LEFT JOIN deal_counts d ON d.source_ad_id=c.id), '{}'::jsonb),
    'activeCapiDestinationCount', (SELECT count(*) FROM public.ad_capi_destinations WHERE organization_id=p_org_id AND is_active)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_ads_overview_rpc(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ads_overview_rpc(uuid) TO authenticated, service_role;
