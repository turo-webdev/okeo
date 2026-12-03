-- Growth Loops (Items 1–5): Interactive Buttons, Comment-to-DM Automations, Proactive 24h Follow-Up & AI ROI

-- 1. Nuevas preferencias de botones interactivos y follow-up proactivo en ai_settings
ALTER TABLE public.ai_settings
	ADD COLUMN IF NOT EXISTS interactive_buttons_enabled boolean NOT NULL DEFAULT true,
	ADD COLUMN IF NOT EXISTS followup_enabled boolean NOT NULL DEFAULT false,
	ADD COLUMN IF NOT EXISTS followup_delay_hours integer NOT NULL DEFAULT 6
		CHECK (followup_delay_hours BETWEEN 1 AND 22),
	ADD COLUMN IF NOT EXISTS followup_message text NOT NULL DEFAULT '';

-- 2. Seguimiento de follow-ups proactivos en conversations
ALTER TABLE public.conversations
	ADD COLUMN IF NOT EXISTS followup_sent_at timestamptz,
	ADD COLUMN IF NOT EXISTS followup_count smallint NOT NULL DEFAULT 0
		CHECK (followup_count >= 0);

CREATE INDEX IF NOT EXISTS idx_conversations_followup_due
	ON public.conversations (organization_id, last_inbound_at)
	WHERE status = 'open'
		AND ai_paused = false
		AND needs_reply = false
		AND followup_sent_at IS NULL;

-- 3. Automatizaciones Comentario-a-DM (Instagram / Facebook)
CREATE TABLE IF NOT EXISTS public.comment_automations (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	channel_id uuid NOT NULL,
	name text NOT NULL,
	platform text NOT NULL CHECK (platform IN ('instagram', 'facebook')),
	external_automation_id text,
	trigger_type text NOT NULL DEFAULT 'comment'
		CHECK (trigger_type IN ('comment', 'story_reply', 'story_mention', 'live_comment')),
	platform_post_id text,
	keywords text[] NOT NULL DEFAULT '{}',
	match_mode text NOT NULL DEFAULT 'contains'
		CHECK (match_mode IN ('contains', 'exact', 'word')),
	public_reply text NOT NULL DEFAULT '',
	dm_message text NOT NULL,
	dm_buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
	is_active boolean NOT NULL DEFAULT true,
	trigger_count integer NOT NULL DEFAULT 0 CHECK (trigger_count >= 0),
	last_triggered_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, id),
	FOREIGN KEY (organization_id, channel_id)
		REFERENCES public.connected_channels(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS comment_automations_org_idx
	ON public.comment_automations (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS comment_automations_channel_active_idx
	ON public.comment_automations (channel_id, is_active);

CREATE TRIGGER comment_automations_set_updated_at
	BEFORE UPDATE ON public.comment_automations
	FOR EACH ROW
	EXECUTE FUNCTION private.set_updated_at();

REVOKE ALL ON TABLE public.comment_automations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.comment_automations TO authenticated;
GRANT ALL ON TABLE public.comment_automations TO service_role;

ALTER TABLE public.comment_automations ENABLE ROW LEVEL SECURITY;

CREATE POLICY comment_automations_select_member
	ON public.comment_automations FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY comment_automations_insert_admin
	ON public.comment_automations FOR INSERT
	TO authenticated
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY comment_automations_update_admin
	ON public.comment_automations FOR UPDATE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')))
	WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY comment_automations_delete_admin
	ON public.comment_automations FOR DELETE
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));
