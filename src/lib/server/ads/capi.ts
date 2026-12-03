import { getChannelProvider } from '$lib/server/channels/zernio';
import type {
	SendConversionEventItem,
	SendConversionEventsInput,
	SendConversionEventsResult
} from '$lib/server/channels/provider';
import { UUID_REGEX } from '$lib/server/ids';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { Database, Json } from '$lib/types/database.types';
import type {
	AttributionData,
	CapiActionSource,
	CapiConversionStatus,
	CapiEventName
} from '$lib/types/domain';
import { extractClickIdsFromAttribution, mergeAttributionData } from './attribution';

export type DispatchableCapiEventName = 'Lead' | 'QualifiedLead' | 'Purchase';

const CTWA_ATTRIBUTION_WINDOW_MS = 7 * 86400_000;

export interface EventAttributionPayload {
	email?: string;
	phone?: string;
	firstName?: string;
	lastName?: string;
	sourceUrl?: string;
	ipAddress?: string;
	userAgent?: string;
	visitorId?: string;
	ctwaClid?: string;
	clickIds?: {
		fbc?: string;
		fbp?: string;
		gclid?: string;
		gbraid?: string;
		wbraid?: string;
		ttclid?: string;
	};
}

export function buildCapiEventId(dealId: string, stageSlug: string): string {
	return `okeo_${dealId}_${stageSlug}`;
}

/**
 * Nunca despachar 'Disqualified' ni etapas sin mapeo como evento CAPI positivo (Deep Dive 3C).
 */
export function shouldDispatchCapiEvent(
	eventName: CapiEventName | string | null | undefined
): eventName is DispatchableCapiEventName {
	return eventName === 'Lead' || eventName === 'QualifiedLead' || eventName === 'Purchase';
}

function splitContactName(fullName: string | null | undefined): {
	firstName?: string;
	lastName?: string;
} {
	const cleaned = (fullName ?? '').trim();
	if (!cleaned) return {};
	const parts = cleaned.split(/\s+/).filter(Boolean);
	if (parts.length === 0) return {};
	if (parts.length === 1) return { firstName: parts[0] };
	return {
		firstName: parts[0],
		lastName: parts.slice(1).join(' ')
	};
}

function isWithinCtwaWindow(capturedAtIso: string | undefined): boolean {
	if (!capturedAtIso) return true;
	const ts = Date.parse(capturedAtIso);
	if (Number.isNaN(ts)) return true;
	return Date.now() - ts <= CTWA_ATTRIBUTION_WINDOW_MS;
}

export function computeMatchSignals(
	user: SendConversionEventItem['user'],
	ctwaClid?: string
): string[] {
	const signals: string[] = [];
	if (user.email) signals.push('email');
	if (user.phone) signals.push('phone');
	if (ctwaClid) signals.push('ctwa_clid');
	if (user.visitorId) signals.push('visitor_id');
	if (user.clickIds?.fbc) signals.push('fbc');
	if (user.clickIds?.fbp) signals.push('fbp');
	if (user.clickIds?.gclid) signals.push('gclid');
	if (user.clickIds?.gbraid) signals.push('gbraid');
	if (user.clickIds?.wbraid) signals.push('wbraid');
	if (user.clickIds?.ttclid) signals.push('ttclid');
	return signals;
}

export interface LoadedCapiContext {
	event: {
		id: number;
		organization_id: string;
		deal_id: string | null;
		contact_id: string | null;
		ad_campaign_id: string | null;
		event_id: string;
		event_name: CapiEventName;
		action_source?: CapiActionSource;
		attribution_payload?: EventAttributionPayload;
		value_cents: number;
		currency: string;
		status: CapiConversionStatus;
		created_at: string;
	};
	org: {
		id: string;
		zernio_profile_id: string;
		currency: string;
	};
	contact: {
		id: string;
		name: string;
		email: string | null;
		phone: string | null;
		attribution?: AttributionData;
	} | null;
	conversationAttribution?: AttributionData | null;
	destinations: Array<{
		id: string;
		platform: string;
		external_account_id: string;
		destination_id: string;
	}>;
	campaign: {
		id: string;
		external_campaign_id: string | null;
		name: string;
	} | null;
}

