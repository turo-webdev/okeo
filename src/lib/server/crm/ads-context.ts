import { isUuid } from '$lib/server/ids';
import type { AdDetailData, AdsOverviewData } from '$lib/types/ads-views';
import { error } from '@sveltejs/kit';
import { requireMem, resolveDbForOrg, type RepoContext } from './context';
import { readAllPages } from './pg/pagination';
import {
	mapAdCampaign,
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapStage,
	type Tables
} from './pg/shared';
import {
	getAdCampaignById,
	getContentPostById,
	listAdCapiDestinations,
	listAdConversionEvents,
	listAdSalesSources,
	listAdTrackingSites,
	listWorkspaceChannels
} from './repository';

export async function getAdsOverviewData(
	organizationId: string,
	ctx?: RepoContext
): Promise<AdsOverviewData> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		const { data, error: failure } = await db.rpc('get_ads_overview_rpc', {
			p_org_id: organizationId
		});
		if (failure || !data || typeof data !== 'object' || Array.isArray(data))
			throw error(503, 'No se pudo cargar Ads.');
		const result = data as unknown as Omit<AdsOverviewData, 'campaigns' | 'posts'> & {
			campaigns: Tables['ad_campaigns']['Row'][];
			posts: Tables['content_posts']['Row'][];
		};
		if (!Array.isArray(result.campaigns) || !Array.isArray(result.posts) || !result.campaignStats)
			throw error(503, 'Respuesta de Ads inválida.');
		return {
			...result,
			campaigns: result.campaigns.map(mapAdCampaign),
			posts: result.posts.map(mapContentPost)
		};
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	const campaigns = [...(snapshot?.adCampaigns ?? [])]
		.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
		.slice(0, 50);
	const conversations = (snapshot?.conversations ?? []).filter((item) => item.source_ad_id);
	const deals = (snapshot?.deals ?? []).filter((item) => item.source_ad_id);
	const recentPosts = [...(snapshot?.contentPosts ?? [])]
		.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
		.slice(0, 50);
	const ids = new Set([
		...recentPosts.map((item) => item.id),
		...campaigns.map((item) => item.source_post_id)
	]);
	return {
		campaigns,
		posts: (snapshot?.contentPosts ?? []).filter((item) => ids.has(item.id)),
		activeCapiDestinationCount: requireMem()
			.listAdCapiDestinations(organizationId)
			.filter((item) => item.is_active).length,
		totalAttributedConversations: conversations.length,
		totalAttributedDeals: deals.length,
		campaignStats: Object.fromEntries(
			campaigns.map((item) => [
				item.id,
				{
					conversations: conversations.filter((conv) => conv.source_ad_id === item.id).length,
					deals: deals.filter((deal) => deal.source_ad_id === item.id).length
				}
			])
		)
	};
}

export async function getAdsConnectionsData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	const [capiDestinations, conversionEvents, trackingSites, salesSources, channels, stages] =
		await Promise.all([
			listAdCapiDestinations(organizationId, ctx),
			listAdConversionEvents(organizationId, 20, ctx),
			listAdTrackingSites(organizationId, ctx),
			listAdSalesSources(organizationId, ctx),
			listWorkspaceChannels(organizationId, ctx),
			db
				? db
						.from('pipeline_stages')
						.select('*')
						.eq('organization_id', organizationId)
						.order('position')
						.then(({ data, error: failure }) => {
							if (failure) throw error(503, 'No se pudieron cargar las etapas.');
							return (data ?? []).map(mapStage);
						})
				: (requireMem().getWorkspaceSnapshot(organizationId)?.stages ?? [])
		]);
	return { capiDestinations, conversionEvents, trackingSites, salesSources, channels, stages };
}

export async function getAdDetailData(
	organizationId: string,
	campaignId: string,
	ctx?: RepoContext
): Promise<AdDetailData | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db && !isUuid(campaignId)) return null;
	const campaign = await getAdCampaignById(organizationId, campaignId, ctx);
	if (!campaign) return null;
	const sourcePost = campaign.source_post_id
		? await getContentPostById(organizationId, campaign.source_post_id, ctx)
		: null;
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		const conversations = (snapshot?.conversations ?? []).filter(
			(item) => item.source_ad_id === campaignId
		);
		const deals = (snapshot?.deals ?? []).filter((item) => item.source_ad_id === campaignId);
		const ids = new Set([...conversations, ...deals].map((item) => item.contact_id));
		return {
			campaign,
			sourcePost,
			conversations,
			deals,
			contacts: (snapshot?.contacts ?? []).filter((item) => ids.has(item.id)),
			stages: snapshot?.stages ?? []
		};
	}
	const [conversations, deals, stagesResult] = await Promise.all([
		readAllPages((from, to) =>
			db
				.from('conversations')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('source_ad_id', campaignId)
				.order('id')
				.range(from, to)
		),
		readAllPages((from, to) =>
			db
				.from('deals')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('source_ad_id', campaignId)
				.order('id')
				.range(from, to)
		),
		db.from('pipeline_stages').select('*').eq('organization_id', organizationId).order('position')
	]);
	if (stagesResult.error) throw error(503, 'No se pudo cargar el detalle de campaña.');
	const ids = [...new Set([...conversations, ...deals].map((item) => item.contact_id))];
	const contacts = [];
	for (let index = 0; index < ids.length; index += 100) {
		const result = await db
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.in('id', ids.slice(index, index + 100));
		if (result.error) throw error(503, 'No se pudieron cargar los contactos de la campaña.');
		contacts.push(...(result.data ?? []));
	}
	return {
		campaign,
		sourcePost,
		conversations: conversations.map(mapConversation),
		deals: deals.map(mapDeal),
		contacts: contacts.map(mapContact),
		stages: (stagesResult.data ?? []).map(mapStage)
	};
}
