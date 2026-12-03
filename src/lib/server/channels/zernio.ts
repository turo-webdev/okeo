import Zernio, { ZernioApiError } from '@zernio/node';
import { env } from '$env/dynamic/private';
import type {
	AdCampaignPlatform,
	CommentPlatform,
	ContentPlatform,
	OrganicPlatform,
	Platform
} from '$lib/types/domain';
import { formatPlatformLabel } from '$lib/utils/format';
import { isMockExternalAccountId } from './config';
import { MockChannelProvider } from './mock';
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
	toSupportedPlatform,
	verifyZernioHmacSignature
} from './webhook';

export {
	extractZernioSignatureHeader,
	normalizeZernioWebhookPayload,
	verifyZernioHmacSignature,
	ZERNIO_REQUIRED_WEBHOOK_EVENTS
} from './webhook';

function defaultPlatformLabel(platform: Platform): string {
	return formatPlatformLabel(platform);
}

export function isZernioConfigured(): boolean {
	return Boolean(env.ZERNIO_API_KEY?.trim());
}

export function getZernioWebhookSecret(): string | null {
	return env.ZERNIO_WEBHOOK_SECRET?.trim() || null;
}

type ZernioAdGoal = 'engagement' | 'traffic';
type ZernioCallToAction = 'INSTAGRAM_MESSAGE' | 'MESSAGE_PAGE' | 'LEARN_MORE';
type ZernioDestinationType = 'INSTAGRAM_DIRECT' | 'MESSENGER' | 'WEBSITE' | 'ON_AD';

function mapObjectiveToZernioAds(
	objective: 'messages' | 'traffic' | 'engagement',
	platform: AdCampaignPlatform
): {
	goal: ZernioAdGoal;
	callToAction?: ZernioCallToAction;
	destinationType: ZernioDestinationType;
} {
	if (platform === 'googleads' || platform === 'tiktokads') {
		return {
			goal: objective === 'engagement' ? 'engagement' : 'traffic',
			...(platform === 'tiktokads' && objective === 'traffic'
				? { callToAction: 'LEARN_MORE' as const }
				: {}),
			destinationType: 'WEBSITE'
		};
	}
	if (objective === 'traffic') {
		return {
			goal: 'traffic',
			callToAction: 'LEARN_MORE',
			destinationType: 'WEBSITE'
		};
	}
	if (objective === 'engagement') {
		return {
			goal: 'engagement',
			destinationType: 'ON_AD'
		};
	}
	return platform === 'instagram'
		? {
				goal: 'engagement',
				callToAction: 'INSTAGRAM_MESSAGE',
				destinationType: 'INSTAGRAM_DIRECT'
			}
		: {
				goal: 'engagement',
				callToAction: 'MESSAGE_PAGE',
				destinationType: 'MESSENGER'
			};
}

function mapAdPlatformForZernioStatus(
	platform: AdCampaignPlatform
): 'facebook' | 'instagram' | 'google' | 'tiktok' {
	if (platform === 'metaads') return 'facebook';
	if (platform === 'googleads') return 'google';
	if (platform === 'tiktokads') return 'tiktok';
	return platform;
}

function mapZernioAdPlatformToDomain(raw: unknown): AdCampaignPlatform {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'facebook') return 'facebook';
	if (s === 'metaads') return 'metaads';
	if (s === 'google' || s === 'googleads') return 'googleads';
	if (s === 'tiktok' || s === 'tiktokads') return 'tiktokads';
	return 'instagram';
}

function sanitizeProviderBrand(message: string): string {
	return message.replace(/\bZernio\b/gi, 'Okeo');
}

function formatZernioError(err: unknown, fallback: string): string {
	if (err instanceof ZernioApiError) {
		if (err.isRateLimited()) {
			const resetAt = (err as { resetAt?: unknown }).resetAt;
			const waitSeconds =
				resetAt instanceof Date
					? Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000))
					: null;
			return waitSeconds !== null
				? `Okeo alcanzó temporalmente el límite de solicitudes (429). Intenta de nuevo en ${waitSeconds}s.`
				: 'Okeo alcanzó temporalmente el límite de solicitudes (429). Intenta de nuevo en unos segundos.';
		}
		if (err.isAuthError()) {
			return 'Error de autenticación con el servicio de canales de Okeo. Contacta a soporte o reconecta tu canal.';
		}
		const platformMsg =
			isRecord(err.platformError) && typeof err.platformError.message === 'string'
				? err.platformError.message
				: undefined;
		const bodyMsg =
			typeof err.body?.error === 'string'
				? err.body.error
				: typeof err.body?.message === 'string'
					? err.body.message
					: undefined;
		return sanitizeProviderBrand(platformMsg || bodyMsg || err.message || fallback);
	}
	if (isRecord(err)) {
		if (typeof err.error === 'string' && err.error.trim()) {
			return sanitizeProviderBrand(err.error.trim());
		}
		if (typeof err.message === 'string' && err.message.trim()) {
			return sanitizeProviderBrand(err.message.trim());
		}
	}
	if (err instanceof Error && err.message.trim()) return sanitizeProviderBrand(err.message);
	return sanitizeProviderBrand(fallback);
}

const SUPPORTED_POST_PLATFORMS = new Set<ContentPlatform>([
	'instagram',
	'facebook',
	'tiktok',
	'youtube',
	'linkedin',
	'googlebusiness'
]);

function firstValidHttpUrl(...candidates: unknown[]): string | null {
	for (const candidate of candidates) {
		if (typeof candidate === 'string') {
			const trimmed = candidate.trim();
			if (/^https?:\/\/[^\s]+$/i.test(trimmed)) {
				return trimmed;
			}
		}
	}
	return null;
}

function mapExternalSyncedPost(
	raw: unknown,
	accountId: string,
	fallbackTimezone: string,
	knownZernioPostIds: Set<string>,
	knownPlatformPostIds: Set<string>,
	seenExternalIds: Set<string>
): ExternalPostSummary | null {
	if (!isRecord(raw) || raw.isOwner === false) return null;

	let resolvedPlatform: ContentPlatform | null = null;
	if (typeof raw.platform === 'string') {
		const normalized = raw.platform.toLowerCase();
		if (SUPPORTED_POST_PLATFORMS.has(normalized as ContentPlatform)) {
			resolvedPlatform = normalized as ContentPlatform;
		}
	}
	const rawPlatforms = Array.isArray(raw.platforms) ? raw.platforms : [];
	if (!resolvedPlatform) {
		for (const target of rawPlatforms) {
			if (!isRecord(target) || typeof target.platform !== 'string') continue;
			const normalized = target.platform.toLowerCase();
			if (SUPPORTED_POST_PLATFORMS.has(normalized as ContentPlatform)) {
				resolvedPlatform = normalized as ContentPlatform;
				break;
			}
		}
	}
	if (!resolvedPlatform) return null;

	let nativePostId = '';
	if (typeof raw.platformPostId === 'string' && raw.platformPostId.trim()) {
		nativePostId = raw.platformPostId.trim();
	}
	if (!nativePostId) {
		for (const target of rawPlatforms) {
			if (isRecord(target) && typeof target.platformPostId === 'string' && target.platformPostId.trim()) {
				nativePostId = target.platformPostId.trim();
				break;
			}
		}
	}
	if (!nativePostId && typeof raw.id === 'string' && raw.id.trim()) {
		nativePostId = raw.id.trim();
	}
	if (!nativePostId && typeof raw._id === 'string' && raw._id.trim()) {
		nativePostId = raw._id.trim();
	}
	if (!nativePostId) return null;

	if (
		knownPlatformPostIds.has(nativePostId) ||
		(typeof raw._id === 'string' && knownZernioPostIds.has(raw._id)) ||
		seenExternalIds.has(nativePostId)
	) {
		return null;
	}
	seenExternalIds.add(nativePostId);

	const mediaUrls: string[] = [];
	if (Array.isArray(raw.mediaItems)) {
		for (const item of raw.mediaItems) {
			if (!isRecord(item)) continue;
			const url = firstValidHttpUrl(item.url, item.mediaUrl, item.thumbnailUrl);
			if (url) mediaUrls.push(url);
		}
	}
	if (mediaUrls.length === 0) {
		const thumb = firstValidHttpUrl(raw.thumbnailUrl);
		if (thumb) mediaUrls.push(thumb);
	}

	const content = typeof raw.content === 'string' ? raw.content : '';
	const firstLine = content
		.split('\n')
		.map((l) => l.trim())
		.find(Boolean)
		?.slice(0, 80);
	const productFallback =
		raw.mediaProductType === 'REELS'
			? 'Reel publicado'
			: raw.mediaProductType === 'STORY'
				? 'Historia publicada'
				: 'Publicación sincronizada';
	const title =
		(typeof raw.title === 'string' && raw.title.trim()) || firstLine || productFallback;

	const status = raw.status ? mapZernioPostStatus(raw.status) : 'published';
	const publishedAt =
		(typeof raw.publishedAt === 'string' && raw.publishedAt) ||
		(typeof raw.updatedAt === 'string' && raw.updatedAt) ||
		(typeof raw.createdAt === 'string' && raw.createdAt) ||
		null;
	const timezone =
		(typeof raw.timezone === 'string' && raw.timezone.trim()) || fallbackTimezone;

	return {
		externalPostId: nativePostId,
		title,
		content,
		platform: resolvedPlatform,
		externalAccountId: accountId,
		mediaUrls,
		status,
		scheduledAt: null,
		publishedAt,
		timezone
	};
}

