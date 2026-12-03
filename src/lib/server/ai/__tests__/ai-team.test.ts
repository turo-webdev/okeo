import { describe, expect, it } from 'vitest';
import {
	analyzeAdCampaignWithReach,
	generateAdCopyWithReach,
	generateCommentCommunityTurn,
	generateCopywriterPostTurn,
	generateReviewReplyTurn
} from '../client';
import { decideCommentExecution, pickRotatedPublicReply } from '../community';
import { computeAiRoiMetrics } from '../roi';
import { DEFAULT_DM_REPLY_VARIATIONS } from '$lib/types/domain';

describe('Tu Equipo IA (Pebble Community Manager & Nook Copywriter)', () => {
	it('rotates DM-handoff public reply variations deterministically and falls back safely', () => {
		const list = ['Variación A', 'Variación B', 'Variación C'];
		const chosen = new Set([
			pickRotatedPublicReply(list, 'c_1'),
			pickRotatedPublicReply(list, 'c_2'),
			pickRotatedPublicReply(list, 'c_3'),
			pickRotatedPublicReply(list, 'c_4'),
			pickRotatedPublicReply(list, 'c_5')
		]);
		expect(chosen.size).toBeGreaterThanOrEqual(2);
		expect(DEFAULT_DM_REPLY_VARIATIONS).toContain(pickRotatedPublicReply([], 'empty'));
	});

	it('enforces Pebble policies for info->DM, positive/playful, complaint, spam, and safety_risk', () => {
		const variations = ['¡Ya te mandamos DM!', '¡Revisa tu bandeja de mensajes!'];

		// 1. lead_info in auto mode -> rotated public reply + DM on IG/FB
		const leadPlan = decideCommentExecution({
			aiResult: {
				intent: 'lead_info',
				sentiment: 'positive',
				safety_risk: 'low',
				action: 'reply_public_and_dm',
				public_reply: 'Info en DM',
				private_dm: 'Hola, aquí están los precios.'
			},
			mode: 'auto',
			platform: 'instagram',
			commentDmHandoffEnabled: true,
			commentDmReplyVariations: variations,
			commentAutoReplyPositive: true,
			commentAutoReplyPlayful: true,
			commentNegativePolicy: 'empathy_to_dm',
			seed: 'cmt_10'
		});
		expect(leadPlan.decision).toBe('auto_public_and_dm');
		expect(variations).toContain(leadPlan.publicReply);
		expect(leadPlan.privateDm).toBe('Hola, aquí están los precios.');

		// 2. praise never sends unsolicited DM
		const praisePlan = decideCommentExecution({
			aiResult: {
				intent: 'praise',
				sentiment: 'positive',
				safety_risk: 'low',
				action: 'reply_public',
				public_reply: '¡Muchas gracias por tu apoyo!',
				private_dm: null
			},
			mode: 'auto',
			platform: 'instagram',
			commentDmHandoffEnabled: true,
			commentDmReplyVariations: variations,
			commentAutoReplyPositive: true,
			commentAutoReplyPlayful: true,
			commentNegativePolicy: 'empathy_to_dm',
			seed: 'cmt_11'
		});
		expect(praisePlan.decision).toBe('auto_public_only');
		expect(praisePlan.privateDm).toBeNull();

		// 3. high safety risk forces draft_only even in auto mode
		const highRiskPlan = decideCommentExecution({
			aiResult: {
				intent: 'complaint',
				sentiment: 'frustrated',
				safety_risk: 'high',
				action: 'empathy_to_dm_and_alert',
				public_reply: 'Lamentamos lo sucedido.',
				private_dm: 'Cuéntanos qué pasó.'
			},
			mode: 'auto',
			platform: 'instagram',
			commentDmHandoffEnabled: true,
			commentDmReplyVariations: variations,
			commentAutoReplyPositive: true,
			commentAutoReplyPlayful: true,
			commentNegativePolicy: 'empathy_to_dm',
			seed: 'cmt_12'
		});
		expect(highRiskPlan.decision).toBe('draft_only');

		// 4. spam_or_troll is always ignored
		const spamPlan = decideCommentExecution({
			aiResult: {
				intent: 'spam_or_troll',
				sentiment: 'neutral',
				safety_risk: 'low',
				action: 'ignore',
				public_reply: null,
				private_dm: null
			},
			mode: 'auto',
			platform: 'instagram',
			commentDmHandoffEnabled: true,
			commentDmReplyVariations: variations,
			commentAutoReplyPositive: true,
			commentAutoReplyPlayful: true,
			commentNegativePolicy: 'empathy_to_dm',
			seed: 'cmt_13'
		});
		expect(spamPlan.decision).toBe('ignore');
	});

	it('generates safe offline/local fallback drafts for Pebble Comments, Reviews, and Nook Copywriter', async () => {
		const cmt = await generateCommentCommunityTurn({
			organizationName: 'Okeo Studio',
			businessContext: 'Planes desde $9 USD',
			commentBody: 'Hola, ¿cuál es el precio?',
			authorName: 'Ana López',
			platform: 'instagram',
			personality: 'playful',
			dmHandoffEnabled: true,
			dmReplyVariations: [...DEFAULT_DM_REPLY_VARIATIONS],
			knowledgeDocs: []
		});
		expect(cmt.result.intent).toBe('lead_info');
		expect(cmt.result.action).toBe('reply_public_and_dm');
		expect(cmt.result.private_dm).toContain('Ana');

		const revLow = await generateReviewReplyTurn({
			organizationName: 'Okeo Studio',
			businessContext: '',
			authorName: 'Luis',
			rating: 1,
			body: 'Tardaron mucho en contestar.',
			providerPlatform: 'google',
			personality: 'friendly',
			knowledgeDocs: []
		});
		expect(revLow.result.safety_risk).toBe('high');
		expect(revLow.result.reply_text).toContain('Luis');

		const copy = await generateCopywriterPostTurn({
			organizationName: 'Okeo Studio',
			businessContext: 'Automatización DM',
			platform: 'instagram',
			topic: 'Responder más rápido en Instagram',
			goal: 'sell',
			style: 'conversational',
			knowledgeDocs: []
		});
		expect(copy.result.title.length).toBeGreaterThan(0);
		expect(copy.result.caption.trim().length).toBeGreaterThan(10);
	});

	it('includes unified pool usageByAgent breakdown in ROI metrics', () => {
		const metrics = computeAiRoiMetrics({
			currency: 'MXN',
			conversations: [],
			deals: [],
			stages: [],
			usageByAgent: { kindred: 42, pebble: 15, nook: 7, reach: 5 }
		});
		expect(metrics.usageByAgent).toEqual({ kindred: 42, pebble: 15, nook: 7, reach: 5 });
	});

	it('generates structured direct-response ad copy and ROAS/CRM analysis for Reach', async () => {
		const proposal = await generateAdCopyWithReach({
			organizationName: 'Okeo Studio',
			businessContext: 'Clínica dental estética en CDMX',
			platform: 'instagram',
			objective: 'messages',
			offerOrAngle: 'Valoración dental sin costo esta semana',
			currency: 'MXN',
			knowledgeDocs: []
		});
		expect(proposal.campaignName.trim().length).toBeGreaterThan(2);
		expect(proposal.headline.trim().length).toBeGreaterThan(2);
		expect(proposal.primaryText.trim().length).toBeGreaterThan(15);
		expect(proposal.callToAction.trim().length).toBeGreaterThan(1);
		expect(proposal.suggestedAudience.trim().length).toBeGreaterThan(3);
		expect(proposal.suggestedDailyBudget).toBeGreaterThanOrEqual(20);

		const early = await analyzeAdCampaignWithReach({
			organizationName: 'Okeo Studio',
			campaignName: 'Promo Valoración',
			platform: 'instagram',
			objective: 'messages',
			status: 'draft',
			currency: 'MXN',
			dailyBudgetCents: 25000,
			durationDays: 7,
			metrics: { spend: null, impressions: null, clicks: null, ctrPct: null, cpc: null },
			crm: { conversationsCount: 0, dealsCount: 0, wonDealsCount: 0, wonRevenueCents: 0 }
		});
		expect(early.verdict).toBe('early_learning');
		expect(early.actions.length).toBeGreaterThanOrEqual(2);
		expect(early.nextTestAngle.headline.trim().length).toBeGreaterThan(2);
		expect(early.nextTestAngle.primaryText.trim().length).toBeGreaterThan(10);

		const active = await analyzeAdCampaignWithReach({
			organizationName: 'Okeo Studio',
			campaignName: 'Campaña Implantes',
			platform: 'metaads',
			objective: 'messages',
			status: 'active',
			currency: 'MXN',
			dailyBudgetCents: 30000,
			durationDays: 14,
			metrics: { spend: 1200, impressions: 18500, clicks: 410, ctrPct: 2.22, cpc: 2.93 },
			crm: {
				conversationsCount: 28,
				dealsCount: 9,
				wonDealsCount: 3,
				wonRevenueCents: 900000
			}
		});
		expect(['scale', 'optimize', 'pause', 'early_learning']).toContain(active.verdict);
		expect(active.headline.trim().length).toBeGreaterThan(3);
		expect(active.summary.trim().length).toBeGreaterThan(10);
		expect(active.actions.length).toBeGreaterThanOrEqual(2);
	});
});
