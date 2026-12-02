import { describe, expect, it } from 'vitest';
import type { WorkspaceEvent } from '$lib/types/domain';
import { formatEventWindow, getEventStatusBadge } from '../events-format';

function makeEvent(overrides: Partial<WorkspaceEvent> = {}): WorkspaceEvent {
	return {
		id: 'evt-1',
		organization_id: 'org-1',
		title: 'Masterclass',
		description: 'Sesión en vivo',
		starts_at: '2026-06-01T10:00:00.000Z',
		ends_at: '2026-06-01T12:00:00.000Z',
		location_or_url: null,
		cta_instructions: null,
		is_active: true,
		created_by: null,
		created_at: '2026-05-01T00:00:00.000Z',
		updated_at: '2026-05-01T00:00:00.000Z',
		...overrides
	};
}

describe('events-format', () => {
	it('returns Pausado when event is inactive', () => {
		const badge = getEventStatusBadge(makeEvent({ is_active: false }));
		expect(badge.label).toBe('Pausado');
	});

	it('returns Vencido when ends_at is in the past', () => {
		const badge = getEventStatusBadge(
			makeEvent({
				starts_at: new Date(Date.now() - 3_600_000 * 2).toISOString(),
				ends_at: new Date(Date.now() - 3_600_000).toISOString()
			})
		);
		expect(badge.label).toBe('Vencido');
	});

	it('returns Próximo when starts_at is in the future', () => {
		const badge = getEventStatusBadge(
			makeEvent({
				starts_at: new Date(Date.now() + 3_600_000).toISOString(),
				ends_at: new Date(Date.now() + 3_600_000 * 2).toISOString()
			})
		);
		expect(badge.label).toBe('Próximo');
	});

	it('returns Activo when current time is within start and end', () => {
		const badge = getEventStatusBadge(
			makeEvent({
				starts_at: new Date(Date.now() - 3_600_000).toISOString(),
				ends_at: new Date(Date.now() + 3_600_000).toISOString()
			})
		);
		expect(badge.label).toBe('Activo');
	});

	it('formats event window for valid timezone and falls back on invalid timezone', () => {
		const ev = makeEvent();
		const formatted = formatEventWindow(ev, 'America/Mexico_City');
		expect(formatted).toContain(' → ');
		expect(formatted).not.toBe(`${ev.starts_at} → ${ev.ends_at}`);

		const fallback = formatEventWindow(ev, 'Invalid/Timezone_Name');
		expect(fallback).toBe(`${ev.starts_at} → ${ev.ends_at}`);
	});
});
