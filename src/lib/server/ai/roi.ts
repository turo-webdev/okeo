import type {
	AiRoiMetrics,
	AiRoiOriginBreakdown,
	Conversation,
	ConversationOriginType,
	Deal,
	PipelineStage
} from '$lib/types/domain';
import { isStageWonOutcome } from './qualification';

export type RoiConversationInput = Pick<
	Conversation,
	| 'id'
	| 'contact_id'
	| 'ai_reply_count'
	| 'ai_paused'
	| 'ai_pause_source'
	| 'ai_handoff_reason'
	| 'followup_sent_at'
	| 'followup_count'
	| 'last_inbound_at'
	| 'origin_type'
>;

export type RoiDealInput = Pick<
	Deal,
	'id' | 'contact_id' | 'conversation_id' | 'stage_id' | 'value_cents'
>;

export type RoiStageInput = Pick<
	PipelineStage,
	'id' | 'name' | 'slug' | 'is_terminal' | 'terminal_outcome'
>;

/**
 * Calcula métricas de desempeño y atribución comercial (ROI) del asistente IA
 * sin filtrar datos de otros workspaces.
 */
export function computeAiRoiMetrics(params: {
	conversations: RoiConversationInput[];
	deals: RoiDealInput[];
	stages: RoiStageInput[];
	currency: string;
	usageByAgent?: { kindred: number; pebble: number; nook: number; reach: number };
}): AiRoiMetrics {
	const stageById = new Map(params.stages.map((s) => [s.id, s]));
	const aiConversations = params.conversations
		.filter((c) => (c.ai_reply_count ?? 0) > 0)
		.sort((a, b) => a.id.localeCompare(b.id));
	const aiConvIds = new Set(aiConversations.map((c) => c.id));
	const aiContactIds = new Set(aiConversations.map((c) => c.contact_id));

	const handoffBySource: Record<string, number> = {};
	let handoffCount = 0;
	let followupsSentCount = 0;
	let followupsRecoveredCount = 0;

	const convById = new Map(aiConversations.map((c) => [c.id, c]));
	const convByContactId = new Map<string, RoiConversationInput>();

	for (const conv of aiConversations) {
		if (!convByContactId.has(conv.contact_id)) {
			convByContactId.set(conv.contact_id, conv);
		}
		if (conv.ai_paused) {
			handoffCount++;
			const sourceKey = conv.ai_pause_source ?? 'manual_human';
			handoffBySource[sourceKey] = (handoffBySource[sourceKey] ?? 0) + 1;
		}
		if ((conv.followup_count ?? 0) > 0) {
			followupsSentCount++;
			const inboundMs = conv.last_inbound_at ? Date.parse(conv.last_inbound_at) : NaN;
			const followupMs = conv.followup_sent_at ? Date.parse(conv.followup_sent_at) : NaN;
			// Si `followup_sent_at` fue limpiado tras un mensaje entrante o llegó otro inbound después, se recuperó
			if (
				conv.followup_sent_at === null ||
				(Number.isFinite(inboundMs) && Number.isFinite(followupMs) && inboundMs > followupMs)
			) {
				followupsRecoveredCount++;
			}
		}
	}

	const totalAiConversations = aiConversations.length;
	const aiResolvedCount = Math.max(0, totalAiConversations - handoffCount);
	const aiResolutionRatePct =
		totalAiConversations > 0 ? Math.round((aiResolvedCount / totalAiConversations) * 100) : 0;

	let aiTouchedOpenPipelineCents = 0;
	let aiTouchedWonDealsCount = 0;
	let aiTouchedWonRevenueCents = 0;

	const originTotals = new Map<
		ConversationOriginType,
		{ conversations: number; wonDeals: number; wonRevenueCents: number }
	>();
	const ensureOriginBucket = (origin: ConversationOriginType) => {
		let bucket = originTotals.get(origin);
		if (!bucket) {
			bucket = { conversations: 0, wonDeals: 0, wonRevenueCents: 0 };
			originTotals.set(origin, bucket);
		}
		return bucket;
	};

	for (const conv of aiConversations) {
		const origin = conv.origin_type ?? 'direct';
		ensureOriginBucket(origin).conversations += 1;
	}

	for (const deal of params.deals) {
		const linkedByConv = deal.conversation_id ? aiConvIds.has(deal.conversation_id) : false;
		const linkedByContact = aiContactIds.has(deal.contact_id);
		if (!linkedByConv && !linkedByContact) continue;

		const stage = stageById.get(deal.stage_id);
		const safeValue = Math.max(0, Number(deal.value_cents ?? 0) || 0);
		if (stage && isStageWonOutcome(stage)) {
			aiTouchedWonDealsCount++;
			aiTouchedWonRevenueCents += safeValue;
			const conv =
				(deal.conversation_id ? convById.get(deal.conversation_id) : undefined) ??
				convByContactId.get(deal.contact_id);
			const origin = conv?.origin_type ?? 'direct';
			const bucket = ensureOriginBucket(origin);
			bucket.wonDeals += 1;
			bucket.wonRevenueCents += safeValue;
		} else if (!stage?.is_terminal) {
			aiTouchedOpenPipelineCents += safeValue;
		}
	}

	const originOrder: ConversationOriginType[] = ['ad', 'comment', 'post', 'direct'];
	const originBreakdown: AiRoiOriginBreakdown[] = originOrder
		.filter((origin) => originTotals.has(origin))
		.map((originType) => {
			const bucket = originTotals.get(originType)!;
			return {
				originType,
				conversationsCount: bucket.conversations,
				wonDealsCount: bucket.wonDeals,
				wonRevenueCents: bucket.wonRevenueCents
			};
		});

	return {
		currency: params.currency || 'MXN',
		totalAiConversations,
		aiResolvedCount,
		aiResolutionRatePct,
		handoffCount,
		handoffBySource,
		followupsSentCount,
		followupsRecoveredCount,
		aiTouchedOpenPipelineCents,
		aiTouchedWonDealsCount,
		aiTouchedWonRevenueCents,
		originBreakdown,
		...(params.usageByAgent ? { usageByAgent: params.usageByAgent } : {})
	};
}
