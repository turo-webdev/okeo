import { error } from '@sveltejs/kit';
import { isUuid } from '$lib/server/ids';
import { requireMem, resolveDbForOrg, type RepoContext } from './context';
import { getAdCampaignById, getContentPostById, listAdCapiDestinations, listAdConversionEvents, listAdSalesSources, listAdTrackingSites, listWorkspaceChannels } from './repository';
import { mapContact, mapConversation, mapDeal, mapStage } from './pg/shared';
import { readAllPages } from './pg/pagination';
import type { AdDetailData } from '$lib/types/ads-views';

export async function getAdsConnectionsData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	const [capiDestinations, conversionEvents, trackingSites, salesSources, channels, stages] = await Promise.all([
		listAdCapiDestinations(organizationId, ctx), listAdConversionEvents(organizationId, 20, ctx),
		listAdTrackingSites(organizationId, ctx), listAdSalesSources(organizationId, ctx), listWorkspaceChannels(organizationId, ctx),
		db ? db.from('pipeline_stages').select('*').eq('organization_id', organizationId).order('position').then(({ data, error: failure }) => {
			if (failure) throw error(503, 'No se pudieron cargar las etapas.');
			return (data ?? []).map(mapStage);
		}) : requireMem().getWorkspaceSnapshot(organizationId)?.stages ?? []
	]);
	return { capiDestinations, conversionEvents, trackingSites, salesSources, channels, stages };
}

export async function getAdDetailData(organizationId: string, campaignId: string, ctx?: RepoContext): Promise<AdDetailData | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db && !isUuid(campaignId)) return null;
	const campaign = await getAdCampaignById(organizationId, campaignId, ctx);
	if (!campaign) return null;
	const sourcePost = campaign.source_post_id ? await getContentPostById(organizationId, campaign.source_post_id, ctx) : null;
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		const conversations = (snapshot?.conversations ?? []).filter(item => item.source_ad_id === campaignId);
		const deals = (snapshot?.deals ?? []).filter(item => item.source_ad_id === campaignId);
		const ids = new Set([...conversations, ...deals].map(item => item.contact_id));
		return { campaign, sourcePost, conversations, deals, contacts: (snapshot?.contacts ?? []).filter(item => ids.has(item.id)), stages: snapshot?.stages ?? [] };
	}
	const [conversations, deals, stagesResult] = await Promise.all([
		readAllPages((from, to) => db.from('conversations').select('*').eq('organization_id', organizationId).eq('source_ad_id', campaignId).order('id').range(from, to)),
		readAllPages((from, to) => db.from('deals').select('*').eq('organization_id', organizationId).eq('source_ad_id', campaignId).order('id').range(from, to)),
		db.from('pipeline_stages').select('*').eq('organization_id', organizationId).order('position')
	]);
	if (stagesResult.error) throw error(503, 'No se pudo cargar el detalle de campaña.');
	const ids = [...new Set([...conversations, ...deals].map(item => item.contact_id))];
	const contacts = [];
	for (let index = 0; index < ids.length; index += 100) {
		const result = await db.from('contacts').select('*').eq('organization_id', organizationId).in('id', ids.slice(index, index + 100));
		if (result.error) throw error(503, 'No se pudieron cargar los contactos de la campaña.');
		contacts.push(...(result.data ?? []));
	}
	return { campaign, sourcePost, conversations: conversations.map(mapConversation), deals: deals.map(mapDeal), contacts: contacts.map(mapContact), stages: (stagesResult.data ?? []).map(mapStage) };
}
