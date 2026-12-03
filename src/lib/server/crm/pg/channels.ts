import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { Database, Json } from '$lib/types/database.types';
import {
	type ConnectedChannel,
	type Platform
} from '$lib/types/domain';
import {
	mapChannel,
	requireAdminDb,
	type DbClient,
	type Tables
} from './shared';

export async function pgDisconnectChannel(
	supabase: DbClient,
	organizationId: string,
	channelId: string
): Promise<ConnectedChannel> {
	const { data, error } = await supabase
		.from('connected_channels')
		.update({ status: 'disconnected' })
		.eq('id', channelId)
		.eq('organization_id', organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Canal no encontrado');
	return mapChannel(data);
}

export async function pgFindChannelByExternalAccountId(
	externalAccountId: string
): Promise<ConnectedChannel | null> {
	const admin = getSupabaseAdminClient();
	if (!admin || !externalAccountId) return null;
	const { data } = await admin
		.from('connected_channels')
		.select('*')
		.eq('provider', 'zernio')
		.eq('external_account_id', externalAccountId)
		.maybeSingle();
	return data ? mapChannel(data) : null;
}

export async function pgUpsertConnectedChannel(params: {
	organizationId: string;
	platform: Platform;
	externalAccountId: string;
	displayName: string;
	handleOrPhone: string;
	channelId?: string;
}): Promise<
	| { ok: true; channel: ConnectedChannel }
	| { ok: false; code: 'ACCOUNT_IN_OTHER_ORG' | 'CHANNEL_SLOTS_FULL'; error: string }
> {
	const admin = requireAdminDb();

	const { data: orgRow } = await admin
		.from('organizations')
		.select('id, channel_slots')
		.eq('id', params.organizationId)
		.maybeSingle();
	if (!orgRow) throw new Error('Organización no encontrada');

	const { data: collision } = await admin
		.from('connected_channels')
		.select('id, organization_id')
		.eq('provider', 'zernio')
		.eq('external_account_id', params.externalAccountId)
		.neq('organization_id', params.organizationId)
		.maybeSingle();
	if (collision) {
		return {
			ok: false,
			code: 'ACCOUNT_IN_OTHER_ORG',
			error: 'Esta cuenta social ya está conectada en otro workspace de Okeo.'
		};
	}

	const { data: orgChannels } = await admin
		.from('connected_channels')
		.select('*')
		.eq('organization_id', params.organizationId);

	const activeCount = (orgChannels ?? []).filter((c) => c.status === 'active').length;
	const existing =
		(params.channelId
			? (orgChannels ?? []).find((c) => c.id === params.channelId)
			: undefined) ??
		(orgChannels ?? []).find((c) => c.external_account_id === params.externalAccountId);

	if (existing) {
		if (existing.status !== 'active' && activeCount >= orgRow.channel_slots) {
			return {
				ok: false,
				code: 'CHANNEL_SLOTS_FULL',
				error: 'Alcanzaste el límite de canales contratados en este workspace.'
			};
		}
		const { data: updated, error } = await admin
			.from('connected_channels')
			.update({
				platform: params.platform,
				external_account_id: params.externalAccountId,
				display_name: params.displayName,
				handle_or_phone: params.handleOrPhone,
				status: 'active'
			})
			.eq('id', existing.id)
			.eq('organization_id', params.organizationId)
			.select('*')
			.single();
		if (error || !updated) throw new Error(error?.message ?? 'Error al reconectar canal');
		return { ok: true, channel: mapChannel(updated) };
	}

	if (activeCount >= orgRow.channel_slots) {
		return {
			ok: false,
			code: 'CHANNEL_SLOTS_FULL',
			error: 'Alcanzaste el límite de canales contratados en este workspace.'
		};
	}

	const { data: inserted, error } = await admin
		.from('connected_channels')
		.insert({
			organization_id: params.organizationId,
			provider: 'zernio',
			platform: params.platform,
			external_account_id: params.externalAccountId,
			display_name: params.displayName,
			handle_or_phone: params.handleOrPhone,
			status: 'active',
			metadata: {}
		})
		.select('*')
		.single();
	if (error || !inserted) throw new Error(error?.message ?? 'Error al guardar canal conectado');
	return { ok: true, channel: mapChannel(inserted) };
}

async function resolveOrCreateWebhookConversationPg(
	admin: DbClient,
	params: {
		channel: ConnectedChannel;
		externalThreadId?: string;
		senderExternalId?: string;
		senderName?: string;
		senderHandle?: string;
	}
): Promise<{ conv: Tables['conversations']['Row']; contactName: string }> {
	const { channel } = params;
	const orgId = channel.organization_id;

	if (params.externalThreadId) {
		const { data: byThread } = await admin
			.from('conversations')
			.select('*')
			.eq('organization_id', orgId)
			.eq('channel_id', channel.id)
			.eq('external_thread_id', params.externalThreadId)
			.maybeSingle();
		if (byThread) {
			const { data: ct } = await admin
				.from('contacts')
				.select('name')
				.eq('id', byThread.contact_id)
				.maybeSingle();
			return { conv: byThread, contactName: ct?.name ?? 'Contacto' };
		}
	}

	let contactId: string | null = null;
	let contactName = params.senderName?.trim() || params.senderHandle?.trim() || 'Contacto nuevo';

	if (params.senderExternalId) {
		const { data: identity } = await admin
			.from('contact_identities')
			.select('contact_id')
			.eq('organization_id', orgId)
			.eq('platform', channel.platform)
			.eq('external_user_id', params.senderExternalId)
			.maybeSingle();
		if (identity) {
			contactId = identity.contact_id;
			const { data: ct } = await admin
				.from('contacts')
				.select('name')
				.eq('id', contactId)
				.maybeSingle();
			if (ct?.name) contactName = ct.name;
		}
	}

	if (!contactId) {
		const { data: createdContact, error: ctError } = await admin
			.from('contacts')
			.insert({
				organization_id: orgId,
				name: contactName,
				phone: channel.platform === 'whatsapp' && params.senderHandle ? params.senderHandle : null,
				lead_score: 0,
				ai_intent_label: 'Mensaje entrante',
				next_step_title: 'Responder conversación',
				next_step_at: new Date().toISOString()
			})
			.select('id, name')
			.single();
		if (ctError || !createdContact) {
			throw new Error(ctError?.message ?? 'No se pudo crear contacto desde webhook');
		}
		contactId = createdContact.id;
		contactName = createdContact.name;

		if (params.senderExternalId || params.senderHandle) {
			await admin.from('contact_identities').insert({
				organization_id: orgId,
				contact_id: contactId,
				platform: channel.platform,
				external_user_id: params.senderExternalId ?? params.senderHandle ?? contactId,
				username_or_phone: params.senderHandle ?? params.senderName ?? contactId
			});
		}
	}

	const threadId = params.externalThreadId ?? `thr_${channel.id}_${Date.now()}`;
	const { data: existingConv, error: existingConvError } = await admin
		.from('conversations')
		.select('*')
		.eq('channel_id', channel.id)
		.eq('external_thread_id', threadId)
		.maybeSingle();

	if (existingConvError) {
		throw new Error(existingConvError.message ?? 'No se pudo consultar conversación desde webhook');
	}
	if (existingConv) {
		return { conv: existingConv, contactName };
	}

	const nowIso = new Date().toISOString();
	const { data: convRow, error: convError } = await admin
		.from('conversations')
		.insert({
			organization_id: orgId,
			channel_id: channel.id,
			contact_id: contactId,
			external_thread_id: threadId,
			platform: channel.platform,
			status: 'open',
			needs_reply: true,
			ai_paused: false,
			last_inbound_at: nowIso,
			last_message_at: nowIso
		})
		.select('*')
		.single();

	if (convError?.code === '23505') {
		const { data: racedConv, error: racedError } = await admin
			.from('conversations')
			.select('*')
			.eq('channel_id', channel.id)
			.eq('external_thread_id', threadId)
			.single();
		if (racedError || !racedConv) {
			throw new Error(racedError?.message ?? 'No se pudo resolver conversación concurrente');
		}
		return { conv: racedConv, contactName };
	}

	if (convError || !convRow) {
		throw new Error(convError?.message ?? 'No se pudo crear conversación desde webhook');
	}

	return { conv: convRow, contactName };
}

export async function pgTryClaimZernioWebhookEvent(
	eventId: string,
	eventType: string
): Promise<boolean> {
	const cleanId = eventId.trim();
	if (!cleanId) return true;

	const admin = requireAdminDb();
	const { error } = await admin.from('zernio_webhook_events').insert({
		event_id: cleanId,
		event_type: eventType.trim() || 'unknown'
	});

	if (!error) return true;
	if (error.code === '23505') {
		return false;
	}
	throw new Error(`Error registrando evento webhook Zernio: ${error.message}`);
}

export async function pgReleaseZernioWebhookEvent(eventId: string): Promise<void> {
	const cleanId = eventId.trim();
	if (!cleanId) return;

	const admin = requireAdminDb();
	await admin.from('zernio_webhook_events').delete().eq('event_id', cleanId);
}

export async function pgIngestInboundWebhookMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): Promise<{
	organizationId: string;
	conversationId: string;
	messageId: number;
	deduplicated: boolean;
} | null> {
	const admin = requireAdminDb();
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	if (params.externalMessageId) {
		const { data: duplicate } = await admin
			.from('messages')
			.select('id, organization_id, conversation_id')
			.eq('channel_id', channel.id)
			.eq('external_message_id', params.externalMessageId)
			.maybeSingle();
		if (duplicate) {
			return {
				organizationId: duplicate.organization_id,
				conversationId: duplicate.conversation_id,
				messageId: duplicate.id,
				deduplicated: true
			};
		}
	}

	const { conv, contactName } = await resolveOrCreateWebhookConversationPg(admin, {
		channel,
		externalThreadId: params.externalThreadId,
		senderExternalId: params.senderExternalId,
		senderName: params.senderName,
		senderHandle: params.senderHandle
	});

	const nowIso = new Date().toISOString();
	const bodyText = params.body.trim() || '[Mensaje]';

	const { data: msgRow, error } = await admin
		.from('messages')
		.insert({
			organization_id: channel.organization_id,
			conversation_id: conv.id,
			channel_id: channel.id,
			external_message_id: params.externalMessageId ?? null,
			direction: 'inbound',
			sender_type: 'contact',
			sender_user_id: null,
			sender_label: params.senderName?.trim() || contactName,
			body: bodyText,
			attachments: [],
			status: 'delivered'
		})
		.select('id')
		.single();

	if (error) {
		if (error.code === '23505' && params.externalMessageId) {
			const { data: raced } = await admin
				.from('messages')
				.select('id, organization_id, conversation_id')
				.eq('channel_id', channel.id)
				.eq('external_message_id', params.externalMessageId)
				.maybeSingle();
			if (raced) {
				return {
					organizationId: raced.organization_id,
					conversationId: raced.conversation_id,
					messageId: raced.id,
					deduplicated: true
				};
			}
		}
		throw new Error(error.message ?? 'Error al guardar mensaje entrante');
	}
	if (!msgRow) {
		throw new Error('Error al guardar mensaje entrante');
	}

	await admin
		.from('conversations')
		.update({
			last_inbound_at: nowIso,
			last_message_at: nowIso,
			last_message_preview: bodyText,
			needs_reply: true,
			followup_sent_at: null,
			unread_count: conv.unread_count + 1,
			status: conv.status === 'closed' ? 'open' : conv.status
		})
		.eq('id', conv.id)
		.eq('organization_id', channel.organization_id);

	return {
		organizationId: channel.organization_id,
		conversationId: conv.id,
		messageId: msgRow.id,
		deduplicated: false
	};
}

