import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	buildStripeAttributionMetadata,
	OKEO_ATTRIBUTION_COOKIE,
	ZERNIO_VISITOR_COOKIE
} from '$lib/server/ads/attribution';
import { requireOrgApiRequest } from '$lib/server/auth';
import {
	createChannelCheckoutSession,
	isStripeConfigured
} from '$lib/server/billing/stripe';
import { logEvent } from '$lib/server/observability';
import { updateChannelSlotsSchema } from '$lib/validation/schemas';

export const POST: RequestHandler = async (event) => {
	const {
		user,
		body,
		membership: { org }
	} = await requireOrgApiRequest(event, updateChannelSlotsSchema, 'admin');

	if (!isStripeConfigured()) {
		return json(
			{
				error: 'El servicio de facturación no está disponible temporalmente.',
				code: 'STRIPE_NOT_CONFIGURED'
			},
			{ status: 503 }
		);
	}

	if (
		org.stripe_subscription_id &&
		(org.subscription_status === 'active' || org.subscription_status === 'trialing')
	) {
		return json(
			{
				error: 'Ya tienes una suscripción activa. Ajusta los cupos directamente o abre el portal de facturación.',
				code: 'SUBSCRIPTION_ALREADY_ACTIVE'
			},
			{ status: 409 }
		);
	}

	try {
		const attributionMetadata = buildStripeAttributionMetadata(
			event.cookies.get(OKEO_ATTRIBUTION_COOKIE),
			event.cookies.get(ZERNIO_VISITOR_COOKIE)
		);
		const session = await createChannelCheckoutSession({
			organizationId: org.id,
			organizationName: org.name,
			email: user.email,
			existingCustomerId: org.stripe_customer_id,
			channelSlots: body.channelSlots,
			currency: org.currency === 'USD' ? 'USD' : 'MXN',
			language: org.language === 'en' ? 'en' : 'es',
			attributionMetadata,
			successUrl: `${event.url.origin}/${org.slug}/settings?panel=plan&billing=success&session_id={CHECKOUT_SESSION_ID}`,
			cancelUrl: `${event.url.origin}/${org.slug}/settings?panel=plan&billing=canceled`
		});

		return json({
			ok: true,
			checkoutUrl: session.checkoutUrl,
			sessionId: session.sessionId,
			mode: 'stripe'
		});
	} catch (err) {
		logEvent('error', 'billing.checkout.create_failed', {
			requestId: event.locals.requestId,
			organizationId: org.id,
			error: err
		});
		return json(
			{
				error: 'No se pudo iniciar el proceso de pago. Intenta de nuevo.'
			},
			{ status: 502 }
		);
	}
};
