import { describe, expect, it, vi } from 'vitest';
import { createInboxThreadState } from '../inbox-thread-state.svelte';
import type { InboxThreadPayload } from '$lib/types/workspace-views';

const payload = (id: string) => ({ conversation: { id } }) as InboxThreadPayload;

it('ignores a late thread response after the user selects another conversation', async () => {
	let resolve!: (value: InboxThreadPayload) => void;
	const onLoaded = vi.fn();
	const state = createInboxThreadState({ onLoaded, onMessages: vi.fn(), onMessageError: vi.fn(),
		loadThread: vi.fn().mockImplementationOnce(() => new Promise((done) => { resolve = done; })).mockResolvedValueOnce(payload('two')) });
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
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages, onMessageError: vi.fn(),
		loadThread: vi.fn().mockResolvedValue(payload('one')),
		loadMessages: vi.fn().mockImplementation(() => new Promise((done) => { resolveMessages = done; })) });
	await state.load('org', 'one');
	const pending = state.refreshMessages('org', 'one', 0);
	state.clear(); resolveMessages([]); await pending;
		expect(state.payload).toBeNull();
		expect(onMessages).not.toHaveBeenCalled();
});

it('shows a retryable error when context loading fails', async () => {
	const state = createInboxThreadState({ onLoaded: vi.fn(), onMessages: vi.fn(), onMessageError: vi.fn(), loadThread: vi.fn().mockRejectedValue(new Error('Unavailable')) });
	await state.load('org', 'one');
		expect(state.error).toBe('Unavailable');
		expect(state.loading).toBe(false);
});
