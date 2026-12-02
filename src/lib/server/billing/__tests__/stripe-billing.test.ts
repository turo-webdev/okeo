import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { checkoutCreateMock, customerCreateMock } = vi.hoisted(() => ({
	checkoutCreateMock: vi.fn(),
	customerCreateMock: vi.fn()
}));

vi.mock('$env/dynamic/private', () => ({
	env: {
		STRIPE_SECRET_KEY: 'sk_test_mock_123',
		STRIPE_CHANNEL_PRICE_ID: 'price_channel_9usd',
		STRIPE_CHANNEL_PRICE_ID_MXN: 'price_channel_189mxn'
	}
}));

vi.mock('stripe', () => {
	class MockStripe {
		static createFetchHttpClient = vi.fn(() => ({}));
		checkout = {
			sessions: {
				create: checkoutCreateMock
			}
		};
		customers = {
			create: customerCreateMock
		};
	}
	return { default: MockStripe };
});

import {
	handleVerifiedStripeEvent,
	reconcileChannelsForSubscription,
	reconcileCheckoutSessionForOrg,
	runBillingLifecycleSweep,
	type BillingChannelRow,
	type BillingLifecycleDeps
} from '../lifecycle';
import { canOrganizationConnectRealChannels, getUsageSummary } from '../plans';
import {
	createAiCreditPackCheckoutSession,
	createChannelCheckoutSession,
	extractInvoiceSubscriptionId,
	extractSubscriptionPeriod,
	getConfiguredChannelPriceId,
	mapStripeStatus,
	normalizeStripeSubscription
} from '../stripe';

function makeMockSubscription(overrides?: Partial<Stripe.Subscription>): Stripe.Subscription {
	const itemStart = Math.floor(Date.UTC(2026, 10, 1) / 1000);
	const itemEnd = Math.floor(Date.UTC(2026, 11, 1) / 1000);

	return {
		id: 'sub_test_123',
		object: 'subscription',
		customer: 'cus_test_123',
		status: 'active',
		metadata: { organizationId: '11111111-1111-4111-8111-111111111111' },
		items: {
			object: 'list',
			data: [
				{
					id: 'si_channel_123',
					quantity: 3,
					price: { id: 'price_channel_9usd' },
					current_period_start: itemStart,
					current_period_end: itemEnd
				} as unknown as Stripe.SubscriptionItem
			],
			has_more: false,
			url: '/v1/subscription_items'
		},
		...overrides
	} as unknown as Stripe.Subscription;
}

describe('Stripe subscription normalization & helpers', () => {
	it('extracts billing period from SubscriptionItem (Stripe v23+) and legacy root fields', () => {
		const sub = makeMockSubscription();
		const period = extractSubscriptionPeriod(sub);
		expect(period.periodStartIso).toBe(new Date(Date.UTC(2026, 10, 1)).toISOString());
		expect(period.periodEndIso).toBe(new Date(Date.UTC(2026, 11, 1)).toISOString());

		const legacySub = {
			items: { data: [] },
			current_period_start: Math.floor(Date.UTC(2026, 9, 15) / 1000),
			current_period_end: Math.floor(Date.UTC(2026, 10, 15) / 1000)
		} as unknown as Stripe.Subscription;
		const legacyPeriod = extractSubscriptionPeriod(legacySub);
		expect(legacyPeriod.periodStartIso).toBe(new Date(Date.UTC(2026, 9, 15)).toISOString());
		expect(legacyPeriod.periodEndIso).toBe(new Date(Date.UTC(2026, 10, 15)).toISOString());
	});

	it('maps Stripe statuses and extracts parent subscription IDs from invoices', () => {
		expect(mapStripeStatus('active')).toBe('active');
		expect(mapStripeStatus('trialing')).toBe('trialing');
		expect(mapStripeStatus('past_due')).toBe('past_due');
		expect(mapStripeStatus('incomplete')).toBe('past_due');
		expect(mapStripeStatus('paused')).toBe('past_due');
		expect(mapStripeStatus('canceled')).toBe('canceled');
		expect(mapStripeStatus('unpaid')).toBe('expired');
		expect(mapStripeStatus('incomplete_expired')).toBe('expired');

		const v23Invoice = {
			parent: {
				subscription_details: { subscription: 'sub_parent_999' }
			}
		} as unknown as Stripe.Invoice;
		expect(extractInvoiceSubscriptionId(v23Invoice)).toBe('sub_parent_999');

		const legacyInvoice = { subscription: 'sub_legacy_888' } as unknown as Stripe.Invoice;
		expect(extractInvoiceSubscriptionId(legacyInvoice)).toBe('sub_legacy_888');
	});
});

