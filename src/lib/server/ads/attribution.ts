import type { AttributionData } from '$lib/types/domain';

const encoder = new TextEncoder();

export const OKEO_ATTRIBUTION_COOKIE = '_okeo_attr';
export const ZERNIO_VISITOR_COOKIE = '_zid';

export interface TrackingClickIds {
	fbc?: string;
	fbp?: string;
	gclid?: string;
	gbraid?: string;
	wbraid?: string;
	ttclid?: string;
}

/**
 * Generates a URL-safe random token with a human-readable prefix (Workers-safe).
 */
export function generatePrefixedToken(prefix: string, bytesLen = 18): string {
	const bytes = new Uint8Array(bytesLen);
	crypto.getRandomValues(bytes);
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	const b64url = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	return `${prefix}_${b64url}`;
}

/**
 * Computes lowercase SHA-256 hex digest using Web Crypto (Workers-safe).
 */
export async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

/**
 * Normalizes a website URL or hostname input to a clean lowercase hostname (no protocol/path/port).
 */
export function normalizeDomainHost(raw: string): string | null {
	const trimmed = raw.trim().toLowerCase();
	if (!trimmed) return null;
	try {
		const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
		const url = new URL(withScheme);
		const host = url.hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
		if (!host || !host.includes('.')) {
			if (host === 'localhost') return host;
			return null;
		}
		return host;
	} catch {
		return null;
	}
}

/**
 * Builds default allowed origins list from a base domain (bare + www).
 */
export function buildDefaultAllowedDomains(domain: string): string[] {
	const clean = domain.toLowerCase().replace(/^www\./, '');
	if (clean === 'localhost') return ['localhost', '127.0.0.1'];
	const set = new Set<string>([domain.toLowerCase(), clean, `www.${clean}`]);
	return Array.from(set);
}

/**
 * Validates whether a request Origin or Referer host is permitted for a tracking site.
 */
export function isAllowedTrackingOrigin(
	originOrReferer: string | null | undefined,
	allowedDomains: string[]
): boolean {
	if (!originOrReferer) return false;
	let reqHost = '';
	try {
		reqHost = new URL(originOrReferer).hostname.toLowerCase();
	} catch {
		return false;
	}
	if (!reqHost) return false;
	if (reqHost === 'localhost' || reqHost === '127.0.0.1') {
		return true;
	}
	const normalizedAllowed = allowedDomains.map((d) => d.toLowerCase().trim()).filter(Boolean);
	return normalizedAllowed.some(
		(allowed) => reqHost === allowed || reqHost.endsWith(`.${allowed}`)
	);
}

/**
 * Formats a raw `fbclid` into Meta's `fbc` value (`fb.1.<tsMs>.<fbclid>`).
 */
export function formatFbcFromFbclid(fbclid: string, timestampMs = Date.now()): string {
	const clean = fbclid.trim();
	if (!clean) return '';
	if (clean.startsWith('fb.')) return clean;
	return `fb.1.${Math.floor(timestampMs)}.${clean}`;
}

/**
 * Parses the `_okeo_attr` cookie JSON string safely.
 */
export function parseAttributionCookie(rawCookie: string | undefined | null): AttributionData {
	if (!rawCookie) return {};
	const attempts = [rawCookie];
	try {
		attempts.unshift(decodeURIComponent(rawCookie));
	} catch {
		// keep raw only
	}
	for (const candidate of attempts) {
		try {
			const parsed = JSON.parse(candidate) as unknown;
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
			const obj = parsed as Record<string, unknown>;
			const pick = (k: string): string | undefined => {
				const v = obj[k];
				return typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : undefined;
			};
			const fbclid = pick('fbclid');
			const fbc = pick('fbc') ?? (fbclid ? formatFbcFromFbclid(fbclid) : undefined);
			return {
				...(fbc ? { fbc } : {}),
				...(pick('fbp') ? { fbp: pick('fbp') } : {}),
				...(fbclid ? { fbclid } : {}),
				...(pick('gclid') ? { gclid: pick('gclid') } : {}),
				...(pick('gbraid') ? { gbraid: pick('gbraid') } : {}),
				...(pick('wbraid') ? { wbraid: pick('wbraid') } : {}),
				...(pick('ttclid') ? { ttclid: pick('ttclid') } : {}),
				...(pick('visitor_id') ? { visitor_id: pick('visitor_id') } : {}),
				...(pick('zrn') ? { zrn: pick('zrn') } : {}),
				...(pick('utm_source') ? { utm_source: pick('utm_source') } : {}),
				...(pick('utm_medium') ? { utm_medium: pick('utm_medium') } : {}),
				...(pick('utm_campaign') ? { utm_campaign: pick('utm_campaign') } : {}),
				...(pick('utm_content') ? { utm_content: pick('utm_content') } : {}),
				...(pick('utm_term') ? { utm_term: pick('utm_term') } : {}),
				...(pick('landing_url') ? { landing_url: pick('landing_url') } : {}),
				...(pick('captured_at') ? { captured_at: pick('captured_at') } : {})
			};
		} catch {
			// continue
		}
	}
	return {};
}

