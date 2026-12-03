import type {
	AdCampaign,
	AdCapiDestination,
	AdConversionEvent,
	AdSalesSource,
	AdTrackingSite,
	ConnectedChannel,
	Contact,
	ContentPost,
	Conversation,
	Deal,
	Organization,
	PipelineStage
} from './domain';

export interface AdsConnectionsData {
	org: Organization;
	channels: ConnectedChannel[];
	stages: PipelineStage[];
	capiDestinations: AdCapiDestination[];
	conversionEvents: AdConversionEvent[];
	trackingSites: AdTrackingSite[];
	salesSources: AdSalesSource[];
	salesBanner?: { ok: boolean; text: string } | null;
}

export interface AdDetailData {
	campaign: AdCampaign;
	sourcePost: ContentPost | null;
	conversations: Conversation[];
	contacts: Contact[];
	deals: Deal[];
	stages: PipelineStage[];
}

export interface AdsOverviewData {
	campaigns: AdCampaign[];
	posts: ContentPost[];
	activeCapiDestinationCount: number;
	totalAttributedConversations: number;
	totalAttributedDeals: number;
	campaignStats: Record<string, { conversations: number; deals: number }>;
}