export interface CapiStatusPatch {
	status: CapiConversionStatus;
	destinationResults?: SendConversionEventsResult['destinations'];
	matchSignals?: string[];
	errorDetail?: string | null;
	sentAt?: string | null;
}

export interface CapiProcessorDeps {
	loadContext: (
		organizationId: string,
		conversionEventId: number
	) => Promise<LoadedCapiContext | null>;
	markStatus: (
		organizationId: string,
		conversionEventId: number,
		patch: CapiStatusPatch
	) => Promise<void>;
	sendConversionEvents: (input: SendConversionEventsInput) => Promise<SendConversionEventsResult>;
}

function parseJsonObject<T>(val: unknown): T | undefined {
	if (typeof val !== 'object' || val === null || Array.isArray(val)) return undefined;
	return val as T;
}

function createDefaultCapiDeps(): CapiProcessorDeps {
	return {
		async loadContext(organizationId, conversionEventId) {
			const admin = getSupabaseAdminClient();
			if (!admin) return null;

			const { data: evRow } = await admin
				.from('ad_conversion_events')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('id', conversionEventId)
				.maybeSingle();
			if (!evRow) return null;

			const [orgRes, destRes, contactRes, campaignRes, dealConvRes] = await Promise.all([
				admin
					.from('organizations')
					.select('id, zernio_profile_id, currency')
					.eq('id', organizationId)
					.maybeSingle(),
				admin
					.from('ad_capi_destinations')
					.select('id, platform, external_account_id, destination_id')
					.eq('organization_id', organizationId)
					.eq('is_active', true),
				evRow.contact_id
					? admin
							.from('contacts')
							.select('id, name, email, phone, attribution')
							.eq('organization_id', organizationId)
							.eq('id', evRow.contact_id)
							.maybeSingle()
					: Promise.resolve({ data: null }),
				evRow.ad_campaign_id
					? admin
							.from('ad_campaigns')
							.select('id, external_campaign_id, name')
							.eq('organization_id', organizationId)
							.eq('id', evRow.ad_campaign_id)
							.maybeSingle()
					: Promise.resolve({ data: null }),
				evRow.deal_id
					? admin
							.from('deals')
							.select('conversation_id')
							.eq('organization_id', organizationId)
							.eq('id', evRow.deal_id)
							.maybeSingle()
					: Promise.resolve({ data: null })
			]);

			if (!orgRes.data) return null;

			let conversationAttribution: AttributionData | null = null;
			const convId = dealConvRes.data?.conversation_id;
			if (convId) {
				const { data: convRow } = await admin
					.from('conversations')
					.select('attribution')
					.eq('organization_id', organizationId)
					.eq('id', convId)
					.maybeSingle();
				conversationAttribution = parseJsonObject<AttributionData>(convRow?.attribution) ?? null;
			} else if (evRow.contact_id) {
				const { data: convRow } = await admin
					.from('conversations')
					.select('attribution')
					.eq('organization_id', organizationId)
					.eq('contact_id', evRow.contact_id)
					.order('last_message_at', { ascending: false })
					.limit(1)
					.maybeSingle();
				conversationAttribution = parseJsonObject<AttributionData>(convRow?.attribution) ?? null;
			}

			return {
				event: {
					id: evRow.id,
					organization_id: evRow.organization_id,
					deal_id: evRow.deal_id,
					contact_id: evRow.contact_id,
					ad_campaign_id: evRow.ad_campaign_id,
					event_id: evRow.event_id,
					event_name: evRow.event_name as CapiEventName,
					action_source: (evRow.action_source as CapiActionSource | undefined) ?? 'crm',
					attribution_payload: parseJsonObject<EventAttributionPayload>(evRow.attribution_payload),
					value_cents: evRow.value_cents,
					currency: evRow.currency,
					status: evRow.status as CapiConversionStatus,
					created_at: evRow.created_at
				},
				org: {
					id: orgRes.data.id,
					zernio_profile_id: orgRes.data.zernio_profile_id ?? '',
					currency: orgRes.data.currency
				},
				contact: contactRes.data
					? {
							id: contactRes.data.id,
							name: contactRes.data.name,
							email: contactRes.data.email,
							phone: contactRes.data.phone,
							attribution: parseJsonObject<AttributionData>(contactRes.data.attribution)
						}
					: null,
				conversationAttribution,
				destinations: destRes.data ?? [],
				campaign: campaignRes.data
					? {
							id: campaignRes.data.id,
							external_campaign_id: campaignRes.data.external_campaign_id,
							name: campaignRes.data.name
						}
					: null
			};
		},

		async markStatus(organizationId, conversionEventId, patch) {
			const admin = getSupabaseAdminClient();
			if (!admin) return;

			const updatePayload: Database['public']['Tables']['ad_conversion_events']['Update'] = {
				status: patch.status,
				...(patch.destinationResults !== undefined
					? { destination_results: patch.destinationResults as unknown as NonNullable<Json> }
					: {}),
				...(patch.matchSignals !== undefined
					? { match_signals: patch.matchSignals as unknown as NonNullable<Json> }
					: {}),
				...(patch.errorDetail !== undefined ? { error_detail: patch.errorDetail } : {}),
				...(patch.sentAt !== undefined ? { sent_at: patch.sentAt } : {})
			};

			await admin
				.from('ad_conversion_events')
				.update(updatePayload)
				.eq('organization_id', organizationId)
				.eq('id', conversionEventId);
		},

		async sendConversionEvents(input) {
			return getChannelProvider().sendConversionEvents(input);
		}
	};
}