describe('Channel reconciliation, webhook handling & lifecycle Zernio cleanup', () => {
	function createDepsHarness(initialChannels: BillingChannelRow[]) {
		const channels = initialChannels.map((c) => ({ ...c, metadata: { ...c.metadata } }));
		const orgPatches: Array<{ orgId: string; patch: Record<string, unknown> }> = [];
		const usageSyncCalls: Array<{
			organizationId: string;
			periodStart: string;
			periodEnd: string;
			includedAiReplies: number;
		}> = [];
		const disconnectedExternalIds: string[] = [];

		const deps: BillingLifecycleDeps = {
			listOrgChannels: vi.fn(async (orgId) => channels.filter((c) => c.organization_id === orgId)),
			updateChannelState: vi.fn(async (_orgId, chId, status, metadata) => {
				const target = channels.find((c) => c.id === chId);
				if (target) {
					target.status = status;
					target.metadata = { ...metadata };
				}
			}),
			resolveOrgForBilling: vi.fn(async ({ explicitOrgId }) => ({
				id: explicitOrgId ?? '11111111-1111-4111-8111-111111111111',
				included_ai_replies_per_channel: 1000
			})),
			updateOrgSubscription: vi.fn(async (orgId, patch) => {
				orgPatches.push({ orgId, patch });
			}),
			syncUsageQuota: vi.fn(async (params) => {
				usageSyncCalls.push(params);
			}),
			creditBonusReplies: vi.fn(async () => ({
				credited: true,
				reason: 'ok',
				usagePeriodId: 1,
				bonusAiReplies: 0
			})),
			retrieveCheckoutSession: vi.fn(async (sessionId) => ({
				id: sessionId,
				object: 'checkout.session',
				mode: 'subscription',
				status: 'complete',
				payment_status: 'paid',
				subscription: 'sub_reconciled_123',
				client_reference_id: '11111111-1111-4111-8111-111111111111',
				metadata: { organizationId: '11111111-1111-4111-8111-111111111111' }
			}) as unknown as Stripe.Checkout.Session),
			retrieveSubscription: vi.fn(async (subId) =>
				normalizeStripeSubscription(makeMockSubscription({ id: subId }))
			),
			listOverdueTrialOrgIds: vi.fn(async () => []),
			listPausedBillingChannels: vi.fn(async () =>
				channels.filter((c) => c.status === 'paused_billing')
			),
			disconnectZernioAccount: vi.fn(async (externalId) => {
				disconnectedExternalIds.push(externalId);
			})
		};

		return { deps, channels, orgPatches, usageSyncCalls, disconnectedExternalIds };
	}

	it('downgrades 3->1 by pausing newest excess channels and upgrades 1->3 by skipping Zernio-disconnected ones', async () => {
		const orgId = '11111111-1111-4111-8111-111111111111';
		const h = createDepsHarness([
			{
				id: 'ch_1',
				organization_id: orgId,
				external_account_id: 'ext_1',
				status: 'active',
				metadata: {},
				created_at: '2026-11-01T00:00:00Z'
			},
			{
				id: 'ch_2',
				organization_id: orgId,
				external_account_id: 'ext_2',
				status: 'active',
				metadata: {},
				created_at: '2026-11-02T00:00:00Z'
			},
			{
				id: 'ch_3',
				organization_id: orgId,
				external_account_id: 'ext_3',
				status: 'active',
				metadata: {},
				created_at: '2026-11-03T00:00:00Z'
			},
			{
				id: 'ch_4_killed',
				organization_id: orgId,
				external_account_id: 'ext_4',
				status: 'paused_billing',
				metadata: { zernio_disconnected_for_billing: true },
				created_at: '2026-11-04T00:00:00Z'
			}
		]);

		const down = await reconcileChannelsForSubscription(
			{
				organizationId: orgId,
				allowedSlots: 1,
				subscriptionStatus: 'active',
				nowIso: '2026-11-20T00:00:00Z'
			},
			h.deps
		);
		expect(down.pausedChannelIds).toEqual(['ch_2', 'ch_3']);
		expect(h.channels.find((c) => c.id === 'ch_1')?.status).toBe('active');
		expect(h.channels.find((c) => c.id === 'ch_2')?.status).toBe('paused_billing');
		expect(h.channels.find((c) => c.id === 'ch_2')?.metadata.paused_billing_at).toBe(
			'2026-11-20T00:00:00Z'
		);

		const up = await reconcileChannelsForSubscription(
			{
				organizationId: orgId,
				allowedSlots: 3,
				subscriptionStatus: 'active'
			},
			h.deps
		);
		expect(up.reactivatedChannelIds).toEqual(['ch_2', 'ch_3']);
		expect(h.channels.find((c) => c.id === 'ch_2')?.metadata.paused_billing_at).toBeUndefined();
		expect(h.channels.find((c) => c.id === 'ch_4_killed')?.status).toBe('paused_billing');
	});

	it('respects preferredPauseChannelIds on downgrade so admins can choose which channel to pause', async () => {
		const orgId = '11111111-1111-4111-8111-111111111111';
		const h = createDepsHarness([
			{
				id: 'ch_oldest',
				organization_id: orgId,
				external_account_id: 'ext_1',
				status: 'active',
				metadata: {},
				created_at: '2026-11-01T00:00:00Z'
			},
			{
				id: 'ch_middle',
				organization_id: orgId,
				external_account_id: 'ext_2',
				status: 'active',
				metadata: {},
				created_at: '2026-11-02T00:00:00Z'
			},
			{
				id: 'ch_newest',
				organization_id: orgId,
				external_account_id: 'ext_3',
				status: 'active',
				metadata: {},
				created_at: '2026-11-03T00:00:00Z'
			}
		]);

		const down = await reconcileChannelsForSubscription(
			{
				organizationId: orgId,
				allowedSlots: 2,
				subscriptionStatus: 'active',
				preferredPauseChannelIds: ['ch_oldest'],
				nowIso: '2026-11-25T00:00:00Z'
			},
			h.deps
		);

		expect(down.pausedChannelIds).toEqual(['ch_oldest']);
		expect(h.channels.find((c) => c.id === 'ch_oldest')?.status).toBe('paused_billing');
		expect(h.channels.find((c) => c.id === 'ch_middle')?.status).toBe('active');
		expect(h.channels.find((c) => c.id === 'ch_newest')?.status).toBe('active');
	});

	it('handles checkout.session.completed, invoice.payment_failed, and customer.subscription.deleted', async () => {
		const orgId = '11111111-1111-4111-8111-111111111111';
		const h = createDepsHarness([
			{
				id: 'ch_1',
				organization_id: orgId,
				external_account_id: 'ext_1',
				status: 'active',
				metadata: {},
				created_at: '2026-11-01T00:00:00Z'
			}
		]);

		const checkoutEvt = {
			id: 'evt_checkout_1',
			type: 'checkout.session.completed',
			data: {
				object: {
					mode: 'subscription',
					subscription: 'sub_live_1',
					client_reference_id: orgId,
					metadata: { organizationId: orgId }
				}
			}
		} as unknown as Stripe.Event;

		const checkoutRes = await handleVerifiedStripeEvent(checkoutEvt, h.deps);
		expect(checkoutRes).toEqual({ handled: true, organizationId: orgId });
		expect(h.orgPatches[0].patch).toMatchObject({
			billing_mode: 'per_channel',
			subscription_status: 'active',
			channel_slots: 3,
			kb_document_limit: 45,
			stripe_subscription_id: 'sub_live_1'
		});
		expect(h.usageSyncCalls[0].includedAiReplies).toBe(3000);

		const failedEvt = {
			id: 'evt_fail_1',
			type: 'invoice.payment_failed',
			data: {
				object: {
					customer: 'cus_test_123',
					parent: { subscription_details: { subscription: 'sub_live_1' } }
				}
			}
		} as unknown as Stripe.Event;

		const failRes = await handleVerifiedStripeEvent(failedEvt, h.deps);
		expect(failRes).toEqual({ handled: true, organizationId: orgId });
		expect(h.orgPatches.at(-1)?.patch).toEqual({ subscription_status: 'past_due' });
		expect(h.channels[0].status).toBe('active');

		const deletedEvt = {
			id: 'evt_del_1',
			type: 'customer.subscription.deleted',
			data: {
				object: makeMockSubscription({ id: 'sub_live_1', status: 'canceled' })
			}
		} as unknown as Stripe.Event;

		const delRes = await handleVerifiedStripeEvent(deletedEvt, h.deps);
		expect(delRes).toEqual({ handled: true, organizationId: orgId });
		expect(h.channels[0].status).toBe('paused_billing');
	});

	it('expires overdue trials and disconnects Zernio accounts only after the 3-day grace period with error resilience', async () => {
		const orgExpiredTrial = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
		const orgGrace = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
		const orgPastGrace = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
		const now = new Date('2026-11-24T12:00:00Z');

		const h = createDepsHarness([
			{
				id: 'ch_trial_overdue',
				organization_id: orgExpiredTrial,
				external_account_id: 'ext_trial_1',
				status: 'active',
				metadata: {},
				created_at: '2026-11-01T00:00:00Z'
			},
			{
				id: 'ch_within_grace',
				organization_id: orgGrace,
				external_account_id: 'ext_within_grace',
				status: 'paused_billing',
				metadata: { paused_billing_at: '2026-11-23T00:00:00Z' },
				created_at: '2026-11-01T00:00:00Z'
			},
			{
				id: 'ch_past_grace_fail',
				organization_id: orgPastGrace,
				external_account_id: 'ext_fail_zernio',
				status: 'paused_billing',
				metadata: { paused_billing_at: '2026-11-20T00:00:00Z' },
				created_at: '2026-11-01T00:00:00Z'
			},
			{
				id: 'ch_past_grace_ok',
				organization_id: orgPastGrace,
				external_account_id: 'ext_zombie_clean',
				status: 'paused_billing',
				metadata: { paused_billing_at: '2026-11-19T00:00:00Z' },
				created_at: '2026-11-01T00:00:00Z'
			}
		]);

		h.deps.listOverdueTrialOrgIds = vi.fn(async () => [orgExpiredTrial]);
		h.deps.disconnectZernioAccount = vi.fn(async (externalId) => {
			if (externalId === 'ext_fail_zernio') {
				throw new Error('Zernio timeout');
			}
			h.disconnectedExternalIds.push(externalId);
		});

		const summary = await runBillingLifecycleSweep({
			gracePeriodDays: 3,
			now,
			deps: h.deps
		});

		expect(summary.expiredTrialsCount).toBe(1);
		expect(summary.pausedChannelsCount).toBe(1);
		expect(summary.disconnectedZernioCount).toBe(1);
		expect(summary.errors).toHaveLength(1);
		expect(summary.errors[0]).toContain('ch_past_grace_fail');

		// Trial channel was paused (not yet past 3-day grace window so not disconnected in Zernio yet)
		expect(h.channels.find((c) => c.id === 'ch_trial_overdue')?.status).toBe('paused_billing');
		// Channel within grace stayed paused_billing
		expect(h.channels.find((c) => c.id === 'ch_within_grace')?.status).toBe('paused_billing');
		// Channel past grace was disconnected from Zernio and flagged
		expect(h.disconnectedExternalIds).toEqual(['ext_zombie_clean']);
		const cleaned = h.channels.find((c) => c.id === 'ch_past_grace_ok');
		expect(cleaned?.status).toBe('disconnected');
		expect(cleaned?.metadata.zernio_disconnected_for_billing).toBe(true);
	});

	it('reconciles a completed Checkout Session synchronously and enforces org & payment guards', async () => {
		const orgId = '11111111-1111-4111-8111-111111111111';
		const h = createDepsHarness([]);

		const okRes = await reconcileCheckoutSessionForOrg(
			{ organizationId: orgId, sessionId: 'cs_test_paid_123' },
			h.deps
		);
		expect(okRes).toEqual({ synced: true, subscriptionId: 'sub_reconciled_123' });
		expect(h.orgPatches).toHaveLength(1);
		expect(h.orgPatches[0].patch).toMatchObject({
			billing_mode: 'per_channel',
			subscription_status: 'active',
			stripe_subscription_id: 'sub_reconciled_123',
			channel_slots: 3
		});
		expect(h.usageSyncCalls).toHaveLength(1);
		expect(h.usageSyncCalls[0].includedAiReplies).toBe(3000);

		const mismatchRes = await reconcileCheckoutSessionForOrg(
			{ organizationId: '22222222-2222-4222-8222-222222222222', sessionId: 'cs_test_paid_123' },
			h.deps
		);
		expect(mismatchRes).toEqual({ synced: false, reason: 'organization_mismatch' });
		expect(h.orgPatches).toHaveLength(1);
		expect(h.usageSyncCalls).toHaveLength(1);

		h.deps.retrieveCheckoutSession = vi.fn(async (sessionId) => ({
			id: sessionId,
			mode: 'subscription',
			status: 'open',
			payment_status: 'unpaid',
			subscription: null,
			client_reference_id: orgId,
			metadata: { organizationId: orgId }
		}) as unknown as Stripe.Checkout.Session);

		const incompleteRes = await reconcileCheckoutSessionForOrg(
			{ organizationId: orgId, sessionId: 'cs_test_open_456' },
			h.deps
		);
		expect(incompleteRes).toEqual({ synced: false, reason: 'checkout_not_complete' });
		expect(h.orgPatches).toHaveLength(1);
		expect(h.usageSyncCalls).toHaveLength(1);
	});
});

