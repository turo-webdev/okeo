import { beforeEach, expect, it, vi } from 'vitest';
import type { SubscribeOrgRealtimeOptions } from '$lib/supabase/realtime';

const subscribe = vi.hoisted(() => vi.fn((_options: SubscribeOrgRealtimeOptions) => vi.fn()));
vi.mock('$lib/supabase/realtime', () => ({ subscribeOrgRealtime: subscribe }));
import { readFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import ts from 'typescript';

// Vitest's SSR transform removes $effect. Compile the actual helper and fixture
// for the client to exercise subscription lifetime with Svelte's real scheduler.
const runtimeModule = 'svelte/internal/client';
const runtime: Record<string, unknown> = await import(runtimeModule);
const sources = [
	new URL('../org-realtime.svelte.ts', import.meta.url),
	new URL('./fixtures/org-realtime-harness.svelte.ts', import.meta.url)
].map(path => readFileSync(path, 'utf8').replace(/^import .*;\n/gm, ''));
const javascript = ts.transpile(sources.join('\n'), { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext });
const compiled = compileModule(javascript, { filename: 'realtime-regression.svelte.js', generate: 'client' })
	.js.code.replace(/^import .*;\n/gm, '').replace(/export function /g, 'function ');
const createRealtimeHarness = new Function('$', 'untrack', 'subscribeOrgRealtime',
	compiled + ';return createRealtimeHarness;'
)(runtime, (runtime as unknown as { untrack: unknown }).untrack, subscribe) as () => {
	replace: (organizationId: string, revision: number) => void;
	dispose: () => void;
};
const { flush } = runtime as unknown as { flush: () => void };
beforeEach(() => subscribe.mockClear());

it('does not resubscribe when catch-up or route refresh replaces data for the same workspace', () => {
	const harness = createRealtimeHarness();
	try {
		flush();
		expect(subscribe).toHaveBeenCalledTimes(1);
		subscribe.mock.calls[0][0].onChange({ tables: [], rows: [] });
		flush();
		for (let revision = 1; revision <= 30; revision++) {
			harness.replace('workspace-one', revision);
			flush();
		}
		expect(subscribe).toHaveBeenCalledTimes(1);
		expect(subscribe.mock.results[0].value).not.toHaveBeenCalled();
	} finally { harness.dispose(); }
});

it('unsubscribes on workspace change, denied access and unmount', () => {
	const harness = createRealtimeHarness();
	flush();
	const firstCleanup = subscribe.mock.results[0].value;
	harness.replace('workspace-two', 1);
	flush();
	expect(firstCleanup).toHaveBeenCalledOnce();
	expect(subscribe).toHaveBeenCalledTimes(2);
	expect(subscribe.mock.calls[1][0].organizationId).toBe('workspace-two');
	const secondCleanup = subscribe.mock.results[1].value;
	harness.replace('', 2);
	flush();
	expect(secondCleanup).toHaveBeenCalledOnce();
	expect(subscribe).toHaveBeenCalledTimes(2);
	harness.replace('workspace-two', 3);
	flush();
	const thirdCleanup = subscribe.mock.results[2].value;
	harness.dispose();
	expect(thirdCleanup).toHaveBeenCalledOnce();
});
