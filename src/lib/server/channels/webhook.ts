import type { Platform } from '$lib/types/domain';
import type { NormalizedInboundAttachment, NormalizedWebhookEvent } from './provider';

const encoder = new TextEncoder();

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(...values: unknown[]): string | undefined {
	for (const val of values) {
		if (typeof val === 'string' && val.trim().length > 0) {
			return val.trim();
		}
	}
	return undefined;
}

export function toSupportedPlatform(value: unknown): Platform | undefined {
	if (typeof value !== 'string') return undefined;
	const lower = value.toLowerCase();
	if (
		lower === 'whatsapp' ||
		lower === 'instagram' ||
		lower === 'facebook' ||
		lower === 'googlebusiness' ||
		lower === 'tiktok' ||
		lower === 'youtube' ||
		lower === 'linkedin' ||
		lower === 'metaads' ||
		lower === 'googleads' ||
		lower === 'tiktokads'
	) {
		return lower;
	}
	return undefined;
}

/**
 * Verifies the X-Zernio-Signature HMAC-SHA256 hex digest using Web Crypto constant-time verify.
 */
export async function verifyZernioHmacSignature(
	rawBody: string,
	signatureHeader: string | null,
	secret: string
): Promise<boolean> {
	if (!secret || !signatureHeader) return false;
	const cleaned = signatureHeader.trim().replace(/^sha256=/i, '');
	if (!/^[0-9a-f]{64}$/i.test(cleaned)) return false;

	const sigBytes = new Uint8Array(32);
	for (let i = 0; i < 32; i++) {
		sigBytes[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
	}

	const key = await crypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['verify']
	);

	return crypto.subtle.verify(
		'HMAC',
		key,
		sigBytes.buffer as ArrayBuffer,
		encoder.encode(rawBody)
	);
}

export const ZERNIO_REQUIRED_WEBHOOK_EVENTS = [
	'message.received',
	'message.sent',
	'message.delivered',
	'message.read',
	'message.played',
	'message.failed',
	'account.disconnected',
	'post.published',
	'post.failed',
	'post.partial',
	'post.scheduled',
	'post.cancelled',
	'campaign.status_changed',
	'referral.received',
	'lead.received',
	'comment.received',
	'review.new',
	'webhook.test'
] as const;

/**
 * Lee la firma HMAC de Zernio soportando `X-Zernio-Signature` y el alias legado `X-Late-Signature`.
 */
export function extractZernioSignatureHeader(headers: Headers): string | null {
	return headers.get('x-zernio-signature') ?? headers.get('x-late-signature');
}

/**
 * Normalizes raw Zernio webhook JSON into Okeo's domain event contract.
 */
