import type {
	AdCampaignPlatform,
	CommentPlatform,
	ContentPlatform,
	Platform
} from '$lib/types/domain';

export interface ExternalChannelAccount {
	externalAccountId: string;
	platform: Platform;
	displayName: string;
	handleOrPhone: string;
	status: 'active' | 'disconnected' | 'error';
}

export interface ExternalFacebookPage {
	pageId: string;
	name: string;
	username?: string;
	category?: string;
}

export interface ExternalWhatsAppPhone {
	phoneNumberId: string;
	wabaId: string;
	displayPhoneNumber: string;
	verifiedName?: string;
	wabaName?: string;
	qualityRating?: string;
}

export interface GetConnectUrlInput {
	profileId: string;
	platform: Platform;
	redirectUri: string;
	state?: string;
	reconnectAccountId?: string;
	headless?: boolean;
	oauthAppId?: string;
	signupHosted?: boolean;
	brandName?: string;
	primaryColor?: string;
	language?: 'es' | 'en' | 'pt-BR';
}

export interface SelectedChannelAccount {
	externalAccountId: string;
	displayName: string;
	handleOrPhone: string;
}

export interface OutboundMessageButton {
	type: 'postback' | 'url';
	title: string;
	payload?: string;
	url?: string;
}

export interface OutboundQuickReply {
	title: string;
	payload: string;
}

export interface OutboundCtaUrl {
	displayText: string;
	url: string;
}

export interface OutboundWhatsAppTemplate {
	name: string;
	language: string;
	components?: Array<Record<string, unknown>>;
}

export interface SendMessageInput {
	externalAccountId: string;
	externalThreadId: string;
	platform: Platform;
	body: string;
	attachmentUrl?: string;
	attachmentType?: 'image' | 'audio' | 'file';
	attachmentName?: string;
	buttons?: OutboundMessageButton[];
	quickReplies?: OutboundQuickReply[];
	interactiveCtaUrl?: OutboundCtaUrl;
	whatsappTemplate?: OutboundWhatsAppTemplate;
	idempotencyKey?: string;
}

export interface NormalizedInboundAttachment {
	url?: string;
	mimeType?: string;
	fileName?: string;
	sizeBytes?: number;
	kind: 'image' | 'audio' | 'file';
}

export interface NormalizedWebhookEvent {
	eventId?: string;
	type:
		| 'message.received'
		| 'message.echo'
		| 'message.status'
		| 'account.disconnected'
		| 'post.status'
		| 'campaign.status'
		| 'referral.received'
		| 'lead.received'
		| 'comment.received'
		| 'review.new'
		| 'webhook.test'
		| 'ignored';
	externalAccountId: string;
	profileId?: string;
	platform?: Platform;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body?: string;
	attachments?: NormalizedInboundAttachment[];
	status?: 'delivered' | 'read' | 'failed';
	errorCode?: string;
	errorDetail?: string;
	disconnectionType?: string;
	disconnectionReason?: string;
	gracePeriodEndsAt?: string;
	externalPostId?: string;
	postStatus?: 'draft' | 'scheduled' | 'published' | 'failed';
	publishedAt?: string;
	externalCampaignId?: string;
	campaignStatus?: 'draft' | 'active' | 'paused' | 'completed' | 'error';
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
	referralCtwaClid?: string;
	referralSourceUrl?: string;
	leadId?: string;
	leadEmail?: string;
	leadPhone?: string;
	leadName?: string;
	leadSourceUrl?: string;
	leadVisitorId?: string;
	leadClickIds?: Record<string, string>;
	leadUtm?: Record<string, string>;
	externalCommentId?: string;
	authorName?: string;
	authorHandle?: string;
	isOwnAccount?: boolean;
	externalReviewId?: string;
	rating?: number;
}

export interface MediaPresignInput {
	filename: string;
	contentType: string;
	size?: number;
}

export interface MediaPresignResult {
	uploadUrl: string;
	publicUrl: string;
	key?: string;
	expiresIn?: number;
}

export interface CreateExternalPostInput {
	title?: string;
	content: string;
	platform: ContentPlatform;
	externalAccountId: string;
	mediaUrls?: string[];
	status: 'draft' | 'scheduled' | 'published';
	scheduledAt?: string | null;
	timezone?: string;
	idempotencyKey?: string;
}

