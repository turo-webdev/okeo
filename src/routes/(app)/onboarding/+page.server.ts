import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createWorkspace } from '$lib/server/crm/repository';
import { createWorkspaceSchema } from '$lib/validation/schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const { user } = await locals.safeGetSession();
	if (!user || locals.authMode !== 'supabase') {
		throw redirect(302, '/login?next=/onboarding');
	}
	return { user };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const { user } = await locals.safeGetSession();
		if (!user) return fail(401, { error: 'Inicia sesión primero' });

		const fd = await request.formData();
		const rawPlatformsJson = fd.get('platformsJson');
		let parsedPlatforms: unknown = undefined;
		if (typeof rawPlatformsJson === 'string' && rawPlatformsJson.trim().length > 0) {
			try {
				const candidate = JSON.parse(rawPlatformsJson);
				if (Array.isArray(candidate) && candidate.length > 0) {
					parsedPlatforms = candidate;
				}
			} catch {
				// fallback to single platform
			}
		}

		const fallbackPlatform = fd.get('platform') ?? 'whatsapp';
		const parsed = createWorkspaceSchema.safeParse({
			name: fd.get('name'),
			platform: Array.isArray(parsedPlatforms) ? parsedPlatforms[0] : fallbackPlatform,
			platforms: parsedPlatforms ?? [fallbackPlatform],
			industry: fd.get('industry') ?? 'Servicios profesionales',
			language: fd.get('language') ?? 'es',
			autoReplyEnabled: fd.get('mode') === 'auto',
			initialKnowledge: fd.get('initialKnowledge') ?? ''
		});

		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Revisa los datos' });
		}

		const primaryPlatform = parsed.data.platforms?.[0] ?? parsed.data.platform;
		const desiredChannelSlots =
			parsed.data.desiredChannelSlots ?? parsed.data.platforms?.length ?? 1;

		const org = await createWorkspace(
			{
				userId: user.id,
				userEmail: user.email,
				userName: user.full_name,
				name: parsed.data.name,
				platform: primaryPlatform,
				desiredChannelSlots,
				industry: parsed.data.industry,
				language: parsed.data.language,
				autoReplyEnabled: parsed.data.autoReplyEnabled,
				initialKnowledge: parsed.data.initialKnowledge
			},
			locals
		);

		throw redirect(303, `/${org.slug}/crm/inbox`);
	}
};
