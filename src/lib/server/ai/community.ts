import { getChannelProvider } from '$lib/server/channels/zernio';
import { isOrganizationSubscriptionBlocked } from '$lib/server/billing/plans';
import { logEvent } from '$lib/server/observability';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import {
	DEFAULT_DM_REPLY_VARIATIONS,
	type CommentAiMode,
	type CommentNegativePolicy,
	type CommentPersonality,
	type CommentPlatform,
	type Organization
} from '$lib/types/domain';
import {
	generateCommentCommunityTurn,
	generateReviewReplyTurn,
	type CommentCommunityTurnResult
} from './client';
import { searchWorkspaceKnowledge } from './rag';
import { consumeAiQuota, recordAiUsageLedger } from './usage';

export interface CommentExecutionPlan {
	decision: 'ignore' | 'draft_only' | 'auto_public_only' | 'auto_public_and_dm';
	publicReply: string | null;
	privateDm: string | null;
	reason: string;
}

/**
 * Selecciona una variación rotativa determinista/pseudoaleatoria para que Meta
 * no detecte exactamente el mismo texto en respuestas públicas consecutivas.
 */
export function pickRotatedPublicReply(variations: string[], seed: string): string {
	const cleaned = variations.map((v) => v.trim()).filter(Boolean);
	const pool = cleaned.length > 0 ? cleaned : [...DEFAULT_DM_REPLY_VARIATIONS];
	let hash = 0;
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
	}
	return pool[hash % pool.length] ?? pool[0];
}

/**
 * Evalúa políticas de Pebble (modo, variaciones de DM, positivos/divertidos, negativos y seguridad)
 * para decidir si se ignora, guarda solo como borrador o se publica en automático.
 */
export function decideCommentExecution(params: {
	aiResult: CommentCommunityTurnResult;
	mode: CommentAiMode;
	platform: CommentPlatform;
	commentDmHandoffEnabled: boolean;
	commentDmReplyVariations: string[];
	commentAutoReplyPositive: boolean;
	commentAutoReplyPlayful: boolean;
	commentNegativePolicy: CommentNegativePolicy;
	seed: string;
}): CommentExecutionPlan {
	const { aiResult } = params;
	const dmSupported = params.platform === 'instagram' || params.platform === 'facebook';

	if (aiResult.intent === 'spam_or_troll' || aiResult.action === 'ignore') {
		return {
			decision: 'ignore',
			publicReply: null,
			privateDm: null,
			reason: 'spam_or_troll'
		};
	}

	if (aiResult.safety_risk === 'high') {
		return {
			decision: 'draft_only',
			publicReply: aiResult.public_reply,
			privateDm: aiResult.private_dm,
			reason: 'high_safety_risk'
		};
	}

	if (aiResult.intent === 'complaint') {
		if (params.commentNegativePolicy === 'ignore') {
			return { decision: 'ignore', publicReply: null, privateDm: null, reason: 'complaint_ignored' };
		}
		if (params.commentNegativePolicy === 'draft_only' || params.mode !== 'auto') {
			return {
				decision: 'draft_only',
				publicReply: aiResult.public_reply,
				privateDm: aiResult.private_dm,
				reason: 'complaint_requires_review'
			};
		}
		return {
			decision: dmSupported && aiResult.private_dm ? 'auto_public_and_dm' : 'auto_public_only',
			publicReply: aiResult.public_reply,
			privateDm: dmSupported ? aiResult.private_dm : null,
			reason: 'complaint_empathy_to_dm'
		};
	}

	if (aiResult.intent === 'lead_info') {
		const rotatedReply = params.commentDmHandoffEnabled
			? pickRotatedPublicReply(params.commentDmReplyVariations, params.seed)
			: aiResult.public_reply;
		const dmBody = params.commentDmHandoffEnabled && dmSupported ? aiResult.private_dm : null;

		if (params.mode !== 'auto') {
			return {
				decision: 'draft_only',
				publicReply: rotatedReply,
				privateDm: dmBody,
				reason: 'copilot_mode'
			};
		}
		return {
			decision: dmBody ? 'auto_public_and_dm' : 'auto_public_only',
			publicReply: rotatedReply,
			privateDm: dmBody,
			reason: dmBody ? 'lead_info_public_and_dm' : 'lead_info_public_only'
		};
	}

	if (aiResult.intent === 'praise' && !params.commentAutoReplyPositive) {
		return {
			decision: 'draft_only',
			publicReply: aiResult.public_reply,
			privateDm: null,
			reason: 'positive_auto_disabled'
		};
	}

	if (aiResult.intent === 'playful' && !params.commentAutoReplyPlayful) {
		return {
			decision: 'draft_only',
			publicReply: aiResult.public_reply,
			privateDm: null,
			reason: 'playful_auto_disabled'
		};
	}

	if (params.mode !== 'auto' || !aiResult.public_reply?.trim()) {
		return {
			decision: 'draft_only',
			publicReply: aiResult.public_reply,
			privateDm: null,
			reason: 'copilot_mode'
		};
	}

	return {
		decision: 'auto_public_only',
		publicReply: aiResult.public_reply,
		privateDm: null,
		reason: 'community_auto_reply'
	};
}