export interface UpdateExternalPostInput {
	externalPostId: string;
	title?: string;
	content?: string;
	platform?: ContentPlatform;
	externalAccountId?: string;
	mediaUrls?: string[];
	status?: 'draft' | 'scheduled' | 'published';
	scheduledAt?: string | null;
	timezone?: string;
}

export interface ExternalPostResult {
	externalPostId: string;
	status: 'draft' | 'scheduled' | 'published' | 'failed';
	scheduledAt: string | null;
	publishedAt: string | null;
	warnings?: string[];
}

export interface ExternalPostSummary {
	externalPostId: string;
	title: string;
	content: string;
	platform: ContentPlatform;
	externalAccountId: string | null;
	mediaUrls: string[];
	status: 'draft' | 'scheduled' | 'published' | 'failed';
	scheduledAt: string | null;
	publishedAt: string | null;
	timezone: string;
}

export interface ExternalAdAccount {
	adAccountId: string;
	name: string;
	currency: string;
	businessName?: string;
	status?: string;
	externalAccountId: string;
	platform: AdCampaignPlatform;
}

export interface BoostPostInput {
	externalPostId: string;
	externalAccountId: string;
	adAccountId: string;
	name: string;
	platform: AdCampaignPlatform;
	objective: 'messages' | 'traffic' | 'engagement';
	dailyBudgetAmount: number;
	currency: 'MXN' | 'USD';
	durationDays: number;
	countryCode?: string;
	linkUrl?: string;
	status: 'active' | 'paused';
	idempotencyKey?: string;
}

export interface CreateStandaloneAdInput {
	externalAccountId: string;
	adAccountId: string;
	name: string;
	headline: string;
	body: string;
	imageUrl?: string;
	platform: AdCampaignPlatform;
	objective: 'messages' | 'traffic' | 'engagement';
	dailyBudgetAmount: number;
	currency: 'MXN' | 'USD';
	durationDays: number;
	countryCode?: string;
	linkUrl?: string;
	status: 'active' | 'paused';
	idempotencyKey?: string;
}

export interface ExternalAdCampaignResult {
	externalCampaignId: string;
	externalAdId: string | null;
	externalAdAccountId: string;
	status: 'active' | 'paused' | 'draft' | 'completed' | 'error';
	reviewStatus?: string | null;
	warnings?: string[];
}

export interface ExternalAdCampaignSummary {
	externalCampaignId: string;
	externalAccountId: string;
	adAccountId: string | null;
	name: string;
	platform: AdCampaignPlatform;
	status: 'draft' | 'active' | 'paused' | 'completed' | 'error';
	currency: string;
	dailyBudgetCents: number;
	metrics: {
		spend?: number;
		impressions?: number;
		reach?: number;
		clicks?: number;
		ctr?: number;
		cpc?: number;
		conversions?: number;
		lastSyncedAt?: string;
	};
}

export interface ExternalCommentSummary {
	externalCommentId: string;
	externalPostId: string;
	externalAccountId: string;
	platform: CommentPlatform;
	authorName: string;
	authorHandle: string;
	body: string;
	createdAt: string;
	isOwnAccount?: boolean;
}

export interface ExternalReviewSummary {
	externalReviewId: string;
	externalAccountId: string;
	providerPlatform: 'google' | 'facebook';
	authorName: string;
	rating: number;
	body: string;
	publicReply: string | null;
	repliedAt: string | null;
	createdAt: string;
}

export interface SendConversionDestination {
	accountId: string;
	destinationId: string;
}

export interface SendConversionEventItem {
	eventName: string;
	eventTime: number;
	eventId: string;
	value?: number;
	currency?: string;
	sourceUrl?: string;
	user: {
		email?: string;
		phone?: string;
		firstName?: string;
		lastName?: string;
		externalId?: string;
		ipAddress?: string;
		userAgent?: string;
		visitorId?: string;
		leadId?: string;
		clickIds?: {
			fbc?: string;
			fbp?: string;
			gclid?: string;
			gbraid?: string;
			wbraid?: string;
			ttclid?: string;
		};
	};
	campaign?: {
		id?: string;
		name?: string;
	};
	actionSource?:
		| 'web'
		| 'app'
		| 'offline'
		| 'crm'
		| 'phone_call'
		| 'system_generated'
		| 'business_messaging';
	messaging?: {
		channel: 'whatsapp' | 'messenger' | 'instagram_direct';
		ctwaClid?: string;
		pageId?: string;
		pageScopedUserId?: string;
		instagramScopedUserId?: string;
	};
	platformData?: Record<string, unknown>;
}

