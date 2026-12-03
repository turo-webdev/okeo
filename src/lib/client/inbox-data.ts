import { workspaceViewDependency } from '$lib/client/workspace-dependency';
import { browser } from '$app/environment';
import { invalidate } from '$app/navigation';
import type { InboxListPayload } from '$lib/types/workspace-views';
import { error } from '@sveltejs/kit';

const cache = new Map<string, { expires: number; data: InboxListPayload }>();
const inFlight = new Map<string, Promise<InboxListPayload>>();
let generation = 0;

export function clearInboxListCache(): void {
	generation += 1;
	cache.clear();
	inFlight.clear();
}

export async function loadInboxList(params: {
	fetch: typeof fetch;
	userId: string;
	orgSlug: string;
	loadNonce: string;
	query: URLSearchParams;
}): Promise<InboxListPayload> {
	const query = new URLSearchParams(params.query);
	query.delete('chat');
	query.set('name', 'inbox-list');
	query.sort();
	const key = `${params.userId}:${params.orgSlug}:${params.loadNonce}:${query}`;
	const read = async () => {
		const response = await params.fetch(
			`/api/workspace/${encodeURIComponent(params.orgSlug)}/view?${query}`
		);
		if (!response.ok) throw error(response.status, 'No se pudo cargar el Inbox.');
		const payload = await response.json();
		if (!payload.data) throw error(502, 'Respuesta de Inbox inválida.');
		return payload.data as InboxListPayload;
	};
	if (!browser) return read();
	const hit = cache.get(key);
	if (hit && hit.expires > Date.now()) return hit.data;
	const pending = inFlight.get(key);
	if (pending) return pending;
	const epoch = generation;
	const promise = read()
		.then((data) => {
			if (epoch === generation) {
				while (cache.size >= 8) cache.delete(cache.keys().next().value!);
				cache.set(key, { data, expires: Date.now() + 15_000 });
			}
			return data;
		})
		.finally(() => {
			if (inFlight.get(key) === promise) inFlight.delete(key);
		});
	inFlight.set(key, promise);
	return promise;
}

/** Same call shape as existing Inbox action handlers, but only invalidates the current scoped list. */
export async function revalidateInboxPage(
	_userId: string,
	orgSlug: string,
	_view = 'inbox',
	_nonce = ''
): Promise<void> {
	clearInboxListCache();
	await invalidate(workspaceViewDependency(orgSlug, 'inbox'));
}
