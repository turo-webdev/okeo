import { fail, redirect } from '@sveltejs/kit';
import { env as publicEnv } from '$env/dynamic/public';
import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import {
	hasBetaAccessGrant,
	isPrivateBetaEnabled,
	setBetaAccessCookie,
	verifyBetaAccessKey
} from '$lib/server/beta-access';
import { isOrganizationOnboardingComplete } from '$lib/server/billing/plans';
import { listUserOrganizations } from '$lib/server/crm/repository';
import { isSupabaseConfigured } from '$lib/server/supabase-admin';

const magicLinkSchema = z.object({
	email: z.string().trim().email('Escribe un correo válido')
});

function resolveSafeNextPath(nextParam: string | null): string | null {
	if (!nextParam) return null;
	if (nextParam.startsWith('/') && !nextParam.startsWith('//')) {
		return nextParam;
	}
	return null;
}

function buildCallbackUrl(url: URL, nextRaw: FormDataEntryValue | string | null): string {
	const safeNext = resolveSafeNextPath(typeof nextRaw === 'string' ? nextRaw : null);
	if (safeNext) {
		return `${url.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
	}
	return `${url.origin}/auth/callback`;
}

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	const supabaseConfigured = isSupabaseConfigured();
	const nextPath = resolveSafeNextPath(url.searchParams.get('next')) ?? '';

	const accessKey = url.searchParams.get('access');
	if (accessKey && verifyBetaAccessKey(accessKey)) {
		await setBetaAccessCookie(cookies, url.protocol === 'https:');
		throw redirect(302, nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login');
	}

	if (supabaseConfigured && locals.supabase) {
		const { user } = await locals.safeGetSession();
		if (locals.authMode === 'supabase' && user) {
			if (nextPath) {
				throw redirect(303, nextPath);
			}
			const orgs = await listUserOrganizations(user.id, locals);
			const completedOrg = orgs.find(isOrganizationOnboardingComplete);
			if (completedOrg) {
				throw redirect(303, `/${completedOrg.slug}/crm/inbox`);
			}
			if (orgs.length > 0) {
				throw redirect(303, `/onboarding?org=${encodeURIComponent(orgs[0].slug)}`);
			}
			throw redirect(303, '/onboarding');
		}
	}

	const privateBetaEnabled = isPrivateBetaEnabled();
	const betaLocked = privateBetaEnabled && !(await hasBetaAccessGrant({ cookies, nextPath }));

	return {
		supabaseConfigured,
		googleClientId: publicEnv.PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? '',
		nextPath,
		privateBetaEnabled,
		betaLocked,
		authError: url.searchParams.get('error') ?? ''
	};
};

export const actions: Actions = {
	magicLink: async ({ request, locals, url, cookies }) => {
		const fd = await request.formData();
		const parsed = magicLinkSchema.safeParse({ email: fd.get('email') });
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Correo inválido' });
		}

		const rawNext = fd.get('next') ?? url.searchParams.get('next');
		const nextPath = resolveSafeNextPath(typeof rawNext === 'string' ? rawNext : null);
		const allowed = await hasBetaAccessGrant({
			cookies,
			nextPath,
			email: parsed.data.email
		});
		if (!allowed) {
			return fail(403, {
				error: 'Okeo está en acceso anticipado. Únete a la lista de espera en okeo.ai.'
			});
		}

		const emailRedirectTo = buildCallbackUrl(url, rawNext);

		if (!locals.supabase) {
			return fail(503, { error: 'Autenticación no configurada en este servidor.' });
		}

		const { error } = await locals.supabase.auth.signInWithOtp({
			email: parsed.data.email,
			options: {
				emailRedirectTo
			}
		});
		if (error) {
			return fail(400, {
				error: error.message || 'No pudimos enviar el enlace de acceso.'
			});
		}
		return { sent: true, email: parsed.data.email };
	},

	googleOAuth: async ({ request, locals, url, cookies }) => {
		if (!locals.supabase) {
			return fail(503, { error: 'Autenticación no configurada en este servidor.' });
		}
		const fd = await request.formData();
		const rawNext = fd.get('next') ?? url.searchParams.get('next');
		const nextPath = resolveSafeNextPath(typeof rawNext === 'string' ? rawNext : null);
		const allowed = await hasBetaAccessGrant({ cookies, nextPath });
		if (!allowed) {
			return fail(403, {
				error: 'Okeo está en acceso anticipado. Únete a la lista de espera en okeo.ai.'
			});
		}

		const redirectTo = buildCallbackUrl(url, rawNext);
		const { data, error } = await locals.supabase.auth.signInWithOAuth({
			provider: 'google',
			options: {
				redirectTo
			}
		});
		if (error || !data?.url) {
			return fail(400, {
				error: error?.message ?? 'No se pudo iniciar el acceso con Google.'
			});
		}
		throw redirect(303, data.url);
	}
};
