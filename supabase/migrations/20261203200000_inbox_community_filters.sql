-- Apply community filters before pagination; preserves the existing RPC signature.
-- One page of the selected Inbox stream. Search/filtering happen before pagination.
CREATE OR REPLACE FUNCTION public.get_inbox_list_rpc(
  p_org_id uuid, p_view text DEFAULT 'messages', p_query text DEFAULT '',
  p_filter text DEFAULT 'pending', p_platform text DEFAULT 'all',
  p_ad_id uuid DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb; page_size integer := least(100,greatest(1,p_limit));
BEGIN
  IF current_user NOT IN ('postgres','service_role') AND NOT private.is_org_member(p_org_id,'viewer') THEN
    RAISE EXCEPTION 'Workspace access denied' USING ERRCODE='42501';
  END IF;
  IF p_view NOT IN ('messages','comments','reviews') OR (p_view='messages' AND p_filter NOT IN ('pending','needs_reply','mine','all'))
    OR (p_view='comments' AND p_filter NOT IN ('pending','open','resolved','all'))
    OR (p_view='reviews' AND p_filter NOT IN ('pending','unanswered','replied','all')) THEN
    RAISE EXCEPTION 'Invalid Inbox view/filter' USING ERRCODE='22023';
  END IF;
  IF p_view='messages' THEN
    WITH matches AS MATERIALIZED (
      SELECT c.*,to_jsonb(contact) AS contact_row
      FROM public.conversations c JOIN public.contacts contact ON contact.id=c.contact_id AND contact.organization_id=p_org_id
      WHERE c.organization_id=p_org_id
        AND (p_filter<>'pending' OR c.status<>'closed')
        AND (p_filter<>'needs_reply' OR c.needs_reply)
        AND (p_filter<>'mine' OR c.assigned_to=(SELECT auth.uid()))
        AND (p_platform='all' OR c.platform=p_platform)
        AND (p_ad_id IS NULL OR c.source_ad_id=p_ad_id)
        AND (coalesce(trim(p_query),'')='' OR strpos(lower(concat_ws(' ',contact.name,contact.company,contact.email,contact.phone,c.last_message_preview)),lower(trim(p_query)))>0)
      ORDER BY c.last_message_at DESC NULLS LAST,c.id DESC LIMIT page_size+1 OFFSET greatest(0,p_offset)
    ), page AS (SELECT * FROM matches ORDER BY last_message_at DESC NULLS LAST,id DESC LIMIT page_size)
    SELECT jsonb_build_object(
      'conversations',coalesce((SELECT jsonb_agg(to_jsonb(page)-'contact_row' ORDER BY last_message_at DESC NULLS LAST,id DESC) FROM page),'[]'::jsonb),
      'contacts',coalesce((SELECT jsonb_agg(DISTINCT contact_row) FROM page),'[]'::jsonb),
      'hasMore',(SELECT count(*)>page_size FROM matches)
    ) INTO result;
  ELSIF p_view='comments' THEN
    WITH matches AS MATERIALIZED (
      SELECT * FROM public.public_comments WHERE organization_id=p_org_id
        AND (p_filter NOT IN ('open','resolved') OR status=p_filter)
        AND (coalesce(trim(p_query),'')='' OR strpos(lower(concat_ws(' ',author_name,author_handle,body)),lower(trim(p_query)))>0)
      ORDER BY created_at DESC,id DESC LIMIT page_size+1 OFFSET greatest(0,p_offset)
    ), page AS (SELECT * FROM matches ORDER BY created_at DESC,id DESC LIMIT page_size)
    SELECT jsonb_build_object(
      'comments',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
      'posts',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM public.content_posts p
        WHERE p.organization_id=p_org_id AND p.id IN (SELECT post_id FROM page)),'[]'::jsonb),
      'hasMore',(SELECT count(*)>page_size FROM matches)
    ) INTO result;
  ELSE
    WITH matches AS MATERIALIZED (
      SELECT * FROM public.reviews WHERE organization_id=p_org_id
        AND (p_filter<>'unanswered' OR reply_status='unanswered')
        AND (p_filter<>'replied' OR reply_status<>'unanswered')
        AND (coalesce(trim(p_query),'')='' OR strpos(lower(concat_ws(' ',author_name,body)),lower(trim(p_query)))>0)
      ORDER BY created_at DESC,id DESC LIMIT page_size+1 OFFSET greatest(0,p_offset)
    ), page AS (SELECT * FROM matches ORDER BY created_at DESC,id DESC LIMIT page_size)
    SELECT jsonb_build_object(
      'reviews',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
      'hasMore',(SELECT count(*)>page_size FROM matches)
    ) INTO result;
  END IF;
  -- Counts support badges/checklist without downloading the other streams or their bodies.
  RETURN result || jsonb_build_object(
    'openCommentsCount',(SELECT count(*) FROM public.public_comments WHERE organization_id=p_org_id AND status='open'),
    'unansweredReviewsCount',(SELECT count(*) FROM public.reviews WHERE organization_id=p_org_id AND reply_status='unanswered'),
    'knowledgeDocsCount',(SELECT count(*) FROM public.knowledge_documents WHERE organization_id=p_org_id),
    'postsCount',(SELECT count(*) FROM public.content_posts WHERE organization_id=p_org_id),
    'conversationsCount',(SELECT count(*) FROM public.conversations WHERE organization_id=p_org_id)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_inbox_list_rpc(uuid,text,text,text,text,uuid,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_inbox_list_rpc(uuid,text,text,text,text,uuid,integer,integer) TO authenticated,service_role;
