import {
	WebhookSignatureError,
	type BoostPostInput,
	type ChannelProvider,
	type CreateExternalPostInput,
	type CreateStandaloneAdInput,
	type ExternalAdAccount,
	type ExternalAdCampaignResult,
	type ExternalAdCampaignSummary,
	type ExternalChannelAccount,
	type ExternalCommentSummary,
	type ExternalFacebookPage,
	type ExternalPostResult,
	type ExternalPostSummary,
	type ExternalReviewSummary,
	type ExternalWhatsAppPhone,
	type GetConnectUrlInput,
	type MediaPresignInput,
	type MediaPresignResult,
	type NormalizedWebhookEvent,
	type SelectedChannelAccount,
	type SendConversionEventsInput,
	type SendConversionEventsResult,
	type SendMessageInput,
	type UpdateExternalPostInput
} from './provider';
import {
	extractZernioSignatureHeader,
	isRecord,
	normalizeZernioWebhookPayload,
	verifyZernioHmacSignature
} from './webhook';

const MOCK_FACEBOOK_PAGES: ExternalFacebookPage[] = [
	{
		pageId: 'page_mock_okeo_studio',
		name: 'Okeo Studio',
		username: 'okeostudio',
		category: 'Agencia de Marketing'
	},
	{
		pageId: 'page_mock_okeo_soporte',
		name: 'Okeo Atención al Cliente',
		username: 'okeosoporte',
		category: 'Software Empresarial'
	}
];

const MOCK_WHATSAPP_PHONES: ExternalWhatsAppPhone[] = [
	{
		phoneNumberId: 'wa_phone_mock_ventas',
		wabaId: 'waba_mock_okeo_1',
		displayPhoneNumber: '+52 55 1234 5678',
		verifiedName: 'Okeo Ventas',
		wabaName: 'Okeo.ai Business',
		qualityRating: 'GREEN'
	},
	{
		phoneNumberId: 'wa_phone_mock_soporte',
		wabaId: 'waba_mock_okeo_1',
		displayPhoneNumber: '+52 55 8765 4321',
		verifiedName: 'Okeo Soporte',
		wabaName: 'Okeo.ai Business',
		qualityRating: 'GREEN'
	}
];

