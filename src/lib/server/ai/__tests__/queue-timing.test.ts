import { enqueueAiDebounceJob } from '$lib/server/queue/producer';
import { expect, it, vi } from 'vitest';
import type { AiProcessorDeps } from '../processor';
import { timeProcessorDeps } from '../processor-timing';

it('records queue residence separately from intentional debounce without attachment content', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
	const send = vi.fn(async () => {});
	const log = vi.spyOn(console, 'info').mockImplementation(() => {});
	try {
		await enqueueAiDebounceJob(
			{
				organizationId: 'org',
				conversationId: 'conversation',
				messageId: 1,
				rawAttachments: [{ kind: 'audio', fileName: 'private-content' }]
			},
			{ platform: { env: { AI_JOBS: { send } } } as unknown as App.Platform }
		);
		const [job, options] = send.mock.calls[0] as unknown as [
			{ queuedAt: string; organizationId: string; conversationId: string; messageId: number },
			{ delaySeconds: number }
		];
		expect(options.delaySeconds).toBe(4);
		expect(job.queuedAt).toBe('2026-12-03T12:00:00.000Z');
		vi.setSystemTime(new Date('2026-12-03T12:00:06.500Z'));
		timeProcessorDeps({} as AiProcessorDeps, job);
		const event = log.mock.calls
			.map((call) => JSON.parse(String(call[0])))
			.find((event) => event.event === 'ai.processor.queue');
		expect(event).toMatchObject({
			elapsedMs: 6500,
			intentionalDebounceMs: 4000,
			delayBeyondDebounceMs: 2500
		});
		expect(JSON.stringify(event)).not.toContain('private-content');
	} finally {
		log.mockRestore();
		vi.useRealTimers();
	}
});
