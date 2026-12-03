import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { subscribeOrgRealtime } from '../realtime';
const state = vi.hoisted(() => {
	const handlers: Array<{
		options: Record<string, unknown>;
		callback: (payload: unknown) => void;
	}> = [];
	let status: (value: string) => void = () => {};
	const channel = {
		on: vi.fn(
			(_event: string, options: Record<string, unknown>, callback: (payload: unknown) => void) => {
				handlers.push({ options, callback });
				return channel;
			}
		),
		subscribe: vi.fn((callback: (value: string) => void) => {
			status = callback;
		})
	};
	const unsubscribe = vi.fn();
	const client = {
		auth: {
			getSession: async () => ({ data: { session: null } }),
			onAuthStateChange: () => ({ data: { subscription: { unsubscribe } } })
		},
		realtime: { setAuth: vi.fn() },
		channel: () => channel,
		removeChannel: vi.fn()
	};
	return { handlers, client, unsubscribe, status: (value: string) => status(value) };
});
vi.mock('$lib/supabase/client', () => ({ createSupabaseBrowserClient: () => state.client }));
const org = '11111111-1111-4111-8111-111111111111';
beforeEach(() => {
	state.handlers.length = 0;
	vi.clearAllMocks();
	vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it('filters each table by tenant, reports entity IDs, and catches up after reconnecting', async () => {
	const change = vi.fn();
	const dispose = subscribeOrgRealtime({
		organizationId: org,
		tables: ['messages', 'contacts'],
		onChange: change
	});
	await vi.dynamicImportSettled();
	expect(state.handlers.every((item) => item.options.filter === `organization_id=eq.${org}`)).toBe(
		true
	);
	state.status('SUBSCRIBED');
	await vi.advanceTimersByTimeAsync(300);
	expect(change).toHaveBeenLastCalledWith({ tables: [], rows: [] });
	state.handlers[0].callback({
		new: { id: 42, conversation_id: 'thread', contact_id: 'contact' },
		old: {}
	});
	await vi.advanceTimersByTimeAsync(300);
	expect(change).toHaveBeenLastCalledWith({
		tables: ['messages'],
		rows: [{ table: 'messages', id: 42, conversationId: 'thread', contactId: 'contact' }]
	});
	state.status('CHANNEL_ERROR');
	state.status('SUBSCRIBED');
	await vi.advanceTimersByTimeAsync(300);
	expect(change).toHaveBeenLastCalledWith({ tables: [], rows: [] });
	dispose();
	expect(state.unsubscribe).toHaveBeenCalledOnce();
	expect(state.client.removeChannel).toHaveBeenCalledOnce();
});
it('bounds bursts and recovers through a complete refresh instead of retaining unlimited events', async () => {
	const change = vi.fn();
	const dispose = subscribeOrgRealtime({
		organizationId: org,
		tables: ['messages'],
		onChange: change
	});
	await vi.dynamicImportSettled();
	for (let id = 0; id < 250; id++)
		state.handlers[0].callback({ new: { id, conversation_id: 'thread' }, old: {} });
	await vi.advanceTimersByTimeAsync(300);
	expect(change).toHaveBeenCalledOnce();
	expect(change.mock.calls[0][0].tables).toEqual([]);
	expect(change.mock.calls[0][0].rows).toHaveLength(200);
	state.handlers[0].callback({ new: { id: 500 }, old: {} });
	dispose();
	await vi.advanceTimersByTimeAsync(300);
	expect(change).toHaveBeenCalledOnce();
});
it('dispatches under continuous activity within the maximum one-second wait', async () => {
	const change = vi.fn();
	const dispose = subscribeOrgRealtime({
		organizationId: org,
		tables: ['messages'],
		onChange: change
	});
	await vi.dynamicImportSettled();
	for (let id = 0; id < 10; id++) {
		state.handlers[0].callback({ new: { id }, old: {} });
		await vi.advanceTimersByTimeAsync(100);
	}
	expect(change).toHaveBeenCalledOnce();
	dispose();
});