export interface ExternalTrackingSiteCheck {
	key?: string;
	status?: 'pending' | 'passed' | 'failed';
	detail?: string | null;
	checkedAt?: string;
}

export interface ExternalTrackingSite {
	id: string;
	profileId: string;
	name: string;
	status: 'active' | 'paused' | 'removing';
	method: 'shopify' | 'wordpress' | 'wix' | 'webflow' | 'snippet';
	siteKey: string;
	domains: string[];
	snippet: string | null;
	customHostname: string | null;
	customHostnameStatus: 'pending' | 'active' | 'failed' | null;
	dnsCnameName: string | null;
	dnsCnameTarget: string | null;
	setupStatus: 'pending' | 'ready' | 'failed';
	checks: ExternalTrackingSiteCheck[];
}

export interface CreateTrackingSiteInput {
	profileId: string;
	url: string;
	idempotencyKey: string;
}

export interface UpdateTrackingSiteInput {
	siteId: string;
	customHostname?: string | null;
	domains?: string[];
	consentMode?: 'eu_opt_in' | 'opt_in' | 'opt_out';
}

export interface GetStripeSalesConnectUrlInput {
	profileId: string;
	redirectUri: string;
	reconnectAccountId?: string;
}

export interface SendConversionEventsInput {
	profileId: string;
	destinations: SendConversionDestination[];
	events: SendConversionEventItem[];
	mode?: 'sync' | 'async';
	idempotencyKey?: string;
}

export interface SendConversionEventsResult {
	eventsReceived: number;
	stored: boolean;
	destinations: Array<{
		accountId?: string;
		destinationId?: string;
		platform?: string;
		eventsSent: number;
		eventsFailed: number;
		eventsDropped: number;
		error?: string;
	}>;
}

export interface ExternalCommentAutomation {
	externalAutomationId: string;
	name: string;
	platform: 'instagram' | 'facebook';
	triggerType: 'comment' | 'live_comment' | 'story_reply' | 'story_mention';
	platformPostId: string | null;
	keywords: string[];
	matchMode: 'contains' | 'exact' | 'word';
	publicReply: string;
	dmMessage: string;
	dmButtons: Array<{ title: string; url: string }>;
	isActive: boolean;
	triggeredCount: number;
}

export interface CreateCommentAutomationInput {
	profileId: string;
	externalAccountId: string;
	platform: 'instagram' | 'facebook';
	name: string;
	triggerType: 'comment' | 'live_comment' | 'story_reply' | 'story_mention';
	platformPostId?: string | null;
	keywords: string[];
	matchMode: 'contains' | 'exact' | 'word';
	publicReply?: string;
	dmMessage: string;
	dmButtons?: Array<{ title: string; url: string }>;
	isActive?: boolean;
}

export interface UpdateCommentAutomationInput {
	externalAutomationId: string;
	isActive?: boolean;
	name?: string;
	keywords?: string[];
	dmMessage?: string;
	publicReply?: string;
}

export interface WhatsAppTemplateSummary {
	id: string;
	name: string;
	status: 'APPROVED' | 'PENDING' | 'REJECTED' | string;
	category: 'AUTHENTICATION' | 'MARKETING' | 'UTILITY' | string;
	language: string;
	bodyPreview: string;
	parameterCount: number;
	components: Array<Record<string, unknown>>;
}

export interface CreateWhatsAppTemplateInput {
	externalAccountId: string;
	name: string;
	category: 'AUTHENTICATION' | 'MARKETING' | 'UTILITY';
	language: string;
	bodyText?: string;
	libraryTemplateName?: string;
}

export class WebhookSignatureError extends Error {
	constructor(message = 'Firma X-Zernio-Signature inválida') {
		super(message);
		this.name = 'WebhookSignatureError';
	}
}

/**
 * Contrato agnóstico de proveedor para mensajería omnicanal (AGENTS.md §4).
 * Ninguna ruta ni servicio fuera de `src/lib/server/channels/` importa `@zernio/node`.
 */
