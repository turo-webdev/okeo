import { mergeAttributionData } from '$lib/server/ads/attribution';
import type { Json } from '$lib/types/database.types';
import { type AttributionData } from '$lib/types/domain';
import { pgFindChannelByExternalAccountId } from './channels';
import { requireAdminDb } from './shared';

export async function pgAttributeConversationFromReferral(params: {
	externalAccountId: string;
	externalThreadId?: string;
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
	referralCtwaClid?: string;
	referralSourceUrl?: string;
}): Promise<boolean> {
	if (!params.externalThreadId || (!params.referralAdId && !params.referralCtwaClid)) return false;
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	const admin = requireAdminDb();
	const { data: conv } = await admin
		.from('conversations')
		.select('id, contact_id, source_ad_id, attribution')
		.eq('organization_id', channel.organization_id)
		.eq('channel_id', channel.id)
		.eq('external_thread_id', params.externalThreadId)
		.maybeSingle();
	if (!conv) return false;

	const incomingAttr: AttributionData | null =
		params.referralCtwaClid || params.referralSourceUrl
			? {
					...(params.referralCtwaClid ? { ctwa_clid: params.referralCtwaClid } : {}),
					...(params.referralSourceUrl ? { landing_url: params.referralSourceUrl } : {}),
					captured_at: new Date().toISOString()
				}
			: null;

	const mergedConvAttr = incomingAttr
		? mergeAttributionData(
				(typeof conv.attribution === 'object' &&
				conv.attribution !== null &&
				!Array.isArray(conv.attribution)
					? conv.attribution
					: {}) as AttributionData,
				incomingAttr
			)
		: null;

	let matchedCampaign: { id: string; name: string; source_post_id: string | null } | null = null;
	if (!conv.source_ad_id && params.referralAdId) {
		const [byAdRes, byCampaignRes] = await Promise.all([
			admin
				.from('ad_campaigns')
				.select('id, name, source_post_id')
				.eq('organization_id', channel.organization_id)
				.eq('external_ad_id', params.referralAdId)
				.limit(1)
				.maybeSingle(),
			admin
				.from('ad_campaigns')
				.select('id, name, source_post_id')
				.eq('organization_id', channel.organization_id)
				.eq('external_campaign_id', params.referralAdId)
				.limit(1)
				.maybeSingle()
		]);
		matchedCampaign = byAdRes.data ?? byCampaignRes.data ?? null;
	}

	if (!matchedCampaign && !mergedConvAttr) return false;

	await admin
		.from('conversations')
		.update({
			...(matchedCampaign
				? {
						source_ad_id: matchedCampaign.id,
						source_post_id: matchedCampaign.source_post_id,
						origin_type: 'ad',
						origin_label: matchedCampaign.name || params.referralTitle || 'Anuncio'
					}
				: {}),
			...(mergedConvAttr ? { attribution: mergedConvAttr as unknown as NonNullable<Json> } : {}),
			updated_at: new Date().toISOString()
		})
		.eq('id', conv.id)
		.eq('organization_id', channel.organization_id);

	if (incomingAttr && conv.contact_id) {
		await pgMergeContactAttribution({
			organizationId: channel.organization_id,
			contactId: conv.contact_id,
			attribution: incomingAttr
		});
	}

	return Boolean(matchedCampaign);
}

export async function pgMergeContactAttribution(params: {
	organizationId: string;
	contactId: string;
	attribution: AttributionData;
}): Promise<void> {
	const admin = requireAdminDb();
	const { data: contact } = await admin
		.from('contacts')
		.select('id, attribution')
		.eq('organization_id', params.organizationId)
		.eq('id', params.contactId)
		.maybeSingle();
	if (!contact) return;
	const current =
		typeof contact.attribution === 'object' &&
		contact.attribution !== null &&
		!Array.isArray(contact.attribution)
			? (contact.attribution as AttributionData)
			: {};
	const merged = mergeAttributionData(current, params.attribution);
	await admin
		.from('contacts')
		.update({
			attribution: merged as unknown as NonNullable<Json>,
			updated_at: new Date().toISOString()
		})
		.eq('organization_id', params.organizationId)
		.eq('id', params.contactId);
}
