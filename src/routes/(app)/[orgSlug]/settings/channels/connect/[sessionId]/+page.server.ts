import { CHANNEL_ACTIVATION_REQUIRED } from '$lib/constants/plans';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { canOrganizationConnectRealChannels } from '$lib/server/billing/plans';
import {
	cancelChannelConnectSession,
	claimConnectSessionForCompletion,
	completeChannelConnectSession,
	decryptProviderPayload,
	expireChannelConnectSession,
	failChannelConnectSession,
	getChannelConnectSession,
	isConnectSessionExpired,
	revertConnectSessionToPendingSelection,
	type EncryptedProviderPayload
} from '$lib/server/channels/connect-sessions';
import type { SelectedChannelAccount } from '$lib/server/channels/provider';
import { getOAuthStateSecret } from '$lib/server/channels/state';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { requireMemberForAction } from '$lib/server/crm/actions';
import { listWorkspaceChannels, upsertConnectedChannel } from '$lib/server/crm/repository';
import { hasMinRole, type Organization } from '$lib/types/domain';
import { formatPlatformLabel } from '$lib/utils/format';

const selectFacebookPageSchema = z.object({
	organizationId: z.string().min(1),
	pageId: z.string().trim().min(1, 'Selecciona una Página de Facebook').max(120)
});

const selectWhatsAppPhoneSchema = z.object({
	organizationId: z.string().min(1),
	phoneNumberId: z.string().trim().min(1, 'Selecciona un número de WhatsApp').max(120),
	wabaId: z.string().trim().min(1, 'Falta el identificador de cuenta WhatsApp Business').max(120)
});

async function completePendingSelection(params: {
	sessionId: string;
	org: Organization;
	userId: string;
	platform: 'facebook' | 'whatsapp';
	locals: App.Locals;
	completeWithProvider: (payload: EncryptedProviderPayload) => Promise<SelectedChannelAccount>;
	providerFailMessage: string;
}) {
	const session = await getChannelConnectSession(params.sessionId);
	if (
		!session ||
		session.organizationId !== params.org.id ||
		session.userId !== params.userId ||
		session.platform !== params.platform
	) {
		return fail(404, { error: 'Sesión de conexión no encontrada o no autorizada.' });
	}

	if (session.status === 'completed') {
		throw redirect(303, `/${params.org.slug}/settings/channels/connect/${session.id}`);
	}

	if (isConnectSessionExpired(session)) {
		await expireChannelConnectSession(session.id);
		return fail(410, {
			error: 'La sesión de conexión expiró. Inicia el proceso nuevamente.'
		});
	}

	if (!canOrganizationConnectRealChannels(params.org)) {
		return fail(402, {
			error: CHANNEL_ACTIVATION_REQUIRED
		});
	}

	const channels = await listWorkspaceChannels(params.org.id, params.locals);
	const targetChannel = session.targetChannelId
		? channels.find((c) => c.id === session.targetChannelId)
		: undefined;
	const activeCount = channels.filter((c) => c.status === 'active').length;
	const needsNewSlot = !targetChannel || targetChannel.status !== 'active';
	if (needsNewSlot && activeCount >= params.org.channel_slots) {
		return fail(403, {
			error: 'Alcanzaste el límite de canales contratados en este workspace.'
		});
	}

	const claimed = await claimConnectSessionForCompletion({
		sessionId: session.id,
		expectedStatus: 'pending_selection'
	});
	if (!claimed || !claimed.encryptedProviderPayload) {
		return fail(409, {
			error: 'Ya estamos completando esta conexión. Espera un momento o recarga la página.'
		});
	}

	let secret: string;
	try {
		secret = getOAuthStateSecret();
	} catch {
		await revertConnectSessionToPendingSelection(session.id);
		return fail(503, { error: 'Servicio de conexión no disponible temporalmente.' });
	}

	const payload = await decryptProviderPayload(claimed.encryptedProviderPayload, secret);
	if (!payload) {
		await failChannelConnectSession({
			sessionId: session.id,
			errorCode: 'connect_session_invalid'
		});
		return fail(400, { error: 'La sesión de conexión ya no es válida. Inicia de nuevo.' });
	}

	let selected: SelectedChannelAccount;
	try {
		selected = await params.completeWithProvider(payload);
	} catch (err) {
		console.error('[channels/connect/picker] selection failed:', err);
		await revertConnectSessionToPendingSelection(session.id);
		return fail(502, { error: params.providerFailMessage });
	}

	const upsertResult = await upsertConnectedChannel(
		{
			organizationId: params.org.id,
			platform: params.platform,
			externalAccountId: selected.externalAccountId,
			displayName: selected.displayName,
			handleOrPhone: selected.handleOrPhone,
			channelId: session.targetChannelId ?? undefined
		},
		params.locals
	);

	if (!upsertResult.ok) {
		await failChannelConnectSession({
			sessionId: session.id,
			errorCode: upsertResult.code.toLowerCase()
		});
		return fail(409, { error: upsertResult.error });
	}

	await completeChannelConnectSession({
		sessionId: session.id,
		connectedChannelId: upsertResult.channel.id
	});

	throw redirect(303, `/${params.org.slug}/settings/channels/connect/${session.id}`);
}

