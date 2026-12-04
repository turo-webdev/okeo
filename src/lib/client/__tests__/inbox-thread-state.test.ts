import type { InboxThreadPayload } from '$lib/types/workspace-views';
import { expect, it, vi } from 'vitest';
import { createInboxThreadState } from '../inbox-thread-state.svelte';

const payload = (id: string) => ({ conversation: { id } }) as InboxThreadPayload;

it('ignores a late thread response after the user selects another conversation', async () => {
	let resolve!: (value: InboxThreadPayload) => void;
	const onLoaded = vi.fn();
	const state = createInboxThreadState({
		onLoaded,
		onMessages: vi.fn(),
		onMessageError: vi.fn(),
		loadThread: vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise((done) => {
						resolve = done;
					})
			)
			.mockResolvedValueOnce(payload('two'))
	});
	const first = state.load('org', 'one');
	await state.load('org', 'two');
	resolve(payload('one'));
	await first;
	expect(state.payload?.conversation.id).toBe('two');
	expect(onLoaded).toHaveBeenCalledTimes(1);
	expect(state.loading).toBe(false);
});

it('ignores pending history and context after clearing workspace identity', async () => {
	let resolveMessages!: (value: never[]) => void;
	const onMessages = vi.fn();
	const state = createInboxThreadState({
		onLoaded: vi.fn(),
		onMessages,
		onMessageError: vi.fn(),
		loadThread: vi.fn().mockResolvedValue(payload('one')),
		loadMessages: vi.fn().mockImplementation(
			() =>
				new Promise((done) => {
					resolveMessages = done;
				})
		)
	});
	await state.load('org', 'one');
	const pending = state.refreshMessages('org', 'one', 0);
	state.clear();
	resolveMessages([]);
	await pending;
	expect(state.payload).toBeNull();
	expect(onMessages).not.toHaveBeenCalled();
});

it('shows a retryable error when context loading fails', async () => {
	const state = createInboxThreadState({
		onLoaded: vi.fn(),
		onMessages: vi.fn(),
		onMessageError: vi.fn(),
		loadThread: vi.fn().mockRejectedValue(new Error('Unavailable'))
	});
	await state.load('org', 'one');
	expect(state.error).toBe('Unavailable');
	expect(state.loading).toBe(false);
});

it('does not append an older contact page to a different selected conversation', async () => {
	let resolve!: (value: Response) => void;
	const original = globalThis.fetch;
	globalThis.fetch = vi.fn(
		() =>
			new Promise<Response>((done) => {
				resolve = done;
			})
	) as typeof fetch;
	const first = {
		conversation: { id: 'one' },
		hasMoreContext: true,
		nextContextOffset: 50,
		notes: [],
		deals: [],
		timelineEvents: []
	} as unknown as InboxThreadPayload;
	const second = { ...first, conversation: { id: 'two' } } as InboxThreadPayload;
	const state = createInboxThreadState({
		onLoaded: vi.fn(),
		onMessages: vi.fn(),
		onMessageError: vi.fn(),
		loadThread: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
	});
	try {
		await state.load('org', 'one');
		const pending = state.loadMoreContext('org', 'one');
		await state.load('org', 'two');
		resolve(
			new Response(
				JSON.stringify({
					data: { notes: [{ id: 10 }], deals: [], timelineEvents: [], hasMoreContext: false }
				})
			)
		);
		await pending;
		expect(state.payload?.conversation.id).toBe('two');
		expect(state.payload?.notes).toEqual([]);
		expect(state.contextLoading).toBe(false);
	} finally {
		globalThis.fetch = original;
	}
});

it('keeps a loaded conversation visible during background refresh and reports failures inline', async () => {
	let rejectRefresh!: (error: Error) => void;
	const initial = payload('one');
	const onMessageError = vi.fn();
	const state = createInboxThreadState({
		onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError,
		loadThread: vi.fn().mockResolvedValueOnce(initial).mockImplementationOnce(
			() => new Promise((_resolve, reject) => { rejectRefresh = reject; })
		)
	});
	await state.load('org', 'one');
	const refresh = state.load('org', 'one');
	expect(state.loading).toBe(false);
	expect(state.payload).toEqual(initial);
	rejectRefresh(new Error('Refresh unavailable'));
	await refresh;
	expect(state.payload).toEqual(initial);
	expect(state.error).toBe('');
	expect(onMessageError).toHaveBeenCalledWith('Refresh unavailable');
});

