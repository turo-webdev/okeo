import { describe, expect, it, vi } from 'vitest';
import { readResponseBytesWithLimit, validateSafeExternalUrl } from '$lib/server/ai/rag';
import {
	formatDayGroup,
	formatDisplayTime,
	formatNextStepLabel,
	parseNextStepAt
} from '$lib/server/crm/pg/shared';
import { parseOrgFormData } from '$lib/server/crm/actions';
import { updateDealStageSchema } from '$lib/validation/schemas';

describe('Sprint 1 hardening: SSRF & streaming byte limits', () => {
	it('blocks IPv4-mapped IPv6, 0.0.0.0/8, CGNAT 100.64/10, and full ULA/link-local IPv6 ranges', () => {
		const blocked = [
			'http://[::ffff:127.0.0.1]/secret',
			'http://[::ffff:169.254.169.254]/latest/meta-data',
			'http://[::ffff:7f00:1]/',
			'http://0.0.0.0/admin',
			'http://100.64.0.1/internal',
			'http://100.127.255.254/internal',
			'http://[::]/',
			'http://[fc12::1]/',
			'http://[fe90::1]/'
		];

		for (const url of blocked) {
			const res = validateSafeExternalUrl(url);
			expect(res, url).toEqual({
				ok: false,
				reason: 'Por seguridad no se permiten direcciones privadas o locales.'
			});
		}

		expect(validateSafeExternalUrl('https://okeo.ai/docs').ok).toBe(true);
		expect(validateSafeExternalUrl('http://100.128.0.1/public').ok).toBe(true);
	});

	it('cancels streamed responses that exceed maxBytes without Content-Length', async () => {
		let cancelled = false;
		const chunk = new Uint8Array(600);
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.enqueue(chunk);
			},
			cancel() {
				cancelled = true;
			}
		});

		const res = new Response(stream);
		const bytes = await readResponseBytesWithLimit(res, 1024);
		expect(bytes).toBeNull();
		expect(cancelled).toBe(true);
	});

	it('returns full Uint8Array when streamed response stays within maxBytes', async () => {
		const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				for (const p of parts) controller.enqueue(p);
				controller.close();
			}
		});

		const bytes = await readResponseBytesWithLimit(new Response(stream), 10);
		expect(bytes).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
	});
});

describe('Sprint 1 hardening: workspace timezone formatting & parsing', () => {
	it('formats time and day group in explicit America/Mexico_City timezone instead of UTC', () => {
		// 2026-06-02T03:30:00Z is 2026-06-01 21:30 in America/Mexico_City (UTC-6)
		const iso = '2026-06-02T03:30:00.000Z';
		expect(formatDisplayTime(iso, 'America/Mexico_City')).toBe('21:30');
		expect(formatDisplayTime(iso, 'UTC')).toBe('03:30');
	});

	it('computes Hoy/Ayer relative to workspace timezone', () => {
		vi.useFakeTimers();
		try {
			// 2026-06-02T04:00:00Z => 2026-06-01 22:00 in America/Mexico_City
			vi.setSystemTime(new Date('2026-06-02T04:00:00.000Z'));
			expect(formatDayGroup('2026-06-02T03:00:00.000Z', 'America/Mexico_City')).toBe('Hoy');
			expect(formatDayGroup('2026-06-01T04:00:00.000Z', 'America/Mexico_City')).toBe('Ayer');

			const nextIso = parseNextStepAt('Hoy, 16:00', 'America/Mexico_City');
			expect(nextIso).toBe('2026-06-01T22:00:00.000Z');
			expect(formatNextStepLabel(nextIso, 'America/Mexico_City')).toEqual({
				label: 'Hoy, 16:00',
				overdue: true
			});
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('Sprint 1 hardening: parseOrgFormData tenant check', () => {
	it('rejects cross-tenant organizationId payloads', () => {
		const res = parseOrgFormData(
			'org-1',
			updateDealStageSchema,
			{ organizationId: 'org-2', dealId: 'deal-1', stageId: 'stage-1' },
			{ actionName: 'updateDealStage' }
		);
		expect(res.ok).toBe(false);
	});

	it('accepts matching organizationId payloads', () => {
		const res = parseOrgFormData('org-1', updateDealStageSchema, {
			organizationId: 'org-1',
			dealId: 'deal-1',
			stageId: 'stage-1'
		});
		expect(res).toEqual({
			ok: true,
			data: { organizationId: 'org-1', dealId: 'deal-1', stageId: 'stage-1' }
		});
	});
});
