import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	isAllowedTrackingOrigin,
	mergeAttributionData
} from '$lib/server/ads/attribution';
import { queueDirectConversionEvent } from '$lib/server/ads/capi';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { Json } from '$lib/types/database.types';
import type { AttributionData } from '$lib/types/domain';

const pixelEventSchema = z.object({
	siteKey: z.string().trim().min(4).max(120),
	eventName: z.enum(['Lead', 'QualifiedLead', 'Purchase']),
	eventId: z.string().trim().min(2).max(160).optional(),
	value: z.number().nonnegative().max(10_000_000).optional(),
	valueCents: z.number().int().nonnegative().max(1_000_000_000).optional(),
	currency: z.string().trim().min(3).max(8).optional(),
	email: z.string().trim().email().max(160).optional(),
	phone: z.string().trim().min(6).max(32).optional(),
	firstName: z.string().trim().max(80).optional(),
	lastName: z.string().trim().max(80).optional(),
	sourceUrl: z.string().trim().max(1000).optional(),
	visitorId: z.string().trim().max(200).optional(),
	clickIds: z
		.object({
			fbc: z.string().trim().max(300).optional(),
			fbp: z.string().trim().max(300).optional(),
			gclid: z.string().trim().max(300).optional(),
			gbraid: z.string().trim().max(300).optional(),
			wbraid: z.string().trim().max(300).optional(),
			ttclid: z.string().trim().max(300).optional()
		})
		.optional(),
	utm: z.record(z.string(), z.string().max(200)).optional()
});

function corsHeaders(origin: string | null): Record<string, string> {
	return {
		'access-control-allow-origin': origin || '*',
		'access-control-allow-methods': 'POST, OPTIONS',
		'access-control-allow-headers': 'Content-Type',
		'access-control-max-age': '86400',
		vary: 'Origin'
	};
}