export async function queueDealStageConversionEvent(params: {
	organizationId: string;
	dealId: string;
	stageId?: string;
	platform?: App.Platform;
}): Promise<
	| { queued: true; conversionEventId: number; eventId: string; eventName: DispatchableCapiEventName }
	| { queued: false; reason: string }
> {
	if (!UUID_REGEX.test(params.organizationId) || !UUID_REGEX.test(params.dealId)) {
		return { queued: false, reason: 'non_uuid_demo_entity' };
	}

	const admin = getSupabaseAdminClient();
	if (!admin) {
		return { queued: false, reason: 'admin_db_not_configured' };
	}

	const { data: deal } = await admin
		.from('deals')
		.select('id, organization_id, stage_id, contact_id, value_cents, currency, source_ad_id')
		.eq('organization_id', params.organizationId)
		.eq('id', params.dealId)
		.maybeSingle();

	if (!deal) {
		return { queued: false, reason: 'deal_not_found' };
	}

	const effectiveStageId = params.stageId || deal.stage_id;
	const { data: stage } = await admin
		.from('pipeline_stages')
		.select('id, slug, capi_event_name')
		.eq('organization_id', params.organizationId)
		.eq('id', effectiveStageId)
		.maybeSingle();

	if (!stage || !shouldDispatchCapiEvent(stage.capi_event_name)) {
		return { queued: false, reason: 'stage_not_mapped_or_disqualified' };
	}

	const eventId = buildCapiEventId(deal.id, stage.slug);
	const { data: inserted, error } = await admin
		.from('ad_conversion_events')
		.insert({
			organization_id: params.organizationId,
			deal_id: deal.id,
			contact_id: deal.contact_id,
			ad_campaign_id: deal.source_ad_id,
			event_id: eventId,
			event_name: stage.capi_event_name,
			action_source: 'crm',
			value_cents: Math.max(0, deal.value_cents ?? 0),
			currency: deal.currency || 'MXN',
			status: 'queued'
		})
		.select('id')
		.single();

	if (error) {
		if (error.code === '23505') {
			return { queued: false, reason: 'duplicate_event_id' };
		}
		throw new Error(error.message);
	}

	const { enqueueCapiConversionJob } = await import('$lib/server/queue/producer');
	await enqueueCapiConversionJob(
		{
			type: 'send_capi_event',
			organizationId: params.organizationId,
			conversionEventId: inserted.id
		},
		{ platform: params.platform }
	);

	return {
		queued: true,
		conversionEventId: inserted.id,
		eventId,
		eventName: stage.capi_event_name
	};
}

/**
 * Encola un evento de conversión directo (píxel web `/api/t/event` o webhook externo `/api/webhooks/conversions`).
 */
export async function queueDirectConversionEvent(params: {
	organizationId: string;
	eventName: DispatchableCapiEventName;
	eventId: string;
	actionSource: CapiActionSource;
	valueCents?: number;
	currency?: string;
	contactId?: string | null;
	dealId?: string | null;
	adCampaignId?: string | null;
	attributionPayload?: EventAttributionPayload;
	platform?: App.Platform;
}): Promise<
	| { queued: true; conversionEventId: number; eventId: string }
	| { queued: false; reason: string }
