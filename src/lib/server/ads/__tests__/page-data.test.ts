import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '$lib/types/database.types';
import { pgGetAdsPageData } from '$lib/server/crm/pg/ads-views';
import { getAdsPageData } from '$lib/server/crm/repository';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
const commonTables = [
	'ad_campaigns', 'content_posts', 'conversations', 'contacts',
	'deals', 'pipeline_stages', 'ad_capi_destinations'
];
const resultsTables = ['ad_conversion_events', 'ad_tracking_sites', 'ad_sales_sources'];
const commonKeys = ['campaigns', 'posts', 'conversations', 'contacts', 'deals', 'stages', 'capiDestinations'] as const;

// Exercise the real PostgREST client and query builders without contacting a database.
function database() {
	const requests: URL[] = [];
	const transport = vi.fn(async (input: RequestInfo | URL) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		requests.push(url);
		const table = url.pathname.split('/').at(-1);
		const organizationId = url.searchParams.get('organization_id')?.replace(/^eq\./, '');
		const rows = {
			ad_campaigns: [{ id: `campaign-${organizationId}`, organization_id: organizationId, metrics: { impressions: 12 } }],
			content_posts: [{ id: 'post-a', organization_id: organizationId, title: 'Source post', media_urls: [] }],
			ad_capi_destinations: [{ id: 'destination-a', organization_id: organizationId, is_active: true }],
			ad_conversion_events: [{ id: 1, organization_id: organizationId, event_name: 'Purchase' }],
			ad_tracking_sites: [{ id: 'site-a', organization_id: organizationId, domain: 'example.com' }],
			ad_sales_sources: [{ id: 'source-a', organization_id: organizationId, source_type: 'stripe', is_active: true }]
		};
		return new Response(JSON.stringify(rows[table as keyof typeof rows] ?? []), {
			headers: { 'Content-Type': 'application/json' }
		});
	});
	const client = createClient<Database>('https://db.example.test', 'test-key', {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
		global: { fetch: transport }
	});
	return { client, requests };
}

describe('tab-scoped Ads PostgreSQL reads', () => {
	it('loads campaigns with seven reads and skips results-only tables', async () => {
		const { client, requests } = database();
		const data = await pgGetAdsPageData(client, orgA, 'campaigns');
		expect(requests.map((url) => url.pathname.split('/').at(-1)).sort()).toEqual([...commonTables].sort());
		expect(data).toMatchObject({ conversionEvents: [], trackingSites: [], salesSources: [] });
		expect(data.campaigns[0]).toMatchObject({ id: `campaign-${orgA}`, metrics: { impressions: 12 } });
		expect(data.posts[0].title).toBe('Source post');
		expect(data.capiDestinations.filter((destination) => destination.is_active)).toHaveLength(1);
	});

	it('loads the conversion log, tracking sites and sales sources on Results', async () => {
		const { client, requests } = database();
		const data = await pgGetAdsPageData(client, orgA, 'results');
		expect(requests.map((url) => url.pathname.split('/').at(-1)).sort()).toEqual([...commonTables, ...resultsTables].sort());
		expect(data.conversionEvents[0].event_name).toBe('Purchase');
		expect(data.trackingSites[0].domain).toBe('example.com');
		expect(data.salesSources[0].source_type).toBe('stripe');
		expect(requests.find((url) => url.pathname.endsWith('/ad_conversion_events'))?.searchParams.get('limit')).toBe('20');
	});

	it('preserves the same shared campaign data and existing limits on both tabs', async () => {
		const first = database();
		const second = database();
		const campaigns = await pgGetAdsPageData(first.client, orgA, 'campaigns');
		const results = await pgGetAdsPageData(second.client, orgA, 'results');
		for (const key of commonKeys) expect(campaigns[key]).toEqual(results[key]);
		const limits = Object.fromEntries(first.requests.map((url) => [url.pathname.split('/').at(-1), url.searchParams.get('limit')]));
		expect(limits).toMatchObject({ ad_campaigns: '50', content_posts: '50', conversations: '150', contacts: '250', deals: '200' });
	});

	it.each(['campaigns', 'results'] as const)('scopes every %s read to its organization', async (tab) => {
		const { client, requests } = database();
		const first = await pgGetAdsPageData(client, orgA, tab);
		const splitAt = requests.length;
		const second = await pgGetAdsPageData(client, orgB, tab);
		expect(requests.slice(0, splitAt).every((url) => url.searchParams.get('organization_id') === `eq.${orgA}`)).toBe(true);
		expect(requests.slice(splitAt).every((url) => url.searchParams.get('organization_id') === `eq.${orgB}`)).toBe(true);
		expect(first.campaigns[0].id).toBe(`campaign-${orgA}`);
		expect(second.campaigns[0].id).toBe(`campaign-${orgB}`);
	});

	it('preserves the full default contract for consumers such as Ads analysis', async () => {
		const { client, requests } = database();
		const data = await pgGetAdsPageData(client, orgA);
		expect(requests).toHaveLength(10);
		expect(data.trackingSites).toHaveLength(1);
	});

	it('forwards the active tab through the repository facade to PostgreSQL', async () => {
		const { client, requests } = database();
		const data = await getAdsPageData(orgA, { supabase: client, authMode: 'supabase' }, 'campaigns');
		expect(requests).toHaveLength(7);
		expect(data.trackingSites).toEqual([]);
		expect(data.campaigns[0].organization_id).toBe(orgA);
	});
});

describe('Ads memory backend contract', () => {
	it('matches the same tab behavior without removing shared campaign data', async () => {
		const campaigns = await getAdsPageData('org_wunderside', undefined, 'campaigns');
		const results = await getAdsPageData('org_wunderside', undefined, 'results');
		expect(campaigns.campaigns.length).toBeGreaterThan(0);
		for (const key of commonKeys) expect(campaigns[key]).toEqual(results[key]);
		expect(campaigns).toMatchObject({ conversionEvents: [], trackingSites: [], salesSources: [] });
		expect(await getAdsPageData('org_wunderside')).toEqual(results);
	});
});

it.each(['campaigns', 'results'] as const)('loads the %s overview without contact details or configuration bodies', async (tab) => {
	const { client, requests } = database();
	const data = await pgGetAdsPageData(client, orgA, tab, true);
	expect(requests.map(url => url.pathname.split('/').at(-1)).sort()).toEqual(['ad_campaigns', 'content_posts', 'conversations', 'deals', 'ad_capi_destinations'].sort());
	expect(requests.find(url => url.pathname.endsWith('ad_capi_destinations'))?.searchParams.get('select')).toBe('id');
	expect(data.contacts).toEqual([]);
	expect(data.stages).toEqual([]);
	expect(data.capiDestinations).toEqual([]);
	expect(data.trackingSites).toEqual([]);
	expect(requests.every(url => url.searchParams.get('organization_id') === `eq.${orgA}`)).toBe(true);
});
