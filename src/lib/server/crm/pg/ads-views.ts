import type {
	AdCampaign,
	AdCapiDestination,
	AdConversionEvent,
	AdSalesSource,
	AdTrackingSite,
	AdsPageTab,
	Contact,
	ContentPost,
	Conversation,
	Deal,
	PipelineStage
} from '$lib/types/domain';
import {
	mapAdCampaign,
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapStage,
	type DbClient
} from './shared';
import {
	pgListAdCapiDestinations,
	pgListAdConversionEvents,
	pgListAdSalesSources,
	pgListAdTrackingSites
} from './content-ads';

export async function pgGetAdsPageData(
	supabase: DbClient,
	organizationId: string,
	tab: AdsPageTab = 'results'
): Promise<{
	campaigns: AdCampaign[];
	posts: ContentPost[];
	conversations: Conversation[];
	contacts: Contact[];
	deals: Deal[];
	stages: PipelineStage[];
	capiDestinations: AdCapiDestination[];
	conversionEvents: AdConversionEvent[];
	trackingSites: AdTrackingSite[];
	salesSources: AdSalesSource[];
}> {
	const includeResults = tab === 'results';
	const [
		campaignsRes,
		postsRes,
		convsRes,
		contactsRes,
		dealsRes,
		stagesRes,
		capiDestinations,
		conversionEvents,
		trackingSites,
		salesSources
	] = await Promise.all([
		supabase
			.from('ad_campaigns')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('content_posts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('last_message_at', { ascending: false })
			.limit(150),
		supabase
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(250),
		supabase
			.from('deals')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true })
			.limit(200),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		pgListAdCapiDestinations(supabase, organizationId),
		includeResults ? pgListAdConversionEvents(supabase, organizationId, 20) : [],
		includeResults ? pgListAdTrackingSites(supabase, organizationId) : [],
		includeResults ? pgListAdSalesSources(supabase, organizationId) : []
	]);

	return {
		campaigns: (campaignsRes.data ?? []).map(mapAdCampaign),
		posts: (postsRes.data ?? []).map(mapContentPost),
		conversations: (convsRes.data ?? []).map(mapConversation),
		contacts: (contactsRes.data ?? []).map(mapContact),
		deals: (dealsRes.data ?? []).map(mapDeal),
		stages: (stagesRes.data ?? []).map(mapStage),
		capiDestinations,
		conversionEvents,
		trackingSites,
		salesSources
	};
}