export interface ChannelProvider {
	createProfile(orgName: string): Promise<{ profileId: string }>;
	getConnectUrl(params: GetConnectUrlInput): Promise<{ authUrl: string }>;
	listPendingFacebookPages(params: {
		profileId: string;
		tempToken: string;
	}): Promise<{ pages: ExternalFacebookPage[]; truncated: boolean }>;
	selectPendingFacebookPage(params: {
		profileId: string;
		pageId: string;
		tempToken: string;
		userProfile: { id?: string; name?: string; profilePicture?: string };
		scopes?: string;
	}): Promise<SelectedChannelAccount>;
	listPendingWhatsAppPhones(params: {
		profileId: string;
		tempToken: string;
		connectToken?: string;
	}): Promise<{ phones: ExternalWhatsAppPhone[] }>;
	selectPendingWhatsAppPhone(params: {
		profileId: string;
		phoneNumberId: string;
		wabaId: string;
		tempToken: string;
		connectToken?: string;
		userProfile?: { id?: string; name?: string; profilePicture?: string };
	}): Promise<SelectedChannelAccount>;
	listAccounts(profileId: string): Promise<ExternalChannelAccount[]>;
	disconnectAccount(externalAccountId: string): Promise<void>;
	sendMessage(params: SendMessageInput): Promise<{ externalMessageId: string; sentAt: string }>;
	verifyAndParseWebhook(
		request: Request,
		rawBody: string,
		secret: string
	): Promise<NormalizedWebhookEvent>;
	getMediaPresignedUrl(params: MediaPresignInput): Promise<MediaPresignResult>;
	createPost(params: CreateExternalPostInput): Promise<ExternalPostResult>;
	updatePost(params: UpdateExternalPostInput): Promise<ExternalPostResult>;
	deletePost(externalPostId: string): Promise<void>;
	listPosts(params: {
		profileId?: string;
		accountId?: string;
		accountIds?: string[];
		includeExternal?: boolean;
		timezone?: string;
		limit?: number;
	}): Promise<ExternalPostSummary[]>;
	listAdAccounts(params: {
		externalAccountId: string;
		platform: AdCampaignPlatform;
	}): Promise<ExternalAdAccount[]>;
	boostPost(params: BoostPostInput): Promise<ExternalAdCampaignResult>;
	createStandaloneAd(params: CreateStandaloneAdInput): Promise<ExternalAdCampaignResult>;
	updateAdCampaignStatus(params: {
		externalCampaignId: string;
		platform: AdCampaignPlatform;
		status: 'active' | 'paused';
		idempotencyKey?: string;
	}): Promise<{ status: 'active' | 'paused' }>;
	listAdCampaigns(params: {
		externalAccountId: string;
		adAccountId?: string;
		liveStatus?: boolean;
	}): Promise<ExternalAdCampaignSummary[]>;
	replyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyCommentId: string }>;
	sendPrivateReplyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		buttons?: OutboundMessageButton[];
	}): Promise<{ externalMessageId: string }>;
	listCommentAutomations(params: {
		profileId?: string;
		accountId?: string;
	}): Promise<ExternalCommentAutomation[]>;
	createCommentAutomation(
		input: CreateCommentAutomationInput
	): Promise<ExternalCommentAutomation>;
	updateCommentAutomation(
		input: UpdateCommentAutomationInput
	): Promise<{ externalAutomationId: string; isActive: boolean }>;
	deleteCommentAutomation(externalAutomationId: string): Promise<void>;
	listWhatsAppTemplates(params: {
		externalAccountId: string;
		status?: 'APPROVED' | 'PENDING' | 'REJECTED';
	}): Promise<WhatsAppTemplateSummary[]>;
	createWhatsAppTemplate(
		input: CreateWhatsAppTemplateInput
	): Promise<WhatsAppTemplateSummary>;
	deleteWhatsAppTemplate(params: {
		externalAccountId: string;
		templateName: string;
		language?: string;
	}): Promise<void>;
	listComments(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalCommentSummary[]>;
	listReviews(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalReviewSummary[]>;
	replyToReview(params: {
		externalAccountId: string;
		externalReviewId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyId: string }>;
	sendConversionEvents(input: SendConversionEventsInput): Promise<SendConversionEventsResult>;
	createTrackingSite(input: CreateTrackingSiteInput): Promise<ExternalTrackingSite>;
	getTrackingSite(siteId: string): Promise<ExternalTrackingSite>;
	updateTrackingSite(input: UpdateTrackingSiteInput): Promise<ExternalTrackingSite>;
	deleteTrackingSite(siteId: string): Promise<void>;
	getStripeSalesConnectUrl(input: GetStripeSalesConnectUrlInput): Promise<{ authUrl: string }>;
}
