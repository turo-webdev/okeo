import type { AiSuggestedReply, Platform } from '$lib/types/domain';
import type { OutboundCtaUrl, OutboundMessageButton } from '../channels/provider';

export function sanitizeSuggestedReplies(
	raw: unknown,
	primaryCtaUrl?: string | null
): AiSuggestedReply[] {
	if (!Array.isArray(raw)) return [];
	const hasCta = Boolean(primaryCtaUrl && primaryCtaUrl.trim().startsWith('https://'));
	const seen = new Set<string>();
	const out: AiSuggestedReply[] = [];

	for (const item of raw) {
		if (!item || typeof item !== 'object') continue;
		const titleRaw = (item as { title?: unknown }).title;
		const kindRaw = (item as { kind?: unknown }).kind;
		if (typeof titleRaw !== 'string') continue;
		const title = titleRaw.trim().replace(/\s+/g, ' ').slice(0, 20).trim();
		if (!title) continue;
		const norm = title.toLowerCase();
		if (seen.has(norm)) continue;
		seen.add(norm);
		const kind: AiSuggestedReply['kind'] = kindRaw === 'cta_url' && hasCta ? 'cta_url' : 'reply';
		out.push({ title, kind });
		if (out.length >= 3) break;
	}
	return out;
}

/**
 * Convierte suggested_replies del modelo en opciones nativas de Meta/Zernio
 * con validación estricta de URLs (solo se permite `primaryCtaUrl` configurado).
 */
export function buildOutboundInteractiveOptions(params: {
	platform: Platform;
	suggestedReplies?: AiSuggestedReply[];
	primaryCtaUrl?: string | null;
	replyBody: string;
	enabled?: boolean;
}): {
	buttons?: OutboundMessageButton[];
	interactiveCtaUrl?: OutboundCtaUrl;
} {
	if (params.enabled === false) return {};
	if (
		params.platform !== 'instagram' &&
		params.platform !== 'facebook' &&
		params.platform !== 'whatsapp'
	) {
		return {};
	}
	const bodyLen = params.replyBody.trim().length;
	if (bodyLen === 0 || bodyLen > 640) {
		return {};
	}

	const replies = sanitizeSuggestedReplies(params.suggestedReplies, params.primaryCtaUrl);
	if (replies.length === 0) return {};

	const cleanCta = params.primaryCtaUrl?.trim() ?? '';
	const hasCta = cleanCta.startsWith('https://');

	if (params.platform === 'whatsapp') {
		const ctaItem = replies.find((r) => r.kind === 'cta_url');
		if (ctaItem && hasCta) {
			return {
				interactiveCtaUrl: {
					displayText: ctaItem.title,
					url: cleanCta
				}
			};
		}
		const postbacks = replies.filter((r) => r.kind === 'reply').slice(0, 3);
		if (postbacks.length === 0) return {};
		return {
			buttons: postbacks.map((item) => ({
				type: 'postback',
				title: item.title,
				payload: `okeo_reply:${
					item.title
						.toLowerCase()
						.replace(/[^a-z0-9]+/g, '_')
						.replace(/^_+|_+$/g, '')
						.slice(0, 36) || 'opt'
				}`
			}))
		};
	}

	const buttons: OutboundMessageButton[] = replies.slice(0, 3).map((item) => {
		if (item.kind === 'cta_url' && hasCta) {
			return {
				type: 'url',
				title: item.title,
				url: cleanCta
			};
		}
		return {
			type: 'postback',
			title: item.title,
			payload: `okeo_reply:${
				item.title
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '_')
					.replace(/^_+|_+$/g, '')
					.slice(0, 36) || 'opt'
			}`
		};
	});

	return buttons.length > 0 ? { buttons } : {};
}
