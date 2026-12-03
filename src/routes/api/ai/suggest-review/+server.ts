import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { generateReviewReplyTurn } from '$lib/server/ai/client';
import { searchWorkspaceKnowledge } from '$lib/server/ai/rag';
import { consumeAiQuota, recordAiUsageLedger } from '$lib/server/ai/usage';
import { getAiPageData, getInboxPageData } from '$lib/server/crm/repository';
import { isUuid } from '$lib/server/ids';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';

const suggestReviewSchema = z.object({
	organizationId: z.string().min(1),
	reviewId: z.string().min(1)
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, suggestReviewSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'agent');

	const [inboxData, aiData] = await Promise.all([
		getInboxPageData(org.id, event.locals),
		getAiPageData(org.id, event.locals)
	]);
	const review = inboxData?.reviews.find((r) => r.id === body.reviewId);
	if (!review) {
		return json({ error: 'Reseña no encontrada' }, { status: 404, headers: NO_STORE_HEADERS });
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

	const hasReadyDocs = (aiData?.knowledgeDocuments ?? []).some((d) => d.status === 'ready');
	const kbHits = hasReadyDocs
		? await searchWorkspaceKnowledge({
				organizationId: org.id,
				query: review.body || 'servicio al cliente',
				fallbackDocs: aiData?.knowledgeDocuments ?? [],
				limit: 3
			})
		: [];

	const aiSettings = aiData?.aiSettings;

	try {
		const { result, model, usage } = await generateReviewReplyTurn({
			organizationName: org.name,
			businessContext: aiSettings?.business_context ?? '',
			authorName: review.author_name,
			rating: review.rating,
			body: review.body,
			providerPlatform: review.provider_platform,
			personality: aiSettings?.comment_personality ?? 'friendly',
			knowledgeDocs: kbHits.map((d) => ({ title: d.title, content: d.content }))
		});

		const admin = isUuid(org.id) ? getSupabaseAdminClient() : null;
		if (admin) {
			await admin
				.from('reviews')
				.update({ ai_suggested_reply: result.reply_text })
				.eq('id', review.id)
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
					replyText: result.reply_text,
					safetyRisk: result.safety_risk
				}
			},
			{ headers: NO_STORE_HEADERS }
		);
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error ? err.message : 'No se pudo generar respuesta de reseña'
			},
			{ status: 500, headers: NO_STORE_HEADERS }
		);
	}
};
