import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getOAuthStateSecret, verifySignedPayload } from '$lib/server/channels/state';
import { requireOrgMembership, upsertAdSalesSource } from '$lib/server/crm/repository';
import type { StripeSalesStatePayload } from '../+server';

export const GET: RequestHandler = async (event) => {
	const rawState = event.url.searchParams.get('state')?.trim();
	if (!rawState) {
		throw redirect(303, '/');
	}

	let secret: string;
	try {
		secret = getOAuthStateSecret();
	} catch {
		throw redirect(303, '/');
	}

	const payload = await verifySignedPayload<StripeSalesStatePayload>(rawState, secret);
	if (!payload || payload.purpose !== 'stripe_sales') {
		throw redirect(303, '/');
	}

	const baseAdsUrl = `/${payload.orgSlug}/ads?tab=results`;

	try {
		await requireOrgMembership(payload.organizationId, payload.userId, 'admin', undefined, event.locals);
	} catch {
		throw redirect(303, `${baseAdsUrl}&salesError=forbidden#capi`);
	}

	const { user: sessionUser } = await event.locals.safeGetSession();
	if (sessionUser && sessionUser.id !== payload.userId) {
		throw redirect(303, `${baseAdsUrl}&salesError=session_mismatch#capi`);
	}

	const oauthError = event.url.searchParams.get('error')?.trim();
	if (oauthError) {
		const msg = event.url.searchParams.get('error_message')?.trim() || oauthError;
		throw redirect(303, `${baseAdsUrl}&salesError=${encodeURIComponent(msg)}#capi`);
	}

	const accountId = event.url.searchParams.get('accountId')?.trim();
	const username = event.url.searchParams.get('username')?.trim() || 'Stripe';
	if (!accountId) {
		throw redirect(303, `${baseAdsUrl}&salesError=missing_account_id#capi`);
	}

	await upsertAdSalesSource(
		{
			organizationId: payload.organizationId,
			sourceType: 'stripe',
			label: username,
			externalAccountId: accountId,
			isActive: true,
			metadata: {
				connectedVia: 'zernio_stripe_connect',
				connectedAt: new Date().toISOString()
			}
		},
		event.locals
	);

	throw redirect(303, `${baseAdsUrl}&salesConnected=stripe#capi`);
};
