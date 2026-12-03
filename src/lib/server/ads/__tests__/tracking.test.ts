import { describe, expect, it } from 'vitest';
import {
	buildDefaultAllowedDomains,
	buildStripeAttributionMetadata,
	extractClickIdsFromAttribution,
	formatFbcFromFbclid,
	generatePrefixedToken,
	isAllowedTrackingOrigin,
	mergeAttributionData,
	normalizeDomainHost,
	parseAttributionCookie,
	sha256Hex
} from '../attribution';

describe('Ads Attribution & Pixel Helpers', () => {
	it('normalizes domain hosts and builds default allowed domains', () => {
		expect(normalizeDomainHost('https://Okeo.AI/precios?foo=bar')).toBe('okeo.ai');
		expect(normalizeDomainHost('www.tudominio.com')).toBe('www.tudominio.com');
		expect(normalizeDomainHost('invalid')).toBeNull();
		expect(buildDefaultAllowedDomains('okeo.ai')).toEqual(['okeo.ai', 'www.okeo.ai']);
	});

	it('validates allowed tracking origins including subdomains and localhost', () => {
		const allowed = ['okeo.ai', 'www.okeo.ai'];
		expect(isAllowedTrackingOrigin('https://okeo.ai/login', allowed)).toBe(true);
		expect(isAllowedTrackingOrigin('https://app.okeo.ai/checkout', allowed)).toBe(true);
		expect(isAllowedTrackingOrigin('https://evil-okeo.ai/phish', allowed)).toBe(false);
		expect(isAllowedTrackingOrigin('http://localhost:5173', allowed)).toBe(true);
		expect(isAllowedTrackingOrigin(null, allowed)).toBe(false);
	});

	it('formats fbclid -> fbc and parses/merges attribution cookies', () => {
		const fbc = formatFbcFromFbclid('IwAR012345', 1764687600000);
		expect(fbc).toBe('fb.1.1764687600000.IwAR012345');
		expect(formatFbcFromFbclid(fbc)).toBe(fbc);

		const raw = encodeURIComponent(
			JSON.stringify({
				fbclid: 'fb_raw_99',
				gclid: 'gcl_77',
				utm_source: 'meta',
				utm_campaign: 'lanzamiento'
			})
		);
		const parsed = parseAttributionCookie(raw);
		expect(parsed.fbclid).toBe('fb_raw_99');
		expect(parsed.fbc).toMatch(/^fb\.1\.\d+\.fb_raw_99$/);
		expect(parsed.gclid).toBe('gcl_77');
		expect(parsed.utm_campaign).toBe('lanzamiento');

		const merged = mergeAttributionData(parsed, { ctwa_clid: 'ctwa_1' });
		expect(merged.gclid).toBe('gcl_77');
		expect(merged.ctwa_clid).toBe('ctwa_1');

		const clickIds = extractClickIdsFromAttribution(merged);
		expect(clickIds).toEqual({
			fbc: parsed.fbc,
			gclid: 'gcl_77'
		});
	});

	it('builds Stripe attribution metadata from cookies', () => {
		const raw = JSON.stringify({
			fbclid: 'fb_test',
			utm_source: 'meta',
			utm_campaign: 'q4',
			landing_url: 'https://okeo.ai/?fbclid=fb_test'
		});
		const meta = buildStripeAttributionMetadata(raw, 'zid_abc');
		expect(meta).toEqual({
			fbclid: 'fb_test',
			utm_source: 'meta',
			utm_campaign: 'q4',
			landing_url: 'https://okeo.ai/?fbclid=fb_test',
			zernio_visitor_id: 'zid_abc'
		});
	});

	it('generates prefixed tokens and deterministic SHA-256 hashes', async () => {
		const tok = generatePrefixedToken('ok_wh', 16);
		expect(tok.startsWith('ok_wh_')).toBe(true);
		const h1 = await sha256Hex(tok);
		const h2 = await sha256Hex(tok);
		expect(h1).toBe(h2);
		expect(h1).toHaveLength(64);
	});
});