describe('Real channel subscription gate', () => {
	it('allows real channel connection only for active per_channel subscriptions', () => {
		const futureDate = new Date(Date.now() + 14 * 86400_000).toISOString();

		expect(
			canOrganizationConnectRealChannels({
				billing_mode: 'trial',
				subscription_status: 'trialing',
				trial_ends_at: futureDate
			})
		).toBe(false);

		for (const status of ['past_due', 'canceled', 'expired'] as const) {
			expect(
				canOrganizationConnectRealChannels({
					billing_mode: 'per_channel',
					subscription_status: status,
					trial_ends_at: null
				})
			).toBe(false);
		}

		expect(
			canOrganizationConnectRealChannels({
				billing_mode: 'per_channel',
				subscription_status: 'active',
				trial_ends_at: null
			})
		).toBe(true);
	});
});

describe('Stripe Checkout multi-currency (MXN @ 21 FX) & 100% promo readiness', () => {
	beforeEach(() => {
		checkoutCreateMock.mockReset();
		customerCreateMock.mockReset();
		customerCreateMock.mockResolvedValue({ id: 'cus_mock_new' });
		checkoutCreateMock.mockResolvedValue({
			id: 'cs_test_mock_1',
			url: 'https://checkout.stripe.com/pay/cs_test_mock_1'
		});
	});

	it('selects MXN vs USD channel price ID and normalizes MXN subscriptions accurately', () => {
		expect(getConfiguredChannelPriceId('MXN')).toBe('price_channel_189mxn');
		expect(getConfiguredChannelPriceId('USD')).toBe('price_channel_9usd');

		const mxnSub = makeMockSubscription({
			items: {
				object: 'list',
				data: [
					{
						id: 'si_mxn_1',
						quantity: 2,
						price: { id: 'price_channel_189mxn' }
					} as unknown as Stripe.SubscriptionItem
				],
				has_more: false,
				url: '/v1/subscription_items'
			}
		});
		const normalized = normalizeStripeSubscription(mxnSub);
		expect(normalized.channelItemId).toBe('si_mxn_1');
		expect(normalized.channelSlots).toBe(2);
	});

	it('creates Checkout Session with payment_method_collection=if_required, adaptive_pricing disabled, es locale, and Okeo branding', async () => {
		await createChannelCheckoutSession({
			organizationId: 'org-1',
			organizationName: 'Okeo SaaS',
			email: 'owner@okeo.ai',
			existingCustomerId: 'cus_existing_1',
			channelSlots: 2,
			currency: 'MXN',
			language: 'es',
			successUrl: 'https://app.okeo.ai/okeo/settings?billing=success',
			cancelUrl: 'https://app.okeo.ai/onboarding?billing=canceled'
		});

		expect(checkoutCreateMock).toHaveBeenCalledTimes(1);
		expect(checkoutCreateMock).toHaveBeenCalledWith(
			expect.objectContaining({
				customer: 'cus_existing_1',
				mode: 'subscription',
				line_items: [{ price: 'price_channel_189mxn', quantity: 2 }],
				payment_method_collection: 'if_required',
				adaptive_pricing: { enabled: false },
				locale: 'es-419',
				allow_promotion_codes: true,
				branding_settings: expect.objectContaining({
					background_color: '#FFFCF3',
					button_color: '#30312E'
				})
			})
		);
	});

	it('includes bonus_ai_replies in getUsageSummary and creates payment checkout for AI credit packs', async () => {
		const summary = getUsageSummary(
			{
				id: 'org_1',
				public_id: 'org_1',
				name: 'Okeo',
				slug: 'okeo',
				industry: 'SaaS',
				language: 'es',
				currency: 'USD',
				timezone: 'America/Mexico_City',
				zernio_profile_id: 'prof_1',
				subscription_status: 'active',
				billing_mode: 'per_channel',
				stripe_customer_id: 'cus_1',
				stripe_subscription_id: 'sub_1',
				stripe_channel_item_id: 'si_1',
				stripe_ai_overage_item_id: null,
				channel_slots: 1,
				included_ai_replies_per_channel: 1000,
				ai_overage_enabled: false,
				kb_document_limit: 15,
				trial_ends_at: null,
				current_period_start: '2026-12-01T00:00:00.000Z',
				current_period_end: '2027-01-01T00:00:00.000Z',
				onboarding_completed_at: '2026-12-01T00:00:00.000Z',
				created_at: '2026-12-01T00:00:00.000Z'
			},
			{
				id: 1,
				organization_id: 'org_1',
				period_start: '2026-12-01T00:00:00.000Z',
				period_end: '2027-01-01T00:00:00.000Z',
				included_ai_replies: 1000,
				bonus_ai_replies: 2000,
				used_ai_replies: 1500,
				overage_ai_replies: 0,
				draft_count: 0,
				test_chat_count: 0,
				updated_at: '2026-12-02T00:00:00.000Z'
			},
			1
		);
		expect(summary.includedAiReplies).toBe(3000);
		expect(summary.bonusAiReplies).toBe(2000);
		expect(summary.remainingAiReplies).toBe(1500);
		expect(summary.usagePercent).toBe(50);

		await createAiCreditPackCheckoutSession({
			organizationId: 'org_1',
			organizationName: 'Okeo',
			existingCustomerId: 'cus_1',
			packs: 2,
			currency: 'USD',
			language: 'es',
			successUrl: 'https://app.okeo.ai/okeo/settings?panel=plan&billing=credits_success',
			cancelUrl: 'https://app.okeo.ai/okeo/settings?panel=plan&billing=canceled'
		});

		expect(checkoutCreateMock).toHaveBeenCalledWith(
			expect.objectContaining({
				mode: 'payment',
				customer: 'cus_1',
				metadata: expect.objectContaining({
					kind: 'ai_credit_pack',
					organizationId: 'org_1',
					packs: '2',
					packReplies: '2000'
				})
			})
		);
	});

	it('credits bonus AI replies idempotently on checkout.session.completed and synchronous reconcile', async () => {
		const seenSessions = new Set<string>();
		const creditCalls: Array<{ sessionId: string; replies: number }> = [];
		const creditBonusReplies = vi.fn(async (p) => {
			if (seenSessions.has(p.stripeSessionId)) {
				return { credited: false, reason: 'already_credited', usagePeriodId: 1, bonusAiReplies: 1000 };
			}
			seenSessions.add(p.stripeSessionId);
			creditCalls.push({ sessionId: p.stripeSessionId, replies: p.repliesCredited });
			return { credited: true, reason: 'ok', usagePeriodId: 1, bonusAiReplies: 1000 };
		});

		const paidSession = {
			id: 'cs_credits_100',
			mode: 'payment',
			status: 'complete',
			payment_status: 'paid',
			payment_intent: 'pi_credits_100',
			amount_total: 600,
			currency: 'usd',
			client_reference_id: 'org_1',
			metadata: {
				kind: 'ai_credit_pack',
				organizationId: 'org_1',
				packReplies: '1000'
			}
		} as unknown as Stripe.Checkout.Session;

		const event = {
			id: 'evt_credits_1',
			type: 'checkout.session.completed',
			data: { object: paidSession }
		} as unknown as Stripe.Event;

		const first = await handleVerifiedStripeEvent(event, { creditBonusReplies });
		const replay = await handleVerifiedStripeEvent(event, { creditBonusReplies });
		expect(first).toMatchObject({ handled: true, organizationId: 'org_1', reason: 'ok' });
		expect(replay).toMatchObject({
			handled: true,
			organizationId: 'org_1',
			reason: 'already_credited'
		});
		expect(creditCalls).toEqual([{ sessionId: 'cs_credits_100', replies: 1000 }]);

		const unpaid = await handleVerifiedStripeEvent(
			{
				id: 'evt_credits_unpaid',
				type: 'checkout.session.completed',
				data: { object: { ...paidSession, id: 'cs_unpaid', payment_status: 'unpaid' } }
			} as unknown as Stripe.Event,
			{ creditBonusReplies }
		);
		expect(unpaid).toEqual({ handled: false, reason: 'payment_not_paid' });

		const wrongOrgReconcile = await reconcileCheckoutSessionForOrg(
			{ organizationId: 'org_other', sessionId: 'cs_credits_100' },
			{
				retrieveCheckoutSession: vi.fn(async () => paidSession),
				creditBonusReplies
			}
		);
		expect(wrongOrgReconcile).toEqual({ synced: false, reason: 'organization_mismatch' });

		const okReconcile = await reconcileCheckoutSessionForOrg(
			{ organizationId: 'org_1', sessionId: 'cs_credits_100' },
			{
				retrieveCheckoutSession: vi.fn(async () => paidSession),
				creditBonusReplies
			}
		);
		expect(okReconcile.synced).toBe(true);
	});
});