export async function pgIngestExternalEchoMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): Promise<boolean> {
	const admin = requireAdminDb();
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	if (params.externalMessageId) {
		const { data: existing } = await admin
			.from('messages')
			.select('id')
			.eq('channel_id', channel.id)
			.eq('external_message_id', params.externalMessageId)
			.maybeSingle();
		if (existing) return true;
	}

	const { conv } = await resolveOrCreateWebhookConversationPg(admin, {
		channel,
		externalThreadId: params.externalThreadId,
		senderExternalId: params.senderExternalId,
		senderName: params.senderName,
		senderHandle: params.senderHandle
	});

	const nowIso = new Date().toISOString();
	const bodyText = params.body.trim() || '[Mensaje saliente]';

	await admin.from('messages').insert({
		organization_id: channel.organization_id,
		conversation_id: conv.id,
		channel_id: channel.id,
		external_message_id: params.externalMessageId ?? null,
		direction: 'outbound',
		sender_type: 'external_human',
		sender_user_id: null,
		sender_label: 'App externa',
		body: bodyText,
		attachments: [],
		status: 'sent'
	});

	await admin
		.from('conversations')
		.update({
			ai_paused: true,
			ai_paused_at: nowIso,
			ai_pause_source: 'external_human',
			last_human_reply_at: nowIso,
			ai_handoff_reason: 'Respuesta manual desde app externa',
			ai_reply_count: 0,
			ai_consecutive_repair_count: 0,
			needs_reply: false,
			unread_count: 0,
			last_message_preview: `Externo: ${bodyText}`,
			last_message_at: nowIso
		})
		.eq('id', conv.id)
		.eq('organization_id', channel.organization_id);

	return true;
}

