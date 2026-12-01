import { describe, expect, it } from 'vitest';
import {
	formatDayKeyInTimezone,
	formatScheduledSummary,
	formatTimeInTimezone,
	getDefaultScheduleSlot,
	zonedDateTimeToIso
} from '$lib/utils/content-schedule';

describe('content-schedule helpers', () => {
	const TZ = 'America/Mexico_City';

	it('converts local workspace date and evening time to exact UTC ISO', () => {
		// 2026-12-01 19:30 America/Mexico_City (UTC-6) = 2026-12-02 01:30:00.000Z
		const iso = zonedDateTimeToIso('2026-12-01', '19:30', TZ);
		expect(iso).toBe('2026-12-02T01:30:00.000Z');
		expect(formatDayKeyInTimezone(iso, TZ)).toBe('2026-12-01');
		expect(formatTimeInTimezone(iso, TZ)).toBe('19:30');
	});

	it('handles late-afternoon Mexico City scheduling (17:41) without shifting UTC day', () => {
		const iso = zonedDateTimeToIso('2026-12-02', '17:41', TZ);
		expect(iso).toBe('2026-12-02T23:41:00.000Z');
		expect(formatDayKeyInTimezone(iso, TZ)).toBe('2026-12-02');
		expect(formatTimeInTimezone(iso, TZ)).toBe('17:41');
		expect(formatScheduledSummary(iso, TZ)).toContain('17:41');
	});

	it('defaults to TODAY rounded to next 15-minute slot during the day', () => {
		// 2026-12-01 17:40 America/Mexico_City (23:40Z) -> today 2026-12-01, 17:45
		const afternoon = new Date('2026-12-01T23:40:00.000Z');
		expect(getDefaultScheduleSlot(TZ, afternoon)).toEqual({
			date: '2026-12-01',
			time: '17:45'
		});

		// Evening UTC rollover check: 19:08 local = 2026-12-02T01:08Z -> still Dec 1 local!
		const evening = new Date('2026-12-02T01:08:00.000Z');
		expect(getDefaultScheduleSlot(TZ, evening)).toEqual({
			date: '2026-12-01',
			time: '19:15'
		});
	});

	it('advances to tomorrow 10:00 only after 23:40 local time', () => {
		// 2026-12-01 23:50 America/Mexico_City (2026-12-02T05:50Z) -> tomorrow 2026-12-02 10:00
		const lateNight = new Date('2026-12-02T05:50:00.000Z');
		expect(getDefaultScheduleSlot(TZ, lateNight)).toEqual({
			date: '2026-12-02',
			time: '10:00'
		});
	});
});
