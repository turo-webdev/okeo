-- Replaces one document index and publishes readiness in the same transaction.
-- Invoker rights retain document/chunk RLS; metadata version prevents a slow
-- ingestion from replacing a newer edit. Client tenant IDs and IDs are ignored.
CREATE OR REPLACE FUNCTION public.replace_knowledge_index_rpc(
  p_org_id uuid, p_document_id uuid, p_expected_updated_at timestamptz, p_chunks jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_document public.knowledge_documents%ROWTYPE;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_org_member(p_org_id, 'admin') THEN
    RAISE EXCEPTION 'Insufficient workspace permissions' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.jsonb_typeof(p_chunks) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_chunks) > 1000 THEN
    RAISE EXCEPTION 'Invalid knowledge index' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_document FROM public.knowledge_documents
    WHERE organization_id = p_org_id AND id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Knowledge document not found' USING ERRCODE = '42501'; END IF;
  IF v_document.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Knowledge document changed during indexing' USING ERRCODE = '40001';
  END IF;
  DELETE FROM public.knowledge_chunks WHERE organization_id = p_org_id AND document_id = p_document_id;
  INSERT INTO public.knowledge_chunks(organization_id, document_id, content, embedding)
    SELECT p_org_id, p_document_id, chunk.content, chunk.embedding
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.knowledge_chunks, p_chunks) chunk;
  UPDATE public.knowledge_documents SET status = 'ready', error_detail = NULL
    WHERE organization_id = p_org_id AND id = p_document_id RETURNING * INTO v_document;
  RETURN pg_catalog.to_jsonb(v_document);
END;
$$;
REVOKE ALL ON FUNCTION public.replace_knowledge_index_rpc(uuid, uuid, timestamptz, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_knowledge_index_rpc(uuid, uuid, timestamptz, jsonb) TO authenticated, service_role;
