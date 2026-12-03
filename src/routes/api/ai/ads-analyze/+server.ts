import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { analyzeAdCampaignWithReach } from '$lib/server/ai/client';
import { isStageWonOutcome } from '$lib/server/ai/qualification';
import { consumeAiQuota, recordAiUsageLedger } from '$lib/server/ai/usage';
import { getAdsPageData, getAiPageData } from '$lib/server/crm/repository';

const adsAnalyzeSchema = z.object({
	organizationId: z.string().min(1),
	campaignId: z.string().min(1)
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, adsAnalyzeSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'agent');

	const [adsData, aiData] = await Promise.all([
		getAdsPageData(org.id, event.locals),
		getAiPageData(org.id, event.locals)
	]);

	const campaign = adsData.campaigns.find((c) => c.id === body.campaignId);
	if (!campaign) {
		return json(
			{ error: 'Campaña no encontrada en este workspace.' },
			{ status: 404, headers: NO_STORE_HEADERS }
		);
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
					? 'Tu suscripción requiere regularización para usar Reach.'
					: 'Se agotaron las respuestas de IA disponibles en tu período.',
				code: isInactive ? 'SUBSCRIPTION_INACTIVE' : 'AI_QUOTA_EXHAUSTED'
			},
			{ status: isInactive ? 402 : 429, headers: NO_STORE_HEADERS }
		);
	}

	const attributedConvs = adsData.conversations.filter((c) => c.source_ad_id === campaign.id);
	const attributedDeals = adsData.deals.filter((d) => d.source_ad_id === campaign.id);
	const stageById = new Map(adsData.stages.map((s) => [s.id, s]));

	let wonDealsCount = 0;
	let wonRevenueCents = 0;
	for (const deal of attributedDeals) {
		const stage = stageById.get(deal.stage_id);
		if (stage && isStageWonOutcome(stage)) {
			wonDealsCount += 1;
			wonRevenueCents += Math.max(0, Number(deal.value_cents ?? 0) || 0);
		}
	}

	const rawMetrics = campaign.metrics ?? {};
	const spend = typeof rawMetrics.spend === 'number' ? rawMetrics.spend : null;
	const impressions = typeof rawMetrics.impressions === 'number' ? rawMetrics.impressions : null;
	const clicks = typeof rawMetrics.clicks === 'number' ? rawMetrics.clicks : null;
	const ctrPct =
		impressions && impressions > 0 && clicks !== null
			? Number(((clicks / impressions) * 100).toFixed(2))
			: null;
	const cpc =
		spend !== null && clicks && clicks > 0 ? Number((spend / clicks).toFixed(2)) : null;

	const sourcePost = campaign.source_post_id
		? adsData.posts.find((p) => p.id === campaign.source_post_id) ?? null
		: null;

	try {
		const analysis = await analyzeAdCampaignWithReach({
			organizationName: org.name,
			campaignName: campaign.name,
			platform: campaign.platform,
			objective: campaign.objective,
			status: campaign.status,
			currency: campaign.currency || org.currency || 'MXN',
			dailyBudgetCents: campaign.daily_budget_cents,
			durationDays: campaign.duration_days,
			metrics: { spend, impressions, clicks, ctrPct, cpc },
			crm: {
				conversationsCount: attributedConvs.length,
				dealsCount: attributedDeals.length,
				wonDealsCount,
				wonRevenueCents
			},
			postCaption: sourcePost?.caption ?? null,
			adsInstructions: aiData?.aiSettings?.ads_instructions ?? ''
		});

		await recordAiUsageLedger({
			organizationId: org.id,
			usagePeriodId: quota.usagePeriodId,
			action: 'auto_reply',
			billableUnits: 1,
			model: analysis.model,
			inputTokens: analysis.tokensIn,
			outputTokens: analysis.tokensOut,
			agentRole: 'reach'
		});

		return json({ ok: true, analysis }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudo analizar la campaña con Reach'
			},
			{ status: 500, headers: NO_STORE_HEADERS }
		);
	}
};
