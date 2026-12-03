import { mergeAttributionData } from '$lib/server/ads/attribution';
import { hasRecordChanges } from '$lib/server/record-changes';
import { mapWithConcurrency } from '$lib/server/concurrency';
import type { Database, Json } from '$lib/types/database.types';
import { pgFindChannelByExternalAccountId } from './channels';
import {
	type AdCampaign,
	type AdCampaignPlatform,
	type AdCapiDestination,
	type AdConversionEvent,
	type AdSalesSource,
	type AdTrackingSite,
	type AdsPlatform,
	type AttributionData,
	type CapiEventName,
	type ContentPlatform,
	type ContentPost,
	type Conversation,
	type Deal,
	type MediaAsset,
	type MediaAssetKind,
	type PipelineStage,
	type SalesSourceType,
	type TrackingSiteMode
} from '$lib/types/domain';
import {
	isUuid,
	mapAdCampaign,
	mapAdCapiDestination,
	mapAdConversionEvent,
	mapAdSalesSource,
	mapAdTrackingSite,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapMediaAsset,
	mapStage,
	requireAdminDb,
	type DbClient,
	type Tables
} from './shared';


export async function pgIngestWebLeadFromWebhook(params: {
	profileId?: string;
	email?: string;
	phone?: string;
	name?: string;
	sourceUrl?: string;
	visitorId?: string;
	clickIds?: Record<string, string>;
	utm?: Record<string, string>;
}): Promise<{ organizationId: string; contactId: string } | null> {
	if (!params.profileId || (!params.email && !params.phone)) return null;
	const admin = requireAdminDb();
	const { data: org } = await admin
		.from('organizations')
		.select('id')
		.eq('zernio_profile_id', params.profileId)
		.maybeSingle();
	if (!org) return null;

	const cleanEmail = params.email?.trim().toLowerCase() || null;
	const cleanPhone = params.phone?.trim() || null;

	let existingContact: { id: string; attribution: unknown } | null = null;
	if (cleanEmail) {
		const { data } = await admin
			.from('contacts')
			.select('id, attribution')
			.eq('organization_id', org.id)
			.ilike('email', cleanEmail)
			.limit(1)
			.maybeSingle();
		existingContact = data;
	}
	if (!existingContact && cleanPhone) {
		const { data } = await admin
			.from('contacts')
			.select('id, attribution')
			.eq('organization_id', org.id)
			.eq('phone', cleanPhone)
			.limit(1)
			.maybeSingle();
		existingContact = data;
	}

	const incomingAttr: AttributionData = {
		...(params.clickIds?.fbc ? { fbc: params.clickIds.fbc } : {}),
		...(params.clickIds?.fbp ? { fbp: params.clickIds.fbp } : {}),
		...(params.clickIds?.fbclid ? { fbclid: params.clickIds.fbclid } : {}),
		...(params.clickIds?.gclid ? { gclid: params.clickIds.gclid } : {}),
		...(params.clickIds?.gbraid ? { gbraid: params.clickIds.gbraid } : {}),
		...(params.clickIds?.wbraid ? { wbraid: params.clickIds.wbraid } : {}),
		...(params.clickIds?.ttclid ? { ttclid: params.clickIds.ttclid } : {}),
		...(params.visitorId ? { visitor_id: params.visitorId } : {}),
		...(params.utm?.utm_source ? { utm_source: params.utm.utm_source } : {}),
		...(params.utm?.utm_medium ? { utm_medium: params.utm.utm_medium } : {}),
		...(params.utm?.utm_campaign ? { utm_campaign: params.utm.utm_campaign } : {}),
		...(params.sourceUrl ? { landing_url: params.sourceUrl } : {}),
		captured_at: new Date().toISOString()
	};

	if (existingContact) {
		const currentAttr =
			typeof existingContact.attribution === 'object' &&
			existingContact.attribution !== null &&
			!Array.isArray(existingContact.attribution)
				? (existingContact.attribution as AttributionData)
				: {};
		const merged = mergeAttributionData(currentAttr, incomingAttr);
		await admin
			.from('contacts')
			.update({
				attribution: merged as unknown as NonNullable<Json>,
				updated_at: new Date().toISOString()
			})
			.eq('organization_id', org.id)
			.eq('id', existingContact.id);
		return { organizationId: org.id, contactId: existingContact.id };
	}

	const { data: created } = await admin
		.from('contacts')
		.insert({
			organization_id: org.id,
			name: params.name?.trim() || cleanEmail || cleanPhone || 'Lead Web',
			email: cleanEmail,
			phone: cleanPhone,
			tags: ['web-lead'],
			attribution: incomingAttr as unknown as NonNullable<Json>
		})
		.select('id')
		.single();

	if (!created) return null;
	return { organizationId: org.id, contactId: created.id };
}
