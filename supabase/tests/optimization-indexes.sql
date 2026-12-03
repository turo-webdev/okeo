-- Disposable local database only, after optimization-roi.sql / optimization-inbox.sql.
\set ON_ERROR_STOP on
CREATE TABLE ad_tracking_sites(id uuid,public_key text UNIQUE);
CREATE UNIQUE INDEX ad_tracking_sites_public_key_idx ON ad_tracking_sites(public_key);
CREATE TABLE ad_conversion_events(organization_id uuid,ad_campaign_id uuid,contact_id uuid);
CREATE TABLE comment_automations(organization_id uuid,channel_id uuid);
CREATE TABLE media_assets(created_by uuid);
BEGIN;
\ir ../migrations/20261203192000_remove_duplicate_and_cover_foreign_keys.sql
COMMIT;
DO $$ BEGIN
  IF to_regclass('public.ad_tracking_sites_public_key_idx') IS NOT NULL
    OR to_regclass('public.ad_tracking_sites_public_key_key') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ad_tracking_sites_public_key_key')
    OR to_regclass('public.ad_conversion_events_org_campaign_idx') IS NULL
    OR to_regclass('public.ad_conversion_events_org_contact_idx') IS NULL
    OR to_regclass('public.comment_automations_org_channel_idx') IS NULL
    OR to_regclass('public.media_assets_created_by_idx') IS NULL
  THEN RAISE EXCEPTION 'Index migration did not preserve integrity'; END IF;
  RAISE NOTICE 'Index cleanup retained UNIQUE constraint and added FK coverage';
END $$;
