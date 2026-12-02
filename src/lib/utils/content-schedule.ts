const DEFAULT_TIMEZONE = 'America/Mexico_City';

function resolveTimezone(timezone: string | null | undefined): string {
	const candidate = timezone?.trim() || DEFAULT_TIMEZONE;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
		return candidate;
	} catch {
		return DEFAULT_TIMEZONE;
	}
}

function getZonedParts(date: Date, timezone: string): {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
} {
	const tz = resolveTimezone(timezone);
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: tz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hour12: false,
		hourCycle: 'h23'
	}).formatToParts(date);

	const readNum = (type: Intl.DateTimeFormatPartTypes, fallback: number): number => {
		const raw = parts.find((p) => p.type === type)?.value;
		const parsed = raw ? Number(raw) : NaN;
		return Number.isFinite(parsed) ? parsed : fallback;
	};

	const hour = readNum('hour', 0);
	return {
		year: readNum('year', 2026),
		month: readNum('month', 1),
		day: readNum('day', 1),
		hour: hour === 24 ? 0 : hour,
		minute: readNum('minute', 0),
		second: readNum('second', 0)
	};
}

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}

export function formatDayKeyInTimezone(
	isoOrDate: string | Date | null | undefined,
	timezone: string
): string {
	if (!isoOrDate) return '';
	const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
	if (Number.isNaN(date.getTime())) return '';
	const p = getZonedParts(date, timezone);
	return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function formatTimeInTimezone(
	isoOrDate: string | Date | null | undefined,
	timezone: string
): string {
	if (!isoOrDate) return '';
	const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
	if (Number.isNaN(date.getTime())) return '';
	const p = getZonedParts(date, timezone);
	return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Convierte `YYYY-MM-DD` + `HH:mm` interpretados en `timezone` a un timestamp ISO UTC exacto,
 * ajustando iterativamente el desplazamiento para manejar correctamente cambios de horario (DST).
 */
export function zonedDateTimeToIso(
	dateStr: string,
	timeStr: string,
	timezone: string
): string {
	const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
	if (!dateMatch) return '';
	const timeMatch = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '10:00').trim());
	if (!timeMatch) return '';

	const year = Number(dateMatch[1]);
	const month = Number(dateMatch[2]);
	const day = Number(dateMatch[3]);
	const hour = Number(timeMatch[1]);
	const minute = Number(timeMatch[2]);

	if (
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > 31 ||
		hour < 0 ||
		hour > 23 ||
		minute < 0 ||
		minute > 59
	) {
		return '';
	}

	const tz = resolveTimezone(timezone);
	const desiredUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
	let guessMs = desiredUtcMs;

	for (let i = 0; i < 3; i++) {
		const observed = getZonedParts(new Date(guessMs), tz);
		const observedUtcMs = Date.UTC(
			observed.year,
			observed.month - 1,
			observed.day,
			observed.hour,
			observed.minute,
			0,
			0
		);
		const diffMs = desiredUtcMs - observedUtcMs;
		if (diffMs === 0) break;
		guessMs += diffMs;
	}

	const finalDate = new Date(guessMs);
	return Number.isNaN(finalDate.getTime()) ? '' : finalDate.toISOString();
}

/**
 * Devuelve HOY en la zona horaria del workspace redondeado al siguiente bloque de 15 minutos
 * (con al menos 5 min de margen). Solo salta a mañana 10:00 si ya pasa de las 23:45 locales.
 */
export function getDefaultScheduleSlot(
	timezone: string,
	now: Date = new Date()
): { date: string; time: string } {
	const tz = resolveTimezone(timezone);
	const local = getZonedParts(now, tz);
	const totalMinutes = local.hour * 60 + local.minute + 5;
	const roundedMinutes = Math.ceil(totalMinutes / 15) * 15;

	if (roundedMinutes >= 24 * 60) {
		const tomorrowUtc = new Date(Date.UTC(local.year, local.month - 1, local.day + 1, 12, 0, 0));
		const nextDay = `${tomorrowUtc.getUTCFullYear()}-${pad2(tomorrowUtc.getUTCMonth() + 1)}-${pad2(tomorrowUtc.getUTCDate())}`;
		return { date: nextDay, time: '10:00' };
	}

	const nextHour = Math.floor(roundedMinutes / 60);
	const nextMinute = roundedMinutes % 60;
	return {
		date: `${local.year}-${pad2(local.month)}-${pad2(local.day)}`,
		time: `${pad2(nextHour)}:${pad2(nextMinute)}`
	};
}

export function resolvePostDisplayIso(post: {
	status: 'draft' | 'scheduled' | 'published' | 'failed';
	scheduled_at: string | null;
	published_at: string | null;
	created_at: string;
}): string | null {
	if (post.status === 'draft') return null;
	if (post.status === 'published') {
		return post.published_at ?? post.scheduled_at ?? post.created_at;
	}
	return post.scheduled_at ?? post.published_at ?? post.created_at;
}

export function formatScheduledSummary(iso: string | null | undefined, timezone: string): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	const tz = resolveTimezone(timezone);
	try {
		return new Intl.DateTimeFormat('es-MX', {
			timeZone: tz,
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(date);
	} catch {
		return `${formatDayKeyInTimezone(date, tz)} ${formatTimeInTimezone(date, tz)}`;
	}
}
