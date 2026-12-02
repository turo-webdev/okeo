import type { Json } from '$lib/types/database.types';
import type { ContactLifecycle, PipelineStage } from '$lib/types/domain';
import type { InboundAiTurnResult } from './client';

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
		params.leadScore > 0 ||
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