export const OPTIONS: RequestHandler = async ({ request }) => {
	const origin = request.headers.get('origin');
	return new Response(null, {
		status: 204,
		headers: corsHeaders(origin)
	});
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const origin = request.headers.get('origin');
	const referer = request.headers.get('referer');
	const headers = corsHeaders(origin);

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'JSON inválido' }, { status: 400, headers });
	}

	const parsed = pixelEventSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Payload inválido' },
			{ status: 400, headers }
		);
	}
	const body = parsed.data;

	const admin = getSupabaseAdminClient();
	if (!admin) {
		return json({ error: 'Servicio no disponible' }, { status: 503, headers });
	}

	const { data: site } = await admin
		.from('ad_tracking_sites')
		.select('id, organization_id, domain, allowed_domains, is_active')
		.eq('public_key', body.siteKey)
		.eq('is_active', true)
		.maybeSingle();

	if (!site) {
		return json({ error: 'Site key no válida' }, { status: 404, headers });
	}

	const allowedDomains = [site.domain, ...(site.allowed_domains ?? [])];
	const originToCheck = origin || referer || body.sourceUrl;
	if (!isAllowedTrackingOrigin(originToCheck, allowedDomains)) {
		return json({ error: 'Origen no autorizado para este sitio' }, { status: 403, headers });
	}

	const ipAddress =
		request.headers.get('cf-connecting-ip')?.trim() ||
		request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
		undefined;
	const userAgent = request.headers.get('user-agent')?.trim() || undefined;

	const incomingAttr: AttributionData = {
		...(body.clickIds?.fbc ? { fbc: body.clickIds.fbc } : {}),
		...(body.clickIds?.fbp ? { fbp: body.clickIds.fbp } : {}),
		...(body.clickIds?.gclid ? { gclid: body.clickIds.gclid } : {}),
		...(body.clickIds?.gbraid ? { gbraid: body.clickIds.gbraid } : {}),
		...(body.clickIds?.wbraid ? { wbraid: body.clickIds.wbraid } : {}),
		...(body.clickIds?.ttclid ? { ttclid: body.clickIds.ttclid } : {}),
		...(body.visitorId ? { visitor_id: body.visitorId } : {}),
		...(body.utm?.utm_source ? { utm_source: body.utm.utm_source } : {}),
		...(body.utm?.utm_medium ? { utm_medium: body.utm.utm_medium } : {}),
		...(body.utm?.utm_campaign ? { utm_campaign: body.utm.utm_campaign } : {}),
		...(body.sourceUrl ? { landing_url: body.sourceUrl } : {}),
		captured_at: new Date().toISOString()
	};

	const cleanEmail = body.email?.trim().toLowerCase() || null;
	const cleanPhone = body.phone?.trim() || null;
	let contactId: string | null = null;

	if (cleanEmail || cleanPhone) {
		let existing: { id: string; attribution: unknown } | null = null;
		if (cleanEmail) {
			const { data } = await admin
				.from('contacts')
				.select('id, attribution')
				.eq('organization_id', site.organization_id)
				.ilike('email', cleanEmail)
				.limit(1)
				.maybeSingle();
			existing = data;
		}
		if (!existing && cleanPhone) {
			const { data } = await admin
				.from('contacts')
				.select('id, attribution')
				.eq('organization_id', site.organization_id)
				.eq('phone', cleanPhone)
				.limit(1)
				.maybeSingle();
			existing = data;
		}

		if (existing) {
			contactId = existing.id;
			const currentAttr =
				typeof existing.attribution === 'object' &&
				existing.attribution !== null &&
				!Array.isArray(existing.attribution)
					? (existing.attribution as AttributionData)
					: {};
			const merged = mergeAttributionData(currentAttr, incomingAttr);
			await admin
				.from('contacts')
				.update({
					attribution: merged as unknown as NonNullable<Json>,
					updated_at: new Date().toISOString()
				})
				.eq('organization_id', site.organization_id)
				.eq('id', existing.id);
		} else {
			const fullName = [body.firstName, body.lastName].filter(Boolean).join(' ').trim();
			const { data: created } = await admin
				.from('contacts')
				.insert({
					organization_id: site.organization_id,
					name: fullName || cleanEmail || cleanPhone || 'Visitante Web',
					email: cleanEmail,
					phone: cleanPhone,
					tags: ['web-pixel'],
					attribution: incomingAttr as unknown as NonNullable<Json>
				})
				.select('id')
				.single();
			contactId = created?.id ?? null;
		}
	}

	const rawEventId = body.eventId?.trim() || crypto.randomUUID();
	const eventId = rawEventId.startsWith('web_') ? rawEventId : `web_${rawEventId}`;
	const valueCents =
		typeof body.valueCents === 'number'
			? body.valueCents
			: typeof body.value === 'number'
				? Math.round(body.value * 100)
				: 0;

	const queued = await queueDirectConversionEvent({
		organizationId: site.organization_id,
		eventName: body.eventName,
		eventId,
		actionSource: 'web',
		valueCents,
		currency: body.currency ?? 'USD',
		contactId,
		attributionPayload: {
			...(cleanEmail ? { email: cleanEmail } : {}),
			...(cleanPhone ? { phone: cleanPhone } : {}),
			...(body.firstName ? { firstName: body.firstName } : {}),
			...(body.lastName ? { lastName: body.lastName } : {}),
			...(body.sourceUrl ? { sourceUrl: body.sourceUrl } : {}),
			...(ipAddress ? { ipAddress } : {}),
			...(userAgent ? { userAgent } : {}),
			...(body.visitorId ? { visitorId: body.visitorId } : {}),
			...(body.clickIds ? { clickIds: body.clickIds } : {})
		},
		platform
	});

	return json(
		{
			ok: true,
			eventId,
			queued: queued.queued,
			...(queued.queued ? {} : { reason: queued.reason })
		},
		{ status: 200, headers }
	);
};
