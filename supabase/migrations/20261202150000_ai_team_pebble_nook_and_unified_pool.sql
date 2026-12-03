-- Fase 1 y 2: Equipo IA unificado (Kindred DM/Ventas, Pebble Community Manager, Nook Copywriter)
-- Todos los especialistas consumen del mismo pool mensual en org_usage_periods.

ALTER TABLE public.ai_settings
	ADD COLUMN IF NOT EXISTS comment_ai_mode text NOT NULL DEFAULT 'copilot'
		CHECK (comment_ai_mode IN ('off', 'copilot', 'auto')),
	ADD COLUMN IF NOT EXISTS comment_personality text NOT NULL DEFAULT 'friendly'
		CHECK (comment_personality IN ('friendly', 'playful', 'professional')),
	ADD COLUMN IF NOT EXISTS comment_dm_handoff_enabled boolean NOT NULL DEFAULT true,
	ADD COLUMN IF NOT EXISTS comment_dm_reply_variations text[] NOT NULL DEFAULT ARRAY[
		'¡Listo! Ya te enviamos la info por DM 🙌',
		'¡Te acabo de escribir por mensaje privado con todos los detalles!',
		'¡Revisado! Checa tus mensajes directos, ahí te compartimos todo ✨'
	],
	ADD COLUMN IF NOT EXISTS comment_auto_reply_positive boolean NOT NULL DEFAULT true,
	ADD COLUMN IF NOT EXISTS comment_auto_reply_playful boolean NOT NULL DEFAULT true,
	ADD COLUMN IF NOT EXISTS comment_negative_policy text NOT NULL DEFAULT 'empathy_to_dm'
		CHECK (comment_negative_policy IN ('empathy_to_dm', 'draft_only', 'ignore')),
	ADD COLUMN IF NOT EXISTS review_ai_mode text NOT NULL DEFAULT 'copilot'
		CHECK (review_ai_mode IN ('off', 'copilot', 'auto')),
	ADD COLUMN IF NOT EXISTS copywriter_style text NOT NULL DEFAULT 'conversational'
		CHECK (copywriter_style IN ('conversational', 'educational', 'bold', 'minimal')),
	ADD COLUMN IF NOT EXISTS copywriter_instructions text NOT NULL DEFAULT '';

ALTER TABLE public.public_comments
	ADD COLUMN IF NOT EXISTS ai_intent text,
	ADD COLUMN IF NOT EXISTS ai_sentiment text,
	ADD COLUMN IF NOT EXISTS ai_safety_risk text,
	ADD COLUMN IF NOT EXISTS ai_suggested_reply text,
	ADD COLUMN IF NOT EXISTS ai_suggested_dm text,
	ADD COLUMN IF NOT EXISTS ai_replied boolean NOT NULL DEFAULT false;

ALTER TABLE public.reviews
	ADD COLUMN IF NOT EXISTS ai_suggested_reply text,
	ADD COLUMN IF NOT EXISTS ai_replied boolean NOT NULL DEFAULT false;

ALTER TABLE public.ai_usage_ledger
	ADD COLUMN IF NOT EXISTS agent_role text NOT NULL DEFAULT 'kindred'
		CHECK (agent_role IN ('kindred', 'pebble', 'nook'));

CREATE INDEX IF NOT EXISTS ai_usage_ledger_org_agent_idx
	ON public.ai_usage_ledger (organization_id, agent_role, created_at DESC);
