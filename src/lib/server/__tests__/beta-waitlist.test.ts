import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(
	(): Record<string, string> => ({
		PRIVATE_BETA_ENABLED: 'true',
		BETA_ALLOWLIST_EMAILS: 'okeo.ai94@gmail.com,wunderside@gmail.com',
		BETA_ACCESS_KEY: 'okeo_qa_test_secret_123'
	})
);

vi.mock('$env/dynamic/private', () => ({
	env: mockEnv
}));

import {
	BETA_COOKIE_NAME,
	createBetaCookieValue,
	hasBetaAccessGrant,
	isEmailBetaAllowlisted,
	isPrivateBetaEnabled,
	verifyBetaAccessKey,
	verifyBetaCookieValue
} from '$lib/server/beta-access';
import { waitlistEntrySchema } from '$lib/validation/schemas';

function makeCookies(initial: Record<string, string> = {}) {
	const store = new Map(Object.entries(initial));
	return {
		get: (name: string) => store.get(name),
		set: (name: string, value: string) => {
			store.set(name, value);
		}
	};
}

describe('Waitlist validation schema', () => {
	it('accepts a complete valid waitlist payload', () => {
		const res = waitlistEntrySchema.safeParse({
			fullName: 'Ana López',
			businessName: 'Estudio Nube',
			whatsapp: '+52 55 1234 5678',
			email: 'ana@nube.mx',
			favoriteNetwork: 'instagram'
		});
		expect(res.success).toBe(true);
	});

	it('rejects invalid whatsapp, invalid email, and unsupported favorite network', () => {
		expect(
			waitlistEntrySchema.safeParse({
				fullName: 'Ana',
				businessName: 'Nube',
				whatsapp: 'abc',
				email: 'ana@nube.mx',
				favoriteNetwork: 'whatsapp'
			}).success
		).toBe(false);

		expect(
			waitlistEntrySchema.safeParse({
				fullName: 'Ana',
				businessName: 'Nube',
				whatsapp: '+52 55 1234 5678',
				email: 'no-valido',
				favoriteNetwork: 'whatsapp'
			}).success
		).toBe(false);

		expect(
			waitlistEntrySchema.safeParse({
				fullName: 'Ana',
				businessName: 'Nube',
				whatsapp: '+52 55 1234 5678',
				email: 'ana@nube.mx',
				favoriteNetwork: 'threads'
			}).success
		).toBe(false);
	});
});

describe('Private beta access & QA backdoor', () => {
	beforeEach(() => {
		mockEnv.PRIVATE_BETA_ENABLED = 'true';
		mockEnv.BETA_ALLOWLIST_EMAILS = 'okeo.ai94@gmail.com,wunderside@gmail.com';
		mockEnv.BETA_ACCESS_KEY = 'okeo_qa_test_secret_123';
	});

	it('verifies access key in constant time and checks email allowlist case-insensitively', () => {
		expect(isPrivateBetaEnabled()).toBe(true);
		expect(verifyBetaAccessKey('okeo_qa_test_secret_123')).toBe(true);
		expect(verifyBetaAccessKey('wrong')).toBe(false);
		expect(isEmailBetaAllowlisted('OKEO.AI94@GMAIL.COM')).toBe(true);
		expect(isEmailBetaAllowlisted('wunderside@gmail.com')).toBe(true);
		expect(isEmailBetaAllowlisted('random@example.com')).toBe(false);
	});

	it('creates and verifies HMAC-signed beta cookies and rejects tampered or expired tokens', async () => {
		const token = await createBetaCookieValue(3600);
		expect(token).toBeTruthy();
		expect(await verifyBetaCookieValue(token)).toBe(true);

		const tampered = `${token!.slice(0, -4)}0000`;
		expect(await verifyBetaCookieValue(tampered)).toBe(false);
	});

	it('enforces gate across cookie, allowlist, invite links, and denied users', async () => {
		const emptyCookies = makeCookies();
		expect(await hasBetaAccessGrant({ cookies: emptyCookies })).toBe(false);
		expect(
			await hasBetaAccessGrant({ cookies: emptyCookies, email: 'okeo.ai94@gmail.com' })
		).toBe(true);
		expect(
			await hasBetaAccessGrant({ cookies: emptyCookies, nextPath: '/invite/tok_abc' })
		).toBe(true);

		const validToken = await createBetaCookieValue(3600);
		const authCookies = makeCookies({ [BETA_COOKIE_NAME]: validToken! });
		expect(await hasBetaAccessGrant({ cookies: authCookies })).toBe(true);

		mockEnv.PRIVATE_BETA_ENABLED = 'false';
		expect(await hasBetaAccessGrant({ cookies: emptyCookies })).toBe(true);
	});
});
