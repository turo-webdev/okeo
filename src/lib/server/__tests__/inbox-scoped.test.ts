import type { Database } from '$lib/types/database.types';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { getInboxListData, getInboxThreadData } from '../crm/inbox-context';
import {
	getConversationMessagesPage,
	getOrganizationBySlug,
	getWorkspaceSnapshot
} from '../crm/repository';

describe('scoped Inbox contracts', () => {
	it('uses one RPC for a list page with explicit filters and organization', async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const db = createClient<Database>('https://db.example.test', 'test', {
			auth: { persistSession: false },
			global: {
				fetch: async (input, init) => {
					calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
					return new Response(
						JSON.stringify({
							conversations: [],
							contacts: [],
							hasMore: false,
							openCommentsCount: 0,
							unansweredReviewsCount: 0,
							knowledgeDocsCount: 0,
							postsCount: 0,
							conversationsCount: 0
						}),
						{ headers: { 'Content-Type': 'application/json' } }
					);
				}
			}
		});
		const org = '11111111-1111-4111-8111-111111111111';
		const data = await getInboxListData(
			org,
			'user',
			{ q: 'older customer', filter: 'all', offset: 50 },
			{ supabase: db, authMode: 'supabase' }
		);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toContain('/rpc/get_inbox_list_rpc');
		expect(calls[0].body).toMatchObject({
			p_org_id: org,
			p_query: 'older customer',
			p_filter: 'all',
			p_offset: 50,
			p_view: 'messages'
		});
		expect(data.comments).toEqual([]);
		expect(data.reviews).toEqual([]);
	});

	it('loads only the requested stream in memory and preserves global checklist counts', async () => {
		const org = await getOrganizationBySlug('wunderside');
		const snapshot = await getWorkspaceSnapshot(org!.id);
		const messages = await getInboxListData(org!.id, 'usr_arturo');
		expect(messages.comments).toEqual([]);
		expect(messages.reviews).toEqual([]);
		expect(messages.postsCount).toBe(snapshot!.contentPosts.length);
		const reviews = await getInboxListData(org!.id, 'usr_arturo', { view: 'reviews' });
		expect(reviews.conversations).toEqual([]);
		expect(reviews.comments).toEqual([]);
		expect(reviews.reviews).toEqual(snapshot!.reviews.slice(0, 50));
	});

	it('scopes thread context and message cursors to the selected conversation and tenant', async () => {
		const org = await getOrganizationBySlug('wunderside');
		const snapshot = await getWorkspaceSnapshot(org!.id);
		const conversation = snapshot!.conversations.find(
			(item) =>
				snapshot!.messages.filter((message) => message.conversation_id === item.id).length >= 2
		)!;
		const thread = await getInboxThreadData(org!.id, conversation.id);
		expect(thread?.conversation.id).toBe(conversation.id);
		expect(thread?.contact.id).toBe(conversation.contact_id);
		expect(thread?.messages.every((message) => message.conversation_id === conversation.id)).toBe(
			true
		);
		expect(await getInboxThreadData('org_other', conversation.id)).toBeNull();
		const first = await getConversationMessagesPage(org!.id, conversation.id, {
			afterId: 0,
			limit: 1
		});
		expect(first.hasMore).toBe(true);
		const second = await getConversationMessagesPage(org!.id, conversation.id, {
			afterId: first.nextAfterId!,
			limit: 1
		});
		expect(second.messages[0].id).toBeGreaterThan(first.messages[0].id);
		expect(
			(await getConversationMessagesPage('org_other', conversation.id, { afterId: 0 })).messages
		).toEqual([]);
	});
});

it('paginates contact notes and deals while preserving an active deal outside the first page', async () => {
	const { getContactDetailPageData } = await import('../crm/repository');
	const org = '11111111-1111-4111-8111-111111111111';
	const contact = '22222222-2222-4222-8222-222222222222';
	const requests: URL[] = [];
	const db = createClient<Database>('https://db.example.test', 'test', {
		auth: { persistSession: false },
		global: {
			fetch: async (input) => {
				const url = new URL(String(input));
				requests.push(url);
				const table = url.pathname.split('/').at(-1);
				const stages = [
					{ id: 'won', is_terminal: true, position: 2 },
					{ id: 'open', is_terminal: false, position: 1 }
				];
				const closed = Array.from({ length: 51 }, (_, i) => ({
					id: `closed-${i}`,
					contact_id: contact,
					stage_id: 'won',
					organization_id: org,
					position: i
				}));
				const notes = Array.from({ length: 51 }, (_, i) => ({
					id: 100 - i,
					contact_id: contact,
					organization_id: org,
					body: 'note',
					created_at: '2026-12-03T12:00:00Z'
				}));
				const rows =
					table === 'contacts'
						? { id: contact, organization_id: org, name: 'Customer' }
						: table === 'pipeline_stages'
							? stages
							: table === 'contact_notes'
								? notes
								: table === 'deals'
									? url.searchParams.has('stage_id')
										? {
												id: 'active',
												contact_id: contact,
												stage_id: 'open',
												organization_id: org,
												position: 1000
											}
										: closed
									: [];
				return new Response(JSON.stringify(rows), {
					headers: { 'Content-Type': 'application/json' }
				});
			}
		}
	});
	const detail = await getContactDetailPageData(
		org,
		contact,
		{ supabase: db, authMode: 'supabase' },
		{ offset: 0, limit: 50 }
	);
	expect(detail?.notes).toHaveLength(50);
	expect(detail?.deals).toHaveLength(51);
	expect(detail?.deals.some((item) => item.id === 'active')).toBe(true);
	expect(detail).toMatchObject({ hasMoreContext: true, nextContextOffset: 50 });
	expect(
		requests.find((url) => url.pathname.endsWith('contact_notes'))?.searchParams.get('limit')
	).toBe('51');
	expect(requests.every((url) => url.searchParams.get('organization_id') === `eq.${org}`)).toBe(
		true
	);
});

it.each([
	{ view: 'comments' as const, status: 'unanswered' as const },
	{ view: 'reviews' as const, status: 'resolved' as const }
])('rejects a status from another community stream before reading data', async (query) => {
	await expect(getInboxListData('org_wunderside', 'usr_arturo', query)).rejects.toMatchObject({
		status: 400
	});
});
