import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { mergeAttributionData, sha256Hex } from '$lib/server/ads/attribution';
import { queueDirectConversionEvent } from '$lib/server/ads/capi';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { Json } from '$lib/types/database.types';
import type { AttributionData } from '$lib/types/domain';

const inboundConversionSchema = z.object({
	eventName: z.enum(['Lead', 'QualifiedLead', 'Purchase']).optional().default('Purchase'),
	orderId: z.string().trim().min(1).max(160).optional(),
	value: z.number().nonnegative().max(10_000_000).optional(),
	valueCents: z.number().int().nonnegative().max(1_000_000_000).optional(),
	currency: z.string().trim().min(3).max(8).optional().default('USD'),
	email: z.string().trim().email().max(160).optional(),
	phone: z.string().trim().min(6).max(32).optional(),
	firstName: z.string().trim().max(80).optional(),
	lastName: z.string().trim().max(80).optional(),
	sourceUrl: z.string().trim().max(1000).optional(),
	actionSource: z
		.enum(['web', 'app', 'offline', 'crm', 'phone_call', 'system_generated', 'business_messaging'])
		.optional()
		.default('offline'),
	clickIds: z
		.object({
			fbc: z.string().trim().max(300).optional(),
			fbp: z.string().trim().max(300).optional(),
			gclid: z.string().trim().max(300).optional(),
			gbraid: z.string().trim().max(300).optional(),
			wbraid: z.string().trim().max(300).optional(),
			ttclid: z.string().trim().max(300).optional()
		})
		.optional()
});

export const POST: RequestHandler = async ({ params, request, platform }) => {
	const rawToken = params.token?.trim();
	if (!rawToken || rawToken.length < 12) {
		return json({ error: 'Token de webhook inválido' }, { status: 401 });
	}

	const admin = getSupabaseAdminClient();
	if (!admin) {
		return json({ error: 'Servicio no disponible' }, { status: 503 });
	}

	const tokenHash = await sha256Hex(rawToken);
	const { data: source } = await admin
		.from('ad_sales_sources')
		.select('id, organization_id, is_active')
		.eq('source_type', 'webhook')
		.eq('webhook_token_hash', tokenHash)
		.eq('is_active', true)
		.maybeSingle();

	if (!source) {
		return json({ error: 'Webhook no autorizado o inactivo' }, { status: 401 });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'JSON inválido' }, { status: 400 });
	}

	const parsed = inboundConversionSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Payload inválido' },
			{ status: 400 }
		);
	}
	const body = parsed.data;

	const cleanEmail = body.email?.trim().toLowerCase() || null;
	const cleanPhone = body.phone?.trim() || null;
	const incomingAttr: AttributionData = {
		...(body.clickIds?.fbc ? { fbc: body.clickIds.fbc } : {}),
		...(body.clickIds?.fbp ? { fbp: body.clickIds.fbp } : {}),
		...(body.clickIds?.gclid ? { gclid: body.clickIds.gclid } : {}),
		...(body.clickIds?.gbraid ? { gbraid: body.clickIds.gbraid } : {}),
		...(body.clickIds?.wbraid ? { wbraid: body.clickIds.wbraid } : {}),
		...(body.clickIds?.ttclid ? { ttclid: body.clickIds.ttclid } : {}),
		...(body.sourceUrl ? { landing_url: body.sourceUrl } : {}),
		captured_at: new Date().toISOString()
	};

	let contactId: string | null = null;
	if (cleanEmail || cleanPhone) {
		let existing: { id: string; attribution: unknown } | null = null;
		if (cleanEmail) {
			const { data } = await admin
				.from('contacts')
				.select('id, attribution')
				.eq('organization_id', source.organization_id)
				.ilike('email', cleanEmail)
				.limit(1)
				.maybeSingle();
			existing = data;
		}
		if (!existing && cleanPhone) {
			const { data } = await admin
				.from('contacts')
				.select('id, attribution')
				.eq('organization_id', source.organization_id)
				.eq('phone', cleanPhone)
				.limit(1)
				.maybeSingle();
			existing = data;
		}

		if (existing) {
			contactId = existing.id;
			if (Object.keys(incomingAttr).length > 1) {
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
					.eq('organization_id', source.organization_id)
					.eq('id', existing.id);
			}
		} else {
			const fullName = [body.firstName, body.lastName].filter(Boolean).join(' ').trim();
			const { data: created } = await admin
				.from('contacts')
				.insert({
					organization_id: source.organization_id,
					name: fullName || cleanEmail || cleanPhone || 'Cliente Externo',
					email: cleanEmail,
					phone: cleanPhone,
					tags: ['external-sale'],
					attribution: incomingAttr as unknown as NonNullable<Json>
				})
				.select('id')
				.single();
			contactId = created?.id ?? null;
		}
	}

	const valueCents =
		typeof body.valueCents === 'number'
			? body.valueCents
			: typeof body.value === 'number'
				? Math.round(body.value * 100)
				: 0;

	let dealId: string | null = null;
	let adCampaignId: string | null = null;
	let dealUpdated = false;

	if (contactId && body.eventName === 'Purchase') {
		const [{ data: stages }, { data: deals }] = await Promise.all([
			admin
				.from('pipeline_stages')
				.select('id, slug, is_terminal, terminal_outcome')
				.eq('organization_id', source.organization_id),
			admin
				.from('deals')
				.select('id, stage_id, source_ad_id')
				.eq('organization_id', source.organization_id)
				.eq('contact_id', contactId)
				.order('updated_at', { ascending: false })
				.limit(5)
		]);

		const stageById = new Map((stages ?? []).map((st) => [st.id, st]));
		const wonStage = (stages ?? []).find((st) => st.terminal_outcome === 'won');
		const openDeal = (deals ?? []).find((d) => {
			const st = stageById.get(d.stage_id);
			return !st?.is_terminal;
		});

		if (openDeal) {
			dealId = openDeal.id;
			adCampaignId = openDeal.source_ad_id;
			if (wonStage) {
				await admin
					.from('deals')
					.update({
						stage_id: wonStage.id,
						...(valueCents > 0 ? { value_cents: valueCents } : {}),
						currency: body.currency.toUpperCase(),
						last_moved_by: 'human',
						updated_at: new Date().toISOString()
					})
					.eq('organization_id', source.organization_id)
					.eq('id', openDeal.id);
				dealUpdated = true;
			}
		} else if (deals && deals.length > 0) {
			dealId = deals[0].id;
			adCampaignId = deals[0].source_ad_id;
		}
	}

	const orderKey = body.orderId?.trim() || crypto.randomUUID();
	const eventId = `ext_${orderKey}`;

	const queued = await queueDirectConversionEvent({
		organizationId: source.organization_id,
		eventName: body.eventName,
		eventId,
		actionSource: body.actionSource,
		valueCents,
		currency: body.currency,
		contactId,
		dealId,
		adCampaignId,
		attributionPayload: {
			...(cleanEmail ? { email: cleanEmail } : {}),
			...(cleanPhone ? { phone: cleanPhone } : {}),
			...(body.firstName ? { firstName: body.firstName } : {}),
			...(body.lastName ? { lastName: body.lastName } : {}),
			...(body.sourceUrl ? { sourceUrl: body.sourceUrl } : {}),
			...(body.clickIds ? { clickIds: body.clickIds } : {})
		},
		platform
	});

	return json({
		ok: true,
		eventId,
		queued: queued.queued,
		dealUpdated,
		...(queued.queued ? {} : { reason: queued.reason })
	});
};
