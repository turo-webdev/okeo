-- Optional assistant identity/disclosure and consecutive repair turn counter for friction-based escalation

ALTER TABLE public.ai_settings
	ADD COLUMN IF NOT EXISTS assistant_name text NOT NULL DEFAULT '',
	ADD COLUMN IF NOT EXISTS disclose_ai_identity boolean NOT NULL DEFAULT false;

ALTER TABLE public.conversations
	ADD COLUMN IF NOT EXISTS ai_consecutive_repair_count smallint NOT NULL DEFAULT 0
		CHECK (ai_consecutive_repair_count >= 0);
