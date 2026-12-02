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
import { MockChannelProvider } from './mock';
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

function formatZernioError(err: unknown, fallback: string): string {
	if (err instanceof ZernioApiError) {
		if (err.isRateLimited()) {
			const resetAt = (err as { resetAt?: unknown }).resetAt;
			const waitSeconds =
				resetAt instanceof Date
					? Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000))
					: null;
			return waitSeconds !== null
				? `Zernio alcanzó temporalmente el límite de solicitudes (429). Intenta de nuevo en ${waitSeconds}s.`
				: 'Zernio alcanzó temporalmente el límite de solicitudes (429). Intenta de nuevo en unos segundos.';
		}
		if (err.isAuthError()) {
			return 'Credenciales de Zernio inválidas o expiradas. Revisa ZERNIO_API_KEY.';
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
		return platformMsg || bodyMsg || err.message || fallback;
	}
	if (isRecord(err)) {
		if (typeof err.error === 'string' && err.error.trim()) return err.error.trim();
		if (typeof err.message === 'string' && err.message.trim()) return err.message.trim();
	}
	if (err instanceof Error && err.message.trim()) return err.message;
	return fallback;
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

		const isRealZernioAccountId =
			Boolean(params.reconnectAccountId) &&
			!params.reconnectAccountId!.startsWith('acc_mock_') &&
			!params.reconnectAccountId!.startsWith('acc_ws_') &&
			!params.reconnectAccountId!.startsWith('acc_ct_');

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
		if (
			!externalAccountId ||
			externalAccountId.startsWith('acc_mock_') ||
			externalAccountId.startsWith('acc_ws_') ||
			externalAccountId.startsWith('acc_ct_')
		) {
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
		const trimmedBody = params.body.trim();
		const res = await this.client.messages.sendInboxMessage({
			path: {
				conversationId: params.externalThreadId
			},
			headers: params.idempotencyKey
				? { 'Idempotency-Key': params.idempotencyKey }
				: undefined,
			body: {
				accountId: params.externalAccountId,
				...(trimmedBody ? { message: trimmedBody } : {}),
				...(params.attachmentUrl ? { attachmentUrl: params.attachmentUrl } : {}),
				...(params.attachmentType ? { attachmentType: params.attachmentType } : {}),
				...(params.attachmentName ? { attachmentName: params.attachmentName } : {})
			}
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
				throw new Error(formatZernioError(res.error, 'Zernio no devolvió URLs para subir el archivo'));
			}
			return {
				uploadUrl: data.uploadUrl,
				publicUrl: data.publicUrl,
				key: data.key,
				expiresIn: data.expiresIn
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo obtener la URL de subida en Zernio'));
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
				throw new Error(formatZernioError(res.error ?? payload, 'Zernio no creó la publicación'));
			}
			const mappedStatus = mapZernioPostStatus(post.status ?? params.status);
			if (mappedStatus === 'failed' && params.status !== 'draft') {
				throw new Error(payload?.error || 'La plataforma rechazó la publicación en Zernio');
			}
			return {
				externalPostId: post._id,
				status: mappedStatus,
				scheduledAt: post.scheduledFor ?? (params.status === 'scheduled' ? (params.scheduledAt ?? null) : null),
				publishedAt: mappedStatus === 'published' ? new Date().toISOString() : null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la publicación en Zernio'));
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
				throw new Error(formatZernioError(res.error ?? payload, 'Zernio no actualizó la publicación'));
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
			throw new Error(formatZernioError(err, 'No se pudo actualizar la publicación en Zernio'));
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
			if (err instanceof ZernioApiError && err.isNotFound()) {
				return;
			}
			throw new Error(formatZernioError(err, 'No se pudo eliminar la publicación en Zernio'));
		}
	}

	async listPosts(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalPostSummary[]> {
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
				updatedAt?: string;
				createdAt?: string;
				timezone?: string;
				platforms?: Array<{ platform?: string; accountId?: unknown }>;
				mediaItems?: Array<{ url?: string }>;
			}>;
			const out: ExternalPostSummary[] = [];
			const supportedPostPlatforms = new Set<ContentPlatform>([
				'instagram',
				'facebook',
				'tiktok',
				'youtube',
				'linkedin',
				'googlebusiness'
			]);
			for (const post of posts) {
				if (!post._id) continue;
				const socialTarget = (post.platforms ?? []).find(
					(t) =>
						typeof t.platform === 'string' &&
						supportedPostPlatforms.has(t.platform as ContentPlatform)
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
					publishedAt: status === 'published' ? (post.updatedAt ?? post.createdAt ?? null) : null,
					timezone: post.timezone ?? 'America/Mexico_City'
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las publicaciones en Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudieron consultar las cuentas publicitarias en Zernio'));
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
				throw new Error(formatZernioError(res.error ?? payload, 'Zernio no devolvió el ID de la campaña'));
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
			throw new Error(formatZernioError(err, 'No se pudo lanzar la campaña desde la publicación en Zernio'));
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
				throw new Error(formatZernioError(res.error ?? payload, 'Zernio no devolvió el ID de la campaña'));
			}
			return {
				externalCampaignId,
				externalAdId: ad?.platformAdId || ad?._id || null,
				externalAdAccountId: ad?.platformAdAccountId || params.adAccountId,
				status: mapZernioAdStatus(ad?.status ?? params.status),
				reviewStatus: ad?.reviewStatus ?? null
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la campaña en Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudo actualizar el estado de la campaña en Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudieron consultar las campañas de Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al comentario en Zernio'));
		}
	}

	async sendPrivateReplyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
	}): Promise<{ externalMessageId: string }> {
		try {
			const res = await this.client.comments.sendPrivateReplyToComment({
				path: {
					postId: params.externalPostId,
					commentId: params.externalCommentId
				},
				body: {
					accountId: params.externalAccountId,
					message: params.message.trim()
				}
			});
			const externalMessageId =
				res.data?.messageId ?? `dm_cmt_${Date.now()}`;
			return { externalMessageId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo enviar el mensaje privado desde el comentario'));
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
			throw new Error(formatZernioError(err, 'No se pudieron consultar los comentarios en Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudieron consultar los reviews en Zernio'));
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
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al review en Zernio'));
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
						user: ev.user,
						...(ev.campaign ? { campaign: ev.campaign } : {}),
						...(ev.actionSource ? { actionSource: ev.actionSource } : {})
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
			throw new Error(formatZernioError(err, 'No se pudo enviar evento de conversión a Zernio'));
		}
	}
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
