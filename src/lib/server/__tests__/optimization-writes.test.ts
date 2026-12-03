import type { Database } from '$lib/types/database.types';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { pgUpsertSyncedAdCampaigns, pgUpsertSyncedContentPosts } from '../crm/pg/content-ads';
import { pgSendManualMessage } from '../crm/pg/inbox';
import { readAllPages } from '../crm/pg/pagination';

const org = '11111111-1111-4111-8111-111111111111';
const campaign = {
	externalCampaignId: 'ext-ad',
	externalAccountId: 'account',
	adAccountId: 'ads-account',
	name: 'Campaign',
	platform: 'instagram' as const,
	status: 'active' as const,
	currency: 'MXN',
	dailyBudgetCents: 2000,
	metrics: { spend: 10, lastSyncedAt: 'new' }
};
const post = {
	externalPostId: 'ext-post',
	externalAccountId: 'account',
	title: 'Post',
	content: 'Caption',
	platform: 'instagram' as const,
	mediaUrls: [],
	status: 'published' as const,
	scheduledAt: null,
	publishedAt: '2026-12-01T00:00:00Z',
	timezone: 'America/Mexico_City'
};

function database(failWrite = false) {
	const requests: Array<{ table: string; method: string }> = [];
	const client = createClient<Database>('https://db.example.test', 'test', {
		auth: { persistSession: false },
		global: {
			fetch: async (input, options) => {
				const url = new URL(input instanceof Request ? input.url : String(input));
				const table = url.pathname.split('/').at(-1)!;
				const method = options?.method ?? 'GET';
				requests.push({ table, method });
				if (method !== 'GET') {
					if (failWrite)
						return new Response(JSON.stringify({ message: 'write failed' }), {
							status: 500,
							headers: { 'Content-Type': 'application/json' }
						});
					return new Response(
						JSON.stringify(
							table === 'messages'
								? { id: 1, created_at: '2026-12-01T00:00:00Z', body: 'hello', attachments: [] }
								: []
						),
						{ headers: { 'Content-Type': 'application/json' } }
					);
				}
				const data =
					table === 'ad_campaigns'
						? [
								{
									id: 'ad',
									external_campaign_id: 'ext-ad',
									name: campaign.name,
									status: campaign.status,
									external_ad_account_id: campaign.adAccountId,
									external_account_id: campaign.externalAccountId,
									daily_budget_cents: 2000,
									metrics: { lastSyncedAt: 'old', spend: 10 }
								}
							]
						: table === 'connected_channels'
							? [{ id: 'channel', external_account_id: 'account' }]
							: [
									{
										id: 'post',
										external_post_id: 'ext-post',
										title: post.title,
										caption: post.content,
										platform: 'instagram',
										media_urls: [],
										status: 'published',
										scheduled_at: null,
										published_at: post.publishedAt,
										timezone: post.timezone,
										publish_error: null,
										channel_ids: ['channel']
									}
								];
				return new Response(JSON.stringify(data), {
					headers: { 'Content-Type': 'application/json' }
				});
			}
		}
	});
	return { client, requests };
}

describe('idempotent sync writes', () => {
	it('does not rewrite unchanged campaigns or content even when the sync timestamp changes', async () => {
		const { client, requests } = database();
		expect(await pgUpsertSyncedAdCampaigns(client, org, 'user', [campaign])).toBe(0);
		expect(await pgUpsertSyncedContentPosts(client, org, 'user', [post])).toBe(0);
		expect(requests.every((request) => request.method === 'GET')).toBe(true);
	});
	it('surfaces failed writes instead of counting them as synced', async () => {
		const { client } = database(true);
		await expect(
			pgUpsertSyncedAdCampaigns(client, org, 'user', [{ ...campaign, name: 'Changed' }])
		).rejects.toThrow('write failed');
	});
});

describe('prepared human message persistence', () => {
	it('reuses the verified conversation and sender without rereading them', async () => {
		const { client, requests } = database();
		await pgSendManualMessage(
			client,
			{
				organizationId: org,
				conversationId: 'conversation',
				userId: 'user',
				body: 'hello',
				preparedConversation: { id: 'conversation', organization_id: org, channel_id: 'channel' }
			},
			'Verified user'
		);
		expect(requests).toEqual([
			{ table: 'messages', method: 'POST' },
			{ table: 'conversations', method: 'PATCH' }
		]);
	});
	it('rejects a prepared conversation from another tenant before writing', async () => {
		const { client, requests } = database();
		await expect(
			pgSendManualMessage(
				client,
				{
					organizationId: org,
					conversationId: 'conversation',
					userId: 'user',
					body: 'hello',
					preparedConversation: {
						id: 'conversation',
						organization_id: 'other',
						channel_id: 'channel'
					}
				},
				'User'
			)
		).rejects.toThrow('Contexto');
		expect(requests).toHaveLength(0);
	});
});

it('reads all pages beyond 1,000 ledger rows and propagates read failures', async () => {
	const rows = Array.from({ length: 1501 }, (_, index) => index);
	const result = await readAllPages(async (from, to) => ({
		data: rows.slice(from, to + 1),
		error: null
	}));
	expect(result).toEqual(rows);
	await expect(
		readAllPages(async () => ({ data: null, error: { message: 'read failed' } }))
	).rejects.toThrow('read failed');
});