export class MockChannelProvider implements ChannelProvider {
	async createProfile(orgName: string): Promise<{ profileId: string }> {
		const slug = orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24);
		return { profileId: `zernio_prof_mock_${slug}_${Date.now()}` };
	}

	async getConnectUrl(params: GetConnectUrlInput): Promise<{ authUrl: string }> {
		const url = new URL(params.redirectUri);
		if (params.state && !url.searchParams.has('state')) {
			url.searchParams.set('state', params.state);
		}

		if (params.headless && params.platform === 'facebook') {
			url.searchParams.set('step', 'select_page');
			url.searchParams.set('platform', 'facebook');
			url.searchParams.set('profileId', params.profileId);
			url.searchParams.set('tempToken', 'mock_temp_fb_token');
			url.searchParams.set(
				'userProfile',
				encodeURIComponent(JSON.stringify({ id: 'fb_user_mock_1', name: 'Equipo Okeo' }))
			);
			return { authUrl: url.toString() };
		}

		if (params.headless && params.platform === 'whatsapp') {
			url.searchParams.set('step', 'select_phone');
			url.searchParams.set('platform', 'whatsapp');
			url.searchParams.set('profileId', params.profileId);
			url.searchParams.set('tempToken', 'mock_temp_wa_token');
			url.searchParams.set('connect_token', 'mock_wa_connect_token');
			return { authUrl: url.toString() };
		}

		url.searchParams.set(
			'accountId',
			params.reconnectAccountId ?? `acc_mock_${params.platform}_${Date.now()}`
		);
		url.searchParams.set('platform', params.platform);
		return { authUrl: url.toString() };
	}

	async listPendingFacebookPages(params: {
		profileId: string;
		tempToken: string;
	}): Promise<{ pages: ExternalFacebookPage[]; truncated: boolean }> {
		if (!params.tempToken) {
			throw new Error('Token temporal faltante');
		}
		return {
			pages: MOCK_FACEBOOK_PAGES,
			truncated: false
		};
	}

	async selectPendingFacebookPage(params: {
		profileId: string;
		pageId: string;
		tempToken: string;
		userProfile: { id?: string; name?: string; profilePicture?: string };
		scopes?: string;
	}): Promise<SelectedChannelAccount> {
		const matched = MOCK_FACEBOOK_PAGES.find((p) => p.pageId === params.pageId);
		const displayName = matched?.name ?? 'Página Messenger';
		const handleOrPhone = matched?.username ?? params.pageId;
		return {
			externalAccountId: `acc_mock_facebook_${params.pageId}`,
			displayName,
			handleOrPhone
		};
	}

	async listPendingWhatsAppPhones(params: {
		profileId: string;
		tempToken: string;
		connectToken?: string;
	}): Promise<{ phones: ExternalWhatsAppPhone[] }> {
		if (!params.tempToken) {
			throw new Error('Token temporal faltante');
		}
		return { phones: MOCK_WHATSAPP_PHONES };
	}

	async selectPendingWhatsAppPhone(params: {
		profileId: string;
		phoneNumberId: string;
		wabaId: string;
		tempToken: string;
		connectToken?: string;
		userProfile?: { id?: string; name?: string; profilePicture?: string };
	}): Promise<SelectedChannelAccount> {
		const matched = MOCK_WHATSAPP_PHONES.find(
			(p) => p.phoneNumberId === params.phoneNumberId && p.wabaId === params.wabaId
		);
		const displayName = matched?.verifiedName ?? 'WhatsApp';
		const handleOrPhone = matched?.displayPhoneNumber ?? params.phoneNumberId;
		return {
			externalAccountId: `acc_mock_whatsapp_${params.phoneNumberId}`,
			displayName,
			handleOrPhone
		};
	}

	async listAccounts(_profileId: string): Promise<ExternalChannelAccount[]> {
		return [];
	}

	async disconnectAccount(_externalAccountId: string): Promise<void> {
		return;
	}

	async sendMessage(params: SendMessageInput): Promise<{ externalMessageId: string; sentAt: string }> {
		return {
			externalMessageId: `msg_mock_${params.platform}_${Date.now()}`,
			sentAt: new Date().toISOString()
		};
	}

	async verifyAndParseWebhook(
		request: Request,
		rawBody: string,
		secret: string
	): Promise<NormalizedWebhookEvent> {
		if (secret) {
			const valid = await verifyZernioHmacSignature(
				rawBody,
				extractZernioSignatureHeader(request.headers),
				secret
			);
			if (!valid) {
				throw new WebhookSignatureError('Firma X-Zernio-Signature inválida');
			}
		}

		const parsed = JSON.parse(rawBody || '{}') as unknown;
		if (!isRecord(parsed)) {
			throw new Error('Payload JSON de webhook inválido');
		}

		const normalized = normalizeZernioWebhookPayload(
			request.headers.get('x-zernio-event'),
			request.headers.get('x-zernio-event-id'),
			parsed
		);
		return {
			...normalized,
			externalAccountId: normalized.externalAccountId || 'acc_ws_wa'
		};
	}

	async getMediaPresignedUrl(params: MediaPresignInput): Promise<MediaPresignResult> {
		const safeName = params.filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
		return {
			uploadUrl: `https://mock-upload.zernio.local/put/${Date.now()}_${safeName}`,
			publicUrl: `https://mock-cdn.zernio.local/media/${Date.now()}_${safeName}`,
			key: `mock/${Date.now()}_${safeName}`,
			expiresIn: 3600
		};
	}

	async createPost(params: CreateExternalPostInput): Promise<ExternalPostResult> {
		const nowIso = new Date().toISOString();
		return {
			externalPostId: `post_mock_${params.platform}_${Date.now()}`,
			status: params.status,
			scheduledAt: params.status === 'scheduled' ? (params.scheduledAt ?? null) : null,
			publishedAt: params.status === 'published' ? nowIso : null
		};
	}

	async updatePost(params: UpdateExternalPostInput): Promise<ExternalPostResult> {
		const status = params.status ?? 'scheduled';
		return {
			externalPostId: params.externalPostId,
			status,
			scheduledAt: status === 'scheduled' ? (params.scheduledAt ?? null) : null,
			publishedAt: status === 'published' ? new Date().toISOString() : null
		};
	}

	async deletePost(_externalPostId: string): Promise<void> {
		return;
	}

	async listPosts(_params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalPostSummary[]> {
		return [];
	}

	async listAdAccounts(params: {
		externalAccountId: string;
		platform: import('$lib/types/domain').AdCampaignPlatform;
	}): Promise<ExternalAdAccount[]> {
		return [
			{
				adAccountId: 'act_mock_okeo',
				name: 'Cuenta publicitaria demo',
				currency: 'MXN',
				businessName: 'Okeo Demo',
				status: 'ACTIVE',
				externalAccountId: params.externalAccountId,
				platform: params.platform
			}
		];
	}

	async boostPost(params: BoostPostInput): Promise<ExternalAdCampaignResult> {
		const stamp = Date.now();
		return {
			externalCampaignId: `camp_mock_${stamp}`,
			externalAdId: `ad_mock_${stamp}`,
			externalAdAccountId: params.adAccountId || 'act_mock_okeo',
			status: params.status
		};
	}

	async createStandaloneAd(params: CreateStandaloneAdInput): Promise<ExternalAdCampaignResult> {
		const stamp = Date.now();
		return {
			externalCampaignId: `camp_mock_${stamp}`,
			externalAdId: `ad_mock_${stamp}`,
			externalAdAccountId: params.adAccountId || 'act_mock_okeo',
			status: params.status
		};
	}

	async updateAdCampaignStatus(params: {
		externalCampaignId: string;
		platform: import('$lib/types/domain').AdCampaignPlatform;
		status: 'active' | 'paused';
		idempotencyKey?: string;
	}): Promise<{ status: 'active' | 'paused' }> {
		return { status: params.status };
	}

	async listAdCampaigns(_params: {
		externalAccountId: string;
		adAccountId?: string;
		liveStatus?: boolean;
	}): Promise<ExternalAdCampaignSummary[]> {
		return [];
	}

	async replyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyCommentId: string }> {
		return { replyCommentId: `cmt_reply_mock_${params.externalCommentId}_${Date.now()}` };
	}

	async sendPrivateReplyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
	}): Promise<{ externalMessageId: string }> {
		return { externalMessageId: `dm_cmt_mock_${params.externalCommentId}_${Date.now()}` };
	}

	async listComments(_params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalCommentSummary[]> {
		return [];
	}

	async listReviews(_params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalReviewSummary[]> {
		return [];
	}

	async replyToReview(params: {
		externalAccountId: string;
		externalReviewId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyId: string }> {
		return { replyId: `rev_reply_mock_${params.externalReviewId}_${Date.now()}` };
	}

	async sendConversionEvents(input: SendConversionEventsInput): Promise<SendConversionEventsResult> {
		return {
			eventsReceived: input.events.length,
			stored: true,
			destinations: input.destinations.map((dest) => ({
				accountId: dest.accountId,
				destinationId: dest.destinationId,
				platform: 'metaads',
				eventsSent: input.events.length,
				eventsFailed: 0,
				eventsDropped: 0
			}))
		};
	}
}
