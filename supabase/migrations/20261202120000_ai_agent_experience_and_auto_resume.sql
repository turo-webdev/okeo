-- Structured AI agent goals/offers, graceful handoff message, conversation phase, and configurable auto-resume timers

ALTER TABLE public.ai_settings
	ADD COLUMN IF NOT EXISTS bot_goal text NOT NULL DEFAULT 'quote_and_sell'
		CHECK (bot_goal IN ('quote_and_sell', 'book_appointments', 'qualify_leads', 'support_and_handoff', 'grow_community')),
	ADD COLUMN IF NOT EXISTS offer_type text NOT NULL DEFAULT 'services'
		CHECK (offer_type IN ('services', 'products', 'both', 'other')),
	ADD COLUMN IF NOT EXISTS primary_cta_url text NOT NULL DEFAULT '',
	ADD COLUMN IF NOT EXISTS handoff_message text NOT NULL DEFAULT '',
	ADD COLUMN IF NOT EXISTS auto_resume_after_hours integer DEFAULT 24
		CHECK (auto_resume_after_hours IS NULL OR auto_resume_after_hours BETWEEN 1 AND 168),
	ADD COLUMN IF NOT EXISTS auto_resume_after_human_hours integer DEFAULT NULL
		CHECK (auto_resume_after_human_hours IS NULL OR auto_resume_after_human_hours BETWEEN 1 AND 168);

ALTER TABLE public.ai_settings
	ALTER COLUMN max_ai_replies_per_thread SET DEFAULT 10;

-- Backfill existing ai_settings from organizations.onboarding_profile and bump legacy default of 5 -> 10
UPDATE public.ai_settings s
SET
	bot_goal = CASE
		WHEN o.onboarding_profile->>'bot_goal' IN ('quote_and_sell', 'book_appointments', 'qualify_leads', 'support_and_handoff', 'grow_community')
			THEN o.onboarding_profile->>'bot_goal'
		ELSE s.bot_goal
	END,
	offer_type = CASE
		WHEN o.onboarding_profile->>'offer_type' IN ('services', 'products', 'both', 'other')
			THEN o.onboarding_profile->>'offer_type'
		ELSE s.offer_type
	END,
	max_ai_replies_per_thread = CASE
		WHEN s.max_ai_replies_per_thread = 5 THEN 10
		ELSE s.max_ai_replies_per_thread
	END
FROM public.organizations o
WHERE o.id = s.organization_id;

ALTER TABLE public.conversations
	ADD COLUMN IF NOT EXISTS ai_paused_at timestamptz,
	ADD COLUMN IF NOT EXISTS ai_pause_source text
		CHECK (ai_pause_source IS NULL OR ai_pause_source IN ('manual_human', 'external_human', 'ai_handoff', 'reply_limit', 'audio_handoff')),
	ADD COLUMN IF NOT EXISTS last_human_reply_at timestamptz,
	ADD COLUMN IF NOT EXISTS ai_conversation_phase text NOT NULL DEFAULT 'greeting'
		CHECK (ai_conversation_phase IN ('greeting', 'discovery', 'recommendation', 'closing', 'support', 'handoff'));

-- Backfill pause metadata for currently paused conversations
UPDATE public.conversations
SET
	ai_paused_at = COALESCE(ai_paused_at, updated_at),
	ai_pause_source = COALESCE(
		ai_pause_source,
		CASE
			WHEN ai_handoff_reason ILIKE 'Límite de respuestas%' THEN 'reply_limit'
			WHEN ai_handoff_reason ILIKE 'Respuesta manual desde app externa%' THEN 'external_human'
			WHEN ai_handoff_reason ILIKE 'Intervención humana%' THEN 'manual_human'
			WHEN ai_handoff_reason ILIKE 'Nota de voz%' THEN 'audio_handoff'
			ELSE 'ai_handoff'
		END
	)
WHERE ai_paused = true;
