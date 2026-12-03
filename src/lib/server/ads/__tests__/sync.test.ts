import { isLiveAdsChannel, runAdsMetricsSyncSweep, syncOrgAdCampaigns } from '$lib/server/ads/sync';
import type { ExternalAdCampaignSummary } from '$lib/server/channels/provider';
import { describe, expect, it, vi } from 'vitest';

const lease = {
	claim: async () => ({ acquired: true, leaseId: 'lease-test' }),
	renew: async () => true,
	finish: async () => {}
};

describe('Ads metrics sync service', () => {
	it('isLiveAdsChannel filters active IG, FB, Meta Ads, Google Ads, TikTok Ads and exclude mocks/whatsapp', () => {
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'instagram',
				external_account_id: 'acc_live_ig_1'
			})
		).toBe(true);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'facebook',
				external_account_id: 'acc_live_fb_1'
			})
		).toBe(true);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'metaads',
				external_account_id: 'acc_live_meta_1'
			})
		).toBe(true);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'googleads',
				external_account_id: 'acc_live_gads_1'
			})
		).toBe(true);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'tiktokads',
				external_account_id: 'acc_live_ttads_1'
			})
		).toBe(true);
		expect(
			isLiveAdsChannel({
				status: 'disconnected',
				platform: 'instagram',
				external_account_id: 'acc_live_ig_1'
			})
		).toBe(false);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'whatsapp',
				external_account_id: 'acc_live_wa_1'
			})
		).toBe(false);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'instagram',
				external_account_id: 'acc_mock_123'
			})
		).toBe(false);
		expect(
			isLiveAdsChannel({
				status: 'active',
				platform: 'facebook',
				external_account_id: 'acc_ws_fb'
			})
		).toBe(false);
	});

	it('syncOrgAdCampaigns deduplicates across channels, stamps lastSyncedAt, and isolates channel errors', async () => {
		const listAdCampaigns = vi
			.fn()
			.mockResolvedValueOnce([
				{
					externalCampaignId: 'camp_meta_1',
					externalAccountId: 'acc_live_ig_1',
					adAccountId: 'act_1',
					name: 'Promo Primaveral',
					platform: 'instagram',
					status: 'active',
					currency: 'MXN',
					dailyBudgetCents: 15000,
					metrics: { spend: 120.5, impressions: 2400 }
				} satisfies ExternalAdCampaignSummary
			])
			.mockRejectedValueOnce(new Error('Facebook token timeout'));

		const upsertCampaigns = vi.fn().mockResolvedValue(1);

		const result = await syncOrgAdCampaigns({
			organizationId: 'org-test',
			lease,
			channels: [
				{ status: 'active', platform: 'instagram', external_account_id: 'acc_live_ig_1' },
				{ status: 'active', platform: 'facebook', external_account_id: 'acc_live_fb_1' },
				{ status: 'active', platform: 'whatsapp', external_account_id: 'acc_live_wa_1' }
			],
			provider: { listAdCampaigns },
			nowIso: '2026-12-01T06:00:00.000Z',
			upsertCampaigns
		});

		expect(listAdCampaigns).toHaveBeenCalledTimes(2);
		expect(result.channelsScanned).toBe(2);
		expect(result.syncedCount).toBe(1);
		expect(result.errors).toEqual(['Facebook token timeout']);
		expect(upsertCampaigns).toHaveBeenCalledWith([
			expect.objectContaining({
				externalCampaignId: 'camp_meta_1',
				metrics: expect.objectContaining({
					spend: 120.5,
					impressions: 2400,
					lastSyncedAt: '2026-12-01T06:00:00.000Z'
				})
			})
		]);
	});

	it('runAdsMetricsSyncSweep skips when Zernio is not configured and isolates per-org errors', async () => {
		const skipped = await runAdsMetricsSyncSweep({
			lease,
			isZernioConfigured: () => false
		});
		expect(skipped).toEqual({
			skipped: true,
			reason: 'zernio_not_configured',
			orgsProcessed: 0,
			channelsScanned: 0,
			campaignsSynced: 0,
			errors: []
		});

		const listAdCampaigns = vi.fn(async ({ externalAccountId }: { externalAccountId: string }) => {
			if (externalAccountId === 'acc_org_fail') {
				throw new Error('Zernio 502');
			}
			return [
				{
					externalCampaignId: `camp_${externalAccountId}`,
					externalAccountId,
					adAccountId: 'act_99',
					name: 'Campaña Activa',
					platform: 'instagram',
					status: 'active',
					currency: 'MXN',
					dailyBudgetCents: 10000,
					metrics: { clicks: 18 }
				} satisfies ExternalAdCampaignSummary
			];
		});
		const upsertCampaigns = vi.fn().mockResolvedValue(1);

		const summary = await runAdsMetricsSyncSweep(
			{
				lease,
				isZernioConfigured: () => true,
				nowIso: () => '2026-12-01T12:00:00.000Z',
				getProvider: () => ({ listAdCampaigns }),
				listTargetOrgChannels: async () => [
					{
						organizationId: 'org_1',
						channels: [
							{ status: 'active', platform: 'instagram', external_account_id: 'acc_org_1' }
						]
					},
					{
						organizationId: 'org_2',
						channels: [
							{ status: 'active', platform: 'instagram', external_account_id: 'acc_org_fail' }
						]
					}
				],
				upsertCampaigns
			},
			{ concurrency: 2 }
		);

		expect(summary).toEqual({
			skipped: false,
			orgsProcessed: 2,
			channelsScanned: 2,
			campaignsSynced: 1,
			errors: [{ organizationId: 'org_2', error: 'Zernio 502' }]
		});
		expect(upsertCampaigns).toHaveBeenCalledTimes(1);
	});

	it.each(['busy', 'fresh'] as const)(
		'does not call the provider when the distributed lease is %s',
		async (reason) => {
			const provider = { listAdCampaigns: vi.fn() };
			const finish = vi.fn();
			const result = await syncOrgAdCampaigns({
				organizationId: 'org-test',
				channels: [{ status: 'active', platform: 'instagram', external_account_id: 'acc_live_1' }],
				provider,
				upsertCampaigns: vi.fn(),
				lease: { ...lease, claim: async () => ({ acquired: false, reason }), finish }
			});
			expect(result.skipped).toBe(reason);
			expect(provider.listAdCampaigns).not.toHaveBeenCalled();
			expect(finish).not.toHaveBeenCalled();
		}
	);

	it('never persists after losing its lease and releases failed ownership', async () => {
		const upsertCampaigns = vi.fn();
		const finish = vi.fn();
		await expect(
			syncOrgAdCampaigns({
				organizationId: 'org-test',
				channels: [{ status: 'active', platform: 'instagram', external_account_id: 'acc_live_1' }],
				provider: {
					listAdCampaigns: vi.fn().mockResolvedValue([{ externalCampaignId: 'one', metrics: {} }])
				},
				upsertCampaigns,
				lease: { ...lease, renew: async () => false, finish }
			})
		).rejects.toThrow('caducó');
		expect(upsertCampaigns).not.toHaveBeenCalled();
		expect(finish).toHaveBeenCalledWith('org-test', 'lease-test', false);
	});

	it('keeps failed provider syncs eligible for retry', async () => {
		const finish = vi.fn();
		const result = await syncOrgAdCampaigns({
			organizationId: 'org-test',
			force: true,
			channels: [{ status: 'active', platform: 'instagram', external_account_id: 'acc_live_1' }],
			provider: { listAdCampaigns: vi.fn().mockRejectedValue(new Error('Provider unavailable')) },
			upsertCampaigns: vi.fn(),
			lease: { ...lease, finish }
		});
		expect(result.errors).toEqual(['Provider unavailable']);
		expect(finish).toHaveBeenCalledWith('org-test', 'lease-test', false);
	});
});
