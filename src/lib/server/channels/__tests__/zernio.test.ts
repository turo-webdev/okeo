import type Zernio from '@zernio/node';
import { ZernioApiError } from '@zernio/node';
import { describe, expect, it, vi } from 'vitest';
import { MockChannelProvider } from '../mock';
import { signOAuthState, verifyOAuthState } from '../state';
import {
	normalizeZernioWebhookPayload,
	toSupportedPlatform,
	verifyZernioHmacSignature
} from '../webhook';
import { ZernioChannelProvider } from '../zernio';
import { sendMessageSchema } from '$lib/validation/schemas';
import {
	getWorkspaceSnapshot,
	ingestExternalEchoMessage,
	ingestInboundWebhookMessage,
	updateMessageDeliveryStatus,
	upsertConnectedChannel
} from '$lib/server/crm/repository';

async function computeHmacHex(rawBody: string, secret: string): Promise<string> {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		enc.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
	return Array.from(new Uint8Array(sig))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

describe('Zernio webhook HMAC verification', () => {
	const secret = 'whsec_test_secret_12345';
	const body = JSON.stringify({ id: 'evt_1', event: 'message.received', test: true });

	it('accepts valid HMAC-SHA256 hex digest and sha256= prefixed digest', async () => {
		const digest = await computeHmacHex(body, secret);
		expect(await verifyZernioHmacSignature(body, digest, secret)).toBe(true);
		expect(await verifyZernioHmacSignature(body, `sha256=${digest}`, secret)).toBe(true);
	});

	it('rejects altered body, wrong secret, and missing or malformed signatures', async () => {
		const digest = await computeHmacHex(body, secret);
		expect(await verifyZernioHmacSignature(`${body} `, digest, secret)).toBe(false);
		expect(await verifyZernioHmacSignature(body, digest, 'wrong_secret')).toBe(false);
		expect(await verifyZernioHmacSignature(body, null, secret)).toBe(false);
		expect(await verifyZernioHmacSignature(body, 'not-hex', secret)).toBe(false);
	});
});

describe('OAuth state signing and verification', () => {
	const secret = 'oauth_state_secret_test';

	it('round-trips a signed payload with channelId', async () => {
		const token = await signOAuthState(
			{
				organizationId: 'org_wunderside',
				userId: 'usr_arturo',
				platform: 'facebook',
				channelId: 'ch_ws_fb',
				nonce: 'nonce-1',
				exp: Date.now() + 60_000
			},
			secret
		);
		const verified = await verifyOAuthState(token, secret);
		expect(verified).not.toBeNull();
		expect(verified?.organizationId).toBe('org_wunderside');
		expect(verified?.channelId).toBe('ch_ws_fb');
		expect(verified?.platform).toBe('facebook');
	});

	it('returns null for expired or tampered state tokens', async () => {
		const expired = await signOAuthState(
			{
				organizationId: 'org_wunderside',
				userId: 'usr_arturo',
				platform: 'whatsapp',
				nonce: 'nonce-2',
				exp: Date.now() - 1000
			},
			secret
		);
		expect(await verifyOAuthState(expired, secret)).toBeNull();

		const valid = await signOAuthState(
			{
				organizationId: 'org_wunderside',
				userId: 'usr_arturo',
				platform: 'whatsapp',
				nonce: 'nonce-3',
				exp: Date.now() + 60_000
			},
			secret
		);
		const [data, sig] = valid.split('.');
		expect(await verifyOAuthState(`${data}x.${sig}`, secret)).toBeNull();
		expect(await verifyOAuthState(valid, 'different-secret')).toBeNull();
	});
});

describe('Zernio webhook payload normalization', () => {
	it('normalizes message.received payload using Zernio SDK shape', () => {
		const normalized = normalizeZernioWebhookPayload('message.received', 'evt_hdr_1', {
			id: 'evt_msg_1',
			event: 'message.received',
			account: {
				id: 'acc_ws_wa',
				accountId: 'acc_ws_wa',
				profileId: 'prof_1',
				platform: 'whatsapp',
				username: '+525512345678'
			},
			conversation: {
				id: 'thr_zernio_99',
				platformConversationId: 'wa_thread_99',
				participantId: 'bsuid_123',
				participantName: 'Carla Gómez',
				status: 'active'
			},
			message: {
				id: 'zmsg_1',
				conversationId: 'thr_zernio_99',
				platform: 'whatsapp',
				platformMessageId: 'wamid.123',
				direction: 'incoming',
				text: 'Hola, ¿tienen disponibilidad?',
				attachments: [],
				sender: {
					id: '525599998888',
					businessScopedUserId: 'bsuid_123',
					name: 'Carla Gómez',
					phoneNumber: '+525599998888'
				}
			}
		});

		expect(normalized).toMatchObject({
			eventId: 'evt_msg_1',
			type: 'message.received',
			externalAccountId: 'acc_ws_wa',
			profileId: 'prof_1',
			platform: 'whatsapp',
			externalMessageId: 'wamid.123',
			externalThreadId: 'thr_zernio_99',
			senderExternalId: 'bsuid_123',
			senderName: 'Carla Gómez',
			senderHandle: '+525599998888',
			body: 'Hola, ¿tienen disponibilidad?'
		});
	});

	it('normalizes message.sent into message.echo reading customer identity from conversation', () => {
		const normalized = normalizeZernioWebhookPayload('message.sent', 'evt_echo_1', {
			id: 'evt_echo_1',
			event: 'message.sent',
			account: {
				id: 'acc_ws_wa',
				platform: 'whatsapp',
				username: 'Business'
			},
			conversation: {
				id: 'thr_ana_wa',
				platformConversationId: 'wa_ana',
				participantId: 'wa_525522018810',
				participantName: 'Ana Torres',
				participantUsername: '+52 55 2201 8810'
			},
			message: {
				id: 'zmsg_echo_1',
				conversationId: 'thr_ana_wa',
				platform: 'whatsapp',
				platformMessageId: 'wamid.echo.1',
				direction: 'outgoing',
				text: 'Te atiendo directo desde el teléfono',
				sender: {
					id: 'acc_ws_wa',
					name: 'Mi Negocio'
				}
			}
		});

		expect(normalized).toMatchObject({
			type: 'message.echo',
			externalAccountId: 'acc_ws_wa',
			externalThreadId: 'thr_ana_wa',
			externalMessageId: 'wamid.echo.1',
			senderExternalId: 'wa_525522018810',
			senderName: 'Ana Torres',
			body: 'Te atiendo directo desde el teléfono'
		});
	});

	it('normalizes delivery status and account.disconnected events', () => {
		const statusEvt = normalizeZernioWebhookPayload('message.failed', null, {
			id: 'evt_fail_1',
			event: 'message.failed',
			account: { id: 'acc_ws_wa', platform: 'whatsapp' },
			conversation: { id: 'thr_ana_wa' },
			message: { id: 'm1', platformMessageId: 'wamid.999' },
			error: { code: 131026, explanation: 'Recipient opted out' }
		});
		expect(statusEvt).toMatchObject({
			type: 'message.status',
			status: 'failed',
			externalMessageId: 'wamid.999',
			errorCode: '131026',
			errorDetail: 'Recipient opted out'
		});

		const discEvt = normalizeZernioWebhookPayload('account.disconnected', null, {
			id: 'evt_disc_1',
			event: 'account.disconnected',
			account: {
				accountId: 'acc_ws_ig',
				profileId: 'prof_ws',
				platform: 'instagram',
				disconnectionType: 'unintentional',
				reason: 'Token expired'
			}
		});
		expect(discEvt).toMatchObject({
			type: 'account.disconnected',
			externalAccountId: 'acc_ws_ig',
			disconnectionType: 'unintentional',
			disconnectionReason: 'Token expired'
		});

		const commentEvt = normalizeZernioWebhookPayload('comment.received', 'evt_cmt_1', {
			id: 'evt_cmt_1',
			event: 'comment.received',
			account: { id: 'acc_ws_ig', platform: 'instagram' },
			comment: {
				id: 'zcmt_1',
				postId: 'zpost_1',
				text: '¿Tienen disponible en rojo?',
				author: { name: 'Sofía', username: 'sofi_mx', isOwner: false }
			}
		});
		expect(commentEvt).toMatchObject({
			type: 'comment.received',
			externalAccountId: 'acc_ws_ig',
			platform: 'instagram',
			externalCommentId: 'zcmt_1',
			externalPostId: 'zpost_1',
			authorName: 'Sofía',
			authorHandle: 'sofi_mx',
			body: '¿Tienen disponible en rojo?',
			isOwnAccount: false
		});

		const ownCommentEvt = normalizeZernioWebhookPayload('comment.received', 'evt_cmt_own', {
			id: 'evt_cmt_own',
			event: 'comment.received',
			account: { id: 'acc_ws_ig', platform: 'instagram' },
			comment: {
				id: 'zcmt_2',
				text: '¡Claro!',
				from: { isOwner: true }
			}
		});
		expect(ownCommentEvt).toMatchObject({
			type: 'comment.received',
			isOwnAccount: true
		});

		const reviewEvt = normalizeZernioWebhookPayload('review.new', 'evt_rev_1', {
			id: 'evt_rev_1',
			event: 'review.new',
			account: { id: 'acc_ws_gbp', platform: 'googlebusiness' },
			review: {
				id: 'zrev_1',
				rating: 5,
				text: 'Excelente servicio al cliente',
				reviewer: { name: 'Carlos Pérez' }
			}
		});
		expect(reviewEvt).toMatchObject({
			type: 'review.new',
			externalAccountId: 'acc_ws_gbp',
			platform: 'googlebusiness',
			externalReviewId: 'zrev_1',
			rating: 5,
			authorName: 'Carlos Pérez',
			body: 'Excelente servicio al cliente'
		});

		const unknownEvt = normalizeZernioWebhookPayload('call.received', null, {
			id: 'evt_other',
			event: 'call.received',
			account: { id: 'acc_ws_ig' }
		});
		expect(unknownEvt.type).toBe('ignored');
	});

	it('normalizes audio, image, and file attachments on inbound messages', () => {
		const mediaEvt = normalizeZernioWebhookPayload('message.received', 'evt_media_1', {
			id: 'evt_media_1',
			event: 'message.received',
			account: { id: 'acc_ws_wa', platform: 'whatsapp' },
			conversation: { id: 'thr_ana_wa', participantId: 'wa_525522018810' },
			message: {
				id: 'zmsg_media_1',
				direction: 'incoming',
				attachments: [
					{
						type: 'voice',
						url: 'https://cdn.example.com/audio.ogg',
						mimeType: 'audio/ogg',
						size: 4096
					},
					{
						type: 'photo',
						mediaUrl: 'https://cdn.example.com/pic.jpg',
						mimeType: 'image/jpeg'
					}
				]
			}
		});

		expect(mediaEvt.body).toBe('[Archivo adjunto]');
		expect(mediaEvt.attachments).toEqual([
			{
				url: 'https://cdn.example.com/audio.ogg',
				mimeType: 'audio/ogg',
				sizeBytes: 4096,
				kind: 'audio'
			},
			{
				url: 'https://cdn.example.com/pic.jpg',
				mimeType: 'image/jpeg',
				kind: 'image'
			}
		]);
	});
});

describe('Multi-tenant Zernio repository behaviors', () => {
	it('deduplicates inbound webhook messages with identical externalMessageId', async () => {
		const first = await ingestInboundWebhookMessage({
			externalAccountId: 'acc_ws_wa',
			externalMessageId: 'wamid_unique_test_1',
			externalThreadId: 'thr_ana_wa',
			body: 'Primer mensaje de prueba'
		});
		expect(first).not.toBeNull();
		expect(first?.deduplicated).toBe(false);

		const second = await ingestInboundWebhookMessage({
			externalAccountId: 'acc_ws_wa',
			externalMessageId: 'wamid_unique_test_1',
			externalThreadId: 'thr_ana_wa',
			body: 'Primer mensaje de prueba'
		});
		expect(second?.deduplicated).toBe(true);
		expect(second?.messageId).toBe(first?.messageId);

		const updated = await updateMessageDeliveryStatus({
			externalAccountId: 'acc_ws_wa',
			externalMessageId: 'wamid_unique_test_1',
			status: 'read'
		});
		expect(updated).toBe(true);
	});

	it('pauses AI immediately when an external human echo arrives', async () => {
		const beforeSnapshot = await getWorkspaceSnapshot('org_wunderside');
		const before = beforeSnapshot?.conversations.find((c) => c.id === 'conv_ana');
		expect(before?.ai_paused).toBe(false);

		const ok = await ingestExternalEchoMessage({
			externalAccountId: 'acc_ws_wa',
			externalMessageId: 'wamid_ext_echo_1',
			externalThreadId: 'thr_ana_wa',
			body: 'Hola Ana, te escribo desde WhatsApp Business'
		});
		expect(ok).toBe(true);

		const afterSnapshot = await getWorkspaceSnapshot('org_wunderside');
		const after = afterSnapshot?.conversations.find((c) => c.id === 'conv_ana');
		expect(after?.ai_paused).toBe(true);
		expect(after?.ai_handoff_reason).toContain('app externa');
	});

	it('prevents attaching an externalAccountId already owned by another workspace', async () => {
		const collision = await upsertConnectedChannel({
			organizationId: 'org_cafe_terral',
			platform: 'whatsapp',
			externalAccountId: 'acc_ws_wa',
			displayName: 'WhatsApp',
			handleOrPhone: '+52 55 1234 5678'
		});

		expect(collision).toMatchObject({
			ok: false,
			code: 'ACCOUNT_IN_OTHER_ORG'
		});
	});

	it('validates outbound text-only, attachment-only, and rejects empty messages without attachment', async () => {
		expect(
			sendMessageSchema.safeParse({
				organizationId: 'org_wunderside',
				conversationId: 'conv_ana',
				body: '   '
			}).success
		).toBe(false);

		expect(
			sendMessageSchema.safeParse({
				organizationId: 'org_wunderside',
				conversationId: 'conv_ana',
				body: 'Hola Ana'
			}).success
		).toBe(true);

		const attOnly = sendMessageSchema.safeParse({
			organizationId: 'org_wunderside',
			conversationId: 'conv_ana',
			body: '',
			attachment: {
				storage_path: 'org_wunderside/conv_ana/catalogo.pdf',
				mime_type: 'application/pdf',
				file_name: 'catalogo.pdf',
				size_bytes: 2048,
				kind: 'file'
			}
		});
		expect(attOnly.success).toBe(true);

		const provider = new MockChannelProvider();
		const sent = await provider.sendMessage({
			externalAccountId: 'acc_ws_wa',
			externalThreadId: 'thr_ana_wa',
			platform: 'whatsapp',
			body: '',
			attachmentUrl: 'https://storage.example.com/signed.pdf',
			attachmentType: 'file',
			attachmentName: 'catalogo.pdf',
			idempotencyKey: 'idem_1'
		});
		expect(sent.externalMessageId).toContain('msg_mock_whatsapp_');
	});

	it('normalizes post, campaign, and referral webhooks from Zernio', () => {
		const postPub = normalizeZernioWebhookPayload('post.published', null, {
			id: 'evt_post_pub',
			event: 'post.published',
			post: {
				id: 'zpost_123',
				status: 'published',
				publishedAt: '2026-11-30T15:00:00.000Z',
				platforms: [{ platform: 'instagram', accountId: 'acc_ws_ig', status: 'published' }]
			}
		});
		expect(postPub).toMatchObject({
			type: 'post.status',
			externalPostId: 'zpost_123',
			postStatus: 'published',
			externalAccountId: 'acc_ws_ig',
			platform: 'instagram',
			publishedAt: '2026-11-30T15:00:00.000Z'
		});

		const postFail = normalizeZernioWebhookPayload('post.failed', null, {
			id: 'evt_post_fail',
			event: 'post.failed',
			post: {
				id: 'zpost_456',
				status: 'failed',
				platforms: [
					{
						platform: 'facebook',
						accountId: 'acc_ws_fb',
						status: 'failed',
						error: 'Token expired'
					}
				]
			}
		});
		expect(postFail).toMatchObject({
			type: 'post.status',
			externalPostId: 'zpost_456',
			postStatus: 'failed',
			errorDetail: 'Token expired'
		});

		const campChanged = normalizeZernioWebhookPayload('campaign.status_changed', null, {
			id: 'evt_camp_1',
			event: 'campaign.status_changed',
			account: { accountId: 'acc_ws_ig', platform: 'instagram' },
			campaign: { platformCampaignId: 'camp_meta_77', name: 'Promo' },
			status: { previous: 'ACTIVE', current: 'PAUSED' }
		});
		expect(campChanged).toMatchObject({
			type: 'campaign.status',
			externalCampaignId: 'camp_meta_77',
			campaignStatus: 'paused'
		});

		const referral = normalizeZernioWebhookPayload('referral.received', null, {
			id: 'evt_ref_1',
			event: 'referral.received',
			account: { accountId: 'acc_ws_ig', platform: 'instagram' },
			conversation: { id: 'thr_ref_1' },
			referral: {
				ad_id: 'ad_meta_99',
				ads_context_data: {
					ad_title: 'Promo Otoño',
					post_id: 'ig_post_1'
				}
			}
		});
		expect(referral).toMatchObject({
			type: 'referral.received',
			externalAccountId: 'acc_ws_ig',
			externalThreadId: 'thr_ref_1',
			referralAdId: 'ad_meta_99',
			referralPostId: 'ig_post_1',
			referralTitle: 'Promo Otoño'
		});
	});

	it('supports Content and Ads lifecycle methods on MockChannelProvider', async () => {
		const provider = new MockChannelProvider();

		const presign = await provider.getMediaPresignedUrl({
			filename: 'promo.png',
			contentType: 'image/png',
			size: 1024
		});
		expect(presign.uploadUrl).toContain('promo.png');
		expect(presign.publicUrl).toContain('promo.png');

		const createdPost = await provider.createPost({
			title: 'Lanzamiento',
			content: 'Hola mundo',
			platform: 'instagram',
			externalAccountId: 'acc_ws_ig',
			mediaUrls: [presign.publicUrl],
			status: 'scheduled',
			scheduledAt: '2026-12-05T10:00:00.000Z'
		});
		expect(createdPost.externalPostId).toContain('post_mock_instagram_');
		expect(createdPost.status).toBe('scheduled');

		const updatedPost = await provider.updatePost({
			externalPostId: createdPost.externalPostId,
			status: 'published'
		});
		expect(updatedPost.status).toBe('published');
		expect(updatedPost.publishedAt).not.toBeNull();

		await expect(provider.deletePost(createdPost.externalPostId)).resolves.toBeUndefined();
		expect(await provider.listPosts({ profileId: 'prof_1' })).toEqual([]);

		const adAccounts = await provider.listAdAccounts({
			externalAccountId: 'acc_ws_ig',
			platform: 'instagram'
		});
		expect(adAccounts[0]?.adAccountId).toBe('act_mock_okeo');

		const boosted = await provider.boostPost({
			externalPostId: createdPost.externalPostId,
			externalAccountId: 'acc_ws_ig',
			adAccountId: 'act_mock_okeo',
			name: 'Boost IG',
			platform: 'instagram',
			objective: 'messages',
			dailyBudgetAmount: 150,
			currency: 'MXN',
			durationDays: 7,
			status: 'active'
		});
		expect(boosted.externalCampaignId).toContain('camp_mock_');
		expect(boosted.externalAdId).toContain('ad_mock_');

		const standalone = await provider.createStandaloneAd({
			externalAccountId: 'acc_ws_fb',
			adAccountId: 'act_mock_okeo',
			name: 'Ad FB',
			headline: 'Título',
			body: 'Texto',
			imageUrl: presign.publicUrl,
			platform: 'facebook',
			objective: 'traffic',
			dailyBudgetAmount: 200,
			currency: 'MXN',
			durationDays: 5,
			linkUrl: 'https://okeo.ai',
			status: 'paused'
		});
		expect(standalone.status).toBe('paused');

		const toggled = await provider.updateAdCampaignStatus({
			externalCampaignId: boosted.externalCampaignId,
			platform: 'instagram',
			status: 'paused'
		});
		expect(toggled.status).toBe('paused');
		expect(await provider.listAdCampaigns({ externalAccountId: 'acc_ws_ig' })).toEqual([]);
	});

	it('maps ZernioChannelProvider payloads for createPost, boostPost, status toggle, and 404 deletePost', async () => {
		const createPostSpy = vi.fn().mockResolvedValue({
			data: {
				post: {
					_id: 'zpost_live_1',
					status: 'published'
				}
			}
		});
		const deletePostSpy = vi.fn().mockRejectedValue(new ZernioApiError('Not found', 404));
		const boostPostSpy = vi.fn().mockResolvedValue({
			data: {
				ad: {
					_id: 'zad_live_1',
					platformCampaignId: 'camp_meta_live_1',
					platformAdId: 'ad_meta_live_1',
					platformAdAccountId: 'act_999',
					status: 'active'
				}
			}
		});
		const updateStatusSpy = vi.fn().mockResolvedValue({
			data: { status: 'paused' }
		});

		const fakeSdk = {
			posts: {
				createPost: createPostSpy,
				deletePost: deletePostSpy
			},
			adcampaigns: {
				boostPost: boostPostSpy,
				updateAdCampaignStatus: updateStatusSpy
			}
		} as unknown as Zernio;

		const provider = new ZernioChannelProvider('zrn_test_key', fakeSdk);

		const created = await provider.createPost({
			title: 'Mi video',
			content: 'Mira esto',
			platform: 'instagram',
			externalAccountId: 'acc_real_ig',
			mediaUrls: ['https://cdn.example.com/reel.mp4'],
			status: 'published',
			timezone: 'America/Mexico_City',
			idempotencyKey: 'idem_post_1'
		});
		expect(created.externalPostId).toBe('zpost_live_1');
		expect(createPostSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				headers: { 'Idempotency-Key': 'idem_post_1' },
				body: expect.objectContaining({
					publishNow: true,
					mediaItems: [{ type: 'video', url: 'https://cdn.example.com/reel.mp4' }],
					platforms: [{ platform: 'instagram', accountId: 'acc_real_ig' }]
				})
			})
		);

		const igBoost = await provider.boostPost({
			externalPostId: 'zpost_live_1',
			externalAccountId: 'acc_real_ig',
			adAccountId: 'act_999',
			name: 'Promo Mensajes IG',
			platform: 'instagram',
			objective: 'messages',
			dailyBudgetAmount: 250,
			currency: 'MXN',
			durationDays: 10,
			countryCode: 'MX',
			status: 'active',
			idempotencyKey: 'idem_boost_ig'
		});
		expect(igBoost).toMatchObject({
			externalCampaignId: 'camp_meta_live_1',
			externalAdId: 'ad_meta_live_1',
			externalAdAccountId: 'act_999',
			status: 'active'
		});
		expect(boostPostSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				body: expect.objectContaining({
					goal: 'engagement',
					callToAction: 'INSTAGRAM_MESSAGE',
					destinationType: 'INSTAGRAM_DIRECT',
					targeting: { countries: ['MX'] }
				})
			})
		);

		await provider.boostPost({
			externalPostId: 'zpost_live_2',
			externalAccountId: 'acc_real_fb',
			adAccountId: 'act_999',
			name: 'Promo Mensajes FB',
			platform: 'facebook',
			objective: 'messages',
			dailyBudgetAmount: 180,
			currency: 'MXN',
			durationDays: 7,
			status: 'paused'
		});
		expect(boostPostSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				body: expect.objectContaining({
					callToAction: 'MESSAGE_PAGE',
					destinationType: 'MESSENGER',
					status: 'PAUSED'
				})
			})
		);

		const statusRes = await provider.updateAdCampaignStatus({
			externalCampaignId: 'camp_meta_live_1',
			platform: 'instagram',
			status: 'paused',
			idempotencyKey: 'idem_toggle_1'
		});
		expect(statusRes).toEqual({ status: 'paused' });
		expect(updateStatusSpy).toHaveBeenCalledWith({
			path: { campaignId: 'camp_meta_live_1' },
			headers: { 'Idempotency-Key': 'idem_toggle_1' },
			body: { status: 'paused', platform: 'instagram' }
		});

		await expect(provider.deletePost('zpost_missing')).resolves.toBeUndefined();
		deletePostSpy.mockRejectedValueOnce(new ZernioApiError('Invalid postId format', 400));
		await expect(provider.deletePost('17987654321098765')).resolves.toBeUndefined();
	});

	it('maps ZernioChannelProvider and MockChannelProvider comment & review operations', async () => {
		const mockProvider = new MockChannelProvider();
		const mockReply = await mockProvider.replyToComment({
			externalAccountId: 'acc_ws_ig',
			externalPostId: 'zpost_1',
			externalCommentId: 'zcmt_1',
			message: 'Gracias por escribir'
		});
		expect(mockReply.replyCommentId).toContain('cmt_reply_mock');

		const mockDm = await mockProvider.sendPrivateReplyToComment({
			externalAccountId: 'acc_ws_ig',
			externalPostId: 'zpost_1',
			externalCommentId: 'zcmt_1',
			message: 'Te escribo por DM'
		});
		expect(mockDm.externalMessageId).toContain('dm_cmt_mock');

		const mockRev = await mockProvider.replyToReview({
			externalAccountId: 'acc_ws_gbp',
			externalReviewId: 'zrev_1',
			message: '¡Muchas gracias!'
		});
		expect(mockRev.replyId).toContain('rev_reply_mock');
		expect(await mockProvider.listComments({ profileId: 'prof_1' })).toEqual([]);
		expect(await mockProvider.listReviews({ profileId: 'prof_1' })).toEqual([]);

		const replyCommentSpy = vi.fn().mockResolvedValue({
			data: { data: { commentId: 'zcmt_reply_live_1' } }
		});
		const privateReplySpy = vi.fn().mockResolvedValue({
			data: { messageId: 'zdm_live_1' }
		});
		const listReviewsSpy = vi.fn().mockResolvedValue({
			data: {
				data: [
					{
						id: 'zrev_live_1',
						accountId: 'acc_gbp_1',
						platform: 'googlebusiness',
						rating: 4,
						text: 'Muy buen café',
						reviewer: { name: 'Ana' },
						created: '2026-12-01T10:00:00.000Z'
					}
				]
			}
		});
		const replyReviewSpy = vi.fn().mockResolvedValue({
			data: { reply: { id: 'zrev_reply_live_1' } }
		});

		const fakeSdk = {
			comments: {
				replyToInboxPost: replyCommentSpy,
				sendPrivateReplyToComment: privateReplySpy,
				listInboxComments: vi.fn().mockResolvedValue({ data: { data: [] } })
			},
			reviews: {
				listInboxReviews: listReviewsSpy,
				replyToInboxReview: replyReviewSpy
			}
		} as unknown as Zernio;

		const liveProvider = new ZernioChannelProvider('zrn_test_key', fakeSdk);

		const cmtRes = await liveProvider.replyToComment({
			externalAccountId: 'acc_ig_1',
			externalPostId: 'zpost_1',
			externalCommentId: 'zcmt_1',
			message: 'Con gusto te atendemos'
		});
		expect(cmtRes).toEqual({ replyCommentId: 'zcmt_reply_live_1' });
		expect(replyCommentSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { postId: 'zpost_1' },
				body: { accountId: 'acc_ig_1', commentId: 'zcmt_1', message: 'Con gusto te atendemos' }
			})
		);

		const dmRes = await liveProvider.sendPrivateReplyToComment({
			externalAccountId: 'acc_ig_1',
			externalPostId: 'zpost_1',
			externalCommentId: 'zcmt_1',
			message: 'Hola por privado'
		});
		expect(dmRes).toEqual({ externalMessageId: 'zdm_live_1' });

		const reviews = await liveProvider.listReviews({ profileId: 'prof_1' });
		expect(reviews).toHaveLength(1);
		expect(reviews[0]).toMatchObject({
			externalReviewId: 'zrev_live_1',
			providerPlatform: 'google',
			authorName: 'Ana',
			rating: 4
		});

		const revReplyRes = await liveProvider.replyToReview({
			externalAccountId: 'acc_gbp_1',
			externalReviewId: 'zrev_live_1',
			message: '¡Te esperamos pronto!'
		});
		expect(revReplyRes).toEqual({ replyId: 'zrev_reply_live_1' });
	});

	it('formats Zernio 429 rate-limit and 401 auth errors cleanly in Spanish without leaking provider brand', async () => {
		const listPosts429 = vi
			.fn()
			.mockRejectedValue(new ZernioApiError('Too many requests', 429));
		const provider429 = new ZernioChannelProvider('zrn_test_key', {
			posts: { listPosts: listPosts429 }
		} as unknown as Zernio);

		try {
			await provider429.listPosts({ profileId: 'prof_1' });
			expect.unreachable('Expected 429 error');
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			expect(msg).toMatch(/límite de solicitudes \(429\)/);
			expect(msg).not.toMatch(/zernio/i);
		}

		const listPosts401 = vi
			.fn()
			.mockRejectedValue(new ZernioApiError('Unauthorized', 401));
		const provider401 = new ZernioChannelProvider('zrn_test_key', {
			posts: { listPosts: listPosts401 }
		} as unknown as Zernio);

		try {
			await provider401.listPosts({ profileId: 'prof_1' });
			expect.unreachable('Expected 401 error');
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			expect(msg).toMatch(/Error de autenticación/);
			expect(msg).not.toMatch(/zernio/i);
		}
	});

	it('syncs native external social posts via syncExternalPosts + source=external and deduplicates against Zernio posts', async () => {
		const listPostsSpy = vi.fn(async (opts?: { query?: Record<string, unknown> }) => {
			const q = opts?.query ?? {};
			if (q.source === 'external' && q.accountId === 'acc_ig_1') {
				return {
					data: {
						posts: [
							{
								platform: 'instagram',
								platformPostId: 'ig_native_already_via_zernio',
								content: 'Ya publicado por Okeo',
								publishedAt: '2026-12-01T10:00:00.000Z',
								thumbnailUrl: 'https://cdn.example.com/dup.jpg'
							},
							{
								platform: 'instagram',
								platformPostId: 'ig_native_only_history',
								content: 'Foto desde historial externo\nSegunda línea',
								publishedAt: '2026-12-02T14:30:00.000Z',
								thumbnailUrl: 'https://cdn.example.com/hist-thumb.jpg'
							},
							{
								platform: 'instagram',
								platformPostId: 'ig_collab_other_owner',
								content: 'Collab ajeno',
								isOwner: false,
								publishedAt: '2026-12-02T16:00:00.000Z'
							}
						]
					}
				};
			}
			if (q.source === 'external' && q.accountId === 'acc_fb_1') {
				return {
					data: {
						posts: [
							{
								platform: 'facebook',
								platformPostId: 'fb_native_1',
								content: 'Post nativo en Facebook',
								publishedAt: '2026-12-03T09:00:00.000Z',
								mediaItems: [{ url: 'https://cdn.example.com/fb-photo.jpg' }]
							}
						]
					}
				};
			}
			return {
				data: {
					posts: [
						{
							_id: 'zpost_1',
							title: 'Post creado en Okeo',
							content: 'Post creado en Okeo',
							status: 'published',
							publishedAt: '2026-12-01T10:00:00.000Z',
							platforms: [
								{
									platform: 'instagram',
									accountId: 'acc_ig_1',
									platformPostId: 'ig_native_already_via_zernio',
									publishedAt: '2026-12-01T10:05:00.000Z'
								}
							],
							mediaItems: [{ url: 'https://cdn.example.com/okeo-post.jpg' }]
						}
					]
				}
			};
		});

		const syncExternalPostsSpy = vi.fn(async (opts?: { body?: { accountId?: string } }) => {
			if (opts?.body?.accountId === 'acc_fb_1') {
				throw new Error('sync-external temporarily unavailable');
			}
			return {
				data: {
					posts: [
						{
							platform: 'instagram',
							platformPostId: 'ig_native_fresh_1',
							content: 'Publicado directo en Instagram\nMás detalles',
							publishedAt: '2026-12-03T08:15:00.000Z',
							mediaType: 'video',
							mediaProductType: 'REELS',
							thumbnailUrl: 'https://cdn.example.com/reel-thumb.jpg',
							mediaItems: [{ mediaUrl: 'https://cdn.example.com/reel.mp4' }]
						}
					]
				}
			};
		});

		const provider = new ZernioChannelProvider('zrn_test_key', {
			posts: { listPosts: listPostsSpy },
			analytics: { syncExternalPosts: syncExternalPostsSpy }
		} as unknown as Zernio);

		const results = await provider.listPosts({
			profileId: 'prof_1',
			accountIds: ['acc_ig_1', 'acc_fb_1', 'acc_mock_demo'],
			includeExternal: true,
			timezone: 'America/Mexico_City',
			limit: 50
		});

		expect(syncExternalPostsSpy).toHaveBeenCalledTimes(2);
		expect(syncExternalPostsSpy).toHaveBeenCalledWith({ body: { accountId: 'acc_ig_1' } });
		expect(syncExternalPostsSpy).toHaveBeenCalledWith({ body: { accountId: 'acc_fb_1' } });

		expect(listPostsSpy).toHaveBeenCalledWith({ query: { profileId: 'prof_1', limit: 50 } });
		expect(listPostsSpy).toHaveBeenCalledWith({
			query: { source: 'external', accountId: 'acc_ig_1', limit: 50 }
		});
		expect(listPostsSpy).toHaveBeenCalledWith({
			query: { source: 'external', accountId: 'acc_fb_1', limit: 50 }
		});

		expect(results.map((p) => p.externalPostId)).toEqual([
			'zpost_1',
			'ig_native_fresh_1',
			'ig_native_only_history',
			'fb_native_1'
		]);

		expect(results[0]).toMatchObject({
			externalPostId: 'zpost_1',
			publishedAt: '2026-12-01T10:05:00.000Z'
		});
		expect(results[1]).toEqual({
			externalPostId: 'ig_native_fresh_1',
			title: 'Publicado directo en Instagram',
			content: 'Publicado directo en Instagram\nMás detalles',
			platform: 'instagram',
			externalAccountId: 'acc_ig_1',
			mediaUrls: ['https://cdn.example.com/reel.mp4'],
			status: 'published',
			scheduledAt: null,
			publishedAt: '2026-12-03T08:15:00.000Z',
			timezone: 'America/Mexico_City'
		});
		expect(results[2]).toEqual({
			externalPostId: 'ig_native_only_history',
			title: 'Foto desde historial externo',
			content: 'Foto desde historial externo\nSegunda línea',
			platform: 'instagram',
			externalAccountId: 'acc_ig_1',
			mediaUrls: ['https://cdn.example.com/hist-thumb.jpg'],
			status: 'published',
			scheduledAt: null,
			publishedAt: '2026-12-02T14:30:00.000Z',
			timezone: 'America/Mexico_City'
		});
		expect(results[3]).toMatchObject({
			externalPostId: 'fb_native_1',
			platform: 'facebook',
			externalAccountId: 'acc_fb_1',
			mediaUrls: ['https://cdn.example.com/fb-photo.jpg'],
			status: 'published'
		});
	});

	it('recognizes all 7 organic + 3 Ads platforms and routes OAuth and standalone Ads calls properly', async () => {
		for (const p of [
			'whatsapp',
			'instagram',
			'facebook',
			'googlebusiness',
			'tiktok',
			'youtube',
			'linkedin',
			'metaads',
			'googleads',
			'tiktokads'
		] as const) {
			expect(toSupportedPlatform(p)).toBe(p);
		}
		expect(toSupportedPlatform('pinterest')).toBeUndefined();

		const getConnectUrlSpy = vi
			.fn()
			.mockResolvedValue({ data: { authUrl: 'https://zernio.test/oauth/organic' } });
		const connectAdsSpy = vi
			.fn()
			.mockResolvedValue({ data: { authUrl: 'https://zernio.test/oauth/ads' } });
		const createAdSpy = vi.fn().mockResolvedValue({
			data: {
				ad: {
					_id: 'ad_ext_g_1',
					platformCampaignId: 'camp_ext_g_1',
					platformAdId: 'ad_ext_g_1',
					platformAdAccountId: 'gads_123',
					status: 'active',
					reviewStatus: null
				}
			}
		});
		const updateCampaignStatusSpy = vi.fn().mockResolvedValue({ data: {} });

		const provider = new ZernioChannelProvider('zrn_test_key', {
			connect: {
				getConnectUrl: getConnectUrlSpy,
				connectAds: connectAdsSpy
			},
			adcampaigns: {
				createStandaloneAd: createAdSpy,
				updateAdCampaignStatus: updateCampaignStatusSpy
			}
		} as unknown as Zernio);

		await provider.getConnectUrl({
			platform: 'tiktok',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_1'
		});
		await provider.getConnectUrl({
			platform: 'youtube',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_2'
		});
		await provider.getConnectUrl({
			platform: 'linkedin',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_3'
		});
		expect(getConnectUrlSpy).toHaveBeenCalledTimes(3);

		await provider.getConnectUrl({
			platform: 'metaads',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_meta'
		});
		expect(connectAdsSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { platform: 'facebook' },
				query: expect.objectContaining({
					loginMode: 'business',
					profileId: 'prof_1',
					welcome: false
				})
			})
		);

		await provider.getConnectUrl({
			platform: 'googleads',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_gads'
		});
		expect(connectAdsSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { platform: 'googleads' },
				query: expect.objectContaining({ profileId: 'prof_1' })
			})
		);

		await provider.getConnectUrl({
			platform: 'tiktokads',
			profileId: 'prof_1',
			redirectUri: 'https://okeo.test/cb',
			state: 'st_ttads'
		});
		expect(connectAdsSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { platform: 'tiktok' },
				query: expect.objectContaining({ profileId: 'prof_1' })
			})
		);

		const createdGoogleAd = await provider.createStandaloneAd({
			externalAccountId: 'acc_gads_1',
			adAccountId: 'gads_123',
			name: 'Search Clínica',
			headline: 'Agenda tu cita hoy',
			body: 'Atención inmediata en CDMX',
			imageUrl: '',
			platform: 'googleads',
			objective: 'traffic',
			dailyBudgetAmount: 200,
			currency: 'MXN',
			durationDays: 7,
			countryCode: 'MX',
			linkUrl: 'https://okeo.test/cita',
			status: 'active',
			idempotencyKey: 'idem_gads_1'
		});
		expect(createdGoogleAd).toEqual({
			externalCampaignId: 'camp_ext_g_1',
			externalAdId: 'ad_ext_g_1',
			externalAdAccountId: 'gads_123',
			status: 'active',
			reviewStatus: null
		});
		expect(createAdSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				body: expect.objectContaining({
					accountId: 'acc_gads_1',
					adAccountId: 'gads_123',
					googleHeadline: 'Agenda tu cita hoy',
					googleDescription: 'Atención inmediata en CDMX',
					linkUrl: 'https://okeo.test/cita'
				})
			})
		);

		await provider.updateAdCampaignStatus({
			externalCampaignId: 'camp_1',
			platform: 'metaads',
			status: 'paused',
			idempotencyKey: 'idem_1'
		});
		await provider.updateAdCampaignStatus({
			externalCampaignId: 'camp_2',
			platform: 'googleads',
			status: 'active',
			idempotencyKey: 'idem_2'
		});
		await provider.updateAdCampaignStatus({
			externalCampaignId: 'camp_3',
			platform: 'tiktokads',
			status: 'paused',
			idempotencyKey: 'idem_3'
		});
		expect(updateCampaignStatusSpy).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ body: expect.objectContaining({ platform: 'facebook', status: 'paused' }) })
		);
		expect(updateCampaignStatusSpy).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ body: expect.objectContaining({ platform: 'google', status: 'active' }) })
		);
		expect(updateCampaignStatusSpy).toHaveBeenNthCalledWith(
			3,
			expect.objectContaining({ body: expect.objectContaining({ platform: 'tiktok', status: 'paused' }) })
		);
	});

	it('uses headless mode + welcome:false and maps WhatsApp pending phone selection on ZernioChannelProvider', async () => {
		const getConnectUrlSpy = vi
			.fn()
			.mockResolvedValue({ data: { authUrl: 'https://www.facebook.com/v22.0/dialog/oauth?client_id=test' } });
		const listWhatsAppPhoneNumbersSpy = vi.fn().mockResolvedValue({
			data: {
				phoneNumbers: [
					{
						id: 'pn_123',
						wabaId: 'waba_456',
						display_phone_number: '+52 55 9999 0000',
						verified_name: 'Okeo QA',
						wabaName: 'Okeo Business',
						quality_rating: 'GREEN'
					}
				]
			}
		});
		const completeWhatsAppPhoneSelectionSpy = vi.fn().mockResolvedValue({
			data: {
				account: {
					accountId: 'acc_wa_999',
					displayName: 'Okeo QA',
					username: '+52 55 9999 0000',
					selectedPhoneNumber: '+52 55 9999 0000'
				}
			}
		});

		const provider = new ZernioChannelProvider('zrn_test_key', {
			connect: {
				getConnectUrl: getConnectUrlSpy,
				listWhatsAppPhoneNumbers: listWhatsAppPhoneNumbersSpy,
				completeWhatsAppPhoneSelection: completeWhatsAppPhoneSelectionSpy
			}
		} as unknown as Zernio);

		await provider.getConnectUrl({
			platform: 'whatsapp',
			profileId: 'prof_1',
			redirectUri: 'https://app.okeo.ai/api/channels/connect/callback?sid=cs_1',
			headless: true
		});
		expect(getConnectUrlSpy).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				path: { platform: 'whatsapp' },
				query: expect.objectContaining({
					profileId: 'prof_1',
					headless: true
				})
			})
		);

		await provider.getConnectUrl({
			platform: 'instagram',
			profileId: 'prof_1',
			redirectUri: 'https://app.okeo.ai/api/channels/connect/callback?sid=cs_2',
			headless: false
		});
		expect(getConnectUrlSpy).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				path: { platform: 'instagram' },
				query: expect.objectContaining({
					profileId: 'prof_1',
					welcome: false
				})
			})
		);

		const { phones } = await provider.listPendingWhatsAppPhones({
			profileId: 'prof_1',
			tempToken: 'tmp_tok_1',
			connectToken: 'ct_tok_1'
		});
		expect(phones).toEqual([
			{
				phoneNumberId: 'pn_123',
				wabaId: 'waba_456',
				displayPhoneNumber: '+52 55 9999 0000',
				verifiedName: 'Okeo QA',
				wabaName: 'Okeo Business',
				qualityRating: 'GREEN'
			}
		]);
		expect(listWhatsAppPhoneNumbersSpy).toHaveBeenCalledWith({
			query: { profileId: 'prof_1' },
			headers: { 'X-Temp-Token': 'tmp_tok_1', 'X-Connect-Token': 'ct_tok_1' }
		});

		const selected = await provider.selectPendingWhatsAppPhone({
			profileId: 'prof_1',
			phoneNumberId: 'pn_123',
			wabaId: 'waba_456',
			tempToken: 'tmp_tok_1',
			connectToken: 'ct_tok_1'
		});
		expect(selected).toEqual({
			externalAccountId: 'acc_wa_999',
			displayName: 'Okeo QA',
			handleOrPhone: '+52 55 9999 0000'
		});
		expect(completeWhatsAppPhoneSelectionSpy).toHaveBeenCalledWith({
			body: {
				profileId: 'prof_1',
				phoneNumberId: 'pn_123',
				wabaId: 'waba_456'
			},
			headers: { 'X-Temp-Token': 'tmp_tok_1', 'X-Connect-Token': 'ct_tok_1' }
		});
	});

	it('delegates sendConversionEvents to conversions.sendEvents with Idempotency-Key', async () => {
		const sendEventsSpy = vi.fn(async () => ({
			data: {
				eventsReceived: 1,
				stored: true,
				destinations: [
					{
						accountId: 'acc_meta_1',
						destinationId: 'pixel_123',
						platform: 'metaads',
						eventsSent: 1,
						eventsFailed: 0,
						eventsDropped: 0
					}
				]
			}
		}));

		const provider = new ZernioChannelProvider('zrn_test_key', {
			conversions: {
				sendEvents: sendEventsSpy
			}
		} as unknown as Zernio);

		const res = await provider.sendConversionEvents({
			profileId: 'prof_1',
			destinations: [{ accountId: 'acc_meta_1', destinationId: 'pixel_123' }],
			events: [
				{
					eventName: 'Purchase',
					eventTime: 1764687600,
					eventId: 'okeo_deal_1_ganado',
					value: 1500,
					currency: 'MXN',
					actionSource: 'crm',
					user: {
						email: 'lead@example.com',
						externalId: 'cnt_1'
					}
				}
			],
			idempotencyKey: 'okeo_deal_1_ganado'
		});

		expect(sendEventsSpy).toHaveBeenCalledWith({
			body: {
				profileId: 'prof_1',
				destinations: [{ accountId: 'acc_meta_1', destinationId: 'pixel_123' }],
				events: [
					{
						eventName: 'Purchase',
						eventTime: 1764687600,
						eventId: 'okeo_deal_1_ganado',
						value: 1500,
						currency: 'MXN',
						actionSource: 'crm',
						user: {
							email: 'lead@example.com',
							externalId: 'cnt_1'
						}
					}
				],
				mode: 'sync'
			},
			headers: {
				'Idempotency-Key': 'okeo_deal_1_ganado'
			}
		});
		expect(res).toEqual({
			eventsReceived: 1,
			stored: true,
			destinations: [
				{
					accountId: 'acc_meta_1',
					destinationId: 'pixel_123',
					platform: 'metaads',
					eventsSent: 1,
					eventsFailed: 0,
					eventsDropped: 0
				}
			]
		});
	});

	it('delegates TrackingSite CRUD and Stripe Connect URL with redirect_url', async () => {
		const createSpy = vi.fn(async () => ({
			data: {
				site: {
					id: 'site_1',
					profileId: 'prof_1',
					name: 'okeo.ai',
					status: 'active',
					siteKey: 'zs_abc',
					domains: ['okeo.ai'],
					install: {
						method: 'snippet',
						snippet: '<script src="https://t.okeo.ai/z.js?s=zs_abc"></script>'
					},
					customHostname: null,
					setup: { status: 'pending' },
					checks: []
				}
			}
		}));
		const updateSpy = vi.fn(async () => ({
			data: {
				site: {
					id: 'site_1',
					profileId: 'prof_1',
					name: 'okeo.ai',
					status: 'active',
					siteKey: 'zs_abc',
					domains: ['okeo.ai'],
					install: {
						method: 'snippet',
						snippet: '<script src="https://t.okeo.ai/z.js?s=zs_abc"></script>'
					},
					customHostname: {
						hostname: 't.okeo.ai',
						status: 'pending',
						dnsRecord: { type: 'CNAME', name: 't', target: 'edge.zernio.com' }
					},
					setup: { status: 'pending' },
					checks: []
				}
			}
		}));
		const getSpy = vi.fn(async () => ({
			data: {
				site: {
					id: 'site_1',
					profileId: 'prof_1',
					name: 'okeo.ai',
					status: 'active',
					siteKey: 'zs_abc',
					domains: ['okeo.ai'],
					install: { method: 'snippet', snippet: '<script></script>' },
					customHostname: {
						hostname: 't.okeo.ai',
						status: 'active',
						dnsRecord: { type: 'CNAME', name: 't', target: 'edge.zernio.com' }
					},
					setup: { status: 'ready' },
					checks: [{ key: 'script', status: 'passed' }]
				}
			}
		}));
		const deleteSpy = vi.fn(async () => ({ data: undefined }));
		const stripeUrlSpy = vi.fn(async () => ({
			data: { authUrl: 'https://connect.stripe.com/oauth/authorize?client_id=ca_1' }
		}));

		const provider = new ZernioChannelProvider('zrn_test_key', {
			conversions: {
				createTrackingSite: createSpy,
				updateTrackingSite: updateSpy,
				getTrackingSite: getSpy,
				deleteTrackingSite: deleteSpy
			},
			connect: {
				getStripeConnectUrl: stripeUrlSpy
			}
		} as unknown as Zernio);

		const created = await provider.createTrackingSite({
			profileId: 'prof_1',
			url: 'https://okeo.ai',
			idempotencyKey: 'idem_1'
		});
		expect(created.id).toBe('site_1');
		expect(created.siteKey).toBe('zs_abc');
		expect(createSpy).toHaveBeenCalledWith({
			body: { profileId: 'prof_1', url: 'https://okeo.ai' },
			headers: { 'Idempotency-Key': 'idem_1' }
		});

		const updated = await provider.updateTrackingSite({
			siteId: 'site_1',
			customHostname: 't.okeo.ai'
		});
		expect(updated.customHostname).toBe('t.okeo.ai');
		expect(updated.dnsCnameTarget).toBe('edge.zernio.com');

		const refreshed = await provider.getTrackingSite('site_1');
		expect(refreshed.customHostnameStatus).toBe('active');
		expect(refreshed.setupStatus).toBe('ready');

		await provider.deleteTrackingSite('site_1');
		expect(deleteSpy).toHaveBeenCalledWith({ path: { siteId: 'site_1' } });

		const stripe = await provider.getStripeSalesConnectUrl({
			profileId: 'prof_1',
			redirectUri: 'https://app.okeo.ai/api/ads/sales-sources/stripe/callback'
		});
		expect(stripe.authUrl).toContain('connect.stripe.com');
		expect(stripeUrlSpy).toHaveBeenCalledWith({
			query: {
				profileId: 'prof_1',
				redirect_url: 'https://app.okeo.ai/api/ads/sales-sources/stripe/callback'
			}
		});
	});

	it('normalizes ctwa_clid on referral.received and lead.received webhooks', () => {
		const waReferral = normalizeZernioWebhookPayload('referral.received', null, {
			id: 'evt_wa_ref',
			event: 'referral.received',
			account: { accountId: 'acc_wa_1', platform: 'whatsapp' },
			conversation: { id: 'thr_wa_1' },
			referral: {
				source_id: 'ad_wa_55',
				ctwa_clid: 'ctwa_xyz_99',
				source_url: 'https://fb.me/ad/55',
				headline: 'Agenda tu cita'
			}
		});
		expect(waReferral).toMatchObject({
			type: 'referral.received',
			referralAdId: 'ad_wa_55',
			referralCtwaClid: 'ctwa_xyz_99',
			referralSourceUrl: 'https://fb.me/ad/55'
		});

		const webLead = normalizeZernioWebhookPayload('lead.received', null, {
			id: 'evt_lead_1',
			event: 'lead.received',
			profileId: 'prof_1',
			lead: {
				id: 'lead_99',
				email: 'buyer@okeo.ai',
				phone: '+525512345678',
				name: 'Carlos Ruiz',
				attribution: {
					visitorId: 'zid_77',
					sourceUrl: 'https://okeo.ai/?gclid=g_1',
					clickIds: { gclid: 'g_1' },
					utm: { utm_source: 'google' }
				}
			}
		});
		expect(webLead).toMatchObject({
			type: 'lead.received',
			profileId: 'prof_1',
			leadEmail: 'buyer@okeo.ai',
			leadVisitorId: 'zid_77',
			leadClickIds: { gclid: 'g_1' }
		});
	});
});
