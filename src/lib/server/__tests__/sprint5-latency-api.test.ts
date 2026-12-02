import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { GEMINI_API_KEY: '' }
}));

import { GEMINI_FALLBACK_CHAT_MODELS } from '$lib/server/ai/client';
import {
	processAiDebounceJob,
	type AiDebounceJob,
	type AiProcessorContext,
	type AiProcessorDeps
} from '$lib/server/ai/processor';

function makeContext(overrides?: Partial<AiProcessorContext>): AiProcessorContext {
	return {
		org: {
			id: '11111111-1111-4111-8111-111111111111',
			name: 'Clinica Sol',
			currency: 'MXN',
			subscription_status: 'active',
			billing_mode: 'per_channel',
			trial_ends_at: null,
			ai_overage_enabled: false
		},
		channel: {
			id: '22222222-2222-4222-8222-222222222222',
			external_account_id: 'acc_live_1',
			platform: 'whatsapp',
			status: 'active'
		},
		conv: {
			id: '33333333-3333-4333-8333-333333333333',
			organization_id: '11111111-1111-4111-8111-111111111111',
			channel_id: '22222222-2222-4222-8222-222222222222',
			contact_id: '44444444-4444-4444-8444-444444444444',
			external_thread_id: 'thr_1',
			platform: 'whatsapp',
			ai_paused: false,
			ai_reply_count: 0,
			last_inbound_at: new Date(Date.now() - 60_000).toISOString()
		},
		aiSettings: {
			enabled: true,
			auto_reply_enabled: true,
			auto_qualify_enabled: true,
			handle_inbound_audio: 'transcribe_and_reply',
			business_context: 'Clínica dental',
			tone: 'professional',
			handoff_rules: '',
			max_ai_replies_per_thread: 5
		},
		contact: {
			id: '44444444-4444-4444-8444-444444444444',
			name: 'Ana Ruiz',
			email: null,
			phone: null
		},
		recentMessages: [
			{
				id: 10,
				direction: 'inbound',
				body: 'Hola, ¿tienen citas mañana?',
				attachments: []
			}
		],
		defaultPipelineId: '55555555-5555-4555-8555-555555555555',
		stages: [
			{
				id: 'stg_new',
				pipeline_id: '55555555-5555-4555-8555-555555555555',
				name: 'Nuevos',
				slug: 'new',
				position: 1000,
				is_terminal: false,
				terminal_outcome: null,
				ai_qualification_hint: 'Inicial'
			},
			{
				id: 'stg_qual',
				pipeline_id: '55555555-5555-4555-8555-555555555555',
				name: 'Calificado',
				slug: 'qualified',
				position: 2000,
				is_terminal: false,
				terminal_outcome: null,
				ai_qualification_hint: 'Quiere cita'
			}
		],
		latestDeal: null,
		hasReadyKnowledge: true,
		usagePeriod: {
			id: 1,
			used_ai_replies: 5,
			included_ai_replies: 100,
			bonus_ai_replies: 0
		},
		...overrides
	};
}

function makeDeps(
	ctx: AiProcessorContext,
	callOrder: string[],
	overrides?: Partial<AiProcessorDeps>
): AiProcessorDeps {
	return {
		acquireLease: vi.fn(async () => ({ acquired: true, reason: 'ok' })),
		releaseLease: vi.fn(async () => {}),
		verifyReadyForSend: vi.fn(async () => ({ ready: true, reason: 'ok' })),
		loadContext: vi.fn(async () => ctx),
		mirrorAttachment: vi.fn(async () => null),
		downloadPrivateMedia: vi.fn(async () => null),
		saveInboundAttachments: vi.fn(async () => {}),
		pauseConversation: vi.fn(async () => {
			callOrder.push('pauseConversation');
		}),
		searchKnowledge: vi.fn(async () => {
			callOrder.push('searchKnowledge');
			return [{ title: 'Horarios', content: 'Lunes a sábado 9am-6pm' }];
		}),
		generateReply: vi.fn(async () => ({
			result: {
				reply_text: 'Sí, tenemos horarios disponibles mañana.',
				needs_human_handoff: false,
				handoff_reason: null,
				lead_qualification: {
					score: 80,
					intent: 'Agendar cita',
					recommended_stage_slug: 'qualified',
					summary: 'Quiere cita mañana',
					extracted_fields: { email: null, phone: null, estimated_value_cents: null }
				}
			},
			model: 'gemini-2.5-flash',
			usage: { inputTokens: 300, outputTokens: 80 }
		})),
		saveQualification: vi.fn(async () => {
			callOrder.push('saveQualification');
		}),
		consumeQuota: vi.fn(async () => ({
			allowed: true,
			reason: 'ok',
			usagePeriodId: 1,
			usedAiReplies: 6,
			includedAiReplies: 100,
			overageAiReplies: 0,
			draftCount: 0,
			testChatCount: 0
		})),
		sendMessage: vi.fn(async () => {
			callOrder.push('sendMessage');
			return { externalMessageId: 'ext_1', sentAt: new Date().toISOString() };
		}),
		persistOutboundAiMessage: vi.fn(async () => {
			callOrder.push('persistOutboundAiMessage');
		}),
		recordLedger: vi.fn(async () => {
			callOrder.push('recordLedger');
		}),
		...overrides
	};
}

