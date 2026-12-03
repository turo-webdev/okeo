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

	function clear() {
		sequence += 1;
		activeKey = '';
		payload = null;
		loading = false;
		error = '';
		messageAbort?.abort();
		messageRefresh = null;
		contextLoading = false;
	}

	async function load(slug: string, id: string, signal?: AbortSignal) {
		const request = ++sequence;
		contextLoading = false;
		const key = `${slug}:${id}`;
		const hasCurrentThread = activeKey === key && payload?.conversation.id === id;
		if (activeKey !== key) {
			messageAbort?.abort();
			messageRefresh = null;
			payload = null;
		}
		activeKey = key;
		loading = !hasCurrentThread;
		error = '';
		try {
			const next = await (options.loadThread ?? loadInboxThread)(slug, id, signal);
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
				if (!controller.signal.aborted && activeKey === key) options.onMessages(id, messages);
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
		} catch {
			if (request === sequence)
				options.onMessageError('No se pudo cargar el contexto anterior. Intenta nuevamente.');
		} finally {
			if (request === sequence) contextLoading = false;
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
		clear,
		refreshMessages,
		loadMoreContext
	};
}
