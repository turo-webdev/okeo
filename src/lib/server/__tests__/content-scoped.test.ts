import type { Database } from '$lib/types/database.types';
import { contentWindow } from '$lib/utils/content-window';
import { createClient } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import { getContentViewData } from '../crm/content-context';

const org = '11111111-1111-4111-8111-111111111111';
function context() {
	const requests: URL[] = [];
	const fetch = vi.fn(async (input: RequestInfo | URL) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		requests.push(url);
		return new Response(JSON.stringify([]), {
			headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' }
		});
	});
	return {
		requests,
		ctx: {
			authMode: 'supabase' as const,
			supabase: createClient<Database>('https://db.example.test', 'test', {
				auth: { persistSession: false },
				global: { fetch }
			})
		}
	};
}
it('loads Media without CRM tables or full publication bodies', async () => {
	const { requests, ctx } = context();
	await getContentViewData(org, { tab: 'media', start: '', end: '' }, ctx);
	expect(requests.map((url) => url.pathname.split('/').at(-1)).sort()).toEqual([
		'content_posts',
		'media_assets'
	]);
	expect(
		requests
			.filter((url) => url.pathname.endsWith('content_posts'))
			.every((url) => url.searchParams.get('select') !== '*')
	).toBe(true);
	expect(requests.every((url) => url.searchParams.get('organization_id') === `eq.${org}`)).toBe(
		true
	);
});
it('filters the calendar window in SQL and loads no library or CRM', async () => {
	const { requests, ctx } = context();
	const range = contentWindow('2026-12-03', 'month', 'America/Mexico_City');
	await getContentViewData(org, { tab: 'calendar', ...range }, ctx);
	expect(requests).toHaveLength(2);
	const posts = requests.find((url) => url.searchParams.get('select') === '*')!;
	expect(posts.searchParams.get('status')).toBe('neq.draft');
	expect(posts.searchParams.get('or')).toContain(`scheduled_at.gte.${range.start}`);
	expect(posts.searchParams.get('or')).toContain(`published_at.lt.${range.end}`);
});
it('loads drafts separately and keeps a direct post link outside the visible range', async () => {
	const { requests, ctx } = context();
	await getContentViewData(
		org,
		{ tab: 'drafts', start: '', end: '', postId: '22222222-2222-4222-8222-222222222222' },
		ctx
	);
	expect(requests.some((url) => url.searchParams.get('status') === 'eq.draft')).toBe(true);
	expect(
		requests.some((url) => url.searchParams.get('id') === 'eq.22222222-2222-4222-8222-222222222222')
	).toBe(true);
	expect(requests.every((url) => url.searchParams.get('organization_id') === `eq.${org}`)).toBe(
		true
	);
});
it('handles month/week windows, invalid dates, and timezone day boundaries', () => {
	expect(contentWindow('2026-12-03', 'month', 'America/Mexico_City')).toMatchObject({
		anchor: '2026-12-03',
		start: '2026-11-30T06:00:00.000Z',
		end: '2027-01-11T06:00:00.000Z'
	});
	expect(contentWindow('2026-12-03', 'week', 'America/Mexico_City').end).toBe(
		'2026-12-07T06:00:00.000Z'
	);
	expect(
		contentWindow('2026-02-31', 'month', 'America/Mexico_City', new Date('2026-12-03T01:00:00Z'))
			.anchor
	).toBe('2026-12-02');
});
