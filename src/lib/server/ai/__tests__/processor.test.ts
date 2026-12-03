import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { GEMINI_API_KEY: '' }
}));

import { generateInboundAutoReplyTurn } from '../client';
import {
	DEFAULT_HANDOFF_MESSAGE,
	deriveContactLifecycle,
	evaluateFrictionEscalation,
	extractSafeFirstName,
	isStageWonOutcome,
	mergeTrailingInboundBurst,
	processAiDebounceJob,
	shouldAutoResumeConversation,
	type AiDebounceJob,
	type AiProcessorContext,
	type AiProcessorDeps,
	type QualificationPlan
} from '../processor';

function createBaseContext(overrides?: Partial<AiProcessorContext>): AiProcessorContext {
	const recentIso = new Date(Date.now() - 5 * 60_000).toISOString();
	return {
		org: {
			id: '11111111-1111-4111-8111-111111111111',
			name: 'Sportika Metepec',
			currency: 'MXN',
			subscription_status: 'trialing',
			billing_mode: 'trial',
			trial_ends_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
			ai_overage_enabled: false
		},
		channel: {
			id: '22222222-2222-4222-8222-222222222222',
			external_account_id: 'acc_zernio_1',
			platform: 'whatsapp',
			status: 'active'
		},
		conv: {
			id: '33333333-3333-4333-8333-333333333333',
			organization_id: '11111111-1111-4111-8111-111111111111',
			channel_id: '22222222-2222-4222-8222-222222222222',
			contact_id: '44444444-4444-4444-8444-444444444444',
			external_thread_id: 'thr_wa_1',
			platform: 'whatsapp',
			ai_paused: false,
			ai_reply_count: 0,
			last_inbound_at: recentIso
		},
		aiSettings: {
			enabled: true,
			auto_reply_enabled: true,
			auto_qualify_enabled: true,
			handle_inbound_audio: 'transcribe_and_reply',
			business_context: 'Club deportivo para parejas y familias.',
			tone: 'friendly',
			handoff_rules: 'Escalar si pide hablar con recepción.',
			max_ai_replies_per_thread: 5
		},
		contact: {
			id: '44444444-4444-4444-8444-444444444444',
			name: 'Sofía Mendoza',
			email: null,
			phone: null
		},
		recentMessages: [
			{
				id: 9,
				direction: 'outbound',
				body: '¡Hola! ¿En qué podemos ayudarte?',
				attachments: []
			},
			{
				id: 10,
				direction: 'inbound',
				body: 'Hola, quiero agendar visita para membresía familiar',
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
				ai_qualification_hint: 'Primer mensaje.'
			},
			{
				id: 'stg_qual',
				pipeline_id: '55555555-5555-4555-8555-555555555555',
				name: 'Calificado',
				slug: 'qualified',
				position: 2000,
				is_terminal: false,
				ai_qualification_hint: 'Quiere visita.'
			},
			{
				id: 'stg_won',
				pipeline_id: '55555555-5555-4555-8555-555555555555',
				name: 'Ganado',
				slug: 'won',
				position: 3000,
				is_terminal: true,
				ai_qualification_hint: ''
			}
		],
		latestDeal: {
			id: '66666666-6666-4666-8666-666666666666',
			stage_id: 'stg_new',
			value_cents: 0
		},
		usagePeriod: {
			id: 1,
			used_ai_replies: 10,
			included_ai_replies: 100
		},
		...overrides
	};
}

