import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { acceptInvitation, getInvitationByToken } from '$lib/server/crm/repository';

export const load: PageServerLoad = async ({ params, locals }) => {
	const invitation = await getInvitationByToken(params.token);
	const { user } = await locals.safeGetSession();
	const isAuthenticatedSupabase = locals.authMode === 'supabase' && Boolean(user);

	return {
		token: params.token,
		requiresLogin: !isAuthenticatedSupabase,
		invitation,
		currentAccountEmail: isAuthenticatedSupabase ? (user?.email ?? '') : ''
	};
};

export const actions: Actions = {
	accept: async ({ params, locals }) => {
		const { user } = await locals.safeGetSession();

		if (locals.authMode !== 'supabase' || !user) {
			return fail(401, { error: 'Inicia sesión con tu correo invitado antes de aceptar.' });
		}

		const acceptingUser = {
			id: user.id,
			email: user.email ?? '',
			full_name: user.full_name || user.email?.split('@')[0] || 'Usuario'
		};

		const updated = await acceptInvitation(params.token, acceptingUser);
		if (!updated) {
			return fail(400, {
				error: 'La invitación no coincide con tu cuenta actual o ya no está disponible.'
			});
		}
		return { accepted: true, invitation: updated };
	},
	requestNew: async ({ params }) => {
		const invitation = await getInvitationByToken(params.token);
		return { requestedNew: true, email: invitation?.email ?? '' };
	}
};
