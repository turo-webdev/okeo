import type { Json } from '$lib/types/database.types';
import type { AiPauseSource, AiUserSentiment, ContactLifecycle, PipelineStage } from '$lib/types/domain';
import type { InboundAiTurnResult } from './client';

export const DEFAULT_HANDOFF_MESSAGE =
	'Te paso con alguien de nuestro equipo para continuar atendiéndote enseguida.';

const GENERIC_CONTACT_FIRST_NAMES = new Set([
	'contacto',
	'cliente',
	'usuario',
	'demo',
	'prospecto',
	'visitante'
]);

export function extractSafeFirstName(rawName: string | null | undefined): string | null {
	const firstToken = (rawName ?? '').trim().split(/\s+/)[0] ?? '';
	if (!/^\p{L}{2,24}$/u.test(firstToken)) return null;
	if (GENERIC_CONTACT_FIRST_NAMES.has(firstToken.toLowerCase())) return null;
	return firstToken;
}

export function shouldAutoResumeConversation(params: {
	conv: {
		ai_paused: boolean;
		ai_paused_at?: string | null;
		ai_pause_source?: AiPauseSource | null;
		last_human_reply_at?: string | null;
		last_message_at?: string | null;
	};
	aiSettings: {
		auto_resume_after_hours?: number | null;
		auto_resume_after_human_hours?: number | null;
	};
	nowMs?: number;
}): { shouldResume: boolean; reason: string } {
	if (!params.conv.ai_paused) {
		return { shouldResume: false, reason: 'not_paused' };
	}

	const isHumanPause =
		params.conv.ai_pause_source === 'manual_human' ||
		params.conv.ai_pause_source === 'external_human';
	const thresholdHours = isHumanPause
		? params.aiSettings.auto_resume_after_human_hours
		: params.aiSettings.auto_resume_after_hours;

	if (!thresholdHours || thresholdHours <= 0) {
		return {
			shouldResume: false,
			reason: isHumanPause ? 'human_auto_resume_disabled' : 'auto_resume_disabled'
		};
	}

	const parseMs = (iso?: string | null): number => {
		if (!iso) return NaN;
		const ms = Date.parse(iso);
		return Number.isFinite(ms) ? ms : NaN;
	};

	let baseMs = NaN;
	if (isHumanPause) {
		const candidates = [
			parseMs(params.conv.last_human_reply_at),
			parseMs(params.conv.ai_paused_at)
		].filter((ms) => Number.isFinite(ms));
		if (candidates.length > 0) {
			baseMs = Math.max(...candidates);
		}
	} else {
		const pausedMs = parseMs(params.conv.ai_paused_at);
		const lastMsgMs = parseMs(params.conv.last_message_at);
		baseMs = Number.isFinite(pausedMs) ? pausedMs : lastMsgMs;
	}

	if (!Number.isFinite(baseMs)) {
		return { shouldResume: false, reason: 'missing_pause_timestamp' };
	}

	const nowMs = params.nowMs ?? Date.now();
	if (nowMs - baseMs >= thresholdHours * 3_600_000) {
		return {
			shouldResume: true,
			reason: isHumanPause ? 'auto_resumed_after_human_timeout' : 'auto_resumed_after_pause_timeout'
		};
	}

	return { shouldResume: false, reason: 'pause_window_active' };
}