/**
 * Merges incoming attribution fields onto existing attribution without losing prior values.
 * Fresher non-empty values overwrite stale ones for `ctwa_clid` and latest click IDs.
 */
export function mergeAttributionData(
	existing: AttributionData | null | undefined,
	incoming: AttributionData | null | undefined
): AttributionData {
	const base = existing ?? {};
	const next = incoming ?? {};
	const merged: AttributionData = { ...base };
	const keys: Array<keyof AttributionData> = [
		'ctwa_clid',
		'fbc',
		'fbp',
		'fbclid',
		'gclid',
		'gbraid',
		'wbraid',
		'ttclid',
		'visitor_id',
		'zrn',
		'utm_source',
		'utm_medium',
		'utm_campaign',
		'utm_content',
		'utm_term',
		'landing_url',
		'captured_at'
	];
	for (const key of keys) {
		const val = next[key];
		if (typeof val === 'string' && val.trim()) {
			merged[key] = val.trim();
		}
	}
	if (merged.fbclid && !merged.fbc) {
		merged.fbc = formatFbcFromFbclid(merged.fbclid);
	}
	if (!merged.captured_at && Object.keys(merged).length > 0) {
		merged.captured_at = new Date().toISOString();
	}
	return merged;
}

/**
 * Extracts normalized clickIds object suitable for Zernio CAPI `user.clickIds`.
 */
export function extractClickIdsFromAttribution(
	attr: AttributionData | null | undefined
): TrackingClickIds | undefined {
	if (!attr) return undefined;
	const fbc = attr.fbc?.trim() || (attr.fbclid?.trim() ? formatFbcFromFbclid(attr.fbclid) : undefined);
	const clickIds: TrackingClickIds = {
		...(fbc ? { fbc } : {}),
		...(attr.fbp?.trim() ? { fbp: attr.fbp.trim() } : {}),
		...(attr.gclid?.trim() ? { gclid: attr.gclid.trim() } : {}),
		...(attr.gbraid?.trim() ? { gbraid: attr.gbraid.trim() } : {}),
		...(attr.wbraid?.trim() ? { wbraid: attr.wbraid.trim() } : {}),
		...(attr.ttclid?.trim() ? { ttclid: attr.ttclid.trim() } : {})
	};
	return Object.keys(clickIds).length > 0 ? clickIds : undefined;
}

/**
 * Extracts flat Stripe metadata keys compatible with Zernio Stripe Connect attribution matching.
 */
export function buildStripeAttributionMetadata(
	rawOkeoCookie: string | undefined | null,
	zidCookie: string | undefined | null
): Record<string, string> {
	const attr = parseAttributionCookie(rawOkeoCookie);
	const out: Record<string, string> = {};
	const keys: Array<keyof AttributionData> = [
		'fbclid',
		'gclid',
		'utm_source',
		'utm_medium',
		'utm_campaign',
		'utm_content',
		'utm_term',
		'landing_url',
		'zrn'
	];
	for (const key of keys) {
		const v = attr[key];
		if (typeof v === 'string' && v.trim()) {
			out[key] = v.trim().slice(0, 490);
		}
	}
	const zid = zidCookie?.trim() || attr.visitor_id?.trim();
	if (zid) {
		out.zernio_visitor_id = zid.slice(0, 200);
	}
	return out;
}
