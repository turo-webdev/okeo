import { beforeEach, describe, expect, it, vi } from 'vitest';

const authEnv = vi.hoisted(() => ({
	PRIVATE_BETA_ENABLED: 'false',
	BETA_ALLOWLIST_EMAILS: 'okeo.ai94@gmail.com'
}));
vi.mock('$env/dynamic/private', () => ({ env: authEnv }));

const repoMocks = vi.hoisted(() => ({
	listUserOrganizations: vi.fn()
}));

vi.mock('$lib/server/crm/repository', () => ({
	listUserOrganizations: repoMocks.listUserOrganizations
}));

import { POST } from '../../../routes/auth/google/+server';
import { GET as callback } from '../../../routes/auth/callback/+server';
import { actions } from '../../../routes/(auth)/login/+page.server';

function makeRequest(body: unknown) {
	return new Request('https://app.okeo.ai/auth/google', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
}

describe('POST /auth/google (GIS signInWithIdToken)', () => {
	beforeEach(() => {
		authEnv.PRIVATE_BETA_ENABLED = 'false';
	});
	it('returns 503 when supabase is not configured', async () => {
		const res = await POST({
			request: makeRequest({ credential: 'x'.repeat(25), nonce: 'nonce_123456' }),
			locals: { supabase: null } as unknown as App.Locals
		} as Parameters<typeof POST>[0]);

		expect(res.status).toBe(503);
	});

	it('returns 400 when credential or nonce fails validation', async () => {
		const res = await POST({
			request: makeRequest({ credential: 'short', nonce: 'bad' }),
			locals: { supabase: { auth: {} } } as unknown as App.Locals
		} as Parameters<typeof POST>[0]);

		expect(res.status).toBe(400);
	});

	it('returns 401 when Supabase rejects the ID token', async () => {
		const signInWithIdToken = vi.fn().mockResolvedValue({
			data: null,
			error: { message: 'Invalid token' }
		});

		const res = await POST({
			request: makeRequest({ credential: 't'.repeat(30), nonce: 'valid_nonce_123' }),
			locals: {
				supabase: { auth: { signInWithIdToken } }
			} as unknown as App.Locals
		} as Parameters<typeof POST>[0]);

		expect(res.status).toBe(401);
		expect(signInWithIdToken).toHaveBeenCalledWith({
			provider: 'google',
			token: 't'.repeat(30),
			nonce: 'valid_nonce_123'
		});
	});

	it.each([
		['okeo.ai94@gmail.com', 200],
		['other@example.com', 403]
	])('checks the verified Google email %s against private beta access', async (email, status) => {
		authEnv.PRIVATE_BETA_ENABLED = 'true';
		const signOut = vi.fn().mockResolvedValue({ error: null });
		const res = await POST({
			request: makeRequest({
				credential: 't'.repeat(30),
				nonce: 'valid_nonce_123',
				next: '/okeo-ai-9d389y/settings?panel=perfil'
			}),
			cookies: { get: () => undefined },
			locals: {
				supabase: { auth: { signInWithIdToken: vi.fn().mockResolvedValue({ error: null }), signOut } },
				safeGetSession: vi.fn().mockResolvedValue({ user: { id: 'user_1', email } }),
				authMode: 'supabase'
			} as unknown as App.Locals
		} as unknown as Parameters<typeof POST>[0]);
		expect(res.status).toBe(status);
		expect(signOut).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
		if (status === 200) {
			await expect(res.json()).resolves.toEqual({
				ok: true,
				redirectTo: '/okeo-ai-9d389y/settings?panel=perfil'
			});
		}
	});

	it('returns safe redirectTo and prevents open redirects', async () => {
		const signInWithIdToken = vi.fn().mockResolvedValue({ data: {}, error: null });
		const safeGetSession = vi.fn().mockResolvedValue({
			user: { id: 'user_1', email: 'hola@okeo.ai' }
		});
		repoMocks.listUserOrganizations.mockResolvedValue([
			{
				slug: 'sportika-metepec',
				onboarding_completed_at: '2026-01-01T00:00:00.000Z',
				billing_mode: 'per_channel',
				stripe_subscription_id: 'sub_123',
				subscription_status: 'active'
			}
		]);

		const withExplicitNext = await POST({
			request: makeRequest({
				credential: 't'.repeat(30),
				nonce: 'valid_nonce_123',
				next: '/invite/abc'
			}),
			locals: {
				supabase: { auth: { signInWithIdToken } },
				safeGetSession,
				authMode: 'supabase'
			} as unknown as App.Locals
		} as Parameters<typeof POST>[0]);

		expect(withExplicitNext.status).toBe(200);
		await expect(withExplicitNext.json()).resolves.toEqual({
			ok: true,
			redirectTo: '/invite/abc'
		});

		const withUnsafeNext = await POST({
			request: makeRequest({
				credential: 't'.repeat(30),
				nonce: 'valid_nonce_123',
				next: '//evil.com'
			}),
			locals: {
				supabase: { auth: { signInWithIdToken } },
				safeGetSession,
				authMode: 'supabase'
			} as unknown as App.Locals
		} as Parameters<typeof POST>[0]);

		expect(withUnsafeNext.status).toBe(200);
		await expect(withUnsafeNext.json()).resolves.toEqual({
			ok: true,
			redirectTo: '/sportika-metepec/crm/inbox'
		});

		repoMocks.listUserOrganizations.mockResolvedValueOnce([
			{
				slug: 'draft-clinica',
				onboarding_completed_at: null,
				billing_mode: 'trial',
				stripe_subscription_id: null,
				subscription_status: 'trialing'
			}
		]);
		const incompleteRes = await POST({
			request: makeRequest({
				credential: 't'.repeat(30),
				nonce: 'valid_nonce_123'
			}),
			locals: {
				supabase: { auth: { signInWithIdToken } },
				safeGetSession,
				authMode: 'supabase'
			} as unknown as App.Locals
		} as Parameters<typeof POST>[0]);
		expect(incompleteRes.status).toBe(200);
		await expect(incompleteRes.json()).resolves.toEqual({
			ok: true,
			redirectTo: '/onboarding?org=draft-clinica'
		});
	});
});


describe('Private beta Google redirect flow', () => {
	beforeEach(() => {
		authEnv.PRIVATE_BETA_ENABLED = 'true';
	});

	it('starts OAuth without a beta cookie and preserves the workspace return path', async () => {
		const signInWithOAuth = vi.fn().mockResolvedValue({ data: { url: 'https://accounts.google.com/oauth' }, error: null });
		const fd = new FormData();
		fd.set('next', '/okeo-ai-9d389y/settings?panel=perfil');
		await expect(actions.googleOAuth!({
			request: new Request('https://app.okeo.ai/login?/googleOAuth', { method: 'POST', body: fd }),
			url: new URL('https://app.okeo.ai/login'),
			locals: { supabase: { auth: { signInWithOAuth } } }
		} as unknown as Parameters<NonNullable<typeof actions.googleOAuth>>[0])).rejects.toMatchObject({ status: 303, location: 'https://accounts.google.com/oauth' });
		expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'https://app.okeo.ai/auth/callback?next=%2Fokeo-ai-9d389y%2Fsettings%3Fpanel%3Dperfil' } });
	});

	it.each([
		['okeo.ai94@gmail.com', '/okeo-ai-9d389y/settings?panel=perfil', false],
		['other@example.com', '/login?error=beta_restricted', true]
	])('gates the callback using the verified account %s', async (email, location, denied) => {
		const signOut = vi.fn().mockResolvedValue({ error: null });
		await expect(callback({
			url: new URL('https://app.okeo.ai/auth/callback?code=test&next=%2Fokeo-ai-9d389y%2Fsettings%3Fpanel%3Dperfil'),
			cookies: { get: () => undefined },
			locals: {
				supabase: { auth: { exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }), signOut } },
				safeGetSession: vi.fn().mockResolvedValue({ user: { id: 'user_1', email } }),
				authMode: 'supabase'
			}
		} as unknown as Parameters<typeof callback>[0])).rejects.toMatchObject({ status: 303, location });
		expect(signOut).toHaveBeenCalledTimes(denied ? 1 : 0);
	});
});