function mapZernioPostStatus(
	raw: unknown
): 'draft' | 'scheduled' | 'published' | 'failed' {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'published' || s === 'partial') return 'published';
	if (s === 'scheduled' || s === 'publishing' || s === 'pending_approval') return 'scheduled';
	if (s === 'failed') return 'failed';
	return 'draft';
}

function mapZernioAdStatus(
	raw: unknown
): 'draft' | 'active' | 'paused' | 'completed' | 'error' {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'active') return 'active';
	if (s === 'paused' || s === 'archived') return 'paused';
	if (s === 'completed') return 'completed';
	if (s === 'error' || s === 'rejected' || s === 'disapproved') return 'error';
	return 'draft';
}

function inferMediaItem(url: string): { type: 'image' | 'video'; url: string } {
	return {
		type: /\.(mp4|mov|m4v|webm|avi)(\?|$)/i.test(url) ? 'video' : 'image',
		url
	};
}

function buildAdDateWindow(durationDays: number): { startDate: string; endDate: string } {
	const start = new Date();
	const end = new Date(start.getTime() + Math.max(1, durationDays) * 86400_000);
	return {
		startDate: start.toISOString(),
		endDate: end.toISOString()
	};
}

type ZernioSendBody = NonNullable<
	Parameters<Zernio['messages']['sendInboxMessage']>[0]
>['body'];

function sanitizeButtonsForZernio(
	buttons: OutboundMessageButton[] | undefined,
	platform: Platform
): ZernioSendBody['buttons'] | undefined {
	if (!buttons || buttons.length === 0) return undefined;
	const out: NonNullable<ZernioSendBody['buttons']> = [];
	for (const btn of buttons) {
		const title = btn.title.trim().slice(0, 20);
		if (!title) continue;
		if (btn.type === 'url') {
			// WhatsApp `buttons` ignores url/type; caller must use interactive cta_url on WhatsApp.
			if (platform === 'whatsapp') continue;
			const url = btn.url?.trim();
			if (!url || !url.startsWith('https://')) continue;
			out.push({ type: 'url', title, url });
		} else {
			const payload =
				btn.payload?.trim() ||
				`okeo_${title
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '_')
					.replace(/^_+|_+$/g, '')
					.slice(0, 40) || 'reply'}`;
			out.push({ type: 'postback', title, payload });
		}
		if (out.length >= 3) break;
	}
	return out.length > 0 ? out : undefined;
}

function summarizeWhatsAppComponents(components: Array<Record<string, unknown>>): {
	bodyPreview: string;
	parameterCount: number;
} {
	const bodyComp = components.find(
		(c) => typeof c.type === 'string' && c.type.toUpperCase() === 'BODY'
	);
	const bodyText = typeof bodyComp?.text === 'string' ? bodyComp.text : '';
	const matches = bodyText.match(/\{\{\s*\d+\s*\}\}/g) ?? [];
	return {
		bodyPreview: bodyText || 'Plantilla aprobada de WhatsApp',
		parameterCount: matches.length
	};
}

/**
 * Construye el payload exacto para `sendInboxMessage` respetando exclusiones mutuas de Zernio/Meta:
 * - WhatsApp template fuera de 24h (`template.elements`)
 * - WhatsApp interactive `cta_url`
 * - Botones inline (<=3, <=20 chars, mensaje <=640 chars)
 * - Quick replies (<=13, <=20 chars, solo fuera de WhatsApp)
 */
export function buildZernioSendMessageBody(params: SendMessageInput): ZernioSendBody {
	const trimmedBody = params.body.trim();
	const base: ZernioSendBody = {
		accountId: params.externalAccountId
	};

	if (params.whatsappTemplate) {
		base.template = {
			elements: [
				{
					name: params.whatsappTemplate.name,
					language: params.whatsappTemplate.language,
					...(params.whatsappTemplate.components?.length
						? { components: params.whatsappTemplate.components }
						: {})
				}
			]
		};
		return base;
	}

	if (
		params.platform === 'whatsapp' &&
		params.interactiveCtaUrl &&
		params.interactiveCtaUrl.url.startsWith('https://') &&
		trimmedBody
	) {
		const displayText = params.interactiveCtaUrl.displayText.trim().slice(0, 20) || 'Abrir enlace';
		base.interactive = {
			type: 'cta_url',
			body: { text: trimmedBody.slice(0, 1024) },
			action: {
				name: 'cta_url',
				parameters: {
					display_text: displayText,
					url: params.interactiveCtaUrl.url.trim()
				}
			}
		};
		return base;
	}

	if (trimmedBody) base.message = trimmedBody;
	if (params.attachmentUrl) base.attachmentUrl = params.attachmentUrl;
	if (params.attachmentType) base.attachmentType = params.attachmentType;
	if (params.attachmentName) base.attachmentName = params.attachmentName;

	const safeButtons =
		trimmedBody.length > 0 && trimmedBody.length <= 640
			? sanitizeButtonsForZernio(params.buttons, params.platform)
			: undefined;
	if (safeButtons) {
		base.buttons = safeButtons;
	} else if (
		params.quickReplies?.length &&
		params.platform !== 'whatsapp' &&
		!params.attachmentUrl
	) {
		const qrs = params.quickReplies
			.slice(0, 13)
			.map((q) => ({
				title: q.title.trim().slice(0, 20),
				payload: q.payload.trim().slice(0, 128) || 'reply'
			}))
			.filter((q) => q.title.length > 0);
		if (qrs.length > 0) {
			base.quickReplies = qrs;
		}
	}

	return base;
}

export class ZernioChannelProvider implements ChannelProvider {
	private client: Zernio;

	constructor(apiKey: string, clientOverride?: Zernio) {
		this.client = clientOverride ?? new Zernio({ apiKey, timeout: 20_000 });
	}