> {
	if (!UUID_REGEX.test(params.organizationId)) {
		return { queued: false, reason: 'non_uuid_demo_entity' };
	}

	const admin = getSupabaseAdminClient();
	if (!admin) {
		return { queued: false, reason: 'admin_db_not_configured' };
	}

	const { data: inserted, error } = await admin
		.from('ad_conversion_events')
		.insert({
			organization_id: params.organizationId,
			deal_id: params.dealId ?? null,
			contact_id: params.contactId ?? null,
			ad_campaign_id: params.adCampaignId ?? null,
			event_id: params.eventId,
			event_name: params.eventName,
			action_source: params.actionSource,
			attribution_payload: (params.attributionPayload ?? {}) as unknown as NonNullable<Json>,
			value_cents: Math.max(0, Math.round(params.valueCents ?? 0)),
			currency: (params.currency || 'USD').toUpperCase(),
			status: 'queued'
		})
		.select('id')
		.single();

	if (error) {
		if (error.code === '23505') {
			return { queued: false, reason: 'duplicate_event_id' };
		}
		throw new Error(error.message);
	}

	const { enqueueCapiConversionJob } = await import('$lib/server/queue/producer');
	await enqueueCapiConversionJob(
		{
			type: 'send_capi_event',
			organizationId: params.organizationId,
			conversionEventId: inserted.id
		},
		{ platform: params.platform }
	);

	return {
		queued: true,
		conversionEventId: inserted.id,
		eventId: params.eventId
	};
}

