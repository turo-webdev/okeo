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

export interface SendMessageInput {
	externalAccountId: string;
	externalThreadId: string;
	platform: Platform;
	body: string;
	attachmentUrl?: string;
	attachmentType?: 'image' | 'audio' | 'file';
	attachmentName?: string;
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
	user: {
		email?: string;
		phone?: string;
		firstName?: string;
		lastName?: string;
		externalId?: string;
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
	}): Promise<{ externalMessageId: string }>;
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
}