function createHarness(
	ctx: AiProcessorContext | null = createBaseContext(),
	custom?: Partial<AiProcessorDeps>
) {
	const released: Array<number | null> = [];
	const pausedReasons: string[] = [];
	const savedPlans: QualificationPlan[] = [];
	const sentMessages: Array<{ body: string; idempotencyKey: string }> = [];
	const outboundPersisted: Array<{ body: string; nextAiReplyCount: number }> = [];
	const ledgerEntries: Array<{ action: string; billableUnits: number; hasAudio?: boolean }> = [];
	const quotaCalls: string[] = [];

	const deps: AiProcessorDeps = {
		acquireLease: vi.fn(async () => ({ acquired: true, reason: 'ok' })),
		releaseLease: vi.fn(async (_orgId, _convId, processedId) => {
			released.push(processedId);
		}),
		verifyReadyForSend: vi.fn(async () => ({ ready: true, reason: 'ok' })),
		loadContext: vi.fn(async () => ctx),
		mirrorAttachment: vi.fn(async (p) => ({
			attachment: {
				storage_path: `${p.organizationId}/${p.conversationId}/${p.messageId}-note.ogg`,
				mime_type: p.mimeType ?? 'audio/ogg',
				file_name: p.fileName ?? 'note.ogg',
				size_bytes: 2048,
				kind: p.kind
			},
			base64Data: 'AAAA'
		})),
		downloadPrivateMedia: vi.fn(async () => null),
		saveInboundAttachments: vi.fn(async () => {}),
		pauseConversation: vi.fn(async (_orgId, _convId, reason) => {
			pausedReasons.push(reason);
		}),
		searchKnowledge: vi.fn(async () => [
			{ title: 'Membresías', content: 'Contamos con membresía de pareja y familiar.' }
		]),
		generateReply: vi.fn(async () => ({
			result: {
				reply_text: '¡Con gusto! Tenemos membresía familiar. ¿Qué día te gustaría visitarnos?',
				needs_human_handoff: false,
				handoff_reason: null,
				lead_qualification: {
					score: 88,
					intent: 'Agendar visita familiar',
					recommended_stage_slug: 'qualified',
					summary: 'Solicita visita para membresía familiar.',
					extracted_fields: {
						email: 'sofia@example.com',
						phone: '+525511223344',
						estimated_value_cents: 450000
					}
				}
			},
			model: 'gemini-3.5-flash-lite',
			usage: { inputTokens: 900, outputTokens: 120 }
		})),
		saveQualification: vi.fn(async (_orgId, plan) => {
			savedPlans.push(plan);
		}),
		consumeQuota: vi.fn(async ({ action }) => {
			quotaCalls.push(action);
			return {
				allowed: true,
				reason: 'ok',
				usagePeriodId: 1,
				usedAiReplies: 11,
				includedAiReplies: 100,
				overageAiReplies: 0,
				draftCount: 0,
				testChatCount: 0
			};
		}),
		sendMessage: vi.fn(async (params) => {
			sentMessages.push({ body: params.body, idempotencyKey: params.idempotencyKey });
			return {
				externalMessageId: 'ext_ai_reply_10',
				sentAt: new Date().toISOString()
			};
		}),
		persistOutboundAiMessage: vi.fn(async (params) => {
			outboundPersisted.push({
				body: params.body,
				nextAiReplyCount: params.nextAiReplyCount
			});
		}),
		recordLedger: vi.fn(async (entry) => {
			ledgerEntries.push({
				action: entry.action,
				billableUnits: entry.billableUnits,
				hasAudio: entry.hasAudio
			});
		}),
		...custom
	};

	const job: AiDebounceJob = {
		organizationId: '11111111-1111-4111-8111-111111111111',
		conversationId: '33333333-3333-4333-8333-333333333333',
		messageId: 10
	};

	return {
		deps,
		job,
		released,
		pausedReasons,
		savedPlans,
		sentMessages,
		outboundPersisted,
		ledgerEntries,
		quotaCalls
	};
}