export async function pgUpdateMessageDeliveryStatus(params: {
	externalAccountId: string;
	externalMessageId: string;
	status: 'delivered' | 'read' | 'failed';
	errorCode?: string;
	errorDetail?: string;
}): Promise<boolean> {
	if (!params.externalMessageId) return false;
	const admin = requireAdminDb();
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	const { data: msg } = await admin
		.from('messages')
		.select('id, status')
		.eq('channel_id', channel.id)
		.eq('external_message_id', params.externalMessageId)
		.maybeSingle();
	if (!msg) return false;

	if (msg.status === 'read' && params.status === 'delivered') {
		return true;
	}

	await admin
		.from('messages')
		.update({
			status: params.status,
			error_code: params.status === 'failed' ? (params.errorCode ?? 'DELIVERY_FAILED') : null,
			error_detail:
				params.status === 'failed'
					? (params.errorDetail ?? 'No se pudo entregar el mensaje en el canal.')
					: null
		})
		.eq('id', msg.id);

	return true;
}

export async function pgMarkChannelDisconnectedByExternalId(params: {
	externalAccountId: string;
	reason?: string;
	disconnectionType?: string;
	gracePeriodEndsAt?: string;
}): Promise<ConnectedChannel | null> {
	const admin = requireAdminDb();
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	const nextMetadata = {
		...channel.metadata,
		...(params.disconnectionType ? { disconnection_type: params.disconnectionType } : {}),
		...(params.reason ? { disconnection_reason: params.reason } : {}),
		...(params.gracePeriodEndsAt ? { grace_period_ends_at: params.gracePeriodEndsAt } : {})
	};

	const { data: updated } = await admin
		.from('connected_channels')
		.update({
			status: 'disconnected',
			metadata: nextMetadata as Database['public']['Tables']['connected_channels']['Update']['metadata']
		})
		.eq('id', channel.id)
		.select('*')
		.single();

	return updated ? mapChannel(updated) : channel;
}