export async function processCommentAiJob(job: {
	organizationId: string;
	commentId: string;
}): Promise<{ status: 'replied' | 'drafted' | 'ignored' | 'skipped'; reason: string }> {
	const admin = getSupabaseAdminClient();
	if (!admin) return { status: 'skipped', reason: 'supabase_unconfigured' };

	const [{ data: org }, { data: aiSettings }, { data: comment }] = await Promise.all([
		admin
			.from('organizations')
			.select('id, name, subscription_status, billing_mode, trial_ends_at, ai_overage_enabled')
			.eq('id', job.organizationId)
			.maybeSingle(),
		admin.from('ai_settings').select('*').eq('organization_id', job.organizationId).maybeSingle(),
		admin
			.from('public_comments')
			.select('*')
			.eq('id', job.commentId)
			.eq('organization_id', job.organizationId)
			.maybeSingle()
	]);

	if (!org || !aiSettings || !comment) {
		return { status: 'skipped', reason: 'context_missing' };
	}
	if (
		isOrganizationSubscriptionBlocked({
			subscription_status: org.subscription_status as Organization['subscription_status'],
			billing_mode: org.billing_mode as Organization['billing_mode'],
			trial_ends_at: org.trial_ends_at
		})
	) {
		return { status: 'skipped', reason: 'subscription_inactive' };
	}
	const mode = (aiSettings.comment_ai_mode as CommentAiMode) || 'copilot';
	if (mode === 'off') {
		return { status: 'skipped', reason: 'comment_ai_off' };
	}
	if (comment.public_reply || comment.ai_replied) {
		return { status: 'skipped', reason: 'already_replied' };
	}

	let postCaption: string | null = null;
	if (comment.post_id) {
		const { data: post } = await admin
			.from('content_posts')
			.select('title, caption')
			.eq('id', comment.post_id)
			.eq('organization_id', org.id)
			.maybeSingle();
		if (post) {
			postCaption = `${post.title}: ${post.caption}`.trim();
		}
	}

	const kbHits = await searchWorkspaceKnowledge({
		organizationId: org.id,
		query: comment.body,
		limit: 3
	});

	const dmVariations =
		Array.isArray(aiSettings.comment_dm_reply_variations) &&
		aiSettings.comment_dm_reply_variations.length > 0
			? aiSettings.comment_dm_reply_variations
			: [...DEFAULT_DM_REPLY_VARIATIONS];

	const { result: aiResult, model, usage } = await generateCommentCommunityTurn({
		organizationName: org.name,
		businessContext: aiSettings.business_context,
		commentBody: comment.body,
		authorName: comment.author_name,
		platform: comment.platform as CommentPlatform,
		postCaption,
		personality: (aiSettings.comment_personality as CommentPersonality) || 'friendly',
		dmHandoffEnabled: aiSettings.comment_dm_handoff_enabled ?? true,
		dmReplyVariations: dmVariations,
		knowledgeDocs: kbHits.map((d) => ({ title: d.title, content: d.content }))
	});

	const plan = decideCommentExecution({
		aiResult,
		mode,
		platform: comment.platform as CommentPlatform,
		commentDmHandoffEnabled: aiSettings.comment_dm_handoff_enabled ?? true,
		commentDmReplyVariations: dmVariations,
		commentAutoReplyPositive: aiSettings.comment_auto_reply_positive ?? true,
		commentAutoReplyPlayful: aiSettings.comment_auto_reply_playful ?? true,
		commentNegativePolicy:
			(aiSettings.comment_negative_policy as CommentNegativePolicy) || 'empathy_to_dm',
		seed: comment.id
	});

	await admin
		.from('public_comments')
		.update({
			ai_intent: aiResult.intent,
			ai_sentiment: aiResult.sentiment,
			ai_safety_risk: aiResult.safety_risk,
			ai_suggested_reply: plan.publicReply,
			ai_suggested_dm: plan.privateDm
		})
		.eq('id', comment.id)
		.eq('organization_id', org.id);

	if (plan.decision === 'ignore') {
		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: null,
			action: 'qualify_only',
			billableUnits: 0,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		});
		return { status: 'ignored', reason: plan.reason };
	}

	if (plan.decision === 'draft_only' || !plan.publicReply) {
		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: null,
			action: 'qualify_only',
			billableUnits: 0,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		});
		return { status: 'drafted', reason: plan.reason };
	}

	if (!comment.channel_id || !comment.external_post_id || !comment.external_comment_id) {
		return { status: 'drafted', reason: 'missing_external_comment_ids' };
	}

	const { data: channel } = await admin
		.from('connected_channels')
		.select('external_account_id, status')
		.eq('id', comment.channel_id)
		.eq('organization_id', org.id)
		.maybeSingle();

	if (!channel || channel.status !== 'active') {
		return { status: 'drafted', reason: 'channel_inactive' };
	}

	// Pool unificado compartido por Kindred, Pebble y Nook
	const quota = await consumeAiQuota({
		organizationId: org.id,
		action: 'auto_reply'
	});
	if (!quota.allowed) {
		return { status: 'skipped', reason: quota.reason };
	}

	const provider = getChannelProvider();
	await provider.replyToComment({
		externalAccountId: channel.external_account_id,
		externalPostId: comment.external_post_id,
		externalCommentId: comment.external_comment_id,
		message: plan.publicReply,
		idempotencyKey: `pebble-cmt-${comment.id}`
	});

	if (plan.decision === 'auto_public_and_dm' && plan.privateDm) {
		await provider
			.sendPrivateReplyToComment({
				externalAccountId: channel.external_account_id,
				externalPostId: comment.external_post_id,
				externalCommentId: comment.external_comment_id,
				message: plan.privateDm
			})
			.catch((err) => {
				logEvent('warn', 'ai.pebble.private_dm_failed', {
					organizationId: org.id,
					commentId: comment.id,
					error: err instanceof Error ? err.message : String(err)
				});
			});
	}

	const nowIso = new Date().toISOString();
	await Promise.all([
		admin
			.from('public_comments')
			.update({
				public_reply: plan.publicReply,
				public_reply_status: 'published',
				public_replied_at: nowIso,
				ai_replied: true,
				status: plan.decision === 'auto_public_only' && aiResult.intent !== 'complaint' ? 'resolved' : comment.status
			})
			.eq('id', comment.id)
			.eq('organization_id', org.id),
		recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: quota.usagePeriodId,
			action: 'auto_reply',
			billableUnits: 1,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		})
	]);

	return { status: 'replied', reason: plan.reason };
}

