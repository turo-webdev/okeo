import { formatDayKeyInTimezone, zonedDateTimeToIso } from './content-schedule';

export function contentWindow(
	anchor: string | null,
	mode: 'month' | 'week',
	timezone: string,
	now = new Date()
) {
	const candidate =
		anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : formatDayKeyInTimezone(now, timezone);
	const parsed = new Date(`${candidate}T12:00:00Z`);
	const day =
		Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate
			? candidate
			: formatDayKeyInTimezone(now, timezone);
	const date = new Date(`${day}T12:00:00Z`);
	if (mode === 'month') date.setUTCDate(1);
	date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
	const firstDay = date.toISOString().slice(0, 10);
	date.setUTCDate(date.getUTCDate() + (mode === 'month' ? 42 : 7));
	const endDay = date.toISOString().slice(0, 10);
	return {
		anchor: day,
		mode,
		start: zonedDateTimeToIso(firstDay, '00:00', timezone),
		end: zonedDateTimeToIso(endDay, '00:00', timezone)
	};
}
