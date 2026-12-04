import type { OrgRealtimeRow } from '$lib/supabase/realtime';
import type { Message } from '$lib/types/domain';
import type { ContactDetailViewPayload, InboxThreadPayload } from '$lib/types/workspace-views';
import { loadInboxMessagesSince, loadInboxThread } from './inbox-thread';

/** Per-mounted-Inbox state; no global thread data or cross-user cache. */
export function createInboxThreadState(options: {
	onLoaded: (payload: InboxThreadPayload) => void;
	onMessages: (id: string, messages: Message[]) => void;
	onMessageError: (message: string) => void;
	loadThread?: typeof loadInboxThread;
	loadMessages?: typeof loadInboxMessagesSince;
}) {
	let payload = $state<InboxThreadPayload | null>(null);
	let loading = $state(false);
	let error = $state('');
	let sequence = 0;
	let activeKey = '';
	let lastRefresh = 0;
	let messageAbort: AbortController | null = null;
	let messageRefresh: Promise<void> | null = null;
	let contextLoading = $state(false);
	const cache = new Map<string, { data: InboxThreadPayload; savedAt: number; stale: boolean }>();
	const reads = new Map<string, { promise: Promise<InboxThreadPayload>; abort: AbortController }>();
	let scope = '';
	let epoch = 0;
	const CACHE_LIMIT = 8;
	const FRESH_MS = 15_000;

	function remember(key: string, data: InboxThreadPayload, savedAt = Date.now(), stale = false) {
		cache.delete(key);
		while (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
		cache.set(key, { data, savedAt, stale });
	}

	function read(slug: string, id: string): Promise<InboxThreadPayload> {
		const key = `${slug}:${id}`;
		const existing = reads.get(key);
		if (existing) return existing.promise;
		// Selection has priority over speculative reads; keep at most two requests.
		if (reads.size >= 2) {
			const oldest = reads.keys().next().value!;
			reads.get(oldest)!.abort.abort();
			reads.delete(oldest);
		}
		const abort = new AbortController();
		const generation = epoch;
		const promise = (options.loadThread ?? loadInboxThread)(slug, id, abort.signal)
			.then(next => {
				if (!abort.signal.aborted && generation === epoch) remember(key, next);
				return next;
			}).finally(() => {
				if (reads.get(key)?.promise === promise) reads.delete(key);
			});
		reads.set(key, { promise, abort });
		return promise;
	}

	function enterScope(slug: string) {
		if (scope && scope !== slug) clear();
		scope = slug;
	}

	async function prefetch(slug: string, id: string) {
		enterScope(slug);
		const key = `${slug}:${id}`;
		const cached = cache.get(key);
		if (reads.size >= 2 || (cached && !cached.stale && Date.now() - cached.savedAt < FRESH_MS)) return;
		try { await read(slug, id); } catch { /* Selection offers retry; speculation stays silent. */ }
	}


	function clear() {
		sequence += 1;
		epoch += 1;
		for (const pending of reads.values()) pending.abort.abort();
		reads.clear();
		cache.clear();
		scope = '';
		activeKey = '';
		payload = null;
		loading = false;
		error = '';
		messageAbort?.abort();
		messageRefresh = null;
		contextLoading = false;
	}

	async function load(slug: string, id: string, signal?: AbortSignal, preferCache = false) {
		if (signal?.aborted) return;
		enterScope(slug);
		const request = ++sequence;
		contextLoading = false;
		const key = `${slug}:${id}`;
		const cached = cache.get(key);
		const hasCurrentThread = (activeKey === key && payload?.conversation.id === id) || Boolean(cached);
		if (activeKey !== key) {
			messageAbort?.abort();
			messageRefresh = null;
			payload = null;
		}
		activeKey = key;
		loading = !hasCurrentThread;
		error = '';
		if (cached) {
			remember(key, cached.data, cached.savedAt, cached.stale);
			payload = cached.data;
			lastRefresh = cached.savedAt;
			options.onLoaded(cached.data);
			if (preferCache && !cached.stale && Date.now() - cached.savedAt < FRESH_MS) return;
		}
		try {
			const next = await read(slug, id);
			if (signal?.aborted || request !== sequence) return;
			payload = next;
			lastRefresh = Date.now();
			options.onLoaded(next);
		} catch (cause) {
			if (!signal?.aborted && request === sequence) {
				const message = cause instanceof Error ? cause.message : 'No se pudo cargar la conversación.';
				if (hasCurrentThread) options.onMessageError(message);
				else error = message;
			}
		} finally {
			if (!signal?.aborted && request === sequence) loading = false;
		}
	}

	async function refreshMessages(slug: string, id: string, afterId: number) {
		if (messageRefresh) return messageRefresh;
		const key = `${slug}:${id}`;
		if (activeKey !== key) return;
		const controller = new AbortController();
		messageAbort = controller;
		const pending = (async () => {
			try {
				const messages = await (options.loadMessages ?? loadInboxMessagesSince)(
					slug,
					id,
					afterId,
					controller.signal
				);
				if (!controller.signal.aborted && activeKey === key) {
					if (payload) {
						const merged = new Map(payload.messages.map(message => [message.id, message]));
						for (const message of messages) merged.set(message.id, message);
						payload = { ...payload, messages: [...merged.values()].sort((a, b) => a.id - b.id).slice(-40) };
						remember(key, payload, lastRefresh, cache.get(key)?.stale);
					}
					options.onMessages(id, messages);
				}
			} catch {
				if (!controller.signal.aborted && activeKey === key)
					options.onMessageError(
						'No se pudo actualizar el historial. Usa Actualizar para reintentar.'
					);
			}
		})().finally(() => {
			if (messageRefresh === pending) messageRefresh = null;
		});
		messageRefresh = pending;
		return pending;
	}

	async function loadMoreContext(slug: string, id: string) {
		if (contextLoading || !payload?.hasMoreContext || activeKey !== `${slug}:${id}`) return;
		const request = sequence;
		contextLoading = true;
		try {
			const response = await fetch(
				`/api/workspace/${encodeURIComponent(slug)}/view?name=inbox-contact-page&id=${encodeURIComponent(id)}&offset=${payload.nextContextOffset ?? 50}`
			);
			if (!response.ok) throw new Error('No se pudo cargar el contexto anterior.');
			const result = (await response.json()) as { data: ContactDetailViewPayload };
			if (request !== sequence || !payload) return;
			const page = result.data;
			payload = {
				...payload,
				notes: [
					...new Map([...payload.notes, ...page.notes].map((item) => [item.id, item])).values()
				],
				deals: [
					...new Map([...payload.deals, ...page.deals].map((item) => [item.id, item])).values()
				],
				timelineEvents: [
					...new Map(
						[...payload.timelineEvents, ...page.timelineEvents].map((item) => [item.id, item])
					).values()
				],
				hasMoreContext: page.hasMoreContext,
				nextContextOffset: page.nextContextOffset
			};
			remember(activeKey, payload, lastRefresh, cache.get(activeKey)?.stale);
		} catch {
			if (request === sequence)
				options.onMessageError('No se pudo cargar el contexto anterior. Intenta nuevamente.');
		} finally {
			if (request === sequence) contextLoading = false;
		}
	}

	function invalidate(rows: OrgRealtimeRow[]) {
		for (const entry of cache.values()) {
			const conversation = entry.data.conversation;
			if (rows.length === 0 || rows.some(row =>
				row.conversationId === conversation.id ||
				(row.table === 'conversations' && row.id === conversation.id) ||
				(row.table === 'contacts' && row.id === conversation.contact_id) ||
				(row.contactId && row.contactId === conversation.contact_id)
			)) entry.stale = true;
		}
	}

	return {
		get payload() {
			return payload;
		},
		get loading() {
			return loading;
		},
		get error() {
			return error;
		},
		get contextLoading() {
			return contextLoading;
		},
		get lastRefresh() {
			return lastRefresh;
		},
		load,
		select: (slug: string, id: string, signal?: AbortSignal, force = false) => load(slug, id, signal, !force),
		prefetch,
		invalidate,
		clear,
		refreshMessages,
		loadMoreContext
	};
}
