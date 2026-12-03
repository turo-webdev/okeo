-- Disposable local fixture only, following optimization-inbox.sql.
\set ON_ERROR_STOP on
ALTER TABLE public.knowledge_documents ADD COLUMN status text DEFAULT 'processing', ADD COLUMN error_detail text,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE public.knowledge_chunks(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL, document_id uuid NOT NULL, content text NOT NULL, embedding text);
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_chunks ON public.knowledge_chunks TO authenticated
  USING (private.is_org_member(organization_id, 'admin')) WITH CHECK (private.is_org_member(organization_id, 'admin'));
CREATE POLICY tenant_doc_write ON public.knowledge_documents FOR UPDATE TO authenticated
  USING (private.is_org_member(organization_id, 'admin')) WITH CHECK (private.is_org_member(organization_id, 'admin'));
GRANT SELECT, INSERT, DELETE ON public.knowledge_chunks TO authenticated;
GRANT USAGE ON SEQUENCE public.knowledge_chunks_id_seq TO authenticated;
GRANT UPDATE ON public.knowledge_documents TO authenticated;
INSERT INTO public.knowledge_documents(id, organization_id) VALUES
('00000000-0000-4000-8000-000000000099','11111111-1111-4111-8111-111111111111');
INSERT INTO public.knowledge_chunks(organization_id,document_id,content) VALUES
('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000099','old index');
\ir ../migrations/20261203194000_replace_knowledge_index_atomically.sql
UPDATE public.organization_members SET role='admin' WHERE user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
INSERT INTO public.organization_members VALUES('11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','viewer');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$ DECLARE stamp timestamptz; result jsonb; BEGIN
  SELECT updated_at INTO stamp FROM public.knowledge_documents WHERE id='00000000-0000-4000-8000-000000000099';
  BEGIN
    PERFORM public.replace_knowledge_index_rpc('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000099',stamp,'[{"content":null}]');
    RAISE EXCEPTION 'Invalid index accepted';
  EXCEPTION WHEN not_null_violation THEN NULL; END;
  IF NOT EXISTS(SELECT FROM public.knowledge_chunks WHERE content='old index') THEN RAISE EXCEPTION 'Old index lost'; END IF;
  BEGIN
    PERFORM public.replace_knowledge_index_rpc('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000099',stamp-interval '1 second','[]');
    RAISE EXCEPTION 'Stale index accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  result := public.replace_knowledge_index_rpc('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000099',stamp,
    '[{"content":"new index","organization_id":"22222222-2222-4222-8222-222222222222"}]');
  IF result->>'status' <> 'ready' OR EXISTS(SELECT FROM public.knowledge_chunks WHERE content='old index')
    OR NOT EXISTS(SELECT FROM public.knowledge_chunks WHERE content='new index' AND organization_id='11111111-1111-4111-8111-111111111111')
    THEN RAISE EXCEPTION 'Atomic publish failed'; END IF;
  BEGIN
    PERFORM public.replace_knowledge_index_rpc('22222222-2222-4222-8222-222222222222','00000000-0000-4000-8000-000000000099',stamp,'[]');
    RAISE EXCEPTION 'Cross-tenant publish accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
  BEGIN
    PERFORM public.replace_knowledge_index_rpc('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-000000000099',stamp,'[]');
    RAISE EXCEPTION 'Viewer published knowledge';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
  RAISE NOTICE 'Knowledge: atomic rollback, stale edit rejection, tenant isolation and readiness passed';
END $$;
RESET ROLE;
DO $$ BEGIN IF has_function_privilege('anon','public.replace_knowledge_index_rpc(uuid,uuid,timestamptz,jsonb)','execute') THEN RAISE EXCEPTION 'Anonymous access'; END IF; END $$;