export function normalizeZernioWebhookPayload(
	eventHeader: string | null,
	eventIdHeader: string | null,
	rawPayload: Record<string, unknown>
): NormalizedWebhookEvent {
	const eventName =
		pickString(rawPayload.event, rawPayload.type, eventHeader) ?? 'ignored';
	const eventId = pickString(rawPayload.id, eventIdHeader);

	const accountObj = isRecord(rawPayload.account) ? rawPayload.account : null;
	const msgObj = isRecord(rawPayload.message) ? rawPayload.message : null;
	const convObj = isRecord(rawPayload.conversation) ? rawPayload.conversation : null;
	const senderObj = msgObj && isRecord(msgObj.sender) ? msgObj.sender : null;
	const errorObj = isRecord(rawPayload.error) ? rawPayload.error : null;

	const externalAccountId =
		pickString(
			accountObj?.accountId,
			accountObj?.id,
			rawPayload.accountId,
			rawPayload.externalAccountId
		) ?? '';
	const profileId = pickString(accountObj?.profileId, rawPayload.profileId);
	const platform = toSupportedPlatform(
		pickString(accountObj?.platform, msgObj?.platform, rawPayload.platform)
	);
	const externalMessageId = pickString(
		msgObj?.platformMessageId,
		msgObj?.id,
		rawPayload.externalMessageId
	);
	const externalThreadId = pickString(
		convObj?.id,
		msgObj?.conversationId,
		convObj?.platformConversationId,
		rawPayload.externalThreadId
	);

	if (eventName === 'webhook.test') {
		return {
			eventId,
			type: 'webhook.test',
			externalAccountId
		};
	}

	if (eventName === 'account.disconnected') {
		return {
			eventId,
			type: 'account.disconnected',
			externalAccountId,
			profileId,
			platform,
			disconnectionType: pickString(accountObj?.disconnectionType, rawPayload.disconnectionType),
			disconnectionReason: pickString(accountObj?.reason, rawPayload.reason),
			gracePeriodEndsAt: pickString(rawPayload.gracePeriodEndsAt)
		};
	}

	if (
		eventName === 'post.published' ||
		eventName === 'post.failed' ||
		eventName === 'post.partial' ||
		eventName === 'post.scheduled' ||
		eventName === 'post.cancelled'
	) {
		const postObj = isRecord(rawPayload.post) ? rawPayload.post : null;
		const postPlatforms = Array.isArray(postObj?.platforms)
			? postObj.platforms.filter((item): item is Record<string, unknown> => isRecord(item))
			: [];
		const firstTarget = postPlatforms[0] ?? null;
		const rawPostStatus = (pickString(postObj?.status) ?? eventName.split('.')[1] ?? '').toLowerCase();
		const postStatus: NormalizedWebhookEvent['postStatus'] =
			rawPostStatus === 'published' || eventName === 'post.published'
				? 'published'
				: rawPostStatus === 'failed' || eventName === 'post.failed'
					? 'failed'
					: rawPostStatus === 'scheduled' || eventName === 'post.scheduled'
						? 'scheduled'
						: rawPostStatus === 'cancelled' || eventName === 'post.cancelled'
							? 'draft'
							: 'published';
		const failedTarget = postPlatforms.find((t) => typeof t.error === 'string' && t.error.trim());

		return {
			eventId,
			type: 'post.status',
			externalAccountId:
				pickString(firstTarget?.accountId, externalAccountId) ?? externalAccountId,
			profileId,
			platform: toSupportedPlatform(pickString(firstTarget?.platform)) ?? platform,
			externalPostId: pickString(postObj?.id, rawPayload.postId),
			postStatus,
			publishedAt: pickString(postObj?.publishedAt),
			errorDetail: pickString(failedTarget?.error, firstTarget?.error)
		};
	}

	if (eventName === 'campaign.status_changed') {
		const campaignObj = isRecord(rawPayload.campaign) ? rawPayload.campaign : null;
		const statusObj = isRecord(rawPayload.status) ? rawPayload.status : null;
		const rawCurrent = (pickString(statusObj?.current, rawPayload.status) ?? '').toLowerCase();
		const campaignStatus: NormalizedWebhookEvent['campaignStatus'] =
			rawCurrent === 'active' || rawCurrent === 'enabled'
				? 'active'
				: rawCurrent === 'paused' || rawCurrent === 'disabled'
					? 'paused'
					: rawCurrent === 'completed' || rawCurrent === 'ended'
						? 'completed'
						: rawCurrent === 'error' || rawCurrent === 'disapproved'
							? 'error'
							: 'paused';

		return {
			eventId,
			type: 'campaign.status',
			externalAccountId,
			profileId,
			platform,
			externalCampaignId: pickString(campaignObj?.platformCampaignId, rawPayload.campaignId),
			campaignStatus
		};
	}

	if (eventName === 'referral.received') {
		const refObj = isRecord(rawPayload.referral) ? rawPayload.referral : null;
		const adsCtxObj =
			refObj && isRecord(refObj.ads_context_data) ? refObj.ads_context_data : null;

		return {
			eventId,
			type: 'referral.received',
			externalAccountId,
			profileId,
			platform,
			externalThreadId,
			referralAdId: pickString(refObj?.ad_id, rawPayload.adId, refObj?.source_id),
			referralPostId: pickString(adsCtxObj?.post_id),
			referralTitle: pickString(adsCtxObj?.ad_title, refObj?.headline, refObj?.ref),
			referralCtwaClid: pickString(refObj?.ctwa_clid, rawPayload.ctwa_clid),
			referralSourceUrl: pickString(refObj?.source_url, adsCtxObj?.source_url)
		};
	}

	if (eventName === 'lead.received') {
		const leadObj = isRecord(rawPayload.lead) ? rawPayload.lead : rawPayload;
		const attrObj = isRecord(leadObj?.attribution) ? leadObj.attribution : null;
		const toStringRecord = (val: unknown): Record<string, string> | undefined => {
			if (!isRecord(val)) return undefined;
			const out: Record<string, string> = {};
			for (const [k, v] of Object.entries(val)) {
				if (typeof v === 'string' && v.trim()) out[k] = v.trim();
			}
			return Object.keys(out).length > 0 ? out : undefined;
		};
		return {
			eventId,
			type: 'lead.received',
			externalAccountId,
			profileId: pickString(profileId, leadObj?.profileId as string | undefined),
			platform,
			leadId: pickString(leadObj?.id, leadObj?.leadId, rawPayload.leadId),
			leadEmail: pickString(leadObj?.email),
			leadPhone: pickString(leadObj?.phone),
			leadName: pickString(leadObj?.name, leadObj?.fullName),
			leadSourceUrl: pickString(attrObj?.sourceUrl, leadObj?.sourceUrl),
			leadVisitorId: pickString(attrObj?.visitorId, leadObj?.visitorId),
			leadClickIds: toStringRecord(attrObj?.clickIds),
			leadUtm: toStringRecord(attrObj?.utm)
		};
	}

	if (eventName === 'comment.received') {
		const commentObj = isRecord(rawPayload.comment) ? rawPayload.comment : null;
		const postObj = isRecord(rawPayload.post) ? rawPayload.post : null;
		const authorObj =
			commentObj && isRecord(commentObj.author)
				? commentObj.author
				: commentObj && isRecord(commentObj.from)
					? commentObj.from
					: null;
		const commentPlatform =
			toSupportedPlatform(pickString(commentObj?.platform)) ?? platform;

		return {
			eventId,
			type: 'comment.received',
			externalAccountId,
			profileId,
			platform: commentPlatform,
			externalCommentId: pickString(commentObj?.id, rawPayload.commentId),
			externalPostId: pickString(
				commentObj?.platformPostId,
				commentObj?.postId,
				postObj?.platformPostId,
				postObj?.id
			),
			authorName: pickString(authorObj?.name, authorObj?.username) ?? 'Cliente',
			authorHandle: pickString(authorObj?.username) ?? '',
			body: pickString(commentObj?.text, rawPayload.text) ?? '',
			isOwnAccount:
				authorObj?.isOwnAccount === true ||
				authorObj?.isOwner === true ||
				commentObj?.isOwnAccount === true
		};
	}

	if (eventName === 'review.new') {
		const reviewObj = isRecord(rawPayload.review) ? rawPayload.review : null;
		const reviewerObj =
			reviewObj && isRecord(reviewObj.reviewer) ? reviewObj.reviewer : null;
		const reviewPlatform =
			toSupportedPlatform(pickString(reviewObj?.platform)) ?? platform;
		const rawRating = typeof reviewObj?.rating === 'number' ? reviewObj.rating : 5;
		const rating = Math.min(5, Math.max(1, Math.round(rawRating)));

		return {
			eventId,
			type: 'review.new',
			externalAccountId,
			profileId,
			platform: reviewPlatform,
			externalReviewId: pickString(reviewObj?.id, rawPayload.reviewId),
			authorName: pickString(reviewerObj?.name) ?? 'Cliente',
			rating,
			body: pickString(reviewObj?.text, rawPayload.text) ?? ''
		};
	}

	if (
		eventName === 'message.delivered' ||
		eventName === 'message.read' ||
		eventName === 'message.played' ||
		eventName === 'message.failed' ||
		eventName === 'message.status'
	) {
		const rawStatus = pickString(rawPayload.status);
		const status: NormalizedWebhookEvent['status'] =
			eventName === 'message.read' || eventName === 'message.played'
				? 'read'
				: eventName === 'message.failed'
					? 'failed'
					: eventName === 'message.delivered'
						? 'delivered'
						: rawStatus === 'read' || rawStatus === 'failed' || rawStatus === 'delivered'
							? rawStatus
							: 'delivered';

		const rawCode = errorObj?.code;
		return {
			eventId,
			type: 'message.status',
			externalAccountId,
			profileId,
			platform,
			externalMessageId,
			externalThreadId,
			status,
			errorCode:
				typeof rawCode === 'number'
					? String(rawCode)
					: pickString(rawCode, rawPayload.errorCode),
			errorDetail: pickString(
				errorObj?.explanation,
				errorObj?.details,
				errorObj?.message,
				errorObj?.title,
				rawPayload.errorDetail
			)
		};
	}

	const direction = pickString(msgObj?.direction);
	const isEcho =
		eventName === 'message.echo' ||
		eventName === 'message.sent' ||
		direction === 'outgoing' ||
		direction === 'outbound' ||
		msgObj?.isFromMe === true;

	if (eventName === 'message.received' || isEcho) {
		const rawAttachments = Array.isArray(msgObj?.attachments) ? msgObj.attachments : [];
		const attachments: NormalizedInboundAttachment[] = rawAttachments
			.filter((item): item is Record<string, unknown> => isRecord(item))
			.map((item) => {
				const url = pickString(
					item.url,
					item.mediaUrl,
					item.media_url,
					item.href,
					item.fileUrl,
					item.downloadUrl
				);
				const mimeType = pickString(
					item.mimeType,
					item.mime_type,
					item.contentType,
					item.content_type
				);
				const rawKind = pickString(item.type, item.kind)?.toLowerCase() ?? '';
				const fileName = pickString(
					item.fileName,
					item.file_name,
					item.filename,
					item.name
				);
				const rawSize =
					typeof item.sizeBytes === 'number'
						? item.sizeBytes
						: typeof item.size === 'number'
							? item.size
							: undefined;

				const kind: NormalizedInboundAttachment['kind'] =
					rawKind.includes('audio') ||
					rawKind === 'voice' ||
					rawKind === 'ptt' ||
					mimeType?.toLowerCase().startsWith('audio/')
						? 'audio'
						: rawKind.includes('image') ||
							  rawKind === 'photo' ||
							  mimeType?.toLowerCase().startsWith('image/')
							? 'image'
							: 'file';

				return {
					...(url ? { url } : {}),
					...(mimeType ? { mimeType } : {}),
					...(fileName ? { fileName } : {}),
					...(rawSize !== undefined ? { sizeBytes: rawSize } : {}),
					kind
				};
			});

		const fallbackBody = attachments.length > 0 ? '[Archivo adjunto]' : '';
		const body = pickString(msgObj?.text, msgObj?.body, rawPayload.body) ?? fallbackBody;

		// On Zernio `message.sent`, `message.sender` is the business account; customer identity lives on `conversation`.
		const senderExternalId = isEcho
			? pickString(convObj?.participantId)
			: pickString(senderObj?.businessScopedUserId, senderObj?.id, convObj?.participantId);
		const senderName = isEcho
			? pickString(convObj?.participantName)
			: pickString(senderObj?.name, convObj?.participantName);
		const senderHandle = isEcho
			? pickString(convObj?.participantUsername)
			: pickString(
					senderObj?.phoneNumber,
					senderObj?.username,
					senderObj?.whatsappUsername,
					convObj?.participantUsername
				);

		return {
			eventId,
			type: isEcho ? 'message.echo' : 'message.received',
			externalAccountId,
			profileId,
			platform,
			externalMessageId,
			externalThreadId,
			senderExternalId,
			senderName,
			senderHandle,
			body,
			...(attachments.length > 0 ? { attachments } : {})
		};
	}

	return {
		eventId,
		type: 'ignored',
		externalAccountId,
		profileId,
		platform
	};
}
