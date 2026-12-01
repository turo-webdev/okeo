export type LogLevel = 'info' | 'warn' | 'error';

const REDACTED_KEY_PATTERN =
	/secret|token|password|authorization|cookie|signature|apikey|api_key/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
	if (value === null || value === undefined) return value;
	if (value instanceof Error) {
		return {
			name: value.name,
			message: value.message
		};
	}
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		return value;
	}
	if (depth >= 4) {
		return '[TRUNCATED]';
	}
	if (Array.isArray(value)) {
		return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
	}
	if (typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			if (REDACTED_KEY_PATTERN.test(key)) {
				out[key] = '[REDACTED]';
			} else {
				out[key] = sanitizeValue(entry, depth + 1);
			}
		}
		return out;
	}
	return String(value);
}

/**
 * Redacta llaves sensibles (tokens, firmas, cookies, secretos) y serializa errores para logs JSON.
 */
export function sanitizeLogFields(
	fields?: Record<string, unknown>
): Record<string, unknown> {
	if (!fields) return {};
	return sanitizeValue(fields, 0) as Record<string, unknown>;
}

/**
 * Emite un evento de telemetría estructurado en una línea JSON para Cloudflare Workers Logs.
 */
export function logEvent(
	level: LogLevel,
	event: string,
	fields?: Record<string, unknown>
): void {
	const payload = JSON.stringify({
		ts: new Date().toISOString(),
		level,
		event,
		...sanitizeLogFields(fields)
	});

	if (level === 'error') {
		console.error(payload);
	} else if (level === 'warn') {
		console.warn(payload);
	} else {
		console.info(payload);
	}
}

/**
 * Obtiene un identificador de correlación de petición (`cf-ray`, `x-request-id` o UUID).
 */
export function getRequestId(request: Request): string {
	const cfRay = request.headers.get('cf-ray')?.trim();
	if (cfRay) return cfRay;
	const requestId = request.headers.get('x-request-id')?.trim();
	if (requestId) return requestId;
	return crypto.randomUUID();
}
