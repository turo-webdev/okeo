import { env } from '$env/dynamic/private';
import type { AdCampaignPlatform, ContentPlatform, Platform } from '$lib/types/domain';
import { ORGANIC_PUBLISH_PLATFORMS as SUPPORTED_POST_PLATFORMS } from '$lib/utils/channel-capabilities';
import { formatPlatformLabel } from '$lib/utils/format';
import Zernio, { ZernioApiError } from '@zernio/node';
import {
	type ExternalPostSummary,
	type ExternalTrackingSite,
	type OutboundMessageButton,
	type SendMessageInput
} from '../provider';
import { isRecord } from '../webhook';

export function defaultPlatformLabel(platform: Platform): string {
	return formatPlatformLabel(platform);
}

export function isZernioConfigured(): boolean {
	return Boolean(env.ZERNIO_API_KEY?.trim());
}

export function getZernioWebhookSecret(): string | null {
	return env.ZERNIO_WEBHOOK_SECRET?.trim() || null;
}

export type ZernioAdGoal = 'engagement' | 'traffic';
export type ZernioCallToAction = 'INSTAGRAM_MESSAGE' | 'MESSAGE_PAGE' | 'LEARN_MORE';
export type ZernioDestinationType = 'INSTAGRAM_DIRECT' | 'MESSENGER' | 'WEBSITE' | 'ON_AD';

export function mapObjectiveToZernioAds(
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

export function mapAdPlatformForZernioStatus(
	platform: AdCampaignPlatform
): 'facebook' | 'instagram' | 'google' | 'tiktok' {
	if (platform === 'metaads') return 'facebook';
	if (platform === 'googleads') return 'google';
	if (platform === 'tiktokads') return 'tiktok';
	return platform;
}

export function mapZernioAdPlatformToDomain(raw: unknown): AdCampaignPlatform {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'facebook') return 'facebook';
	if (s === 'metaads') return 'metaads';
	if (s === 'google' || s === 'googleads') return 'googleads';
	if (s === 'tiktok' || s === 'tiktokads') return 'tiktokads';
	return 'instagram';
}

export function sanitizeProviderBrand(message: string): string {
	return message.replace(/\bZernio\b/gi, 'Okeo');
}

export function formatZernioError(err: unknown, fallback: string): string {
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

export { ORGANIC_PUBLISH_PLATFORMS as SUPPORTED_POST_PLATFORMS } from '$lib/utils/channel-capabilities';

export function firstValidHttpUrl(...candidates: unknown[]): string | null {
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

export function mapExternalSyncedPost(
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
			if (
				isRecord(target) &&
				typeof target.platformPostId === 'string' &&
				target.platformPostId.trim()
			) {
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
	const title = (typeof raw.title === 'string' && raw.title.trim()) || firstLine || productFallback;

	const status = raw.status ? mapZernioPostStatus(raw.status) : 'published';
	const publishedAt =
		(typeof raw.publishedAt === 'string' && raw.publishedAt) ||
		(typeof raw.updatedAt === 'string' && raw.updatedAt) ||
		(typeof raw.createdAt === 'string' && raw.createdAt) ||
		null;
	const timezone = (typeof raw.timezone === 'string' && raw.timezone.trim()) || fallbackTimezone;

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

export function mapZernioPostStatus(raw: unknown): 'draft' | 'scheduled' | 'published' | 'failed' {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'published' || s === 'partial') return 'published';
	if (s === 'scheduled' || s === 'publishing' || s === 'pending_approval') return 'scheduled';
	if (s === 'failed') return 'failed';
	return 'draft';
}

export function mapZernioAdStatus(
	raw: unknown
): 'draft' | 'active' | 'paused' | 'completed' | 'error' {
	const s = typeof raw === 'string' ? raw.toLowerCase() : '';
	if (s === 'active') return 'active';
	if (s === 'paused' || s === 'archived') return 'paused';
	if (s === 'completed') return 'completed';
	if (s === 'error' || s === 'rejected' || s === 'disapproved') return 'error';
	return 'draft';
}

export function inferMediaItem(url: string): { type: 'image' | 'video'; url: string } {
	return {
		type: /\.(mp4|mov|m4v|webm|avi)(\?|$)/i.test(url) ? 'video' : 'image',
		url
	};
}

export function buildAdDateWindow(durationDays: number): { startDate: string; endDate: string } {
	const start = new Date();
	const end = new Date(start.getTime() + Math.max(1, durationDays) * 86400_000);
	return {
		startDate: start.toISOString(),
		endDate: end.toISOString()
	};
}

export type ZernioSendBody = NonNullable<
	Parameters<Zernio['messages']['sendInboxMessage']>[0]
>['body'];

export function sanitizeButtonsForZernio(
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
				`okeo_${
					title
						.toLowerCase()
						.replace(/[^a-z0-9]+/g, '_')
						.replace(/^_+|_+$/g, '')
						.slice(0, 40) || 'reply'
				}`;
			out.push({ type: 'postback', title, payload });
		}
		if (out.length >= 3) break;
	}
	return out.length > 0 ? out : undefined;
}

export function summarizeWhatsAppComponents(components: Array<Record<string, unknown>>): {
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

export function mapZernioTrackingSite(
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
