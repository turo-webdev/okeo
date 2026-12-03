import { describe, expect, it } from 'vitest';
import { matchCommentAutomationKeyword } from '../../crm/pg/comment-automations';
import { buildOutboundInteractiveOptions, sanitizeSuggestedReplies } from '../client';
import { isConversationEligibleForFollowup, renderFollowupMessage } from '../followups';
import { computeAiRoiMetrics } from '../roi';

describe('Growth Features: Interactive buttons, Comment-to-DM, Follow-ups, ROI', () => {
	it('sanitizes suggested replies and builds safe interactive payloads per channel', () => {
		const sanitized = sanitizeSuggestedReplies(
			[
				{ title: '   Ver   precios completos ahora   ', kind: 'reply' },
				{ title: 'Agendar cita', kind: 'cta_url' },
				{ title: 'ver precios completo', kind: 'reply' },
				{ title: 'Soporte técnico', kind: 'reply' },
				{ title: 'Quinto botón', kind: 'reply' }
			],
			'https://cal.okeo.ai/demo'
		);
		expect(sanitized).toHaveLength(3);
		expect(sanitized[0].title.length).toBeLessThanOrEqual(20);
		expect(sanitized[1].kind).toBe('cta_url');

		// Drops cta_url kind when no HTTPS primaryCtaUrl is configured
		const withoutCta = sanitizeSuggestedReplies([{ title: 'Ir a web', kind: 'cta_url' }], '');
		expect(withoutCta).toEqual([{ title: 'Ir a web', kind: 'reply' }]);

		// WhatsApp uses native interactive.cta_url when cta_url is present
		const waCta = buildOutboundInteractiveOptions({
			platform: 'whatsapp',
			suggestedReplies: [
				{ title: 'Agendar demo', kind: 'cta_url' },
				{ title: 'Ver precios', kind: 'reply' }
			],
			primaryCtaUrl: 'https://cal.okeo.ai/demo',
			replyBody: 'Con gusto te comparto la agenda.',
			enabled: true
		});
		expect(waCta).toEqual({
			interactiveCtaUrl: {
				displayText: 'Agendar demo',
				url: 'https://cal.okeo.ai/demo'
			}
		});

		// Instagram uses mixed postback + url buttons inside buttons[]
		const igMixed = buildOutboundInteractiveOptions({
			platform: 'instagram',
			suggestedReplies: [
				{ title: 'Ver precios', kind: 'reply' },
				{ title: 'Agendar demo', kind: 'cta_url' }
			],
			primaryCtaUrl: 'https://cal.okeo.ai/demo',
			replyBody: 'Te paso las opciones disponibles.',
			enabled: true
		});
		expect(igMixed).toEqual({
			buttons: [
				{ type: 'postback', title: 'Ver precios', payload: 'okeo_reply:ver_precios' },
				{ type: 'url', title: 'Agendar demo', url: 'https://cal.okeo.ai/demo' }
			]
		});

		// Disabled toggle or >640 char body suppresses buttons
		expect(
			buildOutboundInteractiveOptions({
				platform: 'instagram',
				suggestedReplies: [{ title: 'Ver precios', kind: 'reply' }],
				replyBody: 'a'.repeat(641),
				enabled: true
			})
		).toEqual({});
		expect(
			buildOutboundInteractiveOptions({
				platform: 'instagram',
				suggestedReplies: [{ title: 'Ver precios', kind: 'reply' }],
				replyBody: 'Hola',
				enabled: false
			})
		).toEqual({});
	});

	it('matches Comment-to-DM keywords across contains, word, exact, accents, and empty catch-all', () => {
		expect(matchCommentAutomationKeyword('Hola quiero PRECIO porfa!', ['precio'], 'contains')).toBe(
			true
		);
		expect(matchCommentAutomationKeyword('Cotización', ['cotizacion'], 'exact')).toBe(true);
		expect(matchCommentAutomationKeyword('info urgente', ['info'], 'exact')).toBe(false);
		expect(matchCommentAutomationKeyword('Estoy feliz (happy)', ['app'], 'word')).toBe(false);
		expect(matchCommentAutomationKeyword('Quiero la app gratis', ['app'], 'word')).toBe(true);
		expect(matchCommentAutomationKeyword('Me interesa mucho!', [], 'contains')).toBe(true);
	});

	it('evaluates proactive 24h follow-up eligibility strictly inside window and renders name safely', () => {
		const now = Date.parse('2026-12-02T18:00:00.000Z');
		const hoursAgoIso = (h: number) => new Date(now - h * 3_600_000).toISOString();

		expect(
			isConversationEligibleForFollowup(
				{
					status: 'open',
					aiPaused: false,
					needsReply: false,
					followupSentAt: null,
					lastInboundAt: hoursAgoIso(7),
					followupDelayHours: 6,
					hasTerminalDeal: false
				},
				now
			)
		).toBe(true);

		// Too soon (< 6h)
		expect(
			isConversationEligibleForFollowup(
				{
					status: 'open',
					aiPaused: false,
					needsReply: false,
					followupSentAt: null,
					lastInboundAt: hoursAgoIso(4),
					followupDelayHours: 6,
					hasTerminalDeal: false
				},
				now
			)
		).toBe(false);

		// Too late (>= 23h safety cap)
		expect(
			isConversationEligibleForFollowup(
				{
					status: 'open',
					aiPaused: false,
					needsReply: false,
					followupSentAt: null,
					lastInboundAt: hoursAgoIso(23.5),
					followupDelayHours: 6,
					hasTerminalDeal: false
				},
				now
			)
		).toBe(false);

		// Already sent once or paused or terminal deal
		expect(
			isConversationEligibleForFollowup(
				{
					status: 'open',
					aiPaused: false,
					needsReply: false,
					followupSentAt: hoursAgoIso(1),
					lastInboundAt: hoursAgoIso(10),
					followupDelayHours: 6,
					hasTerminalDeal: false
				},
				now
			)
		).toBe(false);
		expect(
			isConversationEligibleForFollowup(
				{
					status: 'open',
					aiPaused: false,
					needsReply: false,
					followupSentAt: null,
					lastInboundAt: hoursAgoIso(10),
					followupDelayHours: 6,
					hasTerminalDeal: true
				},
				now
			)
		).toBe(false);

		expect(
			renderFollowupMessage({
				customTemplate: 'Hola {{nombre}}, ¿seguimos con tu cotización?',
				contactFirstName: 'Sofía',
				organizationName: 'Okeo'
			})
		).toBe('Hola Sofía, ¿seguimos con tu cotización?');

		expect(
			renderFollowupMessage({
				customTemplate: 'Hola, {{nombre}}, ¿te quedó alguna duda?',
				contactFirstName: null,
				organizationName: 'Okeo'
			})
		).toBe('Hola, ¿te quedó alguna duda?');
	});

	it('computes AI ROI, resolution rate, handoff breakdown, follow-up recovery, and origin attribution', () => {
		const metrics = computeAiRoiMetrics({
			currency: 'MXN',
			stages: [
				{
					id: 'st_open',
					name: 'Calificado',
					slug: 'qualified',
					is_terminal: false,
					terminal_outcome: null
				},
				{ id: 'st_won', name: 'Ganado', slug: 'won', is_terminal: true, terminal_outcome: 'won' },
				{
					id: 'st_lost',
					name: 'Perdido',
					slug: 'lost',
					is_terminal: true,
					terminal_outcome: 'lost'
				}
			],
			conversations: [
				{
					id: 'c1',
					contact_id: 'ct1',
					ai_reply_count: 3,
					ai_paused: false,
					ai_pause_source: null,
					ai_handoff_reason: null,
					followup_count: 1,
					followup_sent_at: null,
					last_inbound_at: '2026-12-02T12:00:00.000Z',
					origin_type: 'ad'
				},
				{
					id: 'c2',
					contact_id: 'ct2',
					ai_reply_count: 2,
					ai_paused: true,
					ai_pause_source: 'ai_handoff',
					ai_handoff_reason: 'Pidió asesor',
					followup_count: 0,
					followup_sent_at: null,
					last_inbound_at: '2026-12-02T10:00:00.000Z',
					origin_type: 'comment'
				},
				{
					id: 'c3',
					contact_id: 'ct3',
					ai_reply_count: 0,
					ai_paused: true,
					ai_pause_source: 'manual_human',
					ai_handoff_reason: null,
					followup_count: 0,
					followup_sent_at: null,
					last_inbound_at: '2026-12-02T09:00:00.000Z',
					origin_type: 'direct'
				}
			],
			deals: [
				{
					id: 'd1',
					contact_id: 'ct1',
					conversation_id: 'c1',
					stage_id: 'st_won',
					value_cents: 250000
				},
				{
					id: 'd2',
					contact_id: 'ct2',
					conversation_id: 'c2',
					stage_id: 'st_open',
					value_cents: 120000
				},
				{
					id: 'd3',
					contact_id: 'ct3',
					conversation_id: 'c3',
					stage_id: 'st_won',
					value_cents: 999999
				}
			]
		});

		expect(metrics.totalAiConversations).toBe(2);
		expect(metrics.aiResolvedCount).toBe(1);
		expect(metrics.aiResolutionRatePct).toBe(50);
		expect(metrics.handoffCount).toBe(1);
		expect(metrics.handoffBySource).toEqual({ ai_handoff: 1 });
		expect(metrics.followupsSentCount).toBe(1);
		expect(metrics.followupsRecoveredCount).toBe(1);
		expect(metrics.aiTouchedWonDealsCount).toBe(1);
		expect(metrics.aiTouchedWonRevenueCents).toBe(250000);
		expect(metrics.aiTouchedOpenPipelineCents).toBe(120000);
		expect(metrics.originBreakdown).toEqual([
			{ originType: 'ad', conversationsCount: 1, wonDealsCount: 1, wonRevenueCents: 250000 },
			{ originType: 'comment', conversationsCount: 1, wonDealsCount: 0, wonRevenueCents: 0 }
		]);
	});
});

it('attributes a deal without conversation ID deterministically regardless of input ordering', () => {
	const shared = {
		contact_id: 'same-contact',
		ai_reply_count: 1,
		ai_paused: false,
		ai_pause_source: null,
		ai_handoff_reason: null,
		followup_sent_at: null,
		followup_count: 0,
		last_inbound_at: null
	};
	const ad = { ...shared, id: 'a', origin_type: 'ad' as const };
	const direct = { ...shared, id: 'b', origin_type: 'direct' as const };
	const data = {
		currency: 'MXN',
		deals: [
			{
				id: 'deal',
				contact_id: 'same-contact',
				conversation_id: null,
				stage_id: 'won',
				value_cents: 500
			}
		],
		stages: [
			{
				id: 'won',
				name: 'Ganado',
				slug: 'won',
				is_terminal: true,
				terminal_outcome: 'won' as const
			}
		]
	};
	const first = computeAiRoiMetrics({ ...data, conversations: [direct, ad] });
	const second = computeAiRoiMetrics({ ...data, conversations: [ad, direct] });
	expect(first).toEqual(second);
	expect(first.originBreakdown.find((origin) => origin.originType === 'ad')?.wonRevenueCents).toBe(
		500
	);
});
