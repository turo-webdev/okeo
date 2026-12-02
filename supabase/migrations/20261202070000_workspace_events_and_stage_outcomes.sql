-- QW-2 & Deep Dive 3A: Funnel-aware AI (stage outcomes) & Active Workspace Events

-- 1. Distinguir explícitamente etapas terminales ganadas vs perdidas
ALTER TABLE public.pipeline_stages
	ADD COLUMN IF NOT EXISTS terminal_outcome text
	CHECK (terminal_outcome IN ('won', 'lost'));

UPDATE public.pipeline_stages
SET terminal_outcome = CASE
	WHEN lower(slug) IN ('won', 'ganado', 'cliente', 'closed_won')
		OR lower(name) ~ '(ganad|client|cerrad.*gan)' THEN 'won'
	WHEN lower(slug) IN ('lost', 'perdido', 'disqualified', 'closed_lost')
		OR lower(name) ~ '(perdid|descalif|no.*interes)' THEN 'lost'
	ELSE terminal_outcome
END
WHERE is_terminal = true AND terminal_outcome IS NULL;

-- 2. Eventos temporales activos del workspace (inyectados al contexto IA mientras están vigentes)
CREATE TABLE IF NOT EXISTS public.workspace_events (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	title text NOT NULL,
	description text NOT NULL,
	location_or_url text,
	cta_instructions text,
	starts_at timestamptz NOT NULL,
	ends_at timestamptz NOT NULL,
	is_active boolean NOT NULL DEFAULT true,
	created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	CHECK (ends_at >= starts_at),
	UNIQUE (organization_id, id)
);

CREATE INDEX IF NOT EXISTS workspace_events_org_active_window_idx
	ON public.workspace_events (organization_id, is_active, ends_at, starts_at);

CREATE INDEX IF NOT EXISTS workspace_events_created_by_idx
	ON public.workspace_events (created_by)
	WHERE created_by IS NOT NULL;

CREATE TRIGGER workspace_events_set_updated_at
	BEFORE UPDATE ON public.workspace_events
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

REVOKE ALL ON TABLE public.workspace_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_events TO authenticated;
GRANT ALL ON TABLE public.workspace_events TO service_role;

ALTER TABLE public.workspace_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_events_select_member
	ON public.workspace_events FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY workspace_events_insert_admin
	ON public.workspace_events FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY workspace_events_update_admin
	ON public.workspace_events FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY workspace_events_delete_admin
	ON public.workspace_events FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));
