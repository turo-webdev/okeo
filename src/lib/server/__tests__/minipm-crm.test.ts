import { describe, expect, it } from 'vitest';
import {
	createDeal,
	getWorkspaceSnapshot,
	ingestInboundComment,
	ingestInboundReview,
	replyToPublicComment,
	replyToReview,
	resolvePublicComment,
	sendDmFromComment,
	updateAiMode,
	updateWorkspaceInfo
} from '$lib/server/crm/memory';
import { resolveAiMode } from '$lib/types/domain';

describe('MiniPM CRM domain flows (memory workspace)', () => {
	it('sendDmFromComment creates DM linked to origin post & comment and pauses AI', () => {
		const before = getWorkspaceSnapshot('org_wunderside');
		expect(before).not.toBeNull();
		const comment = before!.publicComments.find((c) => c.id === 'cmt_ws_2');
		expect(comment).toBeDefined();
		expect(comment?.dm_conversation_id).toBeNull();

		const result = sendDmFromComment({
			organizationId: 'org_wunderside',
			commentId: 'cmt_ws_2',
			userId: 'usr_arturo',
			userName: 'Arturo',
			messageBody: 'Hola Mateo, con gusto te enviamos muestras a Guadalajara.'
		});

		expect(result.conversation.origin_type).toBe('comment');
		expect(result.conversation.source_post_id).toBe(comment?.post_id ?? null);
		expect(result.conversation.source_comment_id).toBe('cmt_ws_2');
		expect(result.conversation.ai_paused).toBe(true);
		expect(result.comment.dm_conversation_id).toBe(result.conversation.id);
		expect(result.message.body).toContain('Guadalajara');

		// Cross-tenant isolation check
		expect(() =>
			sendDmFromComment({
				organizationId: 'org_cafe_terral',
				commentId: 'cmt_ws_2',
				userId: 'usr_arturo',
				userName: 'Arturo',
				messageBody: 'Intento cross-org'
			})
		).toThrow();
	});

	it('replyToPublicComment, resolvePublicComment and replyToReview update state and isolate orgs', () => {
		const updatedComment = replyToPublicComment({
			organizationId: 'org_wunderside',
			commentId: 'cmt_ws_2',
			replyText: '¡Te escribimos por DM!'
		});
		expect(updatedComment.public_reply).toBe('¡Te escribimos por DM!');
		expect(updatedComment.public_reply_status).toBe('demo_local');

		const resolved = resolvePublicComment({
			organizationId: 'org_wunderside',
			commentId: 'cmt_ws_2',
			status: 'resolved'
		});
		expect(resolved.status).toBe('resolved');

		const updatedReview = replyToReview({
			organizationId: 'org_wunderside',
			reviewId: 'rev_ws_1',
			userId: 'usr_arturo',
			replyText: '¡Muchas gracias por confiar en nuestro estudio, Rosa!'
		});
		expect(updatedReview.public_reply).toContain('Rosa');
		expect(updatedReview.reply_status).toBe('demo_local');

		expect(() =>
			replyToReview({
				organizationId: 'org_cafe_terral',
				reviewId: 'rev_ws_1',
				userId: 'usr_arturo',
				replyText: 'Cross org'
			})
		).toThrow();
	});

	it('createDeal preserves origin chain from linked conversation', () => {
		const deal = createDeal({
			organizationId: 'org_wunderside',
			title: 'Paquete catálogo Café La Esquina (seguimiento)',
			contactId: 'cnt_valeria_ruiz',
			stageId: 'stg_ws_conv',
			dealType: 'Branding',
			valueAmount: 32000,
			ownerUserId: 'usr_arturo',
			conversationId: 'conv_valeria_ruiz'
		});

		expect(deal.conversation_id).toBe('conv_valeria_ruiz');
		expect(deal.source_post_id).toBe('post_ws_otono');
		expect(deal.source_ad_id).toBe('ad_ws_otono');
		expect(deal.source_comment_id).toBe('cmt_ws_1');
	});

	it('updateAiMode transitions cleanly across copilot, auto, and paused and updateWorkspaceInfo persists timezone', () => {
		const paused = updateAiMode('org_wunderside', 'paused');
		expect(paused.enabled).toBe(false);
		expect(paused.auto_reply_enabled).toBe(false);
		expect(resolveAiMode(paused)).toBe('paused');

		const auto = updateAiMode('org_wunderside', 'auto');
		expect(auto.enabled).toBe(true);
		expect(auto.auto_reply_enabled).toBe(true);
		expect(resolveAiMode(auto)).toBe('auto');

		const copilot = updateAiMode('org_wunderside', 'copilot');
		expect(copilot.enabled).toBe(true);
		expect(copilot.auto_reply_enabled).toBe(false);
		expect(resolveAiMode(copilot)).toBe('copilot');

		const org = updateWorkspaceInfo({
			organizationId: 'org_wunderside',
			name: 'Wunderside',
			industry: 'Agencia de diseño y marca',
			currency: 'MXN',
			language: 'es',
			timezone: 'America/Bogota'
		});
		expect(org.timezone).toBe('America/Bogota');

		updateWorkspaceInfo({
			organizationId: 'org_wunderside',
			name: 'Wunderside',
			industry: 'Agencia de diseño y marca',
			currency: 'MXN',
			language: 'es',
			timezone: 'America/Mexico_City'
		});
	});

	it('ingestInboundComment and ingestInboundReview link posts/channels and deduplicate by external ID', () => {
		const before = getWorkspaceSnapshot('org_wunderside')!;
		const igChannel = before.channels.find((c) => c.platform === 'instagram')!;

		const firstComment = ingestInboundComment({
			externalAccountId: igChannel.external_account_id,
			externalCommentId: 'ext_cmt_dedupe_1',
			externalPostId: 'post_ws_otono',
			platform: 'instagram',
			authorName: 'Lucía Méndez',
			authorHandle: '@luciamendez',
			body: '¿Hacen envíos a Monterrey?'
		});
		expect(firstComment).not.toBeNull();
		expect(firstComment?.deduplicated).toBe(false);

		const dupComment = ingestInboundComment({
			externalAccountId: igChannel.external_account_id,
			externalCommentId: 'ext_cmt_dedupe_1',
			platform: 'instagram',
			authorName: 'Lucía Méndez',
			authorHandle: '@luciamendez',
			body: '¿Hacen envíos a Monterrey?'
		});
		expect(dupComment?.id).toBe(firstComment?.id);
		expect(dupComment?.deduplicated).toBe(true);

		const firstReview = ingestInboundReview({
			externalAccountId: igChannel.external_account_id,
			externalReviewId: 'ext_rev_dedupe_1',
			providerPlatform: 'google',
			authorName: 'Fernando Garza',
			rating: 5,
			body: 'Excelente atención y empaque.'
		});
		expect(firstReview).not.toBeNull();
		expect(firstReview?.deduplicated).toBe(false);

		const dupReview = ingestInboundReview({
			externalAccountId: igChannel.external_account_id,
			externalReviewId: 'ext_rev_dedupe_1',
			providerPlatform: 'google',
			authorName: 'Fernando Garza',
			rating: 5,
			body: 'Excelente atención y empaque.'
		});
		expect(dupReview?.id).toBe(firstReview?.id);
		expect(dupReview?.deduplicated).toBe(true);

		const after = getWorkspaceSnapshot('org_wunderside')!;
		expect(after.publicComments.find((c) => c.id === firstComment?.id)?.author_name).toBe(
			'Lucía Méndez'
		);
		expect(after.reviews.find((r) => r.id === firstReview?.id)?.rating).toBe(5);
	});
});