describe('processAiDebounceJob guardrails & end-to-end orchestration', () => {
	it('skips without calling Gemini or releasing holder lock on debounce supersede or locked lease', async () => {
		const superseded = createHarness(createBaseContext(), {
			acquireLease: vi.fn(async () => ({
				acquired: false,
				reason: 'superseded_by_newer_message'
			}))
		});
		const res1 = await processAiDebounceJob(superseded.job, superseded.deps);
		expect(res1).toEqual({ status: 'skipped', reason: 'superseded_by_newer_message' });
		expect(superseded.deps.generateReply).not.toHaveBeenCalled();
		expect(superseded.deps.releaseLease).not.toHaveBeenCalled();

		const locked = createHarness(createBaseContext(), {
			acquireLease: vi.fn(async () => ({ acquired: false, reason: 'locked' }))
		});
		const res2 = await processAiDebounceJob(locked.job, locked.deps);
		expect(res2).toEqual({ status: 'skipped', reason: 'locked' });
		expect(locked.deps.releaseLease).not.toHaveBeenCalled();
	});

	it('skips an already processed inbound replay without consuming quota or sending', async () => {
		const h = createHarness(createBaseContext(), {
			acquireLease: vi.fn(async () => ({ acquired: false, reason: 'already_processed' }))
		});
		await expect(processAiDebounceJob(h.job, h.deps)).resolves.toEqual({ status: 'skipped', reason: 'already_processed' });
		expect(h.deps.loadContext).not.toHaveBeenCalled();
		expect(h.deps.consumeQuota).not.toHaveBeenCalled();
		expect(h.deps.sendMessage).not.toHaveBeenCalled();
	});

	it('aborts send and avoids burning reply quota when pre-send check detects human or burst message', async () => {
		const h = createHarness(createBaseContext(), {
			verifyReadyForSend: vi.fn(async () => ({ ready: false, reason: 'ai_paused' }))
		});

		const res = await processAiDebounceJob(h.job, h.deps);
		expect(res).toEqual({ status: 'aborted_pre_send', reason: 'ai_paused' });
		expect(h.quotaCalls).toHaveLength(0);
		expect(h.sentMessages).toHaveLength(0);
		expect(h.ledgerEntries).toEqual([
			{ action: 'qualify_only', billableUnits: 0, hasAudio: false }
		]);
		expect(h.released).toEqual([10]);
	});

	it('enforces Meta 24h window, trial expiration, thread reply limit, and quota exhaustion', async () => {
		const expired24h = createHarness(
			createBaseContext({
				conv: {
					...createBaseContext().conv,
					last_inbound_at: new Date(Date.now() - 25 * 3600_000).toISOString()
				}
			})
		);
		expect(await processAiDebounceJob(expired24h.job, expired24h.deps)).toEqual({
			status: 'skipped',
			reason: 'meta_24h_closed'
		});
		expect(expired24h.sentMessages).toHaveLength(0);

		const expiredTrial = createHarness(
			createBaseContext({
				org: {
					...createBaseContext().org,
					trial_ends_at: new Date(Date.now() - 3600_000).toISOString()
				}
			})
		);
		expect(await processAiDebounceJob(expiredTrial.job, expiredTrial.deps)).toEqual({
			status: 'skipped',
			reason: 'subscription_inactive'
		});

		const threadCap = createHarness(
			createBaseContext({
				conv: { ...createBaseContext().conv, ai_reply_count: 5 }
			})
		);
		expect(await processAiDebounceJob(threadCap.job, threadCap.deps)).toEqual({
			status: 'handoff',
			reason: 'thread_limit_reached'
		});
		expect(threadCap.pausedReasons[0]).toContain('Límite de respuestas');

		const exhausted = createHarness(
			createBaseContext({
				usagePeriod: { id: 1, used_ai_replies: 100, included_ai_replies: 100 }
			})
		);
		expect(await processAiDebounceJob(exhausted.job, exhausted.deps)).toEqual({
			status: 'skipped',
			reason: 'quota_exhausted'
		});
		expect(exhausted.deps.generateReply).not.toHaveBeenCalled();
	});

	it('handles inbound audio policy (handoff_human vs transcribe_and_reply)', async () => {
		const handoffAudio = createHarness(
			createBaseContext({
				aiSettings: {
					...createBaseContext().aiSettings,
					handle_inbound_audio: 'handoff_human'
				}
			})
		);
		const audioJob: AiDebounceJob = {
			...handoffAudio.job,
			rawAttachments: [
				{ url: 'https://cdn.example.com/voice.ogg', mimeType: 'audio/ogg', kind: 'audio' }
			]
		};
		const resHandoff = await processAiDebounceJob(audioJob, handoffAudio.deps);
		expect(resHandoff).toEqual({ status: 'handoff', reason: 'inbound_audio_handoff' });
		expect(handoffAudio.deps.saveInboundAttachments).toHaveBeenCalledTimes(1);
		expect(handoffAudio.deps.generateReply).not.toHaveBeenCalled();

		const transcribeAudio = createHarness(createBaseContext());
		const resTranscribe = await processAiDebounceJob(audioJob, transcribeAudio.deps);
		expect(resTranscribe.status).toBe('replied');
		expect(transcribeAudio.deps.generateReply).toHaveBeenCalledWith(
			expect.objectContaining({
				mediaParts: [{ mimeType: 'audio/ogg', base64Data: 'AAAA' }]
			})
		);
		expect(transcribeAudio.ledgerEntries).toEqual([
			{ action: 'auto_reply', billableUnits: 1, hasAudio: true }
		]);
	});

	it('never updates deals in terminal stages (creates new open deal) and rejects invalid/terminal slugs', async () => {
		const ctxTerminal = createBaseContext({
			latestDeal: {
				id: 'deal_won_999',
				stage_id: 'stg_won',
				value_cents: 900000
			}
		});
		const h = createHarness(ctxTerminal, {
			generateReply: vi.fn(async () => ({
				result: {
					reply_text: '¡Qué gusto saludarte de nuevo!',
					needs_human_handoff: false,
					handoff_reason: null,
					lead_qualification: {
						score: 75,
						intent: 'Nueva consulta',
						// Modelo intenta recomendar etapa terminal 'won' -> debe ser rechazado
						recommended_stage_slug: 'won',
						summary: 'Cliente previo escribe de nuevo.',
						extracted_fields: { email: null, phone: null, estimated_value_cents: null }
					}
				},
				model: 'gemini-3.5-flash-lite',
				usage: { inputTokens: 600, outputTokens: 80 }
			}))
		});

		const res = await processAiDebounceJob(h.job, h.deps);
		expect(res.status).toBe('replied');
		expect(h.savedPlans).toHaveLength(1);
		expect(h.savedPlans[0].dealUpdate).toBeNull();
		expect(h.savedPlans[0].dealInsert).toMatchObject({
			stageId: 'stg_new',
			contactId: ctxTerminal.contact!.id,
			lastMovedBy: 'ai'
		});
		expect(h.savedPlans[0].dealInsert?.qualificationData).toMatchObject({
			recommended_stage_slug: null
		});
	});

	it('executes full happy path: RAG, qualification update, atomic quota, ChannelProvider send, and lease release', async () => {
		const h = createHarness(createBaseContext());
		const res = await processAiDebounceJob(h.job, h.deps);

		expect(res).toEqual({
			status: 'replied',
			externalMessageId: 'ext_ai_reply_10',
			usagePeriodId: 1
		});
		expect(h.quotaCalls).toEqual(['auto_reply']);
		expect(h.sentMessages).toEqual([
			{
				body: '¡Con gusto! Tenemos membresía familiar. ¿Qué día te gustaría visitarnos?',
				idempotencyKey: 'ai-33333333-3333-4333-8333-333333333333-10'
			}
		]);
		expect(h.outboundPersisted).toEqual([
			{
				body: '¡Con gusto! Tenemos membresía familiar. ¿Qué día te gustaría visitarnos?',
				nextAiReplyCount: 1
			}
		]);
		expect(h.savedPlans[0].dealUpdate).toMatchObject({
			dealId: '66666666-6666-4666-8666-666666666666',
			stageId: 'stg_qual',
			stageChanged: true,
			valueCents: 450000
		});
		expect(h.ledgerEntries).toEqual([
			{ action: 'auto_reply', billableUnits: 1, hasAudio: false }
		]);
		expect(h.released).toEqual([10]);
	});

	it('derives contact lifecycle and injects funnel stage + max 5 active events into generateReply', async () => {
		expect(
			isStageWonOutcome({ is_terminal: true, terminal_outcome: 'won', slug: 'won', name: 'Ganado' })
		).toBe(true);
		expect(
			isStageWonOutcome({ is_terminal: true, terminal_outcome: 'lost', slug: 'lost', name: 'Perdido' })
		).toBe(false);
		expect(
			deriveContactLifecycle({
				hasWonDeal: true,
				hasOpenDeal: false,
				contactTags: [],
				leadScore: 0
			})
		).toBe('existing_customer');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: false,
				contactTags: ['VIP', 'Cliente'],
				leadScore: 0
			})
		).toBe('existing_customer');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: true,
				contactTags: [],
				leadScore: 20
			})
		).toBe('returning_lead');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: false,
				contactTags: [],
				leadScore: 0
			})
		).toBe('new_lead');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: false,
				contactTags: [],
				leadScore: 50
			})
		).toBe('new_lead');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: false,
				contactTags: [],
				leadScore: 0,
				hasPriorHistory: true
			})
		).toBe('returning_lead');
		expect(
			deriveContactLifecycle({
				hasWonDeal: false,
				hasOpenDeal: false,
				contactTags: [],
				leadScore: 0,
				hasLeadSummary: true
			})
		).toBe('returning_lead');

		const events = Array.from({ length: 7 }, (_, i) => ({
			title: `Evento ${i + 1}`,
			description: `Detalle ${i + 1}`,
			startsAt: '2026-12-10T18:00:00.000Z',
			endsAt: '2026-12-10T20:00:00.000Z'
		}));

		const ctx = createBaseContext({
			hasWonDeal: true,
			contact: {
				id: '44444444-4444-4444-8444-444444444444',
				name: 'Sofía Mendoza',
				email: null,
				phone: null,
				tags: ['mensualidad'],
				lead_score: 90,
				lead_summary: 'Socia activa desde enero.'
			},
			activeEvents: events
		});

		const h = createHarness(ctx);
		await processAiDebounceJob(h.job, h.deps);

		expect(h.deps.generateReply).toHaveBeenCalledTimes(1);
		const callArgs = vi.mocked(h.deps.generateReply).mock.calls[0][0];
		expect(callArgs.contactContext).toEqual({
			lifecycle: 'existing_customer',
			currentStageName: 'Nuevos',
			tags: ['mensualidad'],
			leadSummary: 'Socia activa desde enero.',
			leadScore: 90
		});
		expect(callArgs.activeEvents).toHaveLength(5);
	});

	it('adapts fallback replies for active events and existing customers when GEMINI_API_KEY is absent', async () => {
		const evTurn = await generateInboundAutoReplyTurn({
			organizationName: 'Sportika Metepec',
			businessContext: 'Club deportivo',
			handoffRules: '',
			tone: 'friendly',
			userMessage: '¿Qué evento tienen este mes?',
			knowledgeDocs: [],
			stages: [{ name: 'Nuevos', slug: 'new', hint: '' }],
			activeEvents: [
				{
					title: 'Open House 10 de Diciembre',
					description: 'Clases muestra gratis todo el día.',
					startsAt: '2026-12-10T16:00:00.000Z',
					endsAt: '2026-12-10T22:00:00.000Z',
					locationOrUrl: 'Metepec Centro'
				}
			]
		});
		expect(evTurn.result.reply_text).toContain('Open House 10 de Diciembre');

		const custTurn = await generateInboundAutoReplyTurn({
			organizationName: 'Sportika Metepec',
			businessContext: 'Club deportivo',
			handoffRules: '',
			tone: 'friendly',
			userMessage: 'Hola, tengo duda con mi acceso',
			knowledgeDocs: [],
			stages: [{ name: 'Nuevos', slug: 'new', hint: '' }],
			contactContext: {
				lifecycle: 'existing_customer',
				currentStageName: 'Ganado',
				tags: ['cliente'],
				leadSummary: null,
				leadScore: 95
			}
		});
		expect(custTurn.result.reply_text).toContain('soporte');
	});

	it('classifies a brand-new contact on first inbound message as new_lead even with non-zero lead_score', async () => {
		const ctxNewContact = createBaseContext({
			latestDeal: null,
			recentMessages: [
				{
					id: 10,
					direction: 'inbound',
					body: 'Holi',
					attachments: []
				}
			],
			contact: {
				id: '44444444-4444-4444-8444-444444444444',
				name: 'Fer Chavero',
				email: null,
				phone: null,
				tags: [],
				lead_score: 50,
				lead_summary: null
			}
		});

		const h = createHarness(ctxNewContact);
		await processAiDebounceJob(h.job, h.deps);

		expect(h.deps.generateReply).toHaveBeenCalledTimes(1);
		const callArgs = vi.mocked(h.deps.generateReply).mock.calls[0][0];
		expect(callArgs.history).toEqual([]);
		expect(callArgs.contactContext).toEqual({
			lifecycle: 'new_lead',
			currentStageName: null,
			tags: [],
			leadSummary: null,
			leadScore: 50
		});
	});

	it('evaluates auto-resume timers for bot pauses and human interventions independently', () => {
		const nowMs = Date.parse('2026-12-02T18:00:00.000Z');
		const hoursAgoIso = (h: number) => new Date(nowMs - h * 3_600_000).toISOString();

		expect(
			shouldAutoResumeConversation({
				conv: {
					ai_paused: true,
					ai_pause_source: 'reply_limit',
					ai_paused_at: hoursAgoIso(12)
				},
				aiSettings: { auto_resume_after_hours: 24, auto_resume_after_human_hours: null },
				nowMs
			})
		).toEqual({ shouldResume: false, reason: 'pause_window_active' });

		expect(
			shouldAutoResumeConversation({
				conv: {
					ai_paused: true,
					ai_pause_source: 'reply_limit',
					ai_paused_at: hoursAgoIso(25)
				},
				aiSettings: { auto_resume_after_hours: 24, auto_resume_after_human_hours: null },
				nowMs
			})
		).toEqual({ shouldResume: true, reason: 'auto_resumed_after_pause_timeout' });

		expect(
			shouldAutoResumeConversation({
				conv: {
					ai_paused: true,
					ai_pause_source: 'manual_human',
					ai_paused_at: hoursAgoIso(48),
					last_human_reply_at: hoursAgoIso(48)
				},
				aiSettings: { auto_resume_after_hours: 24, auto_resume_after_human_hours: null },
				nowMs
			})
		).toEqual({ shouldResume: false, reason: 'human_auto_resume_disabled' });

		expect(
			shouldAutoResumeConversation({
				conv: {
					ai_paused: true,
					ai_pause_source: 'external_human',
					ai_paused_at: hoursAgoIso(10),
					last_human_reply_at: hoursAgoIso(6)
				},
				aiSettings: { auto_resume_after_hours: 24, auto_resume_after_human_hours: 4 },
				nowMs
			})
		).toEqual({ shouldResume: true, reason: 'auto_resumed_after_human_timeout' });
	});

	it('merges trailing inbound bursts, computes time gaps, detects human intervention, and extracts safe first names', () => {
		expect(extractSafeFirstName('Fer Chavero')).toBe('Fer');
		expect(extractSafeFirstName('_ferchavero')).toBeNull();
		expect(extractSafeFirstName('Contacto nuevo')).toBeNull();
		expect(extractSafeFirstName('user123')).toBeNull();

		const merged = mergeTrailingInboundBurst(
			[
				{
					id: 1,
					direction: 'inbound',
					sender_type: 'contact',
					body: 'Hola',
					created_at: '2026-11-29T10:00:00.000Z'
				},
				{
					id: 2,
					direction: 'outbound',
					sender_type: 'agent',
					body: 'Hola, te atiende Laura. Mañana revisamos tu cuenta.',
					created_at: '2026-11-29T10:05:00.000Z'
				},
				{
					id: 3,
					direction: 'inbound',
					sender_type: 'contact',
					body: 'Hola Laura',
					created_at: '2026-12-01T10:05:00.000Z'
				},
				{
					id: 4,
					direction: 'inbound',
					sender_type: 'contact',
					body: 'Ya quedó el pago',
					created_at: '2026-12-01T10:05:02.000Z'
				}
			],
			4
		);

		expect(merged.userMessage).toBe('Hola Laura\nYa quedó el pago');
		expect(merged.hadHumanIntervention).toBe(true);
		expect(merged.hoursSinceLastTurn).toBe(48);
		expect(merged.history).toEqual([
			{
				role: 'user',
				text: 'Hola',
				senderType: 'contact',
				createdAt: '2026-11-29T10:00:00.000Z'
			},
			{
				role: 'assistant',
				text: 'Hola, te atiende Laura. Mañana revisamos tu cuenta.',
				senderType: 'agent',
				createdAt: '2026-11-29T10:05:00.000Z'
			}
		]);
	});

	it('auto-resumes after human timeout with human intervention awareness and sends graceful handoff messages on cap or escalation', async () => {
		const resumedIds: string[] = [];
		const ctxHumanPaused = createBaseContext({
			conv: {
				...createBaseContext().conv,
				ai_paused: true,
				ai_paused_at: new Date(Date.now() - 6 * 3_600_000).toISOString(),
				ai_pause_source: 'manual_human',
				last_human_reply_at: new Date(Date.now() - 6 * 3_600_000).toISOString(),
				ai_reply_count: 3
			},
			aiSettings: {
				...createBaseContext().aiSettings,
				auto_resume_after_hours: 24,
				auto_resume_after_human_hours: 4
			},
			recentMessages: [
				{
					id: 8,
					direction: 'outbound',
					sender_type: 'agent',
					body: 'Te confirmo que sí tenemos lugar el viernes.',
					attachments: [],
					created_at: new Date(Date.now() - 6 * 3_600_000).toISOString()
				},
				{
					id: 10,
					direction: 'inbound',
					sender_type: 'contact',
					body: 'Perfecto, ¿a qué hora abren?',
					attachments: [],
					created_at: new Date().toISOString()
				}
			]
		});

		const hResumed = createHarness(ctxHumanPaused, {
			resumeConversation: vi.fn(async (_orgId, convId) => {
				resumedIds.push(convId);
			})
		});
		const resumedRes = await processAiDebounceJob(hResumed.job, hResumed.deps);
		expect(resumedRes.status).toBe('replied');
		expect(resumedIds).toEqual([ctxHumanPaused.conv.id]);
		expect(vi.mocked(hResumed.deps.generateReply).mock.calls[0][0]).toMatchObject({
			hadHumanIntervention: true,
			contactFirstName: 'Sofía'
		});

		// Graceful handoff message when reply cap is reached
		const hCap = createHarness(
			createBaseContext({
				conv: { ...createBaseContext().conv, ai_reply_count: 5 },
				aiSettings: {
					...createBaseContext().aiSettings,
					handoff_message: 'Un asesor continuará contigo enseguida.'
				}
			})
		);
		const capRes = await processAiDebounceJob(hCap.job, hCap.deps);
		expect(capRes).toEqual({ status: 'handoff', reason: 'thread_limit_reached' });
		expect(hCap.sentMessages).toEqual([
			{
				body: 'Un asesor continuará contigo enseguida.',
				idempotencyKey: 'ai-handoff-cap-33333333-3333-4333-8333-333333333333-10'
			}
		]);
		expect(hCap.quotaCalls).toHaveLength(0);

		// Graceful handoff message when Gemini requests human escalation
		const hEscalated = createHarness(createBaseContext(), {
			generateReply: vi.fn(async () => ({
				result: {
					reply_text: 'Con gusto te comunico con un asesor para procesar tu contratación.',
					needs_human_handoff: true,
					handoff_reason: 'Solicita contratar ahora',
					conversation_phase: 'handoff' as const,
					lead_qualification: {
						score: 92,
						intent: 'Contratar',
						recommended_stage_slug: 'qualified',
						summary: 'Listo para contratar.',
						extracted_fields: { email: null, phone: null, estimated_value_cents: null }
					}
				},
				model: 'gemini-2.5-flash',
				usage: { inputTokens: 500, outputTokens: 80 }
			}))
		});
		const escRes = await processAiDebounceJob(hEscalated.job, hEscalated.deps);
		expect(escRes).toEqual({ status: 'handoff', reason: 'Solicita contratar ahora' });
		expect(hEscalated.sentMessages).toEqual([
			{
				body: 'Con gusto te comunico con un asesor para procesar tu contratación.',
				idempotencyKey: 'ai-handoff-33333333-3333-4333-8333-333333333333-10'
			}
		]);
		expect(hEscalated.pausedReasons).toEqual(['Solicita contratar ahora']);
	});

	it('evaluates friction escalation (3-tier repair & frustration) and passes origin, known facts, and assistant identity', async () => {
		expect(
			evaluateFrictionEscalation({
				currentRepairCount: 1,
				isRepairTurn: true,
				userSentiment: 'neutral',
				modelRequestedHandoff: false,
				modelHandoffReason: null
			})
		).toEqual({ shouldHandoff: false, reason: null, nextRepairCount: 2 });

		expect(
			evaluateFrictionEscalation({
				currentRepairCount: 2,
				isRepairTurn: true,
				userSentiment: 'neutral',
				modelRequestedHandoff: false,
				modelHandoffReason: null
			})
		).toEqual({
			shouldHandoff: true,
			reason: 'Fricción o confusión repetida detectada (escalación automática)',
			nextRepairCount: 3
		});

		expect(
			evaluateFrictionEscalation({
				currentRepairCount: 1,
				isRepairTurn: true,
				userSentiment: 'frustrated',
				modelRequestedHandoff: false,
				modelHandoffReason: null
			})
		).toEqual({
			shouldHandoff: true,
			reason: 'Cliente frustrado tras intentos sin resolver (escalación automática)',
			nextRepairCount: 2
		});

		expect(
			evaluateFrictionEscalation({
				currentRepairCount: 2,
				isRepairTurn: false,
				userSentiment: 'positive',
				modelRequestedHandoff: false,
				modelHandoffReason: null
			})
		).toEqual({ shouldHandoff: false, reason: null, nextRepairCount: 0 });

		// Passes origin, known CRM facts, and assistant identity, and breaks loop on 3rd repair turn
		const ctxFriction = createBaseContext({
			conv: {
				...createBaseContext().conv,
				origin_type: 'ad',
				origin_label: 'Promo Canal $9 USD',
				ai_consecutive_repair_count: 2
			},
			aiSettings: {
				...createBaseContext().aiSettings,
				assistant_name: 'Sofía',
				disclose_ai_identity: true
			},
			contact: {
				id: '44444444-4444-4444-8444-444444444444',
				name: 'Carlos Ruiz',
				email: 'carlos@example.com',
				phone: '+525500001111',
				tags: [],
				lead_score: 60,
				lead_summary: null
			},
			latestDeal: {
				id: '66666666-6666-4666-8666-666666666666',
				stage_id: 'stg_new',
				value_cents: 0,
				qualification_data: {
					extracted_fields: { estimated_value_cents: 1800 }
				}
			}
		});

		const hFriction = createHarness(ctxFriction, {
			generateReply: vi.fn(async () => ({
				result: {
					reply_text: 'No entendí bien, ¿me repites?',
					needs_human_handoff: false,
					handoff_reason: null,
					conversation_phase: 'discovery' as const,
					user_sentiment: 'neutral' as const,
					is_repair_turn: true,
					lead_qualification: {
						score: 50,
						intent: 'Duda sin resolver',
						recommended_stage_slug: 'new',
						summary: 'Confusión continua.',
						extracted_fields: { email: null, phone: null, estimated_value_cents: null }
					}
				},
				model: 'gemini-2.5-flash',
				usage: { inputTokens: 400, outputTokens: 60 }
			}))
		});

		const frictionRes = await processAiDebounceJob(hFriction.job, hFriction.deps);
		expect(vi.mocked(hFriction.deps.generateReply).mock.calls[0][0]).toMatchObject({
			assistantName: 'Sofía',
			discloseAiIdentity: true,
			conversationOrigin: { type: 'ad', label: 'Promo Canal $9 USD' },
			knownContactFacts: {
				email: 'carlos@example.com',
				phone: '+525500001111',
				estimatedValueCents: 1800
			},
			consecutiveRepairCount: 2
		});
		expect(frictionRes).toEqual({
			status: 'handoff',
			reason: 'Fricción o confusión repetida detectada (escalación automática)'
		});
		expect(hFriction.sentMessages).toEqual([
			{
				body: DEFAULT_HANDOFF_MESSAGE,
				idempotencyKey: 'ai-handoff-33333333-3333-4333-8333-333333333333-10'
			}
		]);
		expect(hFriction.quotaCalls).toHaveLength(0);
	});

	it('attaches interactive buttons when enabled and falls back to plain text if interactive send fails', async () => {
		const ctx = createBaseContext({
			conv: {
				...createBaseContext().conv,
				platform: 'instagram'
			},
			channel: {
				...createBaseContext().channel!,
				platform: 'instagram'
			},
			aiSettings: {
				...createBaseContext().aiSettings,
				primary_cta_url: 'https://cal.okeo.ai/demo',
				interactive_buttons_enabled: true
			}
		});

		const sendPayloads: Array<Record<string, unknown>> = [];
		const hSuccess = createHarness(ctx, {
			generateReply: vi.fn(async () => ({
				result: {
					reply_text: '¿Te gustaría ver precios o agendar una demo?',
					needs_human_handoff: false,
					handoff_reason: null,
					suggested_replies: [
						{ title: 'Ver precios', kind: 'reply' as const },
						{ title: 'Agendar demo', kind: 'cta_url' as const }
					],
					lead_qualification: {
						score: 80,
						intent: 'Explora demo',
						recommended_stage_slug: 'qualified',
						summary: 'Interesado en demo.',
						extracted_fields: { email: null, phone: null, estimated_value_cents: null }
					}
				},
				model: 'gemini-2.5-flash',
				usage: { inputTokens: 300, outputTokens: 70 }
			})),
			sendMessage: vi.fn(async (params) => {
				sendPayloads.push(params as unknown as Record<string, unknown>);
				return { externalMessageId: 'ext_ig_btn_1', sentAt: new Date().toISOString() };
			})
		});

		const okRes = await processAiDebounceJob(hSuccess.job, hSuccess.deps);
		expect(okRes.status).toBe('replied');
		expect(sendPayloads[0]).toMatchObject({
			body: '¿Te gustaría ver precios o agendar una demo?',
			buttons: [
				{ type: 'postback', title: 'Ver precios', payload: 'okeo_reply:ver_precios' },
				{ type: 'url', title: 'Agendar demo', url: 'https://cal.okeo.ai/demo' }
			]
		});

		// Fallback retry as plain text when channel rejects interactive payload
		const fallbackCalls: Array<Record<string, unknown>> = [];
		const hFallback = createHarness(ctx, {
			generateReply: hSuccess.deps.generateReply,
			sendMessage: vi.fn(async (params) => {
				fallbackCalls.push(params as unknown as Record<string, unknown>);
				if (params.buttons?.length) {
					throw new Error('400 button_template unsupported in this thread');
				}
				return { externalMessageId: 'ext_ig_plain_retry', sentAt: new Date().toISOString() };
			})
		});

		const retryRes = await processAiDebounceJob(hFallback.job, hFallback.deps);
		expect(retryRes).toMatchObject({
			status: 'replied',
			externalMessageId: 'ext_ig_plain_retry'
		});
		expect(fallbackCalls).toHaveLength(2);
		expect(fallbackCalls[0]?.buttons).toBeDefined();
		expect(fallbackCalls[1]?.buttons).toBeUndefined();
		expect(fallbackCalls[1]?.idempotencyKey).toBe(
			'ai-33333333-3333-4333-8333-333333333333-10-plain'
		);
	});
});