export const load: PageServerLoad = async ({ parent, params }) => {
	const parentData = await parent();
	if (parentData.accessDenied) {
		return { state: 'invalid' as const };
	}

	if (!hasMinRole(parentData.effectiveRole, 'admin')) {
		return { state: 'forbidden' as const };
	}

	const session = await getChannelConnectSession(params.sessionId);
	if (
		!session ||
		session.organizationId !== parentData.org.id ||
		session.userId !== parentData.user.id
	) {
		return { state: 'invalid' as const };
	}

	if (session.status === 'completed') {
		const connected = parentData.channels.find((c) => c.id === session.connectedChannelId);
		return {
			state: 'completed' as const,
			platform: session.platform,
			channelName: connected?.display_name ?? formatPlatformLabel(session.platform),
			channelHandle: connected?.handle_or_phone ?? ''
		};
	}

	if (isConnectSessionExpired(session)) {
		await expireChannelConnectSession(session.id);
		return {
			state: 'expired' as const,
			platform: session.platform
		};
	}

	if (session.status === 'cancelled' || session.status === 'failed') {
		return {
			state: 'error' as const,
			platform: session.platform,
			errorCode:
				session.errorCode ??
				(session.status === 'cancelled' ? 'oauth_cancelled' : 'connect_session_invalid')
		};
	}

	if (session.status === 'completing') {
		return {
			state: 'completing' as const,
			platform: session.platform
		};
	}

	if (session.status !== 'pending_selection' || !session.encryptedProviderPayload) {
		return { state: 'invalid' as const };
	}

	if (!canOrganizationConnectRealChannels(parentData.org)) {
		return {
			state: 'subscription_required' as const,
			platform: session.platform
		};
	}

	let secret: string;
	try {
		secret = getOAuthStateSecret();
	} catch {
		return {
			state: 'load_error' as const,
			platform: session.platform
		};
	}

	const payload = await decryptProviderPayload(session.encryptedProviderPayload, secret);
	if (!payload) {
		return { state: 'invalid' as const };
	}

	try {
		if (session.platform === 'whatsapp') {
			const { phones } = await getChannelProvider().listPendingWhatsAppPhones({
				profileId: parentData.org.zernio_profile_id,
				tempToken: payload.tempToken,
				connectToken: payload.connectToken
			});

			if (phones.length === 0) {
				return {
					state: 'empty' as const,
					platform: 'whatsapp' as const,
					userDisplayName: payload.userProfile?.name ?? ''
				};
			}

			return {
				state: 'ready' as const,
				sessionId: session.id,
				platform: 'whatsapp' as const,
				isReconnect: Boolean(session.targetChannelId),
				userDisplayName: payload.userProfile?.name ?? '',
				phones
			};
		}

		const { pages, truncated } = await getChannelProvider().listPendingFacebookPages({
			profileId: parentData.org.zernio_profile_id,
			tempToken: payload.tempToken
		});

		if (pages.length === 0) {
			return {
				state: 'empty' as const,
				platform: 'facebook' as const,
				userDisplayName: payload.userProfile?.name ?? ''
			};
		}

		return {
			state: 'ready' as const,
			sessionId: session.id,
			platform: 'facebook' as const,
			isReconnect: Boolean(session.targetChannelId),
			userDisplayName: payload.userProfile?.name ?? '',
			pages,
			truncated
		};
	} catch (err) {
		console.error('[channels/connect/picker] list pending failed:', err);
		return {
			state: 'load_error' as const,
			platform: session.platform === 'whatsapp' ? ('whatsapp' as const) : ('facebook' as const)
		};
	}
};

export const actions: Actions = {
	selectPage: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = selectFacebookPageSchema.safeParse({
			organizationId: fd.get('organizationId'),
			pageId: fd.get('pageId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success
					? 'Workspace inválido'
					: (parsed.error.issues[0]?.message ?? 'Selecciona una Página de Facebook')
			});
		}

		return completePendingSelection({
			sessionId: params.sessionId,
			org,
			userId: user.id,
			platform: 'facebook',
			locals,
			providerFailMessage: 'No pudimos conectar esa Página de Facebook. Intenta de nuevo.',
			completeWithProvider: (payload) =>
				getChannelProvider().selectPendingFacebookPage({
					profileId: org.zernio_profile_id,
					pageId: parsed.data.pageId,
					tempToken: payload.tempToken,
					userProfile: payload.userProfile ?? {},
					scopes: payload.scopes
				})
		});
	},

	selectPhone: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = selectWhatsAppPhoneSchema.safeParse({
			organizationId: fd.get('organizationId'),
			phoneNumberId: fd.get('phoneNumberId'),
			wabaId: fd.get('wabaId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success
					? 'Workspace inválido'
					: (parsed.error.issues[0]?.message ?? 'Selecciona un número de WhatsApp')
			});
		}

		return completePendingSelection({
			sessionId: params.sessionId,
			org,
			userId: user.id,
			platform: 'whatsapp',
			locals,
			providerFailMessage: 'No pudimos conectar ese número de WhatsApp. Intenta de nuevo.',
			completeWithProvider: (payload) =>
				getChannelProvider().selectPendingWhatsAppPhone({
					profileId: org.zernio_profile_id,
					phoneNumberId: parsed.data.phoneNumberId,
					wabaId: parsed.data.wabaId,
					tempToken: payload.tempToken,
					connectToken: payload.connectToken,
					userProfile: payload.userProfile
				})
		});
	},

	cancel: async ({ params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const session = await getChannelConnectSession(params.sessionId);
		if (session && session.organizationId === org.id && session.userId === user.id) {
			await cancelChannelConnectSession(session.id);
		}
		throw redirect(303, `/${org.slug}/settings?panel=canales&error=oauth_cancelled`);
	}
};
