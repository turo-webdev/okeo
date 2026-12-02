import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireOrgApiRequest } from '$lib/server/auth';
import {
	createAiCreditPackCheckoutSession,
	isStripeConfigured
} from '$lib/server/billing/stripe';
import { logEvent } from '$lib/server/observability';
import { buyAiCreditsSchema } from '$lib/validation/schemas';

export const POST: RequestHandler = async (event) => {
	const {
		user,
		body,
		membership: { org }
	} = await requireOrgApiRequest(event, buyAiCreditsSchema, 'admin');

	if (!isStripeConfigured()) {
		return json(
			{
				error: 'El servicio de facturación no está disponible temporalmente.',
				code: 'STRIPE_NOT_CONFIGURED'
			},
			{ status: 503 }
		);
	}

	try {
		const session = await createAiCreditPackCheckoutSession({
			organizationId: org.id,
			organizationName: org.name,
			email: user.email,
			existingCustomerId: org.stripe_customer_id,
			packs: body.packs,
			currency: org.currency === 'USD' ? 'USD' : 'MXN',
			language: org.language === 'en' ? 'en' : 'es',
			successUrl: `${event.url.origin}/${org.slug}/settings?panel=plan&billing=credits_success&session_id={CHECKOUT_SESSION_ID}`,
			cancelUrl: `${event.url.origin}/${org.slug}/settings?panel=plan&billing=canceled`
		});

		return json({
			ok: true,
			checkoutUrl: session.checkoutUrl,
			sessionId: session.sessionId,
			mode: 'stripe'
		});
	} catch (err) {
		logEvent('error', 'billing.ai_credits.checkout_failed', {
			requestId: event.locals.requestId,
			organizationId: org.id,
			error: err
		});
		return json(
			{
				error: 'No se pudo iniciar la compra de créditos extra. Intenta de nuevo.'
			},
			{ status: 502 }
		);
	}
};