	async createProfile(orgName: string): Promise<{ profileId: string }> {
		const res = await this.client.profiles.createProfile({
			body: {
				name: orgName.trim().slice(0, 80) || 'Okeo Workspace'
			}
		});
		const profileId = res.data?.profile?._id;
		if (!profileId) {
			throw new Error('El proveedor no devolvió un profileId válido al crear el perfil');
		}
		return { profileId };
	}

	async getConnectUrl(params: GetConnectUrlInput): Promise<{ authUrl: string }> {
		const redirectUrl = new URL(params.redirectUri);
		if (params.state && !redirectUrl.searchParams.has('state')) {
			redirectUrl.searchParams.set('state', params.state);
		}

		if (
			params.platform === 'metaads' ||
			params.platform === 'googleads' ||
			params.platform === 'tiktokads'
		) {
			const adsPathPlatform =
				params.platform === 'metaads'
					? 'facebook'
					: params.platform === 'tiktokads'
						? 'tiktok'
						: 'googleads';
			const adsRes = await this.client.connect.connectAds({
				path: { platform: adsPathPlatform },
				query: {
					profileId: params.profileId,
					redirect_url: redirectUrl.toString(),
					...(params.platform === 'metaads' ? { loginMode: 'business' } : {}),
					welcome: false
				}
			});
			const adsPayload = adsRes.data as
				| {
						authUrl?: string;
						alreadyConnected?: boolean;
						accountId?: string;
				  }
				| undefined;
			if (adsPayload?.authUrl) {
				return { authUrl: adsPayload.authUrl };
			}
			if (adsPayload?.alreadyConnected && adsPayload.accountId) {
				redirectUrl.searchParams.set('accountId', adsPayload.accountId);
				redirectUrl.searchParams.set('platform', params.platform);
				return { authUrl: redirectUrl.toString() };
			}
			throw new Error('No se recibió authUrl para conectar la cuenta publicitaria');
		}

		const isRealZernioAccountId = !isMockExternalAccountId(params.reconnectAccountId);

		const useHeadless = Boolean(
			params.headless && (params.platform === 'facebook' || params.platform === 'whatsapp')
		);
		const useHostedWhatsApp = Boolean(
			!useHeadless && params.signupHosted && params.platform === 'whatsapp'
		);

		const res = await this.client.connect.getConnectUrl({
			path: { platform: params.platform as OrganicPlatform },
			query: {
				profileId: params.profileId,
				redirect_url: redirectUrl.toString(),
				...(isRealZernioAccountId ? { reconnectAccountId: params.reconnectAccountId } : {}),
				...(params.oauthAppId ? { oauthAppId: params.oauthAppId } : {}),
				...(useHeadless
					? { headless: true }
					: useHostedWhatsApp
						? {
								signup: 'hosted',
								...(params.brandName ? { brandName: params.brandName } : {}),
								...(params.primaryColor ? { primaryColor: params.primaryColor } : {}),
								...(params.language ? { language: params.language } : {})
							}
						: { welcome: false })
			}
		});

		if (res.data?.authUrl) {
			return { authUrl: res.data.authUrl };
		}

		// Zernio may re-enable a previously disconnected WhatsApp account directly instead of returning authUrl.
		const directAccount = (res.data as { account?: { _id?: string } } | undefined)?.account;
		if (directAccount?._id) {
			redirectUrl.searchParams.set('accountId', directAccount._id);
			redirectUrl.searchParams.set('platform', params.platform);
			return { authUrl: redirectUrl.toString() };
		}

		throw new Error('No se recibió authUrl para conectar el canal');
	}

	async listPendingFacebookPages(params: {
		profileId: string;
		tempToken: string;
	}): Promise<{ pages: ExternalFacebookPage[]; truncated: boolean }> {
		const res = await this.client.connect.facebook.listFacebookPages({
			query: { profileId: params.profileId },
			headers: { 'X-Temp-Token': params.tempToken }
		});
		if (res.error && !res.data) {
			throw new Error('No se pudieron consultar las páginas de Facebook');
		}

		const pages: ExternalFacebookPage[] = [];
		for (const page of res.data?.pages ?? []) {
			if (!page.id || !page.name) continue;
			pages.push({
				pageId: page.id,
				name: page.name,
				...(page.username ? { username: page.username } : {}),
				...(page.category ? { category: page.category } : {})
			});
		}

		return {
			pages,
			truncated: Boolean(res.data?.truncated)
		};
	}

	async selectPendingFacebookPage(params: {
		profileId: string;
		pageId: string;
		tempToken: string;
		userProfile: { id?: string; name?: string; profilePicture?: string };
		scopes?: string;
	}): Promise<SelectedChannelAccount> {
		const res = await this.client.connect.facebook.selectFacebookPage({
			body: {
				profileId: params.profileId,
				pageId: params.pageId,
				tempToken: params.tempToken,
				userProfile: params.userProfile,
				...(params.scopes ? { scopes: params.scopes } : {})
			}
		});
		const account = res.data?.account;
		if (!account?.accountId) {
			throw new Error('No se pudo completar la selección de la página de Facebook');
		}
		const displayName =
			account.selectedPageName?.trim() || account.displayName?.trim() || 'Messenger';
		const handleOrPhone =
			account.username?.trim() || account.selectedPageName?.trim() || account.accountId;

		return {
			externalAccountId: account.accountId,
			displayName,
			handleOrPhone
		};
	}

	async listPendingWhatsAppPhones(params: {
		profileId: string;
		tempToken: string;
		connectToken?: string;
	}): Promise<{ phones: ExternalWhatsAppPhone[] }> {
		const res = await this.client.connect.listWhatsAppPhoneNumbers({
			query: { profileId: params.profileId },
			headers: {
				'X-Temp-Token': params.tempToken,
				...(params.connectToken ? { 'X-Connect-Token': params.connectToken } : {})
			}
		});
		if (res.error && !res.data) {
			throw new Error('No se pudieron consultar los números de WhatsApp Business');
		}

		const phones: ExternalWhatsAppPhone[] = [];
		for (const item of res.data?.phoneNumbers ?? []) {
			if (!item.id || !item.wabaId) continue;
			phones.push({
				phoneNumberId: item.id,
				wabaId: item.wabaId,
				displayPhoneNumber: item.display_phone_number?.trim() || item.id,
				...(item.verified_name ? { verifiedName: item.verified_name } : {}),
				...(item.wabaName ? { wabaName: item.wabaName } : {}),
				...(item.quality_rating ? { qualityRating: item.quality_rating } : {})
			});
		}

		return { phones };
	}

	async selectPendingWhatsAppPhone(params: {
		profileId: string;
		phoneNumberId: string;
		wabaId: string;
		tempToken: string;
		connectToken?: string;
		userProfile?: { id?: string; name?: string; profilePicture?: string };
	}): Promise<SelectedChannelAccount> {
		const res = await this.client.connect.completeWhatsAppPhoneSelection({
			body: {
				profileId: params.profileId,
				phoneNumberId: params.phoneNumberId,
				wabaId: params.wabaId,
				...(params.userProfile ? { userProfile: params.userProfile } : {})
			},
			headers: {
				'X-Temp-Token': params.tempToken,
				...(params.connectToken ? { 'X-Connect-Token': params.connectToken } : {})
			}
		});
		const payload = res.data as
			| {
					account?: {
						accountId?: string;
						displayName?: string;
						username?: string;
						selectedPhoneNumber?: string;
					};
			  }
			| undefined;
		const account = payload?.account;
		if (!account?.accountId) {
			throw new Error('No se pudo completar la selección del número de WhatsApp');
		}

		const displayName =
			account.displayName?.trim() || account.selectedPhoneNumber?.trim() || 'WhatsApp';
		const handleOrPhone =
			account.username?.trim() || account.selectedPhoneNumber?.trim() || account.accountId;

		return {
			externalAccountId: account.accountId,
			displayName,
			handleOrPhone
		};
	}

