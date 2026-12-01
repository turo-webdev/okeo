import { fail, redirect } from '@sveltejs/kit';
import { env as publicEnv } from '$env/dynamic/public';
import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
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

export const load: PageServerLoad = async ({ url, locals }) => {
	const supabaseConfigured = isSupabaseConfigured();
	const nextPath = resolveSafeNextPath(url.searchParams.get('next')) ?? '';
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
	return {
		supabaseConfigured,
		googleClientId: publicEnv.PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? '',
		nextPath,
		authError: url.searchParams.get('error') ?? ''
	};
};

export const actions: Actions = {
	magicLink: async ({ request, locals, url }) => {
		const fd = await request.formData();
		const parsed = magicLinkSchema.safeParse({ email: fd.get('email') });
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Correo inválido' });
		}

		const emailRedirectTo = buildCallbackUrl(url, fd.get('next') ?? url.searchParams.get('next'));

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

	googleOAuth: async ({ request, locals, url }) => {
		if (!locals.supabase) {
			return fail(503, { error: 'Autenticación no configurada en este servidor.' });
		}
		const fd = await request.formData();
		const redirectTo = buildCallbackUrl(url, fd.get('next') ?? url.searchParams.get('next'));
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