it('does not keep another workspace payload while loading an identical conversation id', async () => {
	let resolve!: (value: InboxThreadPayload) => void;
	const state = createInboxThreadState({
		onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(),
		loadThread: vi.fn().mockResolvedValueOnce(payload('one')).mockImplementationOnce(
			() => new Promise(done => { resolve = done; })
		)
	});
	await state.load('org-a', 'one');
	const next = state.load('org-b', 'one');
	expect(state.loading).toBe(true);
	expect(state.payload).toBeNull();
	resolve(payload('one'));
	await next;
	expect(state.loading).toBe(false);
});

it('shows a visited thread synchronously and skips another request while its cache is fresh', async () => {
	const fetchThread = vi.fn(async (_slug: string, id: string) => payload(id));
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	await state.select('org', 'one');
	await state.select('org', 'two');
	const returning = state.select('org', 'one');
	expect(state.payload?.conversation.id).toBe('one');
	expect(state.loading).toBe(false);
	await returning;
	expect(fetchThread).toHaveBeenCalledTimes(2);
});

it('shows stale cached content while refreshing it and lets explicit refresh bypass freshness', async () => {
	let now = 1000;
	const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
	let resolve!: (value: InboxThreadPayload) => void;
	const first = payload('one');
	const fetchThread = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(payload('two'))
		.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(first);
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	try {
		await state.select('org', 'one');
		await state.select('org', 'two');
		now += 16_000;
		const pending = state.select('org', 'one');
		expect(state.payload?.conversation.id).toBe('one');
		expect(state.loading).toBe(false);
		expect(fetchThread).toHaveBeenCalledTimes(3);
		resolve(first);
		await pending;
		await state.select('org', 'one', undefined, true);
		expect(fetchThread).toHaveBeenCalledTimes(4);
	} finally { clock.mockRestore(); }
});

it('shares a speculative request with selection and ignores aborted UI selection after navigating away', async () => {
	let resolve!: (value: InboxThreadPayload) => void;
	const fetchThread = vi.fn().mockImplementation(() => new Promise(done => { resolve = done; }));
	const onLoaded = vi.fn();
	const state = createInboxThreadState({ onLoaded, onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	const warming = state.prefetch('org', 'one');
	const controller = new AbortController();
	const selected = state.select('org', 'one', controller.signal);
	expect(fetchThread).toHaveBeenCalledTimes(1);
	controller.abort();
	resolve(payload('one'));
	await Promise.all([warming, selected]);
	expect(onLoaded).not.toHaveBeenCalled();
	await state.select('org', 'one');
	expect(state.payload?.conversation.id).toBe('one');
	expect(fetchThread).toHaveBeenCalledTimes(1);
});

it('does not repopulate a cleared cache from a late speculative response', async () => {
	let resolve!: (value: InboxThreadPayload) => void;
	const fetchThread = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(payload('one'));
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	const warming = state.prefetch('org', 'one');
	state.clear();
	resolve(payload('one'));
	await warming;
	await state.select('org', 'one');
	expect(fetchThread).toHaveBeenCalledTimes(2);
});

it('evicts older threads after eight entries', async () => {
	const fetchThread = vi.fn(async (_slug: string, id: string) => payload(id));
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	for (let id = 1; id <= 9; id++) await state.select('org', String(id));
	await state.select('org', '8');
	expect(fetchThread).toHaveBeenCalledTimes(9);
	await state.select('org', '1');
	expect(fetchThread).toHaveBeenCalledTimes(10);
});

it('marks only affected cached threads stale on realtime events without hiding cached content', async () => {
	const fetchThread = vi.fn(async (_slug: string, id: string) => payload(id));
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: fetchThread });
	await state.select('org', 'one');
	await state.select('org', 'two');
	state.invalidate([{ table: 'messages', conversationId: 'one' }]);
	await state.select('org', 'two');
	expect(fetchThread).toHaveBeenCalledTimes(2);
	const returning = state.select('org', 'one');
	expect(state.payload?.conversation.id).toBe('one');
	expect(state.loading).toBe(false);
	await returning;
	expect(fetchThread).toHaveBeenCalledTimes(3);
});