export async function processReviewAiJob(job: {
	organizationId: string;
	reviewId: string;
}): Promise<{ status: 'replied' | 'drafted' | 'skipped'; reason: string }> {
	const admin = getSupabaseAdminClient();
	if (!admin) return { status: 'skipped', reason: 'supabase_unconfigured' };

	const [{ data: org }, { data: aiSettings }, { data: review }] = await Promise.all([
		admin
			.from('organizations')
			.select('id, name, subscription_status, billing_mode, trial_ends_at, ai_overage_enabled')
			.eq('id', job.organizationId)
			.maybeSingle(),
		admin.from('ai_settings').select('*').eq('organization_id', job.organizationId).maybeSingle(),
		admin
			.from('reviews')
			.select('*')
			.eq('id', job.reviewId)
			.eq('organization_id', job.organizationId)
			.maybeSingle()
	]);

	if (!org || !aiSettings || !review) {
		return { status: 'skipped', reason: 'context_missing' };
	}
	if (
		isOrganizationSubscriptionBlocked({
			subscription_status: org.subscription_status as Organization['subscription_status'],
			billing_mode: org.billing_mode as Organization['billing_mode'],
			trial_ends_at: org.trial_ends_at
		})
	) {
		return { status: 'skipped', reason: 'subscription_inactive' };
	}
	const mode = (aiSettings.review_ai_mode as CommentAiMode) || 'copilot';
	if (mode === 'off') {
		return { status: 'skipped', reason: 'review_ai_off' };
	}
	if (review.public_reply || review.ai_replied) {
		return { status: 'skipped', reason: 'already_replied' };
	}

	const kbHits = await searchWorkspaceKnowledge({
		organizationId: org.id,
		query: review.body || 'servicio al cliente',
		limit: 3
	});

	const { result, model, usage } = await generateReviewReplyTurn({
		organizationName: org.name,
		businessContext: aiSettings.business_context,
		authorName: review.author_name,
		rating: review.rating,
		body: review.body,
		providerPlatform: review.provider_platform === 'facebook' ? 'facebook' : 'google',
		personality: (aiSettings.comment_personality as CommentPersonality) || 'friendly',
		knowledgeDocs: kbHits.map((d) => ({ title: d.title, content: d.content }))
	});

	await admin
		.from('reviews')
		.update({
			ai_suggested_reply: result.reply_text
		})
		.eq('id', review.id)
		.eq('organization_id', org.id);

	// Reseñas <=2 estrellas o de alto riesgo siempre quedan como borrador para revisión humana
	const canAutoPublish =
		mode === 'auto' &&
		result.safety_risk === 'low' &&
		review.rating >= 3 &&
		Boolean(review.channel_id) &&
		Boolean(review.external_review_id);

	if (!canAutoPublish) {
		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: null,
			action: 'qualify_only',
			billableUnits: 0,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		});
		return { status: 'drafted', reason: mode === 'auto' ? 'requires_human_review' : 'copilot_mode' };
	}

	const { data: channel } = await admin
		.from('connected_channels')
		.select('external_account_id, status')
		.eq('id', review.channel_id!)
		.eq('organization_id', org.id)
		.maybeSingle();

	if (!channel || channel.status !== 'active') {
		return { status: 'drafted', reason: 'channel_inactive' };
	}

	const quota = await consumeAiQuota({
		organizationId: org.id,
		action: 'auto_reply'
	});
	if (!quota.allowed) {
		return { status: 'skipped', reason: quota.reason };
	}

	await getChannelProvider().replyToReview({
		externalAccountId: channel.external_account_id,
		externalReviewId: review.external_review_id!,
		message: result.reply_text,
		idempotencyKey: `pebble-rev-${review.id}`
	});

	await Promise.all([
		admin
			.from('reviews')
			.update({
				public_reply: result.reply_text,
				reply_status: 'published',
				replied_at: new Date().toISOString(),
				ai_replied: true
			})
			.eq('id', review.id)
			.eq('organization_id', org.id),
		recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: quota.usagePeriodId,
			action: 'auto_reply',
			billableUnits: 1,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		})
	]);

	return { status: 'replied', reason: 'review_auto_replied' };
}