export async function processCapiConversionJob(
	job: { organizationId: string; conversionEventId: number },
	depsOverride?: Partial<CapiProcessorDeps>
): Promise<{ status: CapiConversionStatus; reason?: string }> {
	const deps: CapiProcessorDeps = {
		...createDefaultCapiDeps(),
		...depsOverride
	};

	const ctx = await deps.loadContext(job.organizationId, job.conversionEventId);
	if (!ctx) {
		return { status: 'skipped', reason: 'event_not_found' };
	}

	if (ctx.event.status === 'sent') {
		return { status: 'sent', reason: 'already_sent' };
	}

	if (!shouldDispatchCapiEvent(ctx.event.event_name)) {
		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'skipped',
			errorDetail: 'Evento bloqueado: los leads descalificados no se envían como conversión.'
		});
		return { status: 'skipped', reason: 'disqualified_event_blocked' };
	}

	if (ctx.destinations.length === 0) {
		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'skipped',
			errorDetail: 'Sin destinos CAPI activos configurados en Anuncios.'
		});
		return { status: 'skipped', reason: 'no_active_destinations' };
	}

	if (!ctx.org.zernio_profile_id) {
		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'skipped',
			errorDetail: 'El workspace no tiene un perfil de canales vinculado en Okeo.'
		});
		return { status: 'skipped', reason: 'missing_zernio_profile' };
	}

	const payload = ctx.event.attribution_payload ?? {};
	const mergedAttribution = mergeAttributionData(
		ctx.contact?.attribution,
		ctx.conversationAttribution
	);

	const email = (payload.email?.trim() || ctx.contact?.email?.trim()) || undefined;
	const phone = (payload.phone?.trim() || ctx.contact?.phone?.trim()) || undefined;
	const visitorId =
		(payload.visitorId?.trim() || mergedAttribution.visitor_id?.trim()) || undefined;
	const ctwaClid =
		(payload.ctwaClid?.trim() || mergedAttribution.ctwa_clid?.trim()) || undefined;

	const storedClickIds = extractClickIdsFromAttribution(mergedAttribution);
	const mergedClickIds = {
		...(storedClickIds ?? {}),
		...(payload.clickIds ?? {})
	};
	const clickIds = Object.keys(mergedClickIds).length > 0 ? mergedClickIds : undefined;

	const hasAnyMatchKey = Boolean(email || phone || ctwaClid || visitorId || clickIds);
	if (!hasAnyMatchKey) {
		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'skipped',
			errorDetail:
				'El contacto no tiene email, teléfono ni identificador de clic (click_id / ctwa_clid) para hacer match en CAPI.'
		});
		return { status: 'skipped', reason: 'missing_contact_pii' };
	}

	const contactSplit = splitContactName(ctx.contact?.name);
	const firstName = payload.firstName?.trim() || contactSplit.firstName;
	const lastName = payload.lastName?.trim() || contactSplit.lastName;
	const parsedCreatedAt = Date.parse(ctx.event.created_at);
	const eventTime = Math.floor((Number.isNaN(parsedCreatedAt) ? Date.now() : parsedCreatedAt) / 1000);
	const value = ctx.event.value_cents > 0 ? Number((ctx.event.value_cents / 100).toFixed(2)) : undefined;

	const baseActionSource: CapiActionSource = ctx.event.action_source ?? 'crm';
	const useCtwaMessaging =
		Boolean(ctwaClid) &&
		(baseActionSource === 'crm' || baseActionSource === 'business_messaging') &&
		isWithinCtwaWindow(mergedAttribution.captured_at);
	const effectiveActionSource: CapiActionSource = useCtwaMessaging
		? 'business_messaging'
		: baseActionSource;

	const userObj: SendConversionEventItem['user'] = {
		...(email ? { email } : {}),
		...(phone ? { phone } : {}),
		...(firstName ? { firstName } : {}),
		...(lastName ? { lastName } : {}),
		...(ctx.contact?.id ? { externalId: ctx.contact.id } : {}),
		...(payload.ipAddress ? { ipAddress: payload.ipAddress } : {}),
		...(payload.userAgent ? { userAgent: payload.userAgent } : {}),
		...(visitorId ? { visitorId } : {}),
		...(clickIds ? { clickIds } : {})
	};

	const matchSignals = computeMatchSignals(userObj, useCtwaMessaging ? ctwaClid : undefined);

	const eventItem: SendConversionEventItem = {
		eventName: ctx.event.event_name,
		eventTime,
		eventId: ctx.event.event_id,
		...(value !== undefined ? { value } : {}),
		currency: ctx.event.currency || ctx.org.currency || 'MXN',
		...(payload.sourceUrl ? { sourceUrl: payload.sourceUrl } : {}),
		actionSource: effectiveActionSource,
		...(useCtwaMessaging && ctwaClid
			? {
					messaging: {
						channel: 'whatsapp',
						ctwaClid
					}
				}
			: {}),
		user: userObj,
		...(ctx.campaign
			? {
					campaign: {
						...(ctx.campaign.external_campaign_id
							? { id: ctx.campaign.external_campaign_id }
							: {}),
						name: ctx.campaign.name
					}
				}
			: {})
	};

	try {
		const res = await deps.sendConversionEvents({
			profileId: ctx.org.zernio_profile_id,
			destinations: ctx.destinations.map((dest) => ({
				accountId: dest.external_account_id,
				destinationId: dest.destination_id
			})),
			events: [eventItem],
			mode: 'sync',
			idempotencyKey: ctx.event.event_id
		});

		const totalSent = res.destinations.reduce((acc, d) => acc + (d.eventsSent ?? 0), 0);
		const totalFailed = res.destinations.reduce((acc, d) => acc + (d.eventsFailed ?? 0), 0);
		const destErrors = res.destinations
			.map((d) => d.error)
			.filter((msg): msg is string => Boolean(msg));

		if (res.destinations.length > 0 && totalSent === 0 && (totalFailed > 0 || destErrors.length > 0)) {
			const errorDetail = destErrors[0] ?? 'Los destinos CAPI rechazaron el evento.';
			await deps.markStatus(job.organizationId, job.conversionEventId, {
				status: 'failed',
				destinationResults: res.destinations,
				matchSignals,
				errorDetail
			});
			return { status: 'failed', reason: errorDetail };
		}

		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'sent',
			destinationResults: res.destinations,
			matchSignals,
			errorDetail: destErrors[0] ?? null,
			sentAt: new Date().toISOString()
		});
		return { status: 'sent' };
	} catch (err) {
		const errorDetail =
			err instanceof Error ? err.message.slice(0, 500) : 'Error desconocido enviando CAPI';
		await deps.markStatus(job.organizationId, job.conversionEventId, {
			status: 'failed',
			matchSignals,
			errorDetail
		});
		return { status: 'failed', reason: errorDetail };
	}
}
