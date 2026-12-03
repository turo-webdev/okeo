import { getUsageSummary } from '$lib/server/billing/plans';
import type { Json } from '$lib/types/database.types';
import {
	type ConnectedChannel,
	type ContactNote,
	type Conversation,
	type KnowledgeDocument,
	type Message,
	type MessageAttachment,
	type Organization,
	type OrganizationMember,
	type PipelineStage
} from '$lib/types/domain';
import { pgGetContactById } from './pipeline';
import {
	buildProfileNameMap,
	buildTimelineEvents,
	formatDayGroup,
	formatDisplayTime,
	isUuid,
	mapAdCampaign,
	mapAiSettings,
	mapChannel,
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapIdentity,
	mapKnowledgeDoc,
	mapMessage,
	mapNoteRow,
	mapPublicComment,
	mapReview,
	mapStage,
	type DbClient,
	type Tables
} from './shared';
import { pgGetLatestUsagePeriod, pgListWorkspaceChannels } from './workspaces';

export async function pgGetInboxPageData(
	supabase: DbClient,
	organizationId: string,
	membersPromise: Promise<OrganizationMember[]>,
	channelsPromise: Promise<ConnectedChannel[]>
) {
	const [
		members,
		channels,
		convsRes,
		contactsRes,
		identitiesRes,
		msgsRes,
		notesRes,
		dealsRes,
		stagesRes,
		commentsRes,
		reviewsRes,
		postsRes,
		campaignsRes,
		kbCountRes
	] = await Promise.all([
		membersPromise,
		channelsPromise,
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('last_message_at', { ascending: false })
			.limit(50),
		supabase
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase.from('contact_identities').select('*').eq('organization_id', organizationId),
		supabase
			.from('messages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.order('id', { ascending: false })
			.limit(100),
		supabase
			.from('contact_notes')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase
			.from('deals')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		supabase
			.from('public_comments')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('reviews')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('content_posts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('ad_campaigns')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('knowledge_documents')
			.select('id', { count: 'exact', head: true })
			.eq('organization_id', organizationId)
	]);

	const profileNames = buildProfileNameMap(members);
	const conversations = (convsRes.data ?? []).map(mapConversation);
	const contacts = (contactsRes.data ?? []).map(mapContact);
	const identities = (identitiesRes.data ?? []).map(mapIdentity);
	const messages = [...(msgsRes.data ?? [])].reverse().map(mapMessage);
	const notes = (notesRes.data ?? []).map((n) => mapNoteRow(n, profileNames));
	const deals = (dealsRes.data ?? []).map(mapDeal);
	const stages = (stagesRes.data ?? []).map(mapStage);
	const comments = (commentsRes.data ?? []).map(mapPublicComment);
	const reviews = (reviewsRes.data ?? []).map(mapReview);
	const posts = (postsRes.data ?? []).map(mapContentPost);
	const campaigns = (campaignsRes.data ?? []).map(mapAdCampaign);
	const timelineEvents = buildTimelineEvents(organizationId, conversations, deals);

	return {
		members,
		channels,
		conversations,
		contacts,
		identities,
		messages,
		notes,
		deals,
		stages,
		timelineEvents,
		comments,
		reviews,
		posts,
		campaigns,
		knowledgeDocsCount: kbCountRes.count ?? 0
	};
}

export async function pgGetConversationAndChannel(
	supabase: DbClient,
	organizationId: string,
	conversationId: string
): Promise<{ conv: Conversation | null; channel: ConnectedChannel | null }> {
	if (!isUuid(organizationId) || !isUuid(conversationId)) {
		return { conv: null, channel: null };
	}
	const { data: convRow } = await supabase
		.from('conversations')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', conversationId)
		.maybeSingle();
	if (!convRow) return { conv: null, channel: null };

	const { data: channelRow } = await supabase
		.from('connected_channels')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', convRow.channel_id)
		.maybeSingle();

	return {
		conv: mapConversation(convRow),
		channel: channelRow ? mapChannel(channelRow) : null
	};
}

export async function pgGetChannelById(
	supabase: DbClient,
	organizationId: string,
	channelId: string
): Promise<ConnectedChannel | null> {
	if (!isUuid(organizationId) || !isUuid(channelId)) return null;
	const { data } = await supabase
		.from('connected_channels')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', channelId)
		.maybeSingle();
	return data ? mapChannel(data) : null;
}

export async function pgGetConversationMessagesPage(
	supabase: DbClient,
	organizationId: string,
	conversationId: string,
	opts: { beforeId?: number; afterId?: number; limit?: number } = {}
): Promise<{
	messages: Message[];
	hasMore: boolean;
	nextBeforeId: number | null;
	nextAfterId?: number | null;
}> {
	const limit = Math.min(100, Math.max(1, opts.limit ?? 40));
	if (!isUuid(organizationId) || !isUuid(conversationId)) {
		return { messages: [], hasMore: false, nextBeforeId: null };
	}

	let q = supabase
		.from('messages')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('conversation_id', conversationId);
	if (opts.beforeId !== undefined) {
		q = q.lt('id', opts.beforeId);
	}
	if (opts.afterId !== undefined) q = q.gt('id', opts.afterId);
	const { data, error } = await q
		.order('id', { ascending: opts.afterId !== undefined })
		.limit(limit + 1);
	if (error) throw new Error('No se pudo cargar el historial. Intenta nuevamente.');
	const rows = data ?? [];
	const hasMore = rows.length > limit;
	const sliced = hasMore ? rows.slice(0, limit) : rows;
	const messages = (opts.afterId !== undefined ? sliced : sliced.reverse()).map(mapMessage);
	return {
		messages,
		hasMore,
		nextBeforeId: opts.afterId === undefined && hasMore ? (messages[0]?.id ?? null) : null,
		...(opts.afterId !== undefined
			? { nextAfterId: hasMore ? (messages.at(-1)?.id ?? null) : null }
			: {})
	};
}

export async function pgGetAiDraftContext(
	supabase: DbClient,
	org: Organization,
	conversationId: string
) {
	if (!isUuid(org.id) || !isUuid(conversationId)) {
		return {
			conv: null,
			contact: null,
			recentMessages: [] as Message[],
			aiSettings: null,
			readyDocs: [] as KnowledgeDocument[],
			openStages: [] as PipelineStage[],
			usageSummary: null
		};
	}

	const [convRes, msgsRes, aiRes, kbRes, stagesRes, usagePeriod, channels] = await Promise.all([
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', org.id)
			.eq('id', conversationId)
			.maybeSingle(),
		supabase
			.from('messages')
			.select('*')
			.eq('organization_id', org.id)
			.eq('conversation_id', conversationId)
			.order('id', { ascending: false })
			.limit(15),
		supabase.from('ai_settings').select('*').eq('organization_id', org.id).maybeSingle(),
		supabase
			.from('knowledge_documents')
			.select('*')
			.eq('organization_id', org.id)
			.eq('status', 'ready')
			.order('created_at', { ascending: false })
			.limit(5),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', org.id)
			.eq('is_terminal', false)
			.order('position', { ascending: true }),
		pgGetLatestUsagePeriod(supabase, org.id),
		pgListWorkspaceChannels(supabase, org.id)
	]);

	const conv = convRes.data ? mapConversation(convRes.data) : null;
	const contact = conv ? await pgGetContactById(supabase, org.id, conv.contact_id) : null;
	const activeChannelsCount = channels.filter((c) => c.status === 'active').length;
	const usageSummary = usagePeriod ? getUsageSummary(org, usagePeriod, activeChannelsCount) : null;

	return {
		conv,
		contact,
		recentMessages: [...(msgsRes.data ?? [])].reverse().map(mapMessage),
		aiSettings: aiRes.data ? mapAiSettings(aiRes.data) : null,
		readyDocs: (kbRes.data ?? []).map(mapKnowledgeDoc),
		openStages: (stagesRes.data ?? []).map(mapStage),
		usageSummary
	};
}

export async function pgSendManualMessage(
	supabase: DbClient,
	params: {
		organizationId: string;
		conversationId: string;
		userId: string;
		body: string;
		attachments?: MessageAttachment[];
		retryMessageId?: number;
		externalMessageId?: string;
		status?: 'delivered' | 'failed';
		errorCode?: string | null;
		errorDetail?: string | null;
		preparedConversation?: Pick<Conversation, 'id' | 'organization_id' | 'channel_id'>;
	},
	verifiedSenderName?: string
): Promise<Message> {
	if (
		params.preparedConversation &&
		(params.preparedConversation.id !== params.conversationId ||
			params.preparedConversation.organization_id !== params.organizationId)
	) {
		throw new Error('Contexto de envío inválido para esta organización');
	}
	const conv =
		params.preparedConversation ??
		(
			await supabase
				.from('conversations')
				.select('id, channel_id')
				.eq('id', params.conversationId)
				.eq('organization_id', params.organizationId)
				.maybeSingle()
		).data;
	if (!conv) throw new Error('Conversación no encontrada en esta organización');

	const profileRow = verifiedSenderName
		? { full_name: verifiedSenderName }
		: (await supabase.from('profiles').select('full_name').eq('id', params.userId).maybeSingle())
				.data;
	const senderLabel = `Tú · ${profileRow?.full_name || 'Equipo'}`;
	const nowIso = new Date().toISOString();
	const finalStatus = params.status ?? 'delivered';
	const attachments = params.attachments ?? [];

	let msgRow: Tables['messages']['Row'] | null = null;
	if (params.retryMessageId) {
		const { data: updated } = await supabase
			.from('messages')
			.update({
				body: params.body,
				...(attachments.length > 0
					? { attachments: attachments as unknown as NonNullable<Json> }
					: {}),
				external_message_id: params.externalMessageId ?? undefined,
				status: finalStatus,
				error_code: finalStatus === 'failed' ? (params.errorCode ?? 'SEND_FAILED') : null,
				error_detail: finalStatus === 'failed' ? (params.errorDetail ?? 'Error de envío') : null
			})
			.eq('id', params.retryMessageId)
			.eq('conversation_id', conv.id)
			.eq('organization_id', params.organizationId)
			.select('*')
			.maybeSingle();
		msgRow = updated;
	}

	if (!msgRow) {
		const { data: inserted, error } = await supabase
			.from('messages')
			.insert({
				organization_id: params.organizationId,
				conversation_id: conv.id,
				channel_id: conv.channel_id,
				external_message_id: params.externalMessageId ?? null,
				direction: 'outbound',
				sender_type: 'agent',
				sender_user_id: params.userId,
				sender_label: senderLabel,
				body: params.body,
				attachments: attachments as unknown as NonNullable<Json>,
				status: finalStatus,
				error_code: finalStatus === 'failed' ? (params.errorCode ?? 'SEND_FAILED') : null,
				error_detail: finalStatus === 'failed' ? (params.errorDetail ?? 'Error de envío') : null
			})
			.select('*')
			.single();
		if (error || !inserted) {
			throw new Error(error?.message ?? 'No se pudo guardar el mensaje');
		}
		msgRow = inserted;
	}

	const firstAtt = attachments[0];
	const attLabel =
		firstAtt?.kind === 'image' ? 'Imagen' : firstAtt?.kind === 'audio' ? 'Audio' : 'Archivo';
	const previewText = params.body.trim()
		? `Tú: ${params.body.trim()}`
		: firstAtt
			? `Tú: [${attLabel}] ${firstAtt.file_name}`
			: 'Tú: [Mensaje]';

	await supabase
		.from('conversations')
		.update({
			ai_paused: true,
			ai_paused_at: nowIso,
			ai_pause_source: 'manual_human',
			last_human_reply_at: nowIso,
			ai_handoff_reason: 'Intervención humana en Inbox',
			ai_reply_count: 0,
			ai_consecutive_repair_count: 0,
			needs_reply: false,
			unread_count: 0,
			last_message_preview: previewText,
			last_message_at: nowIso
		})
		.eq('id', conv.id)
		.eq('organization_id', params.organizationId);

	return mapMessage(msgRow);
}

export async function pgAddInternalNote(
	supabase: DbClient,
	params: {
		organizationId: string;
		contactId: string;
		conversationId: string | null;
		userId: string;
		body: string;
	}
): Promise<ContactNote> {
	const { data: row, error } = await supabase
		.from('contact_notes')
		.insert({
			organization_id: params.organizationId,
			contact_id: params.contactId,
			conversation_id: params.conversationId,
			author_user_id: params.userId,
			body: params.body
		})
		.select('*')
		.single();
	if (error || !row) throw new Error(error?.message ?? 'No se pudo guardar la nota');

	const { data: profileRow } = await supabase
		.from('profiles')
		.select('full_name')
		.eq('id', params.userId)
		.maybeSingle();

	return {
		id: row.id,
		organization_id: row.organization_id,
		contact_id: row.contact_id,
		conversation_id: row.conversation_id,
		author_user_id: row.author_user_id ?? params.userId,
		author_name: profileRow?.full_name || 'Equipo',
		body: row.body,
		created_at: row.created_at,
		display_time: `${formatDayGroup(row.created_at)}, ${formatDisplayTime(row.created_at)}`
	};
}

export async function pgUpdateConversationState(
	supabase: DbClient,
	params: {
		organizationId: string;
		conversationId: string;
		assignedTo?: string | null;
		status?: 'open' | 'pending' | 'closed';
		aiPaused?: boolean;
	}
): Promise<Conversation> {
	const patch: Tables['conversations']['Update'] = {};
	if (params.assignedTo !== undefined) patch.assigned_to = params.assignedTo;
	if (params.status !== undefined) {
		patch.status = params.status;
		if (params.status === 'closed') {
			patch.unread_count = 0;
			patch.needs_reply = false;
		}
	}
	if (params.aiPaused !== undefined) {
		patch.ai_paused = params.aiPaused;
		if (params.aiPaused) {
			patch.ai_paused_at = new Date().toISOString();
			patch.ai_pause_source = 'manual_human';
		} else {
			patch.ai_paused_at = null;
			patch.ai_pause_source = null;
			patch.ai_reply_count = 0;
			patch.ai_consecutive_repair_count = 0;
			patch.ai_handoff_reason = null;
		}
	}

	const { data, error } = await supabase
		.from('conversations')
		.update(patch)
		.eq('id', params.conversationId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Conversación no encontrada');
	return mapConversation(data);
}