	async listAccounts(profileId: string): Promise<ExternalChannelAccount[]> {
		const res = await this.client.accounts.listAccounts({
			query: { profileId }
		});
		const accounts = res.data?.accounts ?? [];
		const out: ExternalChannelAccount[] = [];

		for (const acc of accounts) {
			const platform = toSupportedPlatform(acc.platform);
			if (!platform) continue;
			out.push({
				externalAccountId: acc._id,
				platform,
				displayName: acc.displayName?.trim() || defaultPlatformLabel(platform),
				handleOrPhone: acc.username?.trim() || acc.displayName?.trim() || acc._id,
				status: acc.needsReconnection ? 'disconnected' : acc.isActive ? 'active' : 'disconnected'
			});
		}

		return out;
	}

	async disconnectAccount(externalAccountId: string): Promise<void> {
		if (isMockExternalAccountId(externalAccountId)) {
			return;
		}
		try {
			await this.client.accounts.deleteAccount({
				path: { accountId: externalAccountId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) {
				return;
			}
			throw err;
		}
	}

	async sendMessage(params: SendMessageInput): Promise<{ externalMessageId: string; sentAt: string }> {
		const res = await this.client.messages.sendInboxMessage({
			path: {
				conversationId: params.externalThreadId
			},
			headers: params.idempotencyKey
				? { 'Idempotency-Key': params.idempotencyKey }
				: undefined,
			body: buildZernioSendMessageBody(params)
		});

		const externalMessageId =
			res.data?.data?.messageId ?? `zernio_${params.platform}_${Date.now()}`;
		return {
			externalMessageId,
			sentAt: new Date().toISOString()
		};
	}

	async verifyAndParseWebhook(
		request: Request,
		rawBody: string,
		secret: string
	): Promise<NormalizedWebhookEvent> {
		const signature = extractZernioSignatureHeader(request.headers);
		const valid = await verifyZernioHmacSignature(rawBody, signature, secret);
		if (!valid) {
			throw new WebhookSignatureError('Firma X-Zernio-Signature inválida');
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(rawBody);
		} catch {
			throw new Error('Payload JSON de webhook inválido');
		}
		if (!isRecord(parsed)) {
			throw new Error('Payload de webhook debe ser un objeto JSON');
		}

		return normalizeZernioWebhookPayload(
			request.headers.get('x-zernio-event'),
			request.headers.get('x-zernio-event-id'),
			parsed
		);
	}

	async getMediaPresignedUrl(params: MediaPresignInput): Promise<MediaPresignResult> {
		try {
			const res = await this.client.media.getMediaPresignedUrl({
				body: {
					filename: params.filename,
					contentType: params.contentType as never,
					...(params.size !== undefined ? { size: params.size } : {})
				}
			});
			const data = res.data;
			if (!data?.uploadUrl || !data?.publicUrl) {
				throw new Error(formatZernioError(res.error, 'No se obtuvieron URLs para subir el archivo'));
			}
			return {
				uploadUrl: data.uploadUrl,
				publicUrl: data.publicUrl,
				key: data.key,
				expiresIn: data.expiresIn
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo obtener la URL de subida'));
		}
	}

	async createPost(params: CreateExternalPostInput): Promise<ExternalPostResult> {
		const mediaItems = (params.mediaUrls ?? []).map(inferMediaItem);
		const scheduleFields =
			params.status === 'published'
				? { publishNow: true }
				: params.status === 'scheduled' && params.scheduledAt
					? { scheduledFor: params.scheduledAt }
					: { isDraft: true };

		try {
			const res = await this.client.posts.createPost({
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					...(params.title ? { title: params.title } : {}),
					content: params.content,
					...(mediaItems.length > 0 ? { mediaItems } : {}),
					platforms: [
						{
							platform: params.platform,
							accountId: params.externalAccountId,
							...(params.platform === 'youtube' && params.title
								? { platformSpecificData: { title: params.title } }
								: {})
						}
					],
					...scheduleFields,
					...(params.timezone ? { timezone: params.timezone } : {})
				}
			});
			const payload = res.data as
				| {
						post?: {
							_id?: string;
							status?: string;
							scheduledFor?: string;
						};
						error?: string;
						warnings?: string[];
				  }
				| undefined;
			const post = payload?.post;
			if (!post?._id) {
				throw new Error(formatZernioError(res.error ?? payload, 'No se pudo crear la publicación'));
			}
			const mappedStatus = mapZernioPostStatus(post.status ?? params.status);
			if (mappedStatus === 'failed' && params.status !== 'draft') {
				throw new Error(sanitizeProviderBrand(payload?.error || 'La plataforma rechazó la publicación'));
			}
			return {
				externalPostId: post._id,
				status: mappedStatus,
				scheduledAt: post.scheduledFor ?? (params.status === 'scheduled' ? (params.scheduledAt ?? null) : null),
				publishedAt: mappedStatus === 'published' ? new Date().toISOString() : null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la publicación'));
		}
	}

	async updatePost(params: UpdateExternalPostInput): Promise<ExternalPostResult> {
		const mediaItems =
			params.mediaUrls !== undefined ? params.mediaUrls.map(inferMediaItem) : undefined;
		const scheduleFields =
			params.status === 'published'
				? { publishNow: true }
				: params.status === 'scheduled' && params.scheduledAt
					? { scheduledFor: params.scheduledAt }
					: params.status === 'draft'
						? { isDraft: true }
						: params.scheduledAt !== undefined && params.scheduledAt !== null
							? { scheduledFor: params.scheduledAt }
							: {};

		try {
			const res = await this.client.posts.updatePost({
				path: { postId: params.externalPostId },
				body: {
					...(params.title !== undefined ? { title: params.title } : {}),
					...(params.content !== undefined ? { content: params.content } : {}),
					...(mediaItems !== undefined ? { mediaItems } : {}),
					...(params.platform && params.externalAccountId
						? {
								platforms: [
									{
										platform: params.platform,
										accountId: params.externalAccountId,
										...(params.platform === 'youtube' && params.title
											? { platformSpecificData: { title: params.title } }
											: {})
									}
								]
							}
						: {}),
					...scheduleFields,
					...(params.timezone ? { timezone: params.timezone } : {})
				}
			});
			const payload = res.data as
				| {
						post?: {
							_id?: string;
							status?: string;
							scheduledFor?: string;
						};
						error?: string;
						warnings?: string[];
				  }
				| undefined;
			const post = payload?.post;
			if (!post?._id) {
				throw new Error(formatZernioError(res.error ?? payload, 'No se pudo actualizar la publicación'));
			}
			const mappedStatus = mapZernioPostStatus(post.status ?? params.status);
			return {
				externalPostId: post._id,
				status: mappedStatus,
				scheduledAt: post.scheduledFor ?? (params.scheduledAt ?? null),
				publishedAt: mappedStatus === 'published' ? new Date().toISOString() : null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar la publicación'));
		}
	}

	async deletePost(externalPostId: string): Promise<void> {
		if (
			!externalPostId ||
			externalPostId.startsWith('post_mock_') ||
			externalPostId.startsWith('demo_post_')
		) {
			return;
		}
		try {
			await this.client.posts.deletePost({
				path: { postId: externalPostId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && (err.isNotFound() || err.statusCode === 400)) {
				return;
			}
			throw new Error(formatZernioError(err, 'No se pudo eliminar la publicación'));
		}
	}

	async listPosts(params: {
		profileId?: string;
		accountId?: string;
		accountIds?: string[];
		includeExternal?: boolean;
		timezone?: string;
		limit?: number;
	}): Promise<ExternalPostSummary[]> {
		const fallbackTimezone = params.timezone ?? 'America/Mexico_City';
		try {
			const res = await this.client.posts.listPosts({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: params.limit ?? 50
				}
			});
			const posts = (res.data?.posts ?? []) as Array<{
				_id?: string;
				title?: string | null;
				content?: string | null;
				status?: string;
				scheduledFor?: string;
				publishedAt?: string;
				updatedAt?: string;
				createdAt?: string;
				timezone?: string;
				platforms?: Array<{
					platform?: string;
					accountId?: unknown;
					platformPostId?: string;
					publishedAt?: string;
				}>;
				mediaItems?: Array<{ url?: string }>;
			}>;
			const out: ExternalPostSummary[] = [];
			const knownZernioPostIds = new Set<string>();
			const knownPlatformPostIds = new Set<string>();

			for (const post of posts) {
				if (!post._id) continue;
				knownZernioPostIds.add(post._id);
				for (const t of post.platforms ?? []) {
					if (typeof t.platformPostId === 'string' && t.platformPostId.trim()) {
						knownPlatformPostIds.add(t.platformPostId.trim());
					}
				}
				const socialTarget = (post.platforms ?? []).find(
					(t) =>
						typeof t.platform === 'string' &&
						SUPPORTED_POST_PLATFORMS.has(t.platform as ContentPlatform)
				);
				if (!socialTarget || typeof socialTarget.platform !== 'string') {
					continue;
				}
				const mappedPlatform = socialTarget.platform as ContentPlatform;
				const accountRef = socialTarget.accountId;
				const externalAccountId =
					typeof accountRef === 'string'
						? accountRef
						: isRecord(accountRef) && typeof accountRef._id === 'string'
							? accountRef._id
							: null;
				const mediaUrls = (post.mediaItems ?? [])
					.map((item) => item.url)
					.filter((u): u is string => typeof u === 'string' && u.length > 0);
				const status = mapZernioPostStatus(post.status);
				const titleText =
					post.title?.trim() ||
					post.content?.trim().split('\n')[0]?.slice(0, 80) ||
					'Publicación sincronizada';
				out.push({
					externalPostId: post._id,
					title: titleText,
					content: post.content ?? '',
					platform: mappedPlatform,
					externalAccountId,
					mediaUrls,
					status,
					scheduledAt: post.scheduledFor ?? null,
					publishedAt:
						status === 'published'
							? (socialTarget.publishedAt ??
								post.publishedAt ??
								post.updatedAt ??
								post.createdAt ??
								null)
							: null,
					timezone: post.timezone ?? fallbackTimezone
				});
			}

			if (params.includeExternal) {
				const rawAccountIds = params.accountIds ?? (params.accountId ? [params.accountId] : []);
				const targetAccountIds = Array.from(
					new Set(
						rawAccountIds
							.map((id) => id.trim())
							.filter((id) => Boolean(id) && !isMockExternalAccountId(id))
					)
				);

				if (targetAccountIds.length > 0) {
					const settled = await Promise.allSettled(
						targetAccountIds.map(async (accountId) => {
							let syncedExternalPosts: unknown[] = [];
							let listedExternalPosts: unknown[] = [];

							if (this.client.analytics?.syncExternalPosts) {
								try {
									const syncRes = await this.client.analytics.syncExternalPosts({
										body: { accountId }
									});
									if (Array.isArray(syncRes.data?.posts)) {
										syncedExternalPosts = syncRes.data.posts;
									}
								} catch {
									// Best-effort refresh; still fall back to cached external posts listing
								}
							}

							try {
								const extRes = await this.client.posts.listPosts({
									query: {
										source: 'external',
										accountId,
										limit: params.limit ?? 50
									}
								});
								if (Array.isArray(extRes.data?.posts)) {
									listedExternalPosts = extRes.data.posts;
								}
							} catch {
								// Ignore unsupported or failing account external listing
							}

							return {
								accountId,
								items: [...syncedExternalPosts, ...listedExternalPosts]
							};
						})
					);

					const seenExternalIds = new Set<string>();
					for (const result of settled) {
						if (result.status !== 'fulfilled') continue;
						for (const rawItem of result.value.items) {
							const mapped = mapExternalSyncedPost(
								rawItem,
								result.value.accountId,
								fallbackTimezone,
								knownZernioPostIds,
								knownPlatformPostIds,
								seenExternalIds
							);
							if (mapped) {
								out.push(mapped);
							}
						}
					}
				}
			}

			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las publicaciones'));
		}
	}

	async listAdAccounts(params: {
		externalAccountId: string;
		platform: AdCampaignPlatform;
	}): Promise<ExternalAdAccount[]> {
		try {
			const res = await this.client.adaccounts.listAdAccounts({
				query: {
					accountId: params.externalAccountId,
					inScopeOnly: true
				}
			});
			const accounts = res.data?.accounts ?? [];
			const out: ExternalAdAccount[] = [];
			for (const acc of accounts) {
				if (!acc.id) continue;
				out.push({
					adAccountId: acc.id,
					name: acc.name?.trim() || acc.id,
					currency: acc.currency?.trim() || 'MXN',
					...(acc.businessName ? { businessName: acc.businessName } : {}),
					...(acc.accountStatus !== undefined ? { status: String(acc.accountStatus) } : {}),
					externalAccountId: params.externalAccountId,
					platform: params.platform
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las cuentas publicitarias'));
		}
	}

	async boostPost(params: BoostPostInput): Promise<ExternalAdCampaignResult> {
		const mapped = mapObjectiveToZernioAds(params.objective, params.platform);
		const { startDate, endDate } = buildAdDateWindow(params.durationDays);
		try {
			const res = await this.client.adcampaigns.boostPost({
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					postId: params.externalPostId,
					accountId: params.externalAccountId,
					adAccountId: params.adAccountId,
					name: params.name,
					campaignName: params.name,
					goal: mapped.goal,
					destinationType: mapped.destinationType,
					...(mapped.callToAction ? { callToAction: mapped.callToAction } : {}),
					...(params.linkUrl ? { linkUrl: params.linkUrl } : {}),
					budgetAmount: params.dailyBudgetAmount,
					budgetType: 'daily',
					currency: params.currency,
					startDate,
					endDate,
					targeting: {
						countries: [params.countryCode || 'MX']
					},
					status: params.status === 'active' ? 'ACTIVE' : 'PAUSED'
				}
			});
			const payload = res.data as
				| {
						ad?: {
							_id?: string;
							platformCampaignId?: string;
							platformAdId?: string;
							platformAdAccountId?: string;
							status?: string;
							reviewStatus?: string | null;
						};
						warnings?: string[];
				  }
				| undefined;
			const ad = payload?.ad;
			const externalCampaignId = ad?.platformCampaignId || ad?._id;
			if (!externalCampaignId) {
				throw new Error(formatZernioError(res.error ?? payload, 'No se recibió el ID de la campaña'));
			}
			return {
				externalCampaignId,
				externalAdId: ad?.platformAdId || ad?._id || null,
				externalAdAccountId: ad?.platformAdAccountId || params.adAccountId,
				status: mapZernioAdStatus(ad?.status ?? params.status),
				reviewStatus: ad?.reviewStatus ?? null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo lanzar la campaña desde la publicación'));
		}
	}

	async createStandaloneAd(params: CreateStandaloneAdInput): Promise<ExternalAdCampaignResult> {
		const mapped = mapObjectiveToZernioAds(params.objective, params.platform);
		const { startDate, endDate } = buildAdDateWindow(params.durationDays);
		try {
			const res = await this.client.adcampaigns.createStandaloneAd({
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					accountId: params.externalAccountId,
					adAccountId: params.adAccountId,
					name: params.name,
					campaignName: params.name,
					headline: params.headline,
					body: params.body,
					...(params.platform === 'googleads'
						? {
								googleHeadline: params.headline,
								googleDescription: params.body
							}
						: {}),
					...(params.imageUrl ? { imageUrl: params.imageUrl } : {}),
					goal: mapped.goal,
					...(mapped.callToAction ? { callToAction: mapped.callToAction } : {}),
					...(params.linkUrl ? { linkUrl: params.linkUrl } : {}),
					budgetAmount: params.dailyBudgetAmount,
					budgetType: 'daily',
					currency: params.currency,
					startDate,
					endDate,
					countries: [params.countryCode || 'MX'],
					status: params.status === 'active' ? 'ACTIVE' : 'PAUSED'
				}
			});
			const payload = res.data as
				| {
						ad?: {
							_id?: string;
							platformCampaignId?: string;
							platformAdId?: string;
							platformAdAccountId?: string;
							status?: string;
							reviewStatus?: string | null;
						};
						message?: string;
				  }
				| undefined;
			const ad = payload?.ad;
			const externalCampaignId = ad?.platformCampaignId || ad?._id;
			if (!externalCampaignId) {
				throw new Error(formatZernioError(res.error ?? payload, 'No se recibió el ID de la campaña'));
			}
			return {
				externalCampaignId,
				externalAdId: ad?.platformAdId || ad?._id || null,
				externalAdAccountId: ad?.platformAdAccountId || params.adAccountId,
				status: mapZernioAdStatus(ad?.status ?? params.status),
				reviewStatus: ad?.reviewStatus ?? null
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la campaña'));
		}
	}

	async updateAdCampaignStatus(params: {
		externalCampaignId: string;
		platform: AdCampaignPlatform;
		status: 'active' | 'paused';
		idempotencyKey?: string;
	}): Promise<{ status: 'active' | 'paused' }> {
		try {
			const res = await this.client.adcampaigns.updateAdCampaignStatus({
				path: { campaignId: params.externalCampaignId },
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					status: params.status,
					platform: mapAdPlatformForZernioStatus(params.platform)
				}
			});
			const nextStatus = res.data?.status === 'paused' ? 'paused' : 'active';
			return { status: nextStatus };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar el estado de la campaña'));
		}
	}

	async listAdCampaigns(params: {
		externalAccountId: string;
		adAccountId?: string;
		liveStatus?: boolean;
	}): Promise<ExternalAdCampaignSummary[]> {
		try {
			const res = await this.client.adcampaigns.listAdCampaigns({
				query: {
					accountId: params.externalAccountId,
					...(params.adAccountId ? { adAccountId: params.adAccountId } : {}),
					liveStatus: params.liveStatus ?? true,
					limit: 50
				}
			});
			const campaigns = res.data?.campaigns ?? [];
			const out: ExternalAdCampaignSummary[] = [];
			for (const camp of campaigns) {
				if (!camp.platformCampaignId) continue;
				const platform = mapZernioAdPlatformToDomain(camp.platform);
				const rawBudget = camp.budget?.daily ?? camp.budget?.amount ?? 0;
				const dailyBudgetCents = Math.max(0, Math.round(Number(rawBudget || 0) * 100));
				out.push({
					externalCampaignId: camp.platformCampaignId,
					externalAccountId: camp.accountId || params.externalAccountId,
					adAccountId: camp.platformAdAccountId ?? params.adAccountId ?? null,
					name: camp.campaignName?.trim() || camp.platformCampaignId,
					platform,
					status: mapZernioAdStatus(camp.status),
					currency: camp.currency || 'MXN',
					dailyBudgetCents,
					metrics: {
						...(camp.metrics?.spend !== undefined ? { spend: camp.metrics.spend } : {}),
						...(camp.metrics?.impressions !== undefined
							? { impressions: camp.metrics.impressions }
							: {}),
						...(camp.metrics?.reach !== undefined ? { reach: camp.metrics.reach } : {}),
						...(camp.metrics?.clicks !== undefined ? { clicks: camp.metrics.clicks } : {}),
						...(camp.metrics?.ctr !== undefined ? { ctr: camp.metrics.ctr } : {}),
						...(camp.metrics?.cpc !== undefined ? { cpc: camp.metrics.cpc } : {}),
						...(camp.metrics?.conversions !== undefined
							? { conversions: camp.metrics.conversions }
							: {}),
						lastSyncedAt: camp.metrics?.lastSyncedAt ?? new Date().toISOString()
					}
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las campañas'));
		}
	}

	async replyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyCommentId: string }> {
		try {
			const res = await this.client.comments.replyToInboxPost({
				path: { postId: params.externalPostId },
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					accountId: params.externalAccountId,
					commentId: params.externalCommentId,
					message: params.message.trim()
				}
			});
			const replyCommentId =
				res.data?.data?.commentId ?? `cmt_reply_${Date.now()}`;
			return { replyCommentId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al comentario'));
		}
	}

	async sendPrivateReplyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		buttons?: OutboundMessageButton[];
	}): Promise<{ externalMessageId: string }> {
		try {
			const cleanMessage = params.message.trim();
			const safeButtons =
				cleanMessage.length <= 640
					? sanitizeButtonsForZernio(params.buttons, 'instagram')
					: undefined;
			const res = await this.client.comments.sendPrivateReplyToComment({
				path: {
					postId: params.externalPostId,
					commentId: params.externalCommentId
				},
				body: {
					accountId: params.externalAccountId,
					message: cleanMessage,
					...(safeButtons ? { buttons: safeButtons } : {})
				}
			});
			const externalMessageId =
				res.data?.messageId ?? `dm_cmt_${Date.now()}`;
			return { externalMessageId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo enviar el mensaje privado desde el comentario'));
		}
	}

	async listCommentAutomations(params: {
		profileId?: string;
		accountId?: string;
	}): Promise<ExternalCommentAutomation[]> {
		try {
			const res = await this.client.commentautomations.listCommentAutomations({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {})
				}
			});
			const list = res.data?.automations ?? [];
			const out: ExternalCommentAutomation[] = [];
			for (const a of list) {
				if (!a.id) continue;
				const platform = a.platform === 'facebook' ? 'facebook' : 'instagram';
				out.push({
					externalAutomationId: a.id,
					name: a.name ?? 'Automatización',
					platform,
					triggerType: a.trigger ?? 'comment',
					platformPostId: a.platformPostId ?? null,
					keywords: a.keywords ?? [],
					matchMode: a.matchMode ?? 'contains',
					publicReply: a.commentReply ?? '',
					dmMessage: a.dmMessage ?? '',
					dmButtons: (Array.isArray(a.buttons)
						? (a.buttons as Array<{ type?: string; title?: string; url?: string }>)
						: []
					)
						.filter(
							(b): b is { type: string; title: string; url: string } =>
								b.type === 'url' && typeof b.url === 'string' && typeof b.title === 'string'
						)
						.map((b) => ({ title: b.title, url: b.url })),
					isActive: Boolean(a.isActive ?? true),
					triggeredCount: a.stats?.triggered ?? 0
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar automatizaciones'));
		}
	}

	async createCommentAutomation(
		input: CreateCommentAutomationInput
	): Promise<ExternalCommentAutomation> {
		try {
			const buttons = (input.dmButtons ?? [])
				.filter((b) => b.title.trim() && b.url.trim().startsWith('https://'))
				.slice(0, 3)
				.map((b) => ({
					type: 'url' as const,
					title: b.title.trim().slice(0, 20),
					url: b.url.trim()
				}));
			const res = await this.client.commentautomations.createCommentAutomation({
				body: {
					profileId: input.profileId,
					accountId: input.externalAccountId,
					name: input.name.trim(),
					trigger: input.triggerType,
					...(input.platformPostId?.trim() ? { platformPostId: input.platformPostId.trim() } : {}),
					keywords: input.keywords,
					matchMode: input.matchMode,
					...(input.publicReply?.trim() ? { commentReply: input.publicReply.trim() } : {}),
					dmMessage: input.dmMessage.trim(),
					...(buttons.length > 0 ? { buttons } : {}),
					isActive: input.isActive ?? true
				}
			});
			const a = res.data?.automation;
			if (!a?.id) {
				throw new Error(formatZernioError(res.error, 'No se recibió el ID de la automatización'));
			}
			return {
				externalAutomationId: a.id,
				name: a.name ?? input.name,
				platform: input.platform,
				triggerType: a.trigger ?? input.triggerType,
				platformPostId: a.platformPostId ?? input.platformPostId ?? null,
				keywords: a.keywords ?? input.keywords,
				matchMode: a.matchMode ?? input.matchMode,
				publicReply: a.commentReply ?? input.publicReply ?? '',
				dmMessage: a.dmMessage ?? input.dmMessage,
				dmButtons: input.dmButtons ?? [],
				isActive: Boolean(a.isActive ?? true),
				triggeredCount: 0
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la automatización de comentarios'));
		}
	}

	async updateCommentAutomation(
		input: UpdateCommentAutomationInput
	): Promise<{ externalAutomationId: string; isActive: boolean }> {
		try {
			const res = await this.client.commentautomations.updateCommentAutomation({
				path: { automationId: input.externalAutomationId },
				body: {
					...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
					...(input.name !== undefined ? { name: input.name } : {}),
					...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
					...(input.dmMessage !== undefined ? { dmMessage: input.dmMessage } : {}),
					...(input.publicReply !== undefined ? { commentReply: input.publicReply } : {})
				}
			});
			return {
				externalAutomationId: input.externalAutomationId,
				isActive: Boolean(res.data?.automation?.isActive ?? input.isActive ?? true)
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar la automatización'));
		}
	}

	async deleteCommentAutomation(externalAutomationId: string): Promise<void> {
		try {
			await this.client.commentautomations.deleteCommentAutomation({
				path: { automationId: externalAutomationId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) return;
			throw new Error(formatZernioError(err, 'No se pudo eliminar la automatización'));
		}
	}

	async listWhatsAppTemplates(params: {
		externalAccountId: string;
		status?: 'APPROVED' | 'PENDING' | 'REJECTED';
	}): Promise<WhatsAppTemplateSummary[]> {
		try {
			const res = await this.client.whatsapp.getWhatsAppTemplates({
				query: {
					accountId: params.externalAccountId,
					...(params.status ? { status: params.status } : {})
				}
			});
			const rows = res.data?.templates ?? [];
			const out: WhatsAppTemplateSummary[] = [];
			for (const tpl of rows) {
				if (!tpl.name) continue;
				const components = Array.isArray(tpl.components) ? tpl.components : [];
				const { bodyPreview, parameterCount } = summarizeWhatsAppComponents(components);
				out.push({
					id: tpl.id ?? `${tpl.name}_${tpl.language ?? 'es'}`,
					name: tpl.name,
					status: tpl.status ?? 'PENDING',
					category: tpl.category ?? 'UTILITY',
					language: tpl.language ?? 'es_MX',
					bodyPreview,
					parameterCount,
					components
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las plantillas de WhatsApp'));
		}
	}

	async createWhatsAppTemplate(
		input: CreateWhatsAppTemplateInput
	): Promise<WhatsAppTemplateSummary> {
		try {
			const isLibrary = Boolean(input.libraryTemplateName?.trim());
			const cleanBody = input.bodyText?.trim() || '';
			const res = await this.client.whatsapp.createWhatsAppTemplate({
				body: {
					accountId: input.externalAccountId,
					name: input.name.trim(),
					category: input.category,
					language: input.language.trim(),
					...(isLibrary
						? { library_template_name: input.libraryTemplateName!.trim() }
						: {
								components: [
									{
										type: 'body',
										text: cleanBody
									}
								]
							})
				}
			});
			const tpl = res.data?.template;
			if (!tpl?.name) {
				throw new Error(formatZernioError(res.error, 'No se recibió la plantilla creada'));
			}
			const matches = cleanBody.match(/\{\{\s*\d+\s*\}\}/g) ?? [];
			return {
				id: tpl.id ?? `${tpl.name}_${tpl.language ?? input.language}`,
				name: tpl.name,
				status: tpl.status ?? (isLibrary ? 'APPROVED' : 'PENDING'),
				category: tpl.category ?? input.category,
				language: tpl.language ?? input.language,
				bodyPreview: cleanBody || `Plantilla oficial (${input.libraryTemplateName})`,
				parameterCount: matches.length,
				components: cleanBody ? [{ type: 'BODY', text: cleanBody }] : []
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la plantilla de WhatsApp'));
		}
	}

	async deleteWhatsAppTemplate(params: {
		externalAccountId: string;
		templateName: string;
		language?: string;
	}): Promise<void> {
		try {
			await this.client.whatsapp.deleteWhatsAppTemplate({
				path: { templateName: params.templateName },
				query: {
					accountId: params.externalAccountId,
					...(params.language ? { language: params.language } : {})
				}
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) return;
			throw new Error(formatZernioError(err, 'No se pudo eliminar la plantilla de WhatsApp'));
		}
	}

	async listComments(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalCommentSummary[]> {
		try {
			const postRes = await this.client.comments.listInboxComments({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: Math.min(params.limit ?? 10, 10)
				}
			});
			const rawPosts = (postRes.data?.data ?? []) as Array<{
				id?: string;
				accountId?: string;
				platform?: string;
			}>;
			const supportedCommentPlatforms = new Set<CommentPlatform>([
				'instagram',
				'facebook',
				'tiktok',
				'youtube',
				'linkedin'
			]);
			const posts = rawPosts.filter(
				(p) =>
					Boolean(p.id) &&
					Boolean(p.accountId) &&
					typeof p.platform === 'string' &&
					supportedCommentPlatforms.has(p.platform as CommentPlatform)
			);
			if (posts.length === 0) return [];

			const settled = await Promise.allSettled(
				posts.slice(0, 10).map(async (postItem) => {
					const postId = postItem.id!;
					const accountId = postItem.accountId!;
					const platform = postItem.platform as CommentPlatform;
					const commentsRes = await this.client.comments.getInboxPostComments({
						path: { postId },
						query: {
							accountId,
							limit: 20
						}
					});
					const out: ExternalCommentSummary[] = [];
					for (const c of commentsRes.data?.comments ?? []) {
						if (!c.id || c.from?.isOwner) continue;
						out.push({
							externalCommentId: c.id,
							externalPostId: postId,
							externalAccountId: accountId,
							platform,
							authorName: c.from?.name?.trim() || c.from?.username?.trim() || 'Cliente',
							authorHandle: c.from?.username?.trim() || '',
							body: c.message ?? '',
							createdAt: c.createdTime ?? new Date().toISOString(),
							isOwnAccount: Boolean(c.from?.isOwner)
						});
					}
					return out;
				})
			);

			const merged: ExternalCommentSummary[] = [];
			for (const res of settled) {
				if (res.status === 'fulfilled') {
					merged.push(...res.value);
				}
			}
			return merged;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar los comentarios'));
		}
	}

	async listReviews(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalReviewSummary[]> {
		try {
			const res = await this.client.reviews.listInboxReviews({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: params.limit ?? 50
				}
			});
			const items = res.data?.data ?? [];
			const out: ExternalReviewSummary[] = [];
			for (const item of items) {
				if (!item.id || !item.accountId) continue;
				const providerPlatform: 'google' | 'facebook' =
					item.platform === 'facebook' ? 'facebook' : 'google';
				const rawRating = typeof item.rating === 'number' ? item.rating : 5;
				out.push({
					externalReviewId: item.id,
					externalAccountId: item.accountId,
					providerPlatform,
					authorName: item.reviewer?.name?.trim() || 'Cliente',
					rating: Math.min(5, Math.max(1, Math.round(rawRating))),
					body: item.text ?? '',
					publicReply: item.reply?.text ?? null,
					repliedAt: item.reply?.created ?? null,
					createdAt: item.created ?? new Date().toISOString()
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar los reviews'));
		}
	}

	async replyToReview(params: {
		externalAccountId: string;
		externalReviewId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyId: string }> {
		try {
			const res = await this.client.reviews.replyToInboxReview({
				path: { reviewId: params.externalReviewId },
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					accountId: params.externalAccountId,
					message: params.message.trim()
				}
			});
			const replyId = res.data?.reply?.id ?? `rev_reply_${Date.now()}`;
			return { replyId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al review'));
		}
	}

	async sendConversionEvents(input: SendConversionEventsInput): Promise<SendConversionEventsResult> {
		try {
			const res = await this.client.conversions.sendEvents({
				body: {
					profileId: input.profileId,
					destinations: input.destinations.map((dest) => ({
						accountId: dest.accountId,
						destinationId: dest.destinationId
					})),
					events: input.events.map((ev) => ({
						eventName: ev.eventName,
						eventTime: ev.eventTime,
						eventId: ev.eventId,
						...(typeof ev.value === 'number' && ev.value > 0 ? { value: ev.value } : {}),
						...(ev.currency ? { currency: ev.currency } : {}),
						...(ev.sourceUrl ? { sourceUrl: ev.sourceUrl } : {}),
						user: ev.user,
						...(ev.campaign ? { campaign: ev.campaign } : {}),
						...(ev.actionSource ? { actionSource: ev.actionSource } : {}),
						...(ev.messaging ? { messaging: ev.messaging } : {}),
						...(ev.platformData ? { platformData: ev.platformData } : {})
					})),
					mode: input.mode ?? 'sync'
				},
				...(input.idempotencyKey
					? {
							headers: {
								'Idempotency-Key': input.idempotencyKey
							}
						}
					: {})
			});
			if (res.error) {
				throw res.error;
			}
			const data = res.data;
			const rawDestinations = Array.isArray(data?.destinations)
				? (data.destinations as Array<{
						accountId?: string;
						destinationId?: string;
						platform?: string;
						eventsSent?: number;
						eventsFailed?: number;
						eventsDropped?: number;
						error?: string;
					}>)
				: [];
			return {
				eventsReceived: data?.eventsReceived ?? input.events.length,
				stored: Boolean(data?.stored ?? true),
				destinations: rawDestinations.map((dest) => ({
					accountId: dest.accountId,
					destinationId: dest.destinationId,
					platform: dest.platform,
					eventsSent: dest.eventsSent ?? 0,
					eventsFailed: dest.eventsFailed ?? 0,
					eventsDropped: dest.eventsDropped ?? 0,
					...(dest.error ? { error: dest.error } : {})
				}))
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo enviar evento de conversión'));
		}
	}

	async createTrackingSite(input: CreateTrackingSiteInput): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.createTrackingSite({
				body: {
					profileId: input.profileId,
					url: input.url
				},
				headers: {
					'Idempotency-Key': input.idempotencyKey
				}
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear el sitio de tracking'));
		}
	}

	async getTrackingSite(siteId: string): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.getTrackingSite({
				path: { siteId }
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo consultar el sitio de tracking'));
		}
	}

	async updateTrackingSite(input: UpdateTrackingSiteInput): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.updateTrackingSite({
				path: { siteId: input.siteId },
				body: {
					...(input.customHostname !== undefined ? { customHostname: input.customHostname } : {}),
					...(input.domains !== undefined ? { domains: input.domains } : {}),
					...(input.consentMode !== undefined ? { consentMode: input.consentMode } : {})
				}
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar el dominio de tracking'));
		}
	}

	async deleteTrackingSite(siteId: string): Promise<void> {
		try {
			const res = await this.client.conversions.deleteTrackingSite({
				path: { siteId }
			});
			if (res.error) throw res.error;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo eliminar el sitio de tracking'));
		}
	}

	async getStripeSalesConnectUrl(
		input: GetStripeSalesConnectUrlInput
	): Promise<{ authUrl: string }> {
		try {
			const res = await this.client.connect.getStripeConnectUrl({
				query: {
					profileId: input.profileId,
					redirect_url: input.redirectUri,
					...(input.reconnectAccountId ? { reconnectAccountId: input.reconnectAccountId } : {})
				}
			});
			if (res.error) throw res.error;
			const authUrl = res.data?.authUrl;
			if (!authUrl) {
				throw new Error('Okeo no devolvió URL de autorización de Stripe.');
			}
			return { authUrl };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo iniciar la conexión de Stripe'));
		}
	}
}

function mapZernioTrackingSite(
	site:
		| {
				id?: string;
				profileId?: string;
				name?: string;
				status?: 'active' | 'paused' | 'removing';
				install?: {
					method?: 'shopify' | 'wordpress' | 'wix' | 'webflow' | 'snippet';
					snippet?: string;
				};
				siteKey?: string;
				domains?: string[];
				customHostname?: {
					hostname?: string;
					status?: 'pending' | 'active' | 'failed';
					dnsRecord?: {
						name?: string;
						target?: string;
					};
				} | null;
				checks?: Array<{
					key?: string;
					status?: 'pending' | 'passed' | 'failed';
					detail?: string | null;
					checkedAt?: string;
				}>;
				setup?: {
					status?: 'pending' | 'ready' | 'failed';
				};
		  }
		| undefined
): ExternalTrackingSite {
	if (!site?.id) {
		throw new Error('Respuesta inválida al consultar el sitio de tracking');
	}
	return {
		id: site.id,
		profileId: site.profileId ?? '',
		name: site.name ?? '',
		status: site.status ?? 'active',
		method: site.install?.method ?? 'snippet',
		siteKey: site.siteKey ?? '',
		domains: Array.isArray(site.domains) ? site.domains : [],
		snippet: site.install?.snippet ?? null,
		customHostname: site.customHostname?.hostname ?? null,
		customHostnameStatus: site.customHostname?.status ?? null,
		dnsCnameName: site.customHostname?.dnsRecord?.name ?? null,
		dnsCnameTarget: site.customHostname?.dnsRecord?.target ?? null,
		setupStatus: site.setup?.status ?? 'pending',
		checks: Array.isArray(site.checks) ? site.checks : []
	};
}

/**
 * Punto único de acceso al proveedor de canales (AGENTS.md §4).
 * Retorna ZernioChannelProvider cuando ZERNIO_API_KEY está configurado, o MockChannelProvider en pruebas locales.
 */
export function getChannelProvider(): ChannelProvider {
	const apiKey = env.ZERNIO_API_KEY?.trim();
	if (apiKey) {
		return new ZernioChannelProvider(apiKey);
	}
	return new MockChannelProvider();
}
