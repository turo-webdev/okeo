import type { Database } from '$lib/types/database.types';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { GET as bootstrap } from '../../../routes/api/workspace/[orgSlug]/bootstrap/+server';
import { GET as view } from '../../../routes/api/workspace/[orgSlug]/view/+server';
import {
	getAiGenerationContext,
	getCommentGenerationTarget,
	getReviewGenerationTarget
} from '../crm/ai-context';
import { createRoleChangeRequest, resolveRoleChangeRequest } from '../crm/repository';
import { rotateWorkspaceRevision, WORKSPACE_REVISION_COOKIE } from '../workspace-revision';

const orgId = '11111111-1111-4111-8111-111111111111';
function locals(): App.Locals {
	return {
		authMode: 'none',
		supabase: null,
		requestCache: new Map(),
		safeGetAuth: async () => ({
			userId: 'usr_arturo',
			email: 'arturo@wunderside.mx',
			authMode: 'supabase'
		}),
		safeGetSession: async () => ({ user: null })
	} as App.Locals;
}
function event(query: string) {
	return {
		params: { orgSlug: 'wunderside' },
		locals: locals(),
		url: new URL(`https://app.okeo.ai/wunderside?${query}`)
	} as unknown as Parameters<typeof bootstrap>[0];
}

describe('selective bootstrap shares the navigation contract', () => {
	it.each(['contacts', 'pipeline', 'ai', 'settings'])(
		'matches the %s view without warming other views',
		async (name) => {
			const direct = await (
				await view(event(`name=${name}`) as unknown as Parameters<typeof view>[0])
			).json();
			const batch = await (await bootstrap(event(`views=${name}`))).json();
			expect(Object.keys(batch.data)).toEqual([name]);
			expect(batch.data[name]).toEqual(direct.data);
		}
	);
	it('defaults to Inbox and rejects unknown views or denied workspaces', async () => {
		expect(Object.keys((await (await bootstrap(event(''))).json()).data)).toEqual(['inbox']);
		expect((await bootstrap(event('views=anything'))).status).toBe(400);
		const denied = event('views=contacts');
		denied.params.orgSlug = 'unavailable-workspace';
		expect((await bootstrap(denied)).status).toBe(403);
	});
});

describe('focused AI generation context', () => {
	it('uses two base reads or four with events/audience and scopes every read', async () => {
		const requests: URL[] = [];
		const transport = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			requests.push(url);
			return new Response(JSON.stringify(url.pathname.endsWith('ai_settings') ? null : []), {
				headers: { 'Content-Type': 'application/json' }
			});
		});
		const db = createClient<Database>('https://db.example.test', 'test', {
			auth: { persistSession: false },
			global: { fetch: transport }
		});
		const ctx = { supabase: db, authMode: 'supabase' as const };
		await getAiGenerationContext(orgId, ctx);
		expect(requests).toHaveLength(2);
		expect(requests.map((url) => url.pathname.split('/').at(-1)).sort()).toEqual([
			'ai_settings',
			'knowledge_documents'
		]);
		requests.length = 0;
		await getAiGenerationContext(orgId, ctx, { events: true, audience: true });
		expect(requests).toHaveLength(4);
		expect(requests.every((url) => url.searchParams.get('organization_id') === `eq.${orgId}`)).toBe(
			true
		);
		expect(
			requests.find((url) => url.pathname.endsWith('public_comments'))?.searchParams.get('select')
		).toBe('body');
	});
	it('rejects cross-workspace targets in memory and does not simulate role persistence in PostgreSQL', async () => {
		expect(await getCommentGenerationTarget('org_other', 'comment_1')).toEqual({
			comment: null,
			post: null
		});
		expect(await getReviewGenerationTarget('org_other', 'review_1')).toBeNull();
		const ctx = {
			authMode: 'supabase' as const,
			supabase: {} as ReturnType<typeof createClient<Database>>
		};
		await expect(
			createRoleChangeRequest(
				{ organizationId: orgId, userId: 'user', requestedRole: 'agent' },
				ctx
			)
		).rejects.toThrow('no están disponibles');
		await expect(resolveRoleChangeRequest(orgId, 'request', true, ctx)).rejects.toThrow(
			'no están disponibles'
		);
	});
});

describe('workspace data revision', () => {
	function revisionEvent(method: string, query = '') {
		const store = new Map([['sb-auth', 'session']]);
		const url = new URL(`https://app.okeo.ai/workspace/ads${query}`);
		return {
			request: new Request(url, { method }),
			url,
			cookies: {
				getAll: () => [...store].map(([name, value]) => ({ name, value })),
				set: vi.fn((name: string, value: string) => {
					store.set(name, value);
				})
			},
			store
		};
	}
	it('preserves cache freshness during reads and rotates it for mutations', () => {
		const read = revisionEvent('GET');
		rotateWorkspaceRevision(read as unknown as Parameters<typeof rotateWorkspaceRevision>[0]);
		expect(read.cookies.set).not.toHaveBeenCalled();
		const write = revisionEvent('POST', '?/createCampaign');
		rotateWorkspaceRevision(write as unknown as Parameters<typeof rotateWorkspaceRevision>[0]);
		expect(write.store.get(WORKSPACE_REVISION_COOKIE)).toBeTruthy();
		expect(write.cookies.set).toHaveBeenCalledWith(
			WORKSPACE_REVISION_COOKIE,
			expect.any(String),
			expect.objectContaining({ httpOnly: true, secure: true })
		);
	});
	it('does not rotate for on-demand account discovery', () => {
		const read = revisionEvent('POST', '?/loadAdAccounts');
		rotateWorkspaceRevision(read as unknown as Parameters<typeof rotateWorkspaceRevision>[0]);
		expect(read.cookies.set).not.toHaveBeenCalled();
	});
});
