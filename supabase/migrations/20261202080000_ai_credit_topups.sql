-- QW-3: AI Credit Top-Up Packs (bonus_ai_replies + idempotent ai_credit_purchases)

ALTER TABLE public.org_usage_periods
	ADD COLUMN IF NOT EXISTS bonus_ai_replies integer NOT NULL DEFAULT 0
	CHECK (bonus_ai_replies >= 0);

CREATE TABLE IF NOT EXISTS public.ai_credit_purchases (
	id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
	usage_period_id bigint REFERENCES public.org_usage_periods(id) ON DELETE SET NULL,
	stripe_checkout_session_id text NOT NULL UNIQUE,
	stripe_payment_intent_id text,
	replies_credited integer NOT NULL CHECK (replies_credited > 0),
	amount_cents bigint NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
	currency text NOT NULL DEFAULT 'USD',
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_credit_purchases_org_created_idx
	ON public.ai_credit_purchases (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_credit_purchases_usage_period_idx
	ON public.ai_credit_purchases (usage_period_id)
	WHERE usage_period_id IS NOT NULL;

REVOKE ALL ON TABLE public.ai_credit_purchases FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.ai_credit_purchases TO authenticated;
GRANT ALL ON TABLE public.ai_credit_purchases TO service_role;

ALTER TABLE public.ai_credit_purchases ENABLE ROW LEVEL SECURITY;

CREATE POLICY ai_credit_purchases_select_admin
	ON public.ai_credit_purchases FOR SELECT
	TO authenticated
	USING (organization_id IN (SELECT private.user_org_ids('admin')));

-- Actualizar consume_ai_quota_rpc para considerar included_ai_replies + bonus_ai_replies
CREATE OR REPLACE FUNCTION public.consume_ai_quota_rpc(
	p_org_id uuid,
	p_action text DEFAULT 'auto_reply'
)
RETURNS TABLE (
	allowed boolean,
	reason text,
	usage_period_id bigint,
	used_ai_replies integer,
	included_ai_replies integer,
	overage_ai_replies integer,
	draft_count integer,
	test_chat_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
	v_org public.organizations%ROWTYPE;
	v_period_id bigint;
	v_period public.org_usage_periods%ROWTYPE;
	v_test_cap integer;
	v_effective_included integer;
BEGIN
	IF p_action NOT IN ('auto_reply', 'draft', 'test_chat') THEN
		RETURN QUERY SELECT false, 'invalid_action', NULL::bigint, 0, 0, 0, 0, 0;
		RETURN;
	END IF;

	SELECT *
	INTO v_org
	FROM public.organizations o
	WHERE o.id = p_org_id;

	IF NOT FOUND THEN
		RETURN QUERY SELECT false, 'org_not_found', NULL::bigint, 0, 0, 0, 0, 0;
		RETURN;
	END IF;

	IF v_org.subscription_status IN ('past_due', 'canceled', 'expired')
		OR (v_org.billing_mode = 'trial' AND v_org.trial_ends_at IS NOT NULL AND v_org.trial_ends_at < now()) THEN
		RETURN QUERY SELECT false, 'subscription_inactive', NULL::bigint, 0, 0, 0, 0, 0;
		RETURN;
	END IF;

	v_period_id := private.ensure_current_usage_period(p_org_id);
	IF v_period_id IS NULL THEN
		RETURN QUERY SELECT false, 'usage_period_missing', NULL::bigint, 0, 0, 0, 0, 0;
		RETURN;
	END IF;

	SELECT *
	INTO v_period
	FROM public.org_usage_periods u
	WHERE u.id = v_period_id
	FOR UPDATE;

	v_effective_included := v_period.included_ai_replies + COALESCE(v_period.bonus_ai_replies, 0);

	IF p_action = 'test_chat' THEN
		v_test_cap := CASE
			WHEN v_org.billing_mode = 'trial' THEN 50
			ELSE greatest(1, v_org.channel_slots) * 200
		END;

		IF v_period.test_chat_count >= v_test_cap THEN
			RETURN QUERY SELECT
				false,
				'test_chat_limit_reached',
				v_period.id,
				v_period.used_ai_replies,
				v_effective_included,
				v_period.overage_ai_replies,
				v_period.draft_count,
				v_period.test_chat_count;
			RETURN;
		END IF;

		UPDATE public.org_usage_periods u
		SET test_chat_count = u.test_chat_count + 1,
			updated_at = now()
		WHERE u.id = v_period.id
		RETURNING * INTO v_period;

		RETURN QUERY SELECT
			true,
			'ok',
			v_period.id,
			v_period.used_ai_replies,
			v_effective_included,
			v_period.overage_ai_replies,
			v_period.draft_count,
			v_period.test_chat_count;
		RETURN;
	END IF;

	IF v_period.used_ai_replies < v_effective_included THEN
		UPDATE public.org_usage_periods u
		SET used_ai_replies = u.used_ai_replies + 1,
			draft_count = CASE WHEN p_action = 'draft' THEN u.draft_count + 1 ELSE u.draft_count END,
			updated_at = now()
		WHERE u.id = v_period.id
		RETURNING * INTO v_period;

		RETURN QUERY SELECT
			true,
			'ok',
			v_period.id,
			v_period.used_ai_replies,
			v_effective_included,
			v_period.overage_ai_replies,
			v_period.draft_count,
			v_period.test_chat_count;
		RETURN;
	ELSIF v_org.ai_overage_enabled THEN
		UPDATE public.org_usage_periods u
		SET used_ai_replies = u.used_ai_replies + 1,
			overage_ai_replies = u.overage_ai_replies + 1,
			draft_count = CASE WHEN p_action = 'draft' THEN u.draft_count + 1 ELSE u.draft_count END,
			updated_at = now()
		WHERE u.id = v_period.id
		RETURNING * INTO v_period;

		RETURN QUERY SELECT
			true,
			'overage',
			v_period.id,
			v_period.used_ai_replies,
			v_effective_included,
			v_period.overage_ai_replies,
			v_period.draft_count,
			v_period.test_chat_count;
		RETURN;
	ELSE
		RETURN QUERY SELECT
			false,
			'quota_exhausted',
			v_period.id,
			v_period.used_ai_replies,
			v_effective_included,
			v_period.overage_ai_replies,
			v_period.draft_count,
			v_period.test_chat_count;
		RETURN;
	END IF;
END;
$$;

-- Acreditar paquetes de respuestas IA de forma atómica e idempotente (service_role only)
CREATE OR REPLACE FUNCTION public.credit_ai_bonus_replies_rpc(
	p_org_id uuid,
	p_session_id text,
	p_payment_intent_id text,
	p_replies integer,
	p_amount_cents bigint,
	p_currency text DEFAULT 'USD'
)
RETURNS TABLE (
	credited boolean,
	reason text,
	usage_period_id bigint,
	bonus_ai_replies integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
	v_period_id bigint;
	v_purchase_id bigint;
	v_bonus integer;
BEGIN
	IF p_replies IS NULL OR p_replies <= 0 THEN
		RETURN QUERY SELECT false, 'invalid_replies_amount', NULL::bigint, 0;
		RETURN;
	END IF;

	v_period_id := private.ensure_current_usage_period(p_org_id);
	IF v_period_id IS NULL THEN
		RETURN QUERY SELECT false, 'usage_period_missing', NULL::bigint, 0;
		RETURN;
	END IF;

	INSERT INTO public.ai_credit_purchases (
		organization_id,
		usage_period_id,
		stripe_checkout_session_id,
		stripe_payment_intent_id,
		replies_credited,
		amount_cents,
		currency
	)
	VALUES (
		p_org_id,
		v_period_id,
		p_session_id,
		p_payment_intent_id,
		p_replies,
		GREATEST(0, COALESCE(p_amount_cents, 0)),
		UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), 'USD'))
	)
	ON CONFLICT (stripe_checkout_session_id) DO NOTHING
	RETURNING id INTO v_purchase_id;

	IF v_purchase_id IS NULL THEN
		SELECT COALESCE(u.bonus_ai_replies, 0)
		INTO v_bonus
		FROM public.org_usage_periods u
		WHERE u.id = v_period_id;

		RETURN QUERY SELECT false, 'already_credited', v_period_id, COALESCE(v_bonus, 0);
		RETURN;
	END IF;

	UPDATE public.org_usage_periods u
	SET bonus_ai_replies = u.bonus_ai_replies + p_replies,
		updated_at = now()
	WHERE u.id = v_period_id
	RETURNING u.bonus_ai_replies INTO v_bonus;

	RETURN QUERY SELECT true, 'ok', v_period_id, COALESCE(v_bonus, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.credit_ai_bonus_replies_rpc(uuid, text, text, integer, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_ai_bonus_replies_rpc(uuid, text, text, integer, bigint, text) TO service_role;
