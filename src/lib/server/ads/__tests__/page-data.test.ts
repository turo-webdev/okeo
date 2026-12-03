import { getAdDetailData, getAdsOverviewData } from '$lib/server/crm/ads-context';
import { getWorkspaceSnapshot } from '$lib/server/crm/repository';
import type { Database } from '$lib/types/database.types';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
function database(fail = false) {
	const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
	const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const org = JSON.parse(String(init?.body)).p_org_id;
		requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
		return new Response(
			JSON.stringify(
				fail
					? { message: 'Unavailable' }
					: {
							campaigns: [
								{ id: `campaign-${org}`, organization_id: org, metrics: { impressions: 12 } }
							],
							posts: [{ id: 'source', organization_id: org, title: 'Post', media_urls: [] }],
							activeCapiDestinationCount: 1,
							totalAttributedConversations: 1501,
							totalAttributedDeals: 201,
							campaignStats: { [`campaign-${org}`]: { conversations: 1501, deals: 201 } }
						}
			),
			{ status: fail ? 503 : 200, headers: { 'Content-Type': 'application/json' } }
		);
	});
	const client = createClient<Database>('https://db.example.test', 'test', {
		auth: { persistSession: false },
		global: { fetch }
	});
	return { requests, ctx: { supabase: client, authMode: 'supabase' as const } };
}
describe('Ads overview contract', () => {
	it('uses one tenant-scoped aggregate and transfers no CRM or connection bodies', async () => {
		const { ctx, requests } = database();
		const data = await getAdsOverviewData(orgA, ctx);
		expect(requests).toHaveLength(1);
		expect(requests[0]).toEqual({
			url: 'https://db.example.test/rest/v1/rpc/get_ads_overview_rpc',
			body: { p_org_id: orgA }
		});
		expect(data.totalAttributedConversations).toBe(1501);
		expect(data.totalAttributedDeals).toBe(201);
		expect(data.posts[0].title).toBe('Post');
		expect(data.activeCapiDestinationCount).toBe(1);
		for (const key of [
			'conversations',
			'contacts',
			'deals',
			'stages',
			'trackingSites',
			'salesSources',
			'capiDestinations'
		])
			expect(key in data).toBe(false);
	});
	it('keeps workspaces separate and propagates database failures', async () => {
		const { ctx, requests } = database();
		expect((await getAdsOverviewData(orgA, ctx)).campaigns[0].organization_id).toBe(orgA);
		expect((await getAdsOverviewData(orgB, ctx)).campaigns[0].organization_id).toBe(orgB);
		expect(requests[1].body.p_org_id).toBe(orgB);
		await expect(getAdsOverviewData(orgA, database(true).ctx)).rejects.toMatchObject({
			status: 503
		});
	});
	it('matches aggregate memory counts and scopes campaign detail by tenant', async () => {
		const snapshot = await getWorkspaceSnapshot('org_wunderside');
		const result = await getAdsOverviewData('org_wunderside');
		expect(result.totalAttributedConversations).toBe(
			snapshot!.conversations.filter((item) => item.source_ad_id).length
		);
		expect(result.totalAttributedDeals).toBe(
			snapshot!.deals.filter((item) => item.source_ad_id).length
		);
		const campaign = result.campaigns[0];
		const detail = await getAdDetailData('org_wunderside', campaign.id);
		expect(detail?.campaign.id).toBe(campaign.id);
		expect(detail?.conversations.every((item) => item.source_ad_id === campaign.id)).toBe(true);
		expect(await getAdDetailData('org_cafe_terral', campaign.id)).toBeNull();
	});
});
