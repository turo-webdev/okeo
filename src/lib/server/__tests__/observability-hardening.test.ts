import { describe, expect, it, vi } from 'vitest';
import {
	extractZernioSignatureHeader,
	normalizeZernioWebhookPayload
} from '$lib/server/channels/webhook';
import {
	releaseZernioWebhookEvent,
	tryClaimZernioWebhookEvent
} from '$lib/server/crm/repository';
import { getRequestId, logEvent, sanitizeLogFields } from '$lib/server/observability';

describe('Observability & webhook hardening', () => {
	it('sanitizeLogFields redacts sensitive keys recursively and serializes Error instances', () => {
		const sanitized = sanitizeLogFields({
			requestId: 'req_123',
			webhookSecret: 'super_secret',
			headers: {
				authorization: 'Bearer abc',
				'x-zernio-signature': 'deadbeef',
				cookie: 'sb=xyz',
				'content-type': 'application/json'
			},
			apiKey: 'zrn_123',
			nestedError: new Error('Database timeout')
		});

		expect(sanitized.requestId).toBe('req_123');
		expect(sanitized.webhookSecret).toBe('[REDACTED]');
		expect(sanitized.apiKey).toBe('[REDACTED]');
		expect(sanitized.headers).toEqual({
			authorization: '[REDACTED]',
			'x-zernio-signature': '[REDACTED]',
			cookie: '[REDACTED]',
			'content-type': 'application/json'
		});
		expect(sanitized.nestedError).toEqual({
			name: 'Error',
			message: 'Database timeout'
		});
	});

	it('logEvent emits single-line sanitized JSON to matching console stream', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		logEvent('error', 'webhook.zernio.failed', {
			requestId: 'ray_1',
			token: 'secret_val',
			error: new Error('Boom')
		});

		expect(errorSpy).toHaveBeenCalledTimes(1);
		const payload = JSON.parse(String(errorSpy.mock.calls[0]?.[0]));
		expect(payload).toMatchObject({
			level: 'error',
			event: 'webhook.zernio.failed',
			requestId: 'ray_1',
			token: '[REDACTED]',
			error: { name: 'Error', message: 'Boom' }
		});
		errorSpy.mockRestore();
	});

	it('getRequestId prefers cf-ray, falls back to x-request-id, then UUID', () => {
		const withRay = new Request('https://app.okeo.ai/api/health', {
			headers: { 'cf-ray': '8f1234-MEX', 'x-request-id': 'req-fallback' }
		});
		expect(getRequestId(withRay)).toBe('8f1234-MEX');

		const withReqId = new Request('https://app.okeo.ai/api/health', {
			headers: { 'x-request-id': 'req-custom-99' }
		});
		expect(getRequestId(withReqId)).toBe('req-custom-99');

		const withoutHeaders = new Request('https://app.okeo.ai/api/health');
		expect(getRequestId(withoutHeaders)).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
		);
	});

	it('extractZernioSignatureHeader supports X-Zernio-Signature and legacy X-Late-Signature', () => {
		const modern = new Headers({ 'X-Zernio-Signature': 'abc123' });
		expect(extractZernioSignatureHeader(modern)).toBe('abc123');

		const legacy = new Headers({ 'X-Late-Signature': 'legacy456' });
		expect(extractZernioSignatureHeader(legacy)).toBe('legacy456');

		expect(extractZernioSignatureHeader(new Headers())).toBeNull();
	});

	it('normalizes webhook.test event without failing', () => {
		const evt = normalizeZernioWebhookPayload('webhook.test', 'evt_test_1', {
			id: 'evt_test_1',
			event: 'webhook.test'
		});
		expect(evt).toEqual({
			eventId: 'evt_test_1',
			type: 'webhook.test',
			externalAccountId: ''
		});
	});

	it('releases Zernio webhook claim on processing error so retries are not deduplicated', async () => {
		const eventId = `evt_retry_test_${Date.now()}`;
		expect(await tryClaimZernioWebhookEvent(eventId, 'message.received', 'acc_mock_1')).toBe(
			true
		);
		expect(await tryClaimZernioWebhookEvent(eventId, 'message.received', 'acc_mock_1')).toBe(
			false
		);

		await releaseZernioWebhookEvent(eventId, 'acc_mock_1');
		expect(await tryClaimZernioWebhookEvent(eventId, 'message.received', 'acc_mock_1')).toBe(
			true
		);
	});
});
