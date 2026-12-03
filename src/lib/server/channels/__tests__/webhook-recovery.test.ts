import { describe, expect, it, vi } from 'vitest';

const queue = vi.hoisted(() => ({ enqueue: vi.fn() }));
const secret = 'webhook-recovery-test-secret';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/server/channels/zernio', async () => {
	const { MockChannelProvider } = await import('../mock');
	return {
		getChannelProvider: () => new MockChannelProvider(),
		getZernioWebhookSecret: () => 'webhook-recovery-test-secret',
		isZernioConfigured: () => false,
		extractZernioSignatureHeader: (headers: Headers) => headers.get('x-zernio-signature')
	};
});
vi.mock('$lib/server/queue/producer', () => ({
	enqueueAiDebounceJob: queue.enqueue,
	enqueueCommentAiJob: vi.fn(),
	enqueueReviewAiJob: vi.fn()
}));

import { POST } from '../../../../routes/api/webhooks/zernio/+server';
import { getWorkspaceSnapshot } from '$lib/server/crm/repository';

async function signedRequest(body: string): Promise<Request> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
	const signature = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
	return new Request('https://app.okeo.ai/api/webhooks/zernio', {
		method: 'POST', body, headers: { 'x-zernio-signature': signature }
	});
}

describe('inbound webhook recovery after queue failure', () => {
	it('requeues a persisted duplicate with its attachments, then deduplicates a completed delivery', async () => {
		const externalMessageId = `recovery_message_${crypto.randomUUID()}`;
		const body = JSON.stringify({
			id: `recovery_event_${crypto.randomUUID()}`,
			event: 'message.received',
			account: { id: 'acc_ws_wa', platform: 'whatsapp' },
			conversation: { id: 'thread_queue_recovery', participantId: 'recovery_contact', participantName: 'Recovery test' },
			message: {
				id: externalMessageId, platformMessageId: externalMessageId,
				text: 'Hola', attachments: [{ type: 'image', url: 'https://example.com/photo.jpg', mimeType: 'image/jpeg' }]
			}
		});
		queue.enqueue.mockRejectedValueOnce(new Error('queue unavailable')).mockResolvedValue({ enqueued: true });
		const invoke = async () => POST({ request: await signedRequest(body), locals: {}, platform: undefined } as Parameters<typeof POST>[0]);

		expect((await invoke()).status).toBe(500);
		expect((await invoke()).status).toBe(200);
		expect(queue.enqueue).toHaveBeenCalledTimes(2);
		const [firstJob] = queue.enqueue.mock.calls[0];
		const [retryJob] = queue.enqueue.mock.calls[1];
		expect(retryJob).toEqual(firstJob);
		expect(retryJob.organizationId).toBe('org_wunderside');
		expect(retryJob.rawAttachments).toEqual(expect.arrayContaining([expect.objectContaining({ url: 'https://example.com/photo.jpg' })]));
		const snapshot = await getWorkspaceSnapshot('org_wunderside');
		expect(snapshot?.messages.filter((m) => m.external_message_id === externalMessageId)).toHaveLength(1);

		const replay = await invoke();
		await expect(replay.json()).resolves.toMatchObject({ deduplicated: true });
		expect(queue.enqueue).toHaveBeenCalledTimes(2);
	});
});
