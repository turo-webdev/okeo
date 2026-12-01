import { env as privateEnv } from '$env/dynamic/private';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isGeminiConfigured } from '$lib/server/ai/client';
import { isStripeConfigured, isStripeWebhookConfigured } from '$lib/server/billing/stripe';
import { getZernioWebhookSecret, isZernioConfigured } from '$lib/server/channels/zernio';
import { isEmailDeliveryConfigured } from '$lib/server/email/invitations';
import { isSupabaseAdminConfigured, isSupabaseConfigured } from '$lib/server/supabase-admin';

const NO_STORE_HEADERS = { 'cache-control': 'private, no-store' } as const;

export const GET: RequestHandler = async ({ platform }) => {
	const checks = {
		supabase: isSupabaseConfigured(),
		supabaseAdmin: isSupabaseAdminConfigured(),
		zernio: isZernioConfigured(),
		zernioWebhook: Boolean(getZernioWebhookSecret()),
		gemini: isGeminiConfigured(),
		stripe: isStripeConfigured(),
		stripeWebhook: isStripeWebhookConfigured(),
		email: isEmailDeliveryConfigured(),
		internalCronSecret: Boolean(
			platform?.env?.QUEUE_INTERNAL_SECRET?.trim() ||
				privateEnv.QUEUE_INTERNAL_SECRET?.trim() ||
				platform?.env?.OAUTH_STATE_SECRET?.trim() ||
				privateEnv.OAUTH_STATE_SECRET?.trim()
		)
	};

	return json(
		{
			ok: checks.supabase,
			status: checks.supabase ? 'ok' : 'degraded',
			ts: new Date().toISOString(),
			checks
		},
		{
			status: checks.supabase ? 200 : 503,
			headers: NO_STORE_HEADERS
		}
	);
};
