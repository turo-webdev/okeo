import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireOrgApiRequest } from '$lib/server/auth';
import { syncStripeSubscriptionToOrg } from '$lib/server/billing/lifecycle';
import {
	isStripeConfigured,
	updateStripeSubscriptionChannelQuantity
} from '$lib/server/billing/stripe';
import { logEvent } from '$lib/server/observability';
import { updateChannelSlotsSchema } from '$lib/validation/schemas';

export const POST: RequestHandler = async (event) => {
	const {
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

	if (!org.stripe_subscription_id) {
		return json(
			{
				error: 'Este workspace aún no tiene una suscripción activa.',
				code: 'NO_ACTIVE_SUBSCRIPTION'
			},
			{ status: 400 }
		);
	}

	try {
		const updatedSub = await updateStripeSubscriptionChannelQuantity({
			subscriptionId: org.stripe_subscription_id,
			channelItemId: org.stripe_channel_item_id,
			channelSlots: body.channelSlots
		});

		const syncResult = await syncStripeSubscriptionToOrg(updatedSub, org.id, undefined, {
			preferredPauseChannelIds: body.channelIdsToPause
		});

		return json({
			ok: true,
			channelSlots: syncResult?.channelSlots ?? updatedSub.channelSlots,
			subscriptionStatus: syncResult?.subscriptionStatus ?? updatedSub.status,
			pausedChannelIds: syncResult?.pausedChannelIds ?? [],
			reactivatedChannelIds: syncResult?.reactivatedChannelIds ?? []
		});
	} catch (err) {
		logEvent('error', 'billing.channels_quantity.update_failed', {
			requestId: event.locals.requestId,
			organizationId: org.id,
			error: err
		});
		return json(
			{
				error: 'No se pudo actualizar la cantidad de canales. Intenta de nuevo.'
			},
			{ status: 502 }
		);
	}
};
