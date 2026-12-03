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
	tab: AdsPageTab = 'results',
	lazy = false
): Promise<{
	activeCapiDestinationCount: number;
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
	const includeResults = !lazy && tab === 'results';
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
		lazy ? { data: [] } : supabase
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
		lazy ? { data: [] } : supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		lazy ? [] : pgListAdCapiDestinations(supabase, organizationId),
		includeResults ? pgListAdConversionEvents(supabase, organizationId, 20) : [],
		includeResults ? pgListAdTrackingSites(supabase, organizationId) : [],
		includeResults ? pgListAdSalesSources(supabase, organizationId) : []
	]);

	const countResult = lazy ? await supabase.from('ad_capi_destinations').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_active', true) : null;
	if (countResult?.error) throw new Error('No se pudieron cargar los destinos CAPI.');
	for (const response of [campaignsRes, postsRes, convsRes, contactsRes, dealsRes, stagesRes]) {
		if ('error' in response && response.error) throw new Error('No se pudo cargar Ads.');
	}
	return {
		activeCapiDestinationCount: countResult?.count ?? capiDestinations.filter((item) => item.is_active).length,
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
