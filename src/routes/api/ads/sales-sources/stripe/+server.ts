import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { requireOrgApiRequest } from '$lib/server/auth';
import { getOAuthStateSecret, signSignedPayload } from '$lib/server/channels/state';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { updateOrganizationZernioProfileId } from '$lib/server/crm/repository';

const stripeSalesConnectSchema = z.object({
	organizationId: z.string().min(1)
});

export interface StripeSalesStatePayload {
	organizationId: string;
	orgSlug: string;
	userId: string;
	purpose: 'stripe_sales';
	nonce: string;
	exp: number;
}

export const POST: RequestHandler = async (event) => {
	const {
		user,
		membership: { org }
	} = await requireOrgApiRequest(event, stripeSalesConnectSchema, 'admin');

	let secret: string;
	try {
		secret = getOAuthStateSecret();
	} catch {
		return json({ error: 'Servicio de conexión no disponible temporalmente.' }, { status: 503 });
	}

	const provider = getChannelProvider();
	const liveMode = isZernioConfigured();
	let profileId = org.zernio_profile_id;

	if (liveMode && (!profileId || profileId.startsWith('zernio_prof_'))) {
		try {
			const created = await provider.createProfile(org.name);
			profileId = created.profileId;
			await updateOrganizationZernioProfileId(org.id, profileId, event.locals);
		} catch {
			return json(
				{ error: 'No se pudo inicializar el perfil de ads para este workspace.' },
				{ status: 502 }
			);
		}
	}

	const stateToken = await signSignedPayload<StripeSalesStatePayload>(
		{
			organizationId: org.id,
			orgSlug: org.slug,
			userId: user.id,
			purpose: 'stripe_sales',
			nonce: crypto.randomUUID(),
			exp: Date.now() + 15 * 60_000
		},
		secret
	);

	const redirectUri = `${event.url.origin}/api/ads/sales-sources/stripe/callback?state=${encodeURIComponent(stateToken)}`;

	try {
		const { authUrl } = await provider.getStripeSalesConnectUrl({
			profileId: profileId || `prof_${org.slug}`,
			redirectUri
		});
		return json({ ok: true, authUrl });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error ? err.message : 'No se pudo generar el enlace de Stripe Connect.'
			},
			{ status: 502 }
		);
	}
};