export function mergeTrailingInboundBurst(
	messages: Array<{
		id: number;
		direction: 'inbound' | 'outbound';
		sender_type?: string;
		body: string;
		created_at?: string;
	}>,
	targetMessageId: number
): {
	userMessage: string;
	history: Array<{
		role: 'user' | 'assistant';
		text: string;
		senderType?: 'contact' | 'ai' | 'agent' | 'external_human';
		createdAt?: string;
	}>;
	hoursSinceLastTurn: number | null;
	hadHumanIntervention: boolean;
} {
	const upToTarget = messages.filter((m) => m.id <= targetMessageId);
	let burstStartIdx = upToTarget.length;
	for (let i = upToTarget.length - 1; i >= 0; i--) {
		if (upToTarget[i].direction === 'inbound') {
			burstStartIdx = i;
		} else {
			break;
		}
	}

	const burst = upToTarget.slice(burstStartIdx);
	const prior = upToTarget.slice(0, burstStartIdx).slice(-14);

	const joinedBurst = burst
		.map((m) => m.body.trim())
		.filter((b) => b.length > 0)
		.join('\n');
	const userMessage = joinedBurst || '[Mensaje entrante]';

	const history = prior.map((m) => ({
		role: m.direction === 'inbound' ? ('user' as const) : ('assistant' as const),
		text: m.body,
		...(m.sender_type
			? { senderType: m.sender_type as 'contact' | 'ai' | 'agent' | 'external_human' }
			: {}),
		...(m.created_at ? { createdAt: m.created_at } : {})
	}));

	const hadHumanIntervention = prior.some(
		(m) => m.sender_type === 'agent' || m.sender_type === 'external_human'
	);

	let hoursSinceLastTurn: number | null = null;
	const lastPrior = prior.at(-1);
	const firstBurst = burst[0];
	if (lastPrior?.created_at && firstBurst?.created_at) {
		const priorMs = Date.parse(lastPrior.created_at);
		const burstMs = Date.parse(firstBurst.created_at);
		if (Number.isFinite(priorMs) && Number.isFinite(burstMs) && burstMs >= priorMs) {
			hoursSinceLastTurn = (burstMs - priorMs) / 3_600_000;
		}
	}

	return {
		userMessage,
		history,
		hoursSinceLastTurn,
		hadHumanIntervention
	};
}

export function evaluateFrictionEscalation(params: {
	currentRepairCount: number;
	isRepairTurn?: boolean;
	userSentiment?: AiUserSentiment;
	modelRequestedHandoff: boolean;
	modelHandoffReason: string | null;
}): {
	shouldHandoff: boolean;
	reason: string | null;
	nextRepairCount: number;
} {
	const nextRepairCount = params.isRepairTurn
		? Math.max(0, Math.round(params.currentRepairCount)) + 1
		: 0;

	if (params.modelRequestedHandoff) {
		return {
			shouldHandoff: true,
			reason:
				params.modelHandoffReason?.trim() ||
				'Escalación automática solicitada por el asistente IA',
			nextRepairCount
		};
	}

	if (nextRepairCount >= 3) {
		return {
			shouldHandoff: true,
			reason: 'Fricción o confusión repetida detectada (escalación automática)',
			nextRepairCount
		};
	}

	if (params.userSentiment === 'frustrated' && nextRepairCount >= 2) {
		return {
			shouldHandoff: true,
			reason: 'Cliente frustrado tras intentos sin resolver (escalación automática)',
			nextRepairCount
		};
	}

	return {
		shouldHandoff: false,
		reason: null,
		nextRepairCount
	};
}

export function isWithinMeta24hWindow(lastInboundAt: string | null): boolean {
	if (!lastInboundAt) return false;
	const diffMs = Date.now() - new Date(lastInboundAt).getTime();
	return diffMs <= 24 * 60 * 60 * 1000;
}

export function isStageWonOutcome(stage: {
	is_terminal?: boolean;
	terminal_outcome?: string | null;
	slug?: string;
	name?: string;
}): boolean {
	if (!stage.is_terminal) return false;
	if (stage.terminal_outcome === 'won') return true;
	if (stage.terminal_outcome === 'lost') return false;
	const slug = (stage.slug ?? '').toLowerCase();
	const name = (stage.name ?? '').toLowerCase();
	return (
		slug === 'won' ||
		slug === 'ganado' ||
		slug === 'cliente' ||
		slug === 'closed_won' ||
		name.includes('ganad') ||
		name.includes('cliente')
	);
}

export function deriveContactLifecycle(params: {
	hasWonDeal: boolean;
	hasOpenDeal: boolean;
	contactTags: string[];
	leadScore: number;
	priorConversationsCount?: number;
	hasPriorHistory?: boolean;
	hasLeadSummary?: boolean;
}): ContactLifecycle {
	const normalizedTags = params.contactTags.map((t) => t.trim().toLowerCase());
	if (
		params.hasWonDeal ||
		normalizedTags.includes('cliente') ||
		normalizedTags.includes('customer')
	) {
		return 'existing_customer';
	}
	if (
		params.hasOpenDeal ||
		Boolean(params.hasPriorHistory) ||
		Boolean(params.hasLeadSummary) ||
		(params.priorConversationsCount ?? 0) > 1
	) {
		return 'returning_lead';
	}
	return 'new_lead';
}

