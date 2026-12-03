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
