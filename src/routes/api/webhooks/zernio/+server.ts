import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	WebhookSignatureError,
	type NormalizedWebhookEvent
} from '$lib/server/channels/provider';
import {
	extractZernioSignatureHeader,
	getChannelProvider,
	getZernioWebhookSecret,
	isZernioConfigured
} from '$lib/server/channels/zernio';
import {
	attributeConversationFromReferral,
	findMatchingCommentAutomation,
	incrementCommentAutomationTrigger,
	ingestExternalEchoMessage,
	ingestInboundComment,
	ingestInboundReview,
	ingestInboundWebhookMessage,
	ingestWebLeadFromWebhook,
	markChannelDisconnectedByExternalId,
	releaseZernioWebhookEvent,
	tryClaimZernioWebhookEvent,
	updateAdCampaignStatusByExternalId,
	updateContentPostByExternalId,
	updateMessageDeliveryStatus
} from '$lib/server/crm/repository';
import { getRequestId, logEvent } from '$lib/server/observability';
import {
	enqueueAiDebounceJob,
	enqueueCommentAiJob,
	enqueueReviewAiJob
} from '$lib/server/queue/producer';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const startedAt = Date.now();
	const requestId = locals?.requestId || getRequestId(request);
	// Leer raw body ANTES de cualquier parseo JSON para verificar HMAC sobre bytes exactos (AGENTS.md §2).
	const rawBody = await request.text();
	const signature = extractZernioSignatureHeader(request.headers);
	const webhookSecret = getZernioWebhookSecret();
	const liveMode = isZernioConfigured();

	if (liveMode && !webhookSecret) {
		logEvent('error', 'webhook.zernio.misconfigured', { requestId });
		return json(
			{ error: 'ZERNIO_WEBHOOK_SECRET no configurado en el servidor' },
			{ status: 503 }
		);
	}

	if (!webhookSecret && !signature && !rawBody) {
		return json({ error: 'Firma X-Zernio-Signature requerida' }, { status: 401 });
	}

	let event: NormalizedWebhookEvent;
	try {
		event = await getChannelProvider().verifyAndParseWebhook(
			request,
			rawBody || '{}',
			webhookSecret ?? ''
		);
	} catch (err) {
		if (err instanceof WebhookSignatureError) {
			logEvent('warn', 'webhook.zernio.invalid_signature', { requestId });
			return json({ error: err.message }, { status: 401 });
		}
		logEvent('warn', 'webhook.zernio.invalid_payload', { requestId, error: err });
		return json(
			{ error: err instanceof Error ? err.message : 'Payload de webhook inválido' },
			{ status: 400 }
		);
	}

	if (event.type === 'webhook.test') {
		logEvent('info', 'webhook.zernio.test', {
			requestId,
			durationMs: Date.now() - startedAt,
			mode: liveMode ? 'zernio' : 'mock'
		});
		return json({
			received: true,
			ok: true,
			type: 'webhook.test',
			mode: liveMode ? 'zernio' : 'mock'
		});
	}

	const eventId = event.eventId || request.headers.get('x-zernio-event-id') || '';
	if (eventId) {
		const claimed = await tryClaimZernioWebhookEvent(
			eventId,
			event.type,
			event.externalAccountId
		);
		if (!claimed) {
			return json({ received: true, deduplicated: true, type: event.type });
		}
	}

	try {
		if (event.type === 'message.received') {
			const ingested = await ingestInboundWebhookMessage({
				externalAccountId: event.externalAccountId,
				externalMessageId: event.externalMessageId,
				externalThreadId: event.externalThreadId,
				senderExternalId: event.senderExternalId,
				senderName: event.senderName,
				senderHandle: event.senderHandle,
				body: event.body ?? ''
			});

			// Un mensaje existente puede venir de un intento que falló al encolar.
			// Reencolar es seguro: el lease y last_processed_inbound_message_id
			// del procesador impiden responder otra vez a un mensaje ya procesado.
			if (ingested) {
				await enqueueAiDebounceJob(
					{
						organizationId: ingested.organizationId,
						conversationId: ingested.conversationId,
						messageId: ingested.messageId,
						...(event.attachments && event.attachments.length > 0
							? { rawAttachments: event.attachments }
							: {})
					},
					{ platform }
				);
			}
		} else if (event.type === 'message.echo') {
			await ingestExternalEchoMessage({
				externalAccountId: event.externalAccountId,
				externalMessageId: event.externalMessageId,
				externalThreadId: event.externalThreadId,
				senderExternalId: event.senderExternalId,
				senderName: event.senderName,
				senderHandle: event.senderHandle,
				body: event.body ?? ''
			});
		} else if (event.type === 'message.status' && event.externalMessageId && event.status) {
			await updateMessageDeliveryStatus({
				externalAccountId: event.externalAccountId,
				externalMessageId: event.externalMessageId,
				status: event.status,
				errorCode: event.errorCode,
				errorDetail: event.errorDetail
			});
		} else if (event.type === 'account.disconnected') {
			await markChannelDisconnectedByExternalId({
				externalAccountId: event.externalAccountId,
				reason: event.disconnectionReason,
				disconnectionType: event.disconnectionType,
				gracePeriodEndsAt: event.gracePeriodEndsAt
			});
		} else if (event.type === 'post.status' && event.externalPostId && event.postStatus) {
			await updateContentPostByExternalId({
				externalPostId: event.externalPostId,
				externalAccountId: event.externalAccountId,
				status: event.postStatus,
				publishedAt: event.publishedAt,
				publishError: event.errorDetail ?? null
			});
		} else if (event.type === 'campaign.status' && event.externalCampaignId && event.campaignStatus) {
			await updateAdCampaignStatusByExternalId({
				externalCampaignId: event.externalCampaignId,
				externalAccountId: event.externalAccountId,
				status: event.campaignStatus
			});
		} else if (event.type === 'referral.received') {
			await attributeConversationFromReferral({
				externalAccountId: event.externalAccountId,
				externalThreadId: event.externalThreadId,
				referralAdId: event.referralAdId,
				referralPostId: event.referralPostId,
				referralTitle: event.referralTitle,
				referralCtwaClid: event.referralCtwaClid,
				referralSourceUrl: event.referralSourceUrl
			});
		} else if (event.type === 'lead.received') {
			await ingestWebLeadFromWebhook({
				profileId: event.profileId,
				email: event.leadEmail,
				phone: event.leadPhone,
				name: event.leadName,
				sourceUrl: event.leadSourceUrl,
				visitorId: event.leadVisitorId,
				clickIds: event.leadClickIds,
				utm: event.leadUtm
			});
		} else if (
			event.type === 'comment.received' &&
			!event.isOwnAccount &&
			event.externalCommentId
		) {
			const commentPlatform =
				event.platform === 'instagram' ||
				event.platform === 'facebook' ||
				event.platform === 'tiktok' ||
				event.platform === 'youtube' ||
				event.platform === 'linkedin'
					? event.platform
					: 'instagram';
			const commentResult = await ingestInboundComment({
				externalAccountId: event.externalAccountId,
				externalCommentId: event.externalCommentId,
				externalPostId: event.externalPostId,
				platform: commentPlatform,
				authorName: event.authorName ?? 'Cliente',
				authorHandle: event.authorHandle ?? '',
				body: event.body ?? ''
			});
			let handledByStaticAutomation = false;
			if (
				commentResult &&
				!commentResult.deduplicated &&
				event.externalPostId &&
				(commentPlatform === 'instagram' || commentPlatform === 'facebook')
			) {
				try {
					const matchedRule = await findMatchingCommentAutomation({
						organizationId: commentResult.organizationId,
						externalAccountId: event.externalAccountId,
						externalPostId: event.externalPostId,
						commentBody: event.body ?? ''
					});
					if (matchedRule) {
						handledByStaticAutomation = true;
						const provider = getChannelProvider();
						await provider.sendPrivateReplyToComment({
							externalAccountId: event.externalAccountId,
							externalPostId: event.externalPostId,
							externalCommentId: event.externalCommentId,
							message: matchedRule.dm_message,
							buttons: matchedRule.dm_buttons.map((b) => ({
								type: 'url' as const,
								title: b.title,
								url: b.url
							}))
						});
						if (matchedRule.public_reply.trim()) {
							await provider
								.replyToComment({
									externalAccountId: event.externalAccountId,
									externalPostId: event.externalPostId,
									externalCommentId: event.externalCommentId,
									message: matchedRule.public_reply,
									idempotencyKey: `cmt-auto-${matchedRule.id}-${event.externalCommentId}`
								})
								.catch(() => {});
						}
						await incrementCommentAutomationTrigger(commentResult.organizationId, matchedRule.id);
					}
				} catch (autoErr) {
					logEvent('warn', 'webhook.zernio.comment_automation_failed', {
						requestId,
						externalAccountId: event.externalAccountId,
						externalCommentId: event.externalCommentId,
						error: autoErr instanceof Error ? autoErr.message : String(autoErr)
					});
				}
			}
			if (commentResult && !commentResult.deduplicated && !handledByStaticAutomation) {
				await enqueueCommentAiJob(
					{
						type: 'comment_ai_reply',
						organizationId: commentResult.organizationId,
						commentId: commentResult.id
					},
					{ platform }
				);
			}
		} else if (event.type === 'review.new' && event.externalReviewId) {
			const reviewResult = await ingestInboundReview({
				externalAccountId: event.externalAccountId,
				externalReviewId: event.externalReviewId,
				providerPlatform: event.platform === 'facebook' ? 'facebook' : 'google',
				authorName: event.authorName ?? 'Cliente',
				rating: event.rating ?? 5,
				body: event.body ?? ''
			});
			if (reviewResult && !reviewResult.deduplicated) {
				await enqueueReviewAiJob(
					{
						type: 'review_ai_reply',
						organizationId: reviewResult.organizationId,
						reviewId: reviewResult.id
					},
					{ platform }
				);
			}
		}
	} catch (err) {
		if (eventId) {
			await releaseZernioWebhookEvent(eventId, event.externalAccountId).catch(() => {});
		}
		logEvent('error', 'webhook.zernio.failed', {
			requestId,
			eventId,
			eventType: event.type,
			durationMs: Date.now() - startedAt,
			error: err
		});
		return json({ error: 'Error procesando webhook de Zernio' }, { status: 500 });
	}

	logEvent('info', 'webhook.zernio.processed', {
		requestId,
		eventId,
		eventType: event.type,
		durationMs: Date.now() - startedAt,
		mode: liveMode ? 'zernio' : 'mock'
	});

	return json({
		received: true,
		type: event.type,
		mode: liveMode ? 'zernio' : 'mock'
	});
};