export interface QualificationPlan {
	contactId: string;
	contactPatch: {
		lead_score: number;
		lead_summary: string;
		ai_intent_label: string;
		email?: string;
		phone?: string;
	};
	dealUpdate: {
		dealId: string;
		stageId: string;
		stageChanged: boolean;
		lastMovedBy: 'ai';
		aiLastReason: string;
		qualificationData: Json;
		valueCents?: number;
	} | null;
	dealInsert: {
		pipelineId: string;
		stageId: string;
		contactId: string;
		conversationId: string;
		title: string;
		dealType: string;
		valueCents: number;
		currency: 'MXN' | 'USD';
		lastMovedBy: 'ai';
		aiLastReason: string;
		qualificationData: Json;
	} | null;
}

export interface QualificationContextInput {
	org: { currency: string };
	conv: { id: string };
	contact: {
		id: string;
		name: string;
		email: string | null;
		phone: string | null;
	} | null;
	defaultPipelineId: string | null;
	stages: Array<Pick<PipelineStage, 'id' | 'slug' | 'is_terminal'>>;
	latestDeal: {
		id: string;
		stage_id: string;
		value_cents: number;
	} | null;
}

export function resolveQualificationPlan(
	ctx: QualificationContextInput,
	turn: InboundAiTurnResult,
	nonTerminalStages: Array<Pick<PipelineStage, 'id' | 'slug' | 'is_terminal'>>
): QualificationPlan | null {
	if (!ctx.contact) return null;

	const { lead_qualification: lq } = turn;
	const contactPatch: QualificationPlan['contactPatch'] = {
		lead_score: Math.min(100, Math.max(0, Math.round(lq.score))),
		lead_summary: lq.summary,
		ai_intent_label: lq.intent
	};
	if (!ctx.contact.email && lq.extracted_fields.email) {
		contactPatch.email = lq.extracted_fields.email;
	}
	if (!ctx.contact.phone && lq.extracted_fields.phone) {
		contactPatch.phone = lq.extracted_fields.phone;
	}

	if (!ctx.defaultPipelineId || nonTerminalStages.length === 0) {
		return { contactId: ctx.contact.id, contactPatch, dealUpdate: null, dealInsert: null };
	}

	const targetStage =
		(lq.recommended_stage_slug
			? nonTerminalStages.find((s) => s.slug === lq.recommended_stage_slug)
			: null) ?? null;

	const latestDealStage = ctx.latestDeal
		? (ctx.stages.find((s) => s.id === ctx.latestDeal!.stage_id) ?? null)
		: null;

	const qualificationData: Json = {
		intent: lq.intent,
		score: contactPatch.lead_score,
		recommended_stage_slug: targetStage?.slug ?? null,
		extracted_fields: {
			email: lq.extracted_fields.email,
			phone: lq.extracted_fields.phone,
			estimated_value_cents: lq.extracted_fields.estimated_value_cents
		}
	};
	const extractedValue = lq.extracted_fields.estimated_value_cents;

	if (ctx.latestDeal && latestDealStage && !latestDealStage.is_terminal) {
		const nextStageId = targetStage?.id ?? ctx.latestDeal.stage_id;
		return {
			contactId: ctx.contact.id,
			contactPatch,
			dealUpdate: {
				dealId: ctx.latestDeal.id,
				stageId: nextStageId,
				stageChanged: nextStageId !== ctx.latestDeal.stage_id,
				lastMovedBy: 'ai',
				aiLastReason: lq.summary,
				qualificationData,
				...(ctx.latestDeal.value_cents === 0 && extractedValue
					? { valueCents: extractedValue }
					: {})
			},
			dealInsert: null
		};
	}

	// Sin deal previo o el único deal previo está en etapa terminal (Ganado/Perdido):
	// nunca modificar el deal terminal; crear un nuevo deal abierto (AGENTS.md §5).
	const initialStage = targetStage ?? nonTerminalStages[0];
	return {
		contactId: ctx.contact.id,
		contactPatch,
		dealUpdate: null,
		dealInsert: {
			pipelineId: ctx.defaultPipelineId,
			stageId: initialStage.id,
			contactId: ctx.contact.id,
			conversationId: ctx.conv.id,
			title: `${ctx.contact.name} · ${lq.intent || 'Oportunidad'}`,
			dealType: 'Consulta entrante',
			valueCents: extractedValue ?? 0,
			currency: ctx.org.currency === 'USD' ? 'USD' : 'MXN',
			lastMovedBy: 'ai',
			aiLastReason: lq.summary,
			qualificationData
		}
	};
}
