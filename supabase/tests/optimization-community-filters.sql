-- Disposable local fixture only, after optimization-ads-overview.sql.
\set ON_ERROR_STOP on
ALTER TABLE public.public_comments ADD COLUMN author_handle text;
INSERT INTO public.public_comments(id,organization_id,author_name,author_handle,body,status,created_at)
SELECT ('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'11111111-1111-4111-8111-111111111111','Customer',
  CASE WHEN i=1 THEN '@older-customer' ELSE '@newer' END,'Comment',CASE WHEN i=1 THEN 'open' ELSE 'resolved' END,now()+i*interval '1 minute'
FROM generate_series(1,80) i;
INSERT INTO public.reviews(id,organization_id,author_name,body,reply_status,created_at)
SELECT ('50000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'11111111-1111-4111-8111-111111111111','Customer','Review',
  CASE WHEN i=1 THEN 'replied' ELSE 'unanswered' END,now()+i*interval '1 minute'
FROM generate_series(1,60) i;
\ir ../migrations/20261203200000_inbox_community_filters.sql
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$ DECLARE result jsonb; BEGIN
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111','comments','@older-customer','open');
  IF jsonb_array_length(result->'comments')<>1 OR result->'comments'->0->>'author_handle'<>'@older-customer'
    THEN RAISE EXCEPTION 'Comment search/status applied after pagination'; END IF;
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111','comments','','resolved');
  IF jsonb_array_length(result->'comments')<>50 OR NOT (result->>'hasMore')::boolean THEN RAISE EXCEPTION 'Comment status pagination failed'; END IF;
  result:=public.get_inbox_list_rpc('11111111-1111-4111-8111-111111111111','reviews','','replied');
  IF jsonb_array_length(result->'reviews')<>1 OR result->'reviews'->0->>'reply_status'<>'replied'
    THEN RAISE EXCEPTION 'Review status applied after pagination'; END IF;
  RAISE NOTICE 'Community: search by handle and comment/review status work beyond the first page';
END $$;
RESET ROLE;
