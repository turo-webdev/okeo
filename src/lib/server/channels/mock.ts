import {
	WebhookSignatureError,
	type BoostPostInput,
	type ChannelProvider,
	type CreateCommentAutomationInput,
	type CreateExternalPostInput,
	type CreateStandaloneAdInput,
	type CreateTrackingSiteInput,
	type CreateWhatsAppTemplateInput,
	type ExternalAdAccount,
	type ExternalAdCampaignResult,
	type ExternalAdCampaignSummary,
	type ExternalChannelAccount,
	type ExternalCommentAutomation,
	type ExternalCommentSummary,
	type ExternalFacebookPage,
	type ExternalPostResult,
	type ExternalPostSummary,
	type ExternalReviewSummary,
	type ExternalTrackingSite,
	type ExternalWhatsAppPhone,
	type GetConnectUrlInput,
	type GetStripeSalesConnectUrlInput,
	type MediaPresignInput,
	type MediaPresignResult,
	type NormalizedWebhookEvent,
	type OutboundMessageButton,
	type SelectedChannelAccount,
	type SendConversionEventsInput,
	type SendConversionEventsResult,
	type SendMessageInput,
	type UpdateCommentAutomationInput,
	type UpdateExternalPostInput,
	type UpdateTrackingSiteInput,
	type WhatsAppTemplateSummary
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

const DEFAULT_MOCK_WHATSAPP_TEMPLATES: WhatsAppTemplateSummary[] = [
	{
		id: 'wa_tpl_mock_followup',
		name: 'seguimiento_consulta',
		status: 'APPROVED',
		category: 'UTILITY',
		language: 'es_MX',
		bodyPreview: 'Hola {{1}}, ¿sigues interesado en {{2}}? Responde este mensaje y con gusto te ayudamos.',
		parameterCount: 2,
		components: [
			{
				type: 'BODY',
				text: 'Hola {{1}}, ¿sigues interesado en {{2}}? Responde este mensaje y con gusto te ayudamos.'
			}
		]
	},
	{
		id: 'wa_tpl_mock_appt',
		name: 'recordatorio_cita',
		status: 'APPROVED',
		category: 'UTILITY',
		language: 'es_MX',
		bodyPreview: 'Hola {{1}}, te confirmamos tu espacio para {{2}}. Avísanos si necesitas reagendar.',
		parameterCount: 2,
		components: [
			{
				type: 'BODY',
				text: 'Hola {{1}}, te confirmamos tu espacio para {{2}}. Avísanos si necesitas reagendar.'
			}
		]
	}
];

export class MockChannelProvider implements ChannelProvider {
	private mockCommentAutomations: ExternalCommentAutomation[] = [];
	private mockWaTemplates: Map<string, WhatsAppTemplateSummary[]> = new Map();

	private getTemplatesForAccount(accountId: string): WhatsAppTemplateSummary[] {
		const existing = this.mockWaTemplates.get(accountId);
		if (existing) return existing;
		const cloned = DEFAULT_MOCK_WHATSAPP_TEMPLATES.map((t) => ({ ...t }));
		this.mockWaTemplates.set(accountId, cloned);
		return cloned;
	}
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
		accountIds?: string[];
		includeExternal?: boolean;
		timezone?: string;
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
		buttons?: OutboundMessageButton[];
	}): Promise<{ externalMessageId: string }> {
		return { externalMessageId: `dm_cmt_mock_${params.externalCommentId}_${Date.now()}` };
	}

	async listCommentAutomations(params: {
		profileId?: string;
		accountId?: string;
	}): Promise<ExternalCommentAutomation[]> {
		void params;
		return [...this.mockCommentAutomations];
	}

	async createCommentAutomation(
		input: CreateCommentAutomationInput
	): Promise<ExternalCommentAutomation> {
		const created: ExternalCommentAutomation = {
			externalAutomationId: `cmt_auto_mock_${Date.now()}`,
			name: input.name,
			platform: input.platform,
			triggerType: input.triggerType,
			platformPostId: input.platformPostId ?? null,
			keywords: input.keywords,
			matchMode: input.matchMode,
			publicReply: input.publicReply ?? '',
			dmMessage: input.dmMessage,
			dmButtons: input.dmButtons ?? [],
			isActive: input.isActive ?? true,
			triggeredCount: 0
		};
		this.mockCommentAutomations.unshift(created);
		return created;
	}

	async updateCommentAutomation(
		input: UpdateCommentAutomationInput
	): Promise<{ externalAutomationId: string; isActive: boolean }> {
		const existing = this.mockCommentAutomations.find(
			(a) => a.externalAutomationId === input.externalAutomationId
		);
		if (existing) {
			if (input.isActive !== undefined) existing.isActive = input.isActive;
			if (input.name !== undefined) existing.name = input.name;
			if (input.keywords !== undefined) existing.keywords = input.keywords;
			if (input.dmMessage !== undefined) existing.dmMessage = input.dmMessage;
			if (input.publicReply !== undefined) existing.publicReply = input.publicReply;
		}
		return {
			externalAutomationId: input.externalAutomationId,
			isActive: existing?.isActive ?? input.isActive ?? true
		};
	}

	async deleteCommentAutomation(externalAutomationId: string): Promise<void> {
		this.mockCommentAutomations = this.mockCommentAutomations.filter(
			(a) => a.externalAutomationId !== externalAutomationId
		);
	}

	async listWhatsAppTemplates(params: {
		externalAccountId: string;
		status?: 'APPROVED' | 'PENDING' | 'REJECTED';
	}): Promise<WhatsAppTemplateSummary[]> {
		const list = this.getTemplatesForAccount(params.externalAccountId);
		if (!params.status) return [...list];
		return list.filter((t) => t.status === params.status);
	}

	async createWhatsAppTemplate(
		input: CreateWhatsAppTemplateInput
	): Promise<WhatsAppTemplateSummary> {
		const list = this.getTemplatesForAccount(input.externalAccountId);
		const bodyText =
			input.bodyText?.trim() ||
			(input.libraryTemplateName
				? `Plantilla oficial (${input.libraryTemplateName}) aprobada por Meta.`
				: 'Hola {{1}}, te escribimos para dar seguimiento.');
		const matches = bodyText.match(/\{\{\s*\d+\s*\}\}/g) ?? [];
		const created: WhatsAppTemplateSummary = {
			id: `wa_tpl_mock_${Date.now()}`,
			name: input.name,
			status: input.libraryTemplateName ? 'APPROVED' : 'PENDING',
			category: input.category,
			language: input.language,
			bodyPreview: bodyText,
			parameterCount: matches.length,
			components: [{ type: 'BODY', text: bodyText }]
		};
		list.unshift(created);
		return created;
	}

	async deleteWhatsAppTemplate(params: {
		externalAccountId: string;
		templateName: string;
		language?: string;
	}): Promise<void> {
		const list = this.getTemplatesForAccount(params.externalAccountId);
		this.mockWaTemplates.set(
			params.externalAccountId,
			list.filter((t) => t.name !== params.templateName)
		);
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

	async createTrackingSite(input: CreateTrackingSiteInput): Promise<ExternalTrackingSite> {
		let hostname = 'example.com';
		try {
			hostname = new URL(input.url).hostname;
		} catch {
			hostname = input.url.replace(/^https?:\/\//i, '').split('/')[0] || 'example.com';
		}
		const siteKey = `zs_mock_${Math.abs(hostname.length * 7919)}`;
		return {
			id: `zsite_mock_${Date.now()}`,
			profileId: input.profileId,
			name: hostname,
			status: 'active',
			method: 'snippet',
			siteKey,
			domains: [hostname],
			snippet: `<script src="https://t.${hostname}/z.js?s=${siteKey}" async></script>`,
			customHostname: null,
			customHostnameStatus: null,
			dnsCnameName: null,
			dnsCnameTarget: null,
			setupStatus: 'pending',
			checks: []
		};
	}

	async getTrackingSite(siteId: string): Promise<ExternalTrackingSite> {
		return {
			id: siteId,
			profileId: 'prof_mock',
			name: 'mock.example.com',
			status: 'active',
			method: 'snippet',
			siteKey: 'zs_mock_12345',
			domains: ['mock.example.com'],
			snippet: '<script src="https://t.mock.example.com/z.js?s=zs_mock_12345" async></script>',
			customHostname: 't.mock.example.com',
			customHostnameStatus: 'active',
			dnsCnameName: 't',
			dnsCnameTarget: 'edge.tracking.mock',
			setupStatus: 'ready',
			checks: [{ key: 'script', status: 'passed' }]
		};
	}

	async updateTrackingSite(input: UpdateTrackingSiteInput): Promise<ExternalTrackingSite> {
		const host = input.customHostname ?? null;
		const cnameName = host ? host.split('.')[0] || 't' : null;
		return {
			id: input.siteId,
			profileId: 'prof_mock',
			name: host ?? 'mock.example.com',
			status: 'active',
			method: 'snippet',
			siteKey: 'zs_mock_12345',
			domains: input.domains ?? ['mock.example.com'],
			snippet: host
				? `<script src="https://${host}/z.js?s=zs_mock_12345" async></script>`
				: null,
			customHostname: host,
			customHostnameStatus: host ? 'pending' : null,
			dnsCnameName: cnameName,
			dnsCnameTarget: host ? 'edge.tracking.mock' : null,
			setupStatus: 'pending',
			checks: []
		};
	}

	async deleteTrackingSite(_siteId: string): Promise<void> {
		return;
	}

	async getStripeSalesConnectUrl(
		input: GetStripeSalesConnectUrlInput
	): Promise<{ authUrl: string }> {
		const url = new URL(input.redirectUri);
		url.searchParams.set('connected', 'stripe');
		url.searchParams.set('profileId', input.profileId);
		url.searchParams.set('accountId', `acct_mock_${Date.now()}`);
		url.searchParams.set('username', 'Stripe Demo');
		return { authUrl: url.toString() };
	}
}
