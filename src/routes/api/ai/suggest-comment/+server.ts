import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { generateCommentCommunityTurn } from '$lib/server/ai/client';
import { decideCommentExecution } from '$lib/server/ai/community';
import { searchWorkspaceKnowledge } from '$lib/server/ai/rag';
import { consumeAiQuota, recordAiUsageLedger } from '$lib/server/ai/usage';
import { getAiPageData, getInboxPageData } from '$lib/server/crm/repository';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import { isUuid } from '$lib/server/ids';
import { DEFAULT_DM_REPLY_VARIATIONS } from '$lib/types/domain';

const suggestCommentSchema = z.object({
	organizationId: z.string().min(1),
	commentId: z.string().min(1)
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, suggestCommentSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'agent');

	const [inboxData, aiData] = await Promise.all([
		getInboxPageData(org.id, event.locals),
		getAiPageData(org.id, event.locals)
	]);
	const comment = inboxData?.comments.find((c) => c.id === body.commentId);
	if (!comment) {
		return json({ error: 'Comentario no encontrado' }, { status: 404, headers: NO_STORE_HEADERS });
	}

	const quota = await consumeAiQuota({
		organizationId: org.id,
		action: 'auto_reply'
	});
	if (!quota.allowed) {
		const isInactive = quota.reason === 'subscription_inactive';
		return json(
			{
				error: isInactive
					? 'Tu suscripción requiere regularización para usar Pebble.'
					: 'Se agotaron las respuestas de IA disponibles en tu período.',
				code: isInactive ? 'SUBSCRIPTION_INACTIVE' : 'AI_QUOTA_EXHAUSTED'
			},
			{ status: isInactive ? 402 : 429, headers: NO_STORE_HEADERS }
		);
	}

	const linkedPost = comment.post_id
		? inboxData?.posts.find((p) => p.id === comment.post_id)
		: null;
	const postCaption = linkedPost ? `${linkedPost.title}: ${linkedPost.caption}`.trim() : null;

	const hasReadyDocs = (aiData?.knowledgeDocuments ?? []).some((d) => d.status === 'ready');
	const kbHits = hasReadyDocs
		? await searchWorkspaceKnowledge({
				organizationId: org.id,
				query: comment.body,
				fallbackDocs: aiData?.knowledgeDocuments ?? [],
				limit: 3
			})
		: [];

	const aiSettings = aiData?.aiSettings;
	const variations =
		aiSettings?.comment_dm_reply_variations && aiSettings.comment_dm_reply_variations.length > 0
			? aiSettings.comment_dm_reply_variations
			: [...DEFAULT_DM_REPLY_VARIATIONS];

	try {
		const { result, model, usage } = await generateCommentCommunityTurn({
			organizationName: org.name,
			businessContext: aiSettings?.business_context ?? '',
			commentBody: comment.body,
			authorName: comment.author_name,
			platform: comment.platform,
			postCaption,
			personality: aiSettings?.comment_personality ?? 'friendly',
			dmHandoffEnabled: aiSettings?.comment_dm_handoff_enabled ?? true,
			dmReplyVariations: variations,
			knowledgeDocs: kbHits.map((d) => ({ title: d.title, content: d.content }))
		});

		const plan = decideCommentExecution({
			aiResult: result,
			mode: 'copilot',
			platform: comment.platform,
			commentDmHandoffEnabled: aiSettings?.comment_dm_handoff_enabled ?? true,
			commentDmReplyVariations: variations,
			commentAutoReplyPositive: aiSettings?.comment_auto_reply_positive ?? true,
			commentAutoReplyPlayful: aiSettings?.comment_auto_reply_playful ?? true,
			commentNegativePolicy: aiSettings?.comment_negative_policy ?? 'empathy_to_dm',
			seed: `${comment.id}-${Date.now()}`
		});

		const admin = isUuid(org.id) ? getSupabaseAdminClient() : null;
		if (admin) {
			await admin
				.from('public_comments')
				.update({
					ai_intent: result.intent,
					ai_sentiment: result.sentiment,
					ai_safety_risk: result.safety_risk,
					ai_suggested_reply: plan.publicReply,
					ai_suggested_dm: plan.privateDm
				})
				.eq('id', comment.id)
				.eq('organization_id', org.id);
		}

		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: quota.usagePeriodId,
			action: 'auto_reply',
			billableUnits: 1,
			model,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			agentRole: 'pebble'
		});

		return json(
			{
				ok: true,
				suggestion: {
					intent: result.intent,
					sentiment: result.sentiment,
					safetyRisk: result.safety_risk,
					publicReply: plan.publicReply ?? '',
					privateDm: plan.privateDm ?? ''
				}
			},
			{ headers: NO_STORE_HEADERS }
		);
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error ? err.message : 'No se pudo generar sugerencia con Pebble'
			},
			{ status: 500, headers: NO_STORE_HEADERS }
		);
	}
};
