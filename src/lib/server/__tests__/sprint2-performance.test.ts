import { describe, expect, it, vi } from 'vitest';
import { runBillingLifecycleSweep } from '$lib/server/billing/lifecycle';
import { mapWithConcurrency } from '$lib/server/concurrency';
import {
	getAdsPageData,
	getContentPageData,
	getOrganizationBySlug
} from '$lib/server/crm/repository';

describe('Sprint 2 performance: mapWithConcurrency', () => {
	it('handles empty arrays and preserves output order under bounded concurrency', async () => {
		expect(await mapWithConcurrency([], 4, async (x) => x)).toEqual([]);

		let active = 0;
		let maxActive = 0;
		const inputs = [1, 2, 3, 4, 5, 6, 7];

		const outputs = await mapWithConcurrency(inputs, 3, async (n) => {
			active += 1;
			maxActive = Math.max(maxActive, active);
			await new Promise((r) => setTimeout(r, (8 - n) * 4));
			active -= 1;
			return n * 10;
		});

		expect(maxActive).toBeLessThanOrEqual(3);
		expect(maxActive).toBeGreaterThan(1);
		expect(outputs).toEqual([10, 20, 30, 40, 50, 60, 70]);
	});
});

describe('Sprint 2 performance: focused content & ads loaders', () => {
	it('returns scoped data for content and ads pages without full workspace snapshot', async () => {
		const org = await getOrganizationBySlug('wunderside');
		expect(org).toBeTruthy();

		const [contentData, adsData] = await Promise.all([
			getContentPageData(org!.id),
			getAdsPageData(org!.id)
		]);

		expect(Array.isArray(contentData.posts)).toBe(true);
		expect(Array.isArray(contentData.mediaAssets)).toBe(true);
		expect(Array.isArray(contentData.campaigns)).toBe(true);
		expect(Array.isArray(contentData.conversations)).toBe(true);
		expect(Array.isArray(contentData.deals)).toBe(true);

		expect(Array.isArray(adsData.campaigns)).toBe(true);
		expect(Array.isArray(adsData.posts)).toBe(true);
		expect(Array.isArray(adsData.conversations)).toBe(true);
		expect(Array.isArray(adsData.contacts)).toBe(true);
		expect(Array.isArray(adsData.deals)).toBe(true);
		expect(Array.isArray(adsData.stages)).toBe(true);
		expect(Array.isArray(adsData.capiDestinations)).toBe(true);
		expect(Array.isArray(adsData.conversionEvents)).toBe(true);
	});
});

describe('Sprint 2 performance: bounded-concurrency billing lifecycle sweep', () => {
	it('processes overdue trials and paused channels concurrently and isolates partial errors', async () => {
		const now = new Date('2026-12-02T12:00:00.000Z');
		const updateOrgSubscription = vi.fn(async (orgId: string) => {
			if (orgId === 'org-fail') throw new Error('db error');
		});
		const updateChannelState = vi.fn(async () => {});
		const disconnectZernioAccount = vi.fn(async (extId: string) => {
			if (extId === 'ext-fail') throw new Error('zernio timeout');
		});

		const result = await runBillingLifecycleSweep({
			now,
			gracePeriodDays: 3,
			deps: {
				listOverdueTrialOrgIds: async () => ['org-1', 'org-fail', 'org-2'],
				updateOrgSubscription,
				listOrgChannels: async (orgId) => [
					{
						id: `ch-${orgId}`,
						organization_id: orgId,
						external_account_id: `ext-${orgId}`,
						status: 'active',
						metadata: {},
						created_at: '2026-11-01T00:00:00.000Z'
					}
				],
				updateChannelState,
				listPausedBillingChannels: async () => [
					{
						id: 'ch-old-ok',
						organization_id: 'org-3',
						external_account_id: 'ext-ok',
						status: 'paused_billing',
						metadata: { paused_billing_at: '2026-11-25T00:00:00.000Z' },
						created_at: '2026-11-01T00:00:00.000Z'
					},
					{
						id: 'ch-old-fail',
						organization_id: 'org-4',
						external_account_id: 'ext-fail',
						status: 'paused_billing',
						metadata: { paused_billing_at: '2026-11-25T00:00:00.000Z' },
						created_at: '2026-11-01T00:00:00.000Z'
					},
					{
						id: 'ch-recent',
						organization_id: 'org-5',
						external_account_id: 'ext-recent',
						status: 'paused_billing',
						metadata: { paused_billing_at: '2026-12-01T00:00:00.000Z' },
						created_at: '2026-11-01T00:00:00.000Z'
					}
				],
				disconnectZernioAccount
			}
		});

		expect(result.expiredTrialsCount).toBe(2);
		expect(result.pausedChannelsCount).toBe(2);
		expect(result.disconnectedZernioCount).toBe(1);
		expect(result.errors).toHaveLength(2);
		expect(disconnectZernioAccount).toHaveBeenCalledTimes(2);
	});
});
