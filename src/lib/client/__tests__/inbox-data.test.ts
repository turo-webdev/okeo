import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearInboxListCache, loadInboxList } from '../inbox-data';
import { loadInboxMessagesSince } from '../inbox-thread';
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ invalidate: vi.fn(async () => {}) }));

beforeEach(() => clearInboxListCache());
afterEach(() => vi.unstubAllGlobals());

describe('Inbox list cache', () => {
	it('changes only the thread when chat changes and isolates users, orgs and filters', async () => {
		const read = vi.fn(
			async () => new Response(JSON.stringify({ data: { conversations: [], contacts: [] } }))
		);
		const base = {
			fetch: read as typeof fetch,
			userId: 'user-1',
			orgSlug: 'org-1',
			loadNonce: 'revision'
		};
		await loadInboxList({ ...base, query: new URLSearchParams('view=messages&chat=one') });
		await loadInboxList({ ...base, query: new URLSearchParams('view=messages&chat=two') });
		expect(read).toHaveBeenCalledTimes(1);
		await loadInboxList({ ...base, userId: 'user-2', query: new URLSearchParams('view=messages') });
		await loadInboxList({ ...base, orgSlug: 'org-2', query: new URLSearchParams('view=messages') });
		await loadInboxList({ ...base, query: new URLSearchParams('view=messages&q=older') });
		expect(read).toHaveBeenCalledTimes(4);
	});
	it('deduplicates pending loads but does not repopulate a cleared cache', async () => {
		let resolve!: (response: Response) => void;
		const read = vi.fn(
			() =>
				new Promise<Response>((done) => {
					resolve = done;
				})
		);
		const params = {
			fetch: read as typeof fetch,
			userId: 'user',
			orgSlug: 'org',
			loadNonce: 'revision',
			query: new URLSearchParams('view=messages')
		};
		const first = loadInboxList(params);
		const second = loadInboxList(params);
		expect(read).toHaveBeenCalledTimes(1);
		clearInboxListCache();
		resolve(new Response(JSON.stringify({ data: { conversations: [] } })));
		await Promise.all([first, second]);
		const third = loadInboxList(params);
		expect(read).toHaveBeenCalledTimes(2);
		resolve(new Response(JSON.stringify({ data: { conversations: [] } })));
		await third;
	});
});

it('catches up multiple pages after a burst without skipping messages', async () => {
	const read = vi.fn(async (url: string) => {
		const after = Number(new URL(url, 'https://app.okeo.ai').searchParams.get('afterId'));
		return new Response(
			JSON.stringify(
				after === 0
					? {
							messages: Array.from({ length: 100 }, (_, id) => ({ id: id + 1 })),
							hasMore: true,
							nextAfterId: 100
						}
					: { messages: [{ id: 101 }], hasMore: false, nextAfterId: null }
			)
		);
	});
	vi.stubGlobal('fetch', read);
	const messages = await loadInboxMessagesSince('org', 'conversation', 0);
	expect(messages).toHaveLength(101);
	expect(new Set(messages.map((message) => message.id)).size).toBe(101);
	expect(read).toHaveBeenCalledTimes(2);
	expect(read.mock.calls[1][0]).toContain('afterId=100');
});
