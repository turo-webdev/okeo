SET LOCAL lock_timeout = '2s';
-- Preserve the UNIQUE constraint's index. Remove only the proven identical standalone index.
DO $$
BEGIN
  IF to_regclass('public.ad_tracking_sites_public_key_idx') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_index a JOIN pg_index b ON a.indrelid=b.indrelid
      WHERE a.indexrelid='public.ad_tracking_sites_public_key_idx'::regclass
        AND b.indexrelid='public.ad_tracking_sites_public_key_key'::regclass
        AND a.indisunique AND b.indisunique AND a.indisvalid AND b.indisvalid
        AND a.indkey=b.indkey AND a.indclass=b.indclass AND a.indcollation=b.indcollation AND a.indoption=b.indoption
        AND a.indexprs IS NOT DISTINCT FROM b.indexprs AND a.indpred IS NOT DISTINCT FROM b.indpred
        AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conindid=a.indexrelid)
    ) THEN RAISE EXCEPTION 'Tracking index is not a removable duplicate'; END IF;
    DROP INDEX public.ad_tracking_sites_public_key_idx;
  END IF;
END $$;

-- Cover tenant-scoped lookup/FK checks; preserve all constraints and all user data.
CREATE INDEX IF NOT EXISTS ad_conversion_events_org_campaign_idx ON public.ad_conversion_events(organization_id,ad_campaign_id);
CREATE INDEX IF NOT EXISTS ad_conversion_events_org_contact_idx ON public.ad_conversion_events(organization_id,contact_id);
CREATE INDEX IF NOT EXISTS comment_automations_org_channel_idx ON public.comment_automations(organization_id,channel_id);
CREATE INDEX IF NOT EXISTS media_assets_created_by_idx ON public.media_assets(created_by);