const baseJob: AiDebounceJob = {
	organizationId: '11111111-1111-4111-8111-111111111111',
	conversationId: '33333333-3333-4333-8333-333333333333',
	messageId: 10
};

describe('Sprint 5 latency & API optimizations', () => {
	it('sends reply before saveQualification on auto-reply path and still qualifies non-send paths', async () => {
		const replyOrder: string[] = [];
		const replyDeps = makeDeps(makeContext(), replyOrder);
		const replyRes = await processAiDebounceJob(baseJob, replyDeps);
		expect(replyRes.status).toBe('replied');
		expect(replyOrder.indexOf('sendMessage')).toBeGreaterThan(-1);
		expect(replyOrder.indexOf('saveQualification')).toBeGreaterThan(
			replyOrder.indexOf('sendMessage')
		);

		const copilotOrder: string[] = [];
		const copilotDeps = makeDeps(
			makeContext({
				aiSettings: { ...makeContext().aiSettings, auto_reply_enabled: false }
			}),
			copilotOrder
		);
		expect((await processAiDebounceJob(baseJob, copilotDeps)).status).toBe('qualified_only');
		expect(copilotOrder).toContain('saveQualification');

		const handoffOrder: string[] = [];
		const handoffDeps = makeDeps(makeContext(), handoffOrder, {
			generateReply: vi.fn(async () => ({
				result: {
					reply_text: 'Te paso con un asesor.',
					needs_human_handoff: true,
					handoff_reason: 'Pidió humano',
					lead_qualification: {
						score: 70,
						intent: 'Soporte',
						recommended_stage_slug: 'new',
						summary: 'Pide asesor',
						extracted_fields: { email: null, phone: null, estimated_value_cents: null }
					}
				},
				model: 'gemini-2.5-flash',
				usage: { inputTokens: 200, outputTokens: 50 }
			}))
		});
		expect((await processAiDebounceJob(baseJob, handoffDeps)).status).toBe('handoff');
		expect(handoffOrder).toContain('saveQualification');

		const abortOrder: string[] = [];
		const abortDeps = makeDeps(makeContext(), abortOrder, {
			verifyReadyForSend: vi.fn(async () => ({ ready: false, reason: 'ai_paused' }))
		});
		expect((await processAiDebounceJob(baseJob, abortDeps)).status).toBe('aborted_pre_send');
		expect(abortOrder).toContain('saveQualification');
	});

	it('skips searchKnowledge when hasReadyKnowledge is false and runs it when true', async () => {
		const orderNoKb: string[] = [];
		const depsNoKb = makeDeps(makeContext({ hasReadyKnowledge: false }), orderNoKb);
		await processAiDebounceJob(baseJob, depsNoKb);
		expect(depsNoKb.searchKnowledge).not.toHaveBeenCalled();

		const orderWithKb: string[] = [];
		const depsWithKb = makeDeps(makeContext({ hasReadyKnowledge: true }), orderWithKb);
		await processAiDebounceJob(baseJob, depsWithKb);
		expect(depsWithKb.searchKnowledge).toHaveBeenCalledTimes(1);
	});

	it('uses only valid gemini-2.5-* fallback models and keeps max_batch_timeout <= 1 in wrangler.jsonc', () => {
		expect(GEMINI_FALLBACK_CHAT_MODELS.length).toBeGreaterThan(0);
		for (const model of GEMINI_FALLBACK_CHAT_MODELS) {
			expect(model.startsWith('gemini-2.5-')).toBe(true);
		}

		const wranglerRaw = readFileSync(resolve(process.cwd(), 'wrangler.jsonc'), 'utf8');
		const parsed = JSON.parse(wranglerRaw) as {
			queues?: { consumers?: Array<{ queue: string; max_batch_timeout?: number }> };
		};
		const consumer = parsed.queues?.consumers?.find((c) => c.queue === 'okeo-ai-jobs');
		expect(consumer?.max_batch_timeout).toBeDefined();
		expect(consumer?.max_batch_timeout).toBeLessThanOrEqual(1);
	});
});
