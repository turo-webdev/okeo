import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { generateAdCopyWithReach } from '$lib/server/ai/client';
import { searchWorkspaceKnowledge } from '$lib/server/ai/rag';
import { consumeAiQuota, recordAiUsageLedger } from '$lib/server/ai/usage';
import { getAiPageData, getInboxPageData } from '$lib/server/crm/repository';

const adsCopySchema = z.object({
	organizationId: z.string().min(1),
	platform: z.enum(['instagram', 'facebook', 'metaads', 'googleads', 'tiktokads']),
	objective: z.enum(['messages', 'traffic', 'engagement']),
	offerOrAngle: z.string().trim().min(2, 'Describe brevemente la oferta o ángulo del anuncio').max(600)
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, adsCopySchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'agent');

	const quota = await consumeAiQuota({
		organizationId: org.id,
		action: 'auto_reply'
	});
	if (!quota.allowed) {
		const isInactive = quota.reason === 'subscription_inactive';
		return json(
			{
				error: isInactive
					? 'Tu suscripción requiere regularización para usar Reach.'
					: 'Se agotaron las respuestas de IA disponibles en tu período.',
				code: isInactive ? 'SUBSCRIPTION_INACTIVE' : 'AI_QUOTA_EXHAUSTED'
			},
			{ status: isInactive ? 402 : 429, headers: NO_STORE_HEADERS }
		);
	}

	const [aiData, inboxData] = await Promise.all([
		getAiPageData(org.id, event.locals),
		getInboxPageData(org.id, event.locals)
	]);

	const hasReadyDocs = (aiData?.knowledgeDocuments ?? []).some((d) => d.status === 'ready');
	const kbHits = hasReadyDocs
		? await searchWorkspaceKnowledge({
				organizationId: org.id,
				query: body.offerOrAngle,
				fallbackDocs: aiData?.knowledgeDocuments ?? [],
				limit: 4
			})
		: [];

	const recentQuestions = (inboxData?.comments ?? [])
		.filter((c) => c.body.trim().length >= 6)
		.slice(0, 5)
		.map((c) => c.body.trim().slice(0, 140));

	const nowMs = Date.now();
	const activeEvents = (aiData?.events ?? [])
		.filter((ev) => ev.is_active && Date.parse(ev.ends_at) >= nowMs)
		.slice(0, 3)
		.map((ev) => ({
			title: ev.title,
			description: ev.description,
			startsAt: ev.starts_at,
			endsAt: ev.ends_at,
			locationOrUrl: ev.location_or_url,
			ctaInstructions: ev.cta_instructions
		}));

	try {
		const proposal = await generateAdCopyWithReach({
			organizationName: org.name,
			businessContext: aiData?.aiSettings?.business_context ?? '',
			platform: body.platform,
			objective: body.objective,
			offerOrAngle: body.offerOrAngle,
			currency: org.currency || 'MXN',
			adsInstructions: aiData?.aiSettings?.ads_instructions ?? '',
			knowledgeDocs: kbHits.map((d) => ({ title: d.title, content: d.content })),
			activeEvents,
			recentQuestions
		});

		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: quota.usagePeriodId,
			action: 'auto_reply',
			billableUnits: 1,
			model: proposal.model,
			inputTokens: proposal.tokensIn,
			outputTokens: proposal.tokensOut,
			agentRole: 'reach'
		});

		return json({ ok: true, proposal }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudo generar el anuncio con Reach'
			},
			{ status: 500, headers: NO_STORE_HEADERS }
		);
	}
};
