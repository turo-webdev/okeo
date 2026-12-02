import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { requireOrgApiRequest } from '$lib/server/auth';
import {
	createCustomerPortalSession,
	isStripeConfigured
} from '$lib/server/billing/stripe';
import { logEvent } from '$lib/server/observability';

const portalSchema = z.object({
	organizationId: z.string().min(1)
});

export const POST: RequestHandler = async (event) => {
	const {
		membership: { org }
	} = await requireOrgApiRequest(event, portalSchema, 'admin');

	if (!isStripeConfigured()) {
		return json(
			{
				error: 'El portal de facturación no está disponible temporalmente.',
				code: 'STRIPE_NOT_CONFIGURED'
			},
			{ status: 503 }
		);
	}

	if (!org.stripe_customer_id) {
		return json(
			{
				error: 'Primero activa tu plan para acceder al portal de facturación.',
				code: 'NO_STRIPE_CUSTOMER'
			},
			{ status: 400 }
		);
	}

	try {
		const portal = await createCustomerPortalSession({
			customerId: org.stripe_customer_id,
			returnUrl: `${event.url.origin}/${org.slug}/settings?panel=plan`
		});

		return json({ ok: true, portalUrl: portal.portalUrl, mode: 'stripe' });
	} catch (err) {
		logEvent('error', 'billing.portal.create_failed', {
			requestId: event.locals.requestId,
			organizationId: org.id,
			error: err
		});
		return json(
			{
				error: 'No se pudo abrir el portal de facturación. Intenta de nuevo.'
			},
			{ status: 502 }
		);
	}
};
