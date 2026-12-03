import { getChannelProvider } from '$lib/server/channels/zernio';
import { parseOrgFormData, requireMemberForAction } from '$lib/server/crm/actions';
import {
	createInvitation,
	disconnectChannel,
	getChannelById,
	refreshInvitationToken,
	resolveRoleChangeRequest,
	revokeInvitation,
	updateMemberRole,
	updateUserProfile,
	updateWorkspaceInfo
} from '$lib/server/crm/repository';
import { sendTeamInvitationEmail } from '$lib/server/email/invitations';
import { logEvent } from '$lib/server/observability';
import {
	disconnectChannelSchema,
	inviteMemberSchema,
	resolveRoleRequestSchema,
	revokeInvitationSchema,
	updateMemberRoleSchema,
	updateProfileSchema,
	updateWorkspaceSchema
} from '$lib/validation/schemas';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	updateProfile: async ({ request, params, locals }) => {
		const { user } = await requireMemberForAction(params.orgSlug, locals, 'viewer');
		const fd = await request.formData();
		const parsed = updateProfileSchema.safeParse({
			fullName: fd.get('fullName')
		});
		if (!parsed.success) {
			return fail(400, {
				action: 'updateProfile',
				error: parsed.error.issues[0]?.message ?? 'Revisa tu nombre completo'
			});
		}
		try {
			await updateUserProfile(user.id, { fullName: parsed.data.fullName }, locals);
			return { ok: true, action: 'updateProfile' };
		} catch (err) {
			return fail(400, {
				action: 'updateProfile',
				error: err instanceof Error ? err.message : 'No se pudo actualizar tu perfil'
			});
		}
	},

	updateWorkspace: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateWorkspaceSchema.safeParse({
			organizationId: fd.get('organizationId'),
			name: fd.get('name'),
			industry: fd.get('industry'),
			currency: fd.get('currency'),
			language: fd.get('language'),
			timezone: fd.get('timezone') || 'America/Mexico_City'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Revisa los datos del espacio' });
		}
		const updated = await updateWorkspaceInfo(parsed.data, locals);
		if (updated.slug !== params.orgSlug) {
			throw redirect(303, `/${updated.slug}/settings?panel=workspace`);
		}
		return { ok: true, action: 'updateWorkspace' };
	},

	disconnectChannel: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = parseOrgFormData(
			org.id,
			disconnectChannelSchema,
			{
				organizationId: fd.get('organizationId'),
				channelId: fd.get('channelId')
			},
			{ actionName: 'disconnectChannel', fallbackError: 'Canal inválido' }
		);
		if (!parsed.ok) return parsed.failure;

		const existing = await getChannelById(org.id, parsed.data.channelId, locals);
		if (!existing) {
			return fail(404, { error: 'Canal no encontrado' });
		}

		try {
			await getChannelProvider().disconnectAccount(existing.external_account_id);
		} catch (err) {
			logEvent('error', 'channels.disconnect_failed', {
				organizationId: org.id,
				channelId: parsed.data.channelId,
				error: err
			});
			return fail(502, {
				error: 'No se pudo desconectar el canal. Intenta de nuevo.'
			});
		}

		await disconnectChannel(org.id, parsed.data.channelId, locals);
		return { ok: true, action: 'disconnectChannel' };
	},

	inviteMember: async ({ request, params, locals, url }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = inviteMemberSchema.safeParse({
			organizationId: fd.get('organizationId'),
			email: fd.get('email'),
			role: fd.get('role') ?? 'agent'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}
		const invitation = await createInvitation(
			{
				organizationId: org.id,
				email: parsed.data.email,
				role: parsed.data.role,
				invitedByUserId: user.id,
				invitedByName: user.full_name
			},
			locals
		);
		const emailDelivery = await sendTeamInvitationEmail({
			toEmail: invitation.email,
			organizationName: org.name,
			invitedByName: user.full_name,
			role: invitation.role,
			inviteUrl: `${url.origin}/invite/${invitation.demo_token}`,
			expiresAt: invitation.expires_at
		});
		return { ok: true, action: 'inviteMember', createdInvitation: invitation, emailDelivery };
	},

	resendInvitation: async ({ request, params, locals, url }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const invitationId = String(fd.get('invitationId') ?? '').trim();
		const orgIdField = String(fd.get('organizationId') ?? org.id).trim();
		if (!invitationId || orgIdField !== org.id) {
			return fail(400, { action: 'resendInvitation', error: 'Invitación inválida' });
		}
		try {
			const refreshed = await refreshInvitationToken(
				{
					organizationId: org.id,
					invitationId,
					invitedByName: user.full_name
				},
				locals
			);
			const emailDelivery = await sendTeamInvitationEmail({
				toEmail: refreshed.email,
				organizationName: org.name,
				invitedByName: user.full_name,
				role: refreshed.role,
				inviteUrl: `${url.origin}/invite/${refreshed.demo_token}`,
				expiresAt: refreshed.expires_at
			});
			return {
				ok: true,
				action: 'resendInvitation',
				createdInvitation: refreshed,
				emailDelivery
			};
		} catch (err) {
			return fail(400, {
				action: 'resendInvitation',
				error: err instanceof Error ? err.message : 'No se pudo reenviar la invitación'
			});
		}
	},

	revokeInvitation: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = parseOrgFormData(
			org.id,
			revokeInvitationSchema,
			{
				organizationId: fd.get('organizationId'),
				invitationId: fd.get('invitationId')
			},
			{ actionName: 'revokeInvitation', fallbackError: 'Invitación inválida' }
		);
		if (!parsed.ok) return parsed.failure;
		await revokeInvitation(org.id, parsed.data.invitationId, locals);
		return { ok: true, action: 'revokeInvitation' };
	},

	updateRole: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateMemberRoleSchema.safeParse({
			organizationId: fd.get('organizationId'),
			userId: fd.get('userId'),
			role: fd.get('role')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Rol inválido' });
		}
		try {
			await updateMemberRole(org.id, parsed.data.userId, parsed.data.role, locals);
		} catch (err) {
			return fail(403, {
				error: err instanceof Error ? err.message : 'No tienes permiso para cambiar este rol'
			});
		}
		return { ok: true, action: 'updateRole' };
	},

	resolveRoleRequest: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = parseOrgFormData(
			org.id,
			resolveRoleRequestSchema,
			{
				organizationId: fd.get('organizationId'),
				requestId: fd.get('requestId'),
				approve: fd.get('approve') === 'true'
			},
			{ actionName: 'resolveRoleRequest', fallbackError: 'Solicitud inválida' }
		);
		if (!parsed.ok) return parsed.failure;
		if (locals.authMode === 'supabase') {
			return fail(501, {
				action: 'resolveRoleRequest',
				error:
					'Las solicitudes todavía no están disponibles. Cambia el rol directamente desde Equipo.'
			});
		}
		await resolveRoleChangeRequest(org.id, parsed.data.requestId, parsed.data.approve, locals);
		return { ok: true, action: 'resolveRoleRequest' };
	}
};
