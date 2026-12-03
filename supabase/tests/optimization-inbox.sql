-- Run after optimization-roi.sql in its disposable local database.
\set ON_ERROR_STOP on
CREATE TABLE contacts(id uuid PRIMARY KEY,organization_id uuid,name text,company text,email text,phone text);
ALTER TABLE conversations ADD COLUMN status text DEFAULT 'open', ADD COLUMN needs_reply boolean DEFAULT true,
  ADD COLUMN assigned_to uuid,ADD COLUMN platform text DEFAULT 'whatsapp',ADD COLUMN source_ad_id uuid,
  ADD COLUMN last_message_preview text,ADD COLUMN last_message_at timestamptz DEFAULT now();
CREATE TABLE public_comments(id uuid,organization_id uuid,post_id uuid,author_name text,body text,status text,created_at timestamptz);
CREATE TABLE reviews(id uuid,organization_id uuid,author_name text,body text,reply_status text,created_at timestamptz);
CREATE TABLE content_posts(id uuid,organization_id uuid);
CREATE TABLE knowledge_documents(id uuid,organization_id uuid);
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['contacts','public_comments','reviews','content_posts','knowledge_documents'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT TO authenticated USING (private.is_org_member(organization_id))',t);
  END LOOP;
END $$;
\ir ../migrations/20261203191000_inbox_scoped_lists.sql
INSERT INTO contacts VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','Existing contact',null,null,null);
INSERT INTO contacts(id,organization_id,name)
SELECT md5('contact'||i)::uuid,'11111111-1111-4111-8111-111111111111',CASE WHEN i=1 THEN 'Rare older customer' ELSE 'Customer '||i END FROM generate_series(1,60)i;
INSERT INTO conversations(id,organization_id,contact_id,ai_reply_count,ai_paused,origin_type,last_message_at,last_message_preview)
SELECT md5('conversation'||i)::uuid,'11111111-1111-4111-8111-111111111111',md5('contact'||i)::uuid,0,false,'direct',now()+i*interval '1 minute','message' FROM generate_series(1,60)i;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$ DECLARE result jsonb; BEGIN
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111');
  IF jsonb_array_length(result->'conversations')<>50 OR NOT (result->>'hasMore')::boolean
    OR result ? 'reviews' OR result ? 'comments' THEN RAISE EXCEPTION 'Incorrect first page'; END IF;
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111',p_query=>'Rare older');
  IF jsonb_array_length(result->'conversations')<>1 OR result->'contacts'->0->>'name'<>'Rare older customer' THEN
    RAISE EXCEPTION 'Search did not find a customer beyond the first page'; END IF;
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111',p_offset=>50);
  IF jsonb_array_length(result->'conversations')<>12 OR (result->>'hasMore')::boolean THEN RAISE EXCEPTION 'Incorrect second page'; END IF;
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111',p_view=>'reviews');
  IF result ? 'conversations' OR result ? 'comments' THEN RAISE EXCEPTION 'Unrequested stream loaded'; END IF;
  BEGIN
    PERFORM public.get_inbox_list_rpc('22222222-2222-4222-8222-222222222222');
    RAISE EXCEPTION 'Cross-tenant list unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'Inbox: page boundaries, search outside first page, stream selection and tenant isolation passed';
END $$;
RESET ROLE;
