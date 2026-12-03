-- Equipo IA: Reach (Ads Copywriter & Campaign/ROAS Strategist)
-- Todos los especialistas consumen del mismo pool mensual en org_usage_periods.

ALTER TABLE public.ai_settings
	ADD COLUMN IF NOT EXISTS ads_focus_goal text NOT NULL DEFAULT 'messages'
		CHECK (ads_focus_goal IN ('messages', 'traffic', 'engagement')),
	ADD COLUMN IF NOT EXISTS ads_instructions text NOT NULL DEFAULT '';

DO $$
DECLARE
	constraint_name text;
BEGIN
	SELECT c.conname INTO constraint_name
	FROM pg_constraint c
	JOIN pg_class t ON c.conrelid = t.oid
	JOIN pg_namespace n ON t.relnamespace = n.oid
	WHERE n.nspname = 'public'
		AND t.relname = 'ai_usage_ledger'
		AND c.contype = 'c'
		AND pg_get_constraintdef(c.oid) ILIKE '%agent_role%';

	IF constraint_name IS NOT NULL THEN
		EXECUTE format('ALTER TABLE public.ai_usage_ledger DROP CONSTRAINT %I', constraint_name);
	END IF;
END $$;

ALTER TABLE public.ai_usage_ledger
	ADD CONSTRAINT ai_usage_ledger_agent_role_check
		CHECK (agent_role IN ('kindred', 'pebble', 'nook', 'reach'));
