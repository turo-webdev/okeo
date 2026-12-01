import type { Cookies } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

export const BETA_COOKIE_NAME = 'okeo_beta_access';
const BETA_COOKIE_TTL_SECONDS = 30 * 86400;

function getSecretKey(): string {
	return env.BETA_ACCESS_KEY?.trim() ?? '';
}

function constantTimeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

async function signHmacHex(payload: string, secret: string): Promise<string> {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		enc.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
	return Array.from(new Uint8Array(sig))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export function isPrivateBetaEnabled(): boolean {
	return env.PRIVATE_BETA_ENABLED?.trim().toLowerCase() === 'true';
}

export function getBetaAllowlistEmails(): Set<string> {
	const raw = env.BETA_ALLOWLIST_EMAILS?.trim() ?? '';
	if (!raw) return new Set();
	return new Set(
		raw
			.split(',')
			.map((email) => email.trim().toLowerCase())
			.filter(Boolean)
	);
}

export function isEmailBetaAllowlisted(email?: string | null): boolean {
	const clean = email?.trim().toLowerCase();
	if (!clean) return false;
	return getBetaAllowlistEmails().has(clean);
}

export function verifyBetaAccessKey(candidate?: string | null): boolean {
	const expected = getSecretKey();
	const provided = candidate?.trim() ?? '';
	if (!expected || !provided) return false;
	return constantTimeEqual(provided, expected);
}

export async function createBetaCookieValue(
	ttlSeconds = BETA_COOKIE_TTL_SECONDS
): Promise<string | null> {
	const secret = getSecretKey();
	if (!secret) return null;
	const expSec = Math.floor(Date.now() / 1000) + Math.max(60, Math.round(ttlSeconds));
	const payload = `v1.${expSec}`;
	const sig = await signHmacHex(payload, secret);
	return `${payload}.${sig}`;
}

export async function verifyBetaCookieValue(raw?: string | null): Promise<boolean> {
	const secret = getSecretKey();
	const value = raw?.trim() ?? '';
	if (!secret || !value) return false;

	const parts = value.split('.');
	if (parts.length !== 3 || parts[0] !== 'v1') return false;

	const expSec = Number(parts[1]);
	const providedSig = parts[2];
	if (!Number.isInteger(expSec) || expSec < Math.floor(Date.now() / 1000)) {
		return false;
	}
	if (!/^[0-9a-f]{64}$/i.test(providedSig)) {
		return false;
	}

	const expectedSig = await signHmacHex(`${parts[0]}.${parts[1]}`, secret);
	return constantTimeEqual(providedSig.toLowerCase(), expectedSig.toLowerCase());
}

export async function hasValidBetaCookie(
	cookies?: Pick<Cookies, 'get'> | null
): Promise<boolean> {
	return verifyBetaCookieValue(cookies?.get(BETA_COOKIE_NAME));
}

export async function setBetaAccessCookie(
	cookies: Pick<Cookies, 'set'>,
	isHttps: boolean
): Promise<boolean> {
	const token = await createBetaCookieValue();
	if (!token) return false;
	cookies.set(BETA_COOKIE_NAME, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isHttps,
		maxAge: BETA_COOKIE_TTL_SECONDS
	});
	return true;
}

export function isInviteNextPath(nextPath?: string | null): boolean {
	return Boolean(nextPath && nextPath.startsWith('/invite/'));
}

export async function hasBetaAccessGrant(params: {
	cookies?: Pick<Cookies, 'get'> | null;
	nextPath?: string | null;
	email?: string | null;
}): Promise<boolean> {
	if (!isPrivateBetaEnabled()) return true;
	if (isInviteNextPath(params.nextPath)) return true;
	if (isEmailBetaAllowlisted(params.email)) return true;
	return hasValidBetaCookie(params.cookies);
}
