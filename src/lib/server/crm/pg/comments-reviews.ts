import { mapWithConcurrency } from '$lib/server/concurrency';
import { pgFindChannelByExternalAccountId } from './channels';
import {
	type CommentPlatform,
	type Contact,
	type Conversation,
	type Message,
	type PublicComment,
	type Review
} from '$lib/types/domain';
import {
	isUuid,
	mapContact,
	mapConversation,
	mapMessage,
	mapPublicComment,
	mapReview,
	requireAdminDb,
	type DbClient,
	type Tables
} from './shared';

export async function pgReplyToPublicComment(
	supabase: DbClient,
	params: {
		organizationId: string;
		commentId: string;
		replyText: string;
		replyStatus?: PublicComment['public_reply_status'];
	}
): Promise<PublicComment> {
	const { data: existing, error: findErr } = await supabase
		.from('public_comments')
		.select('*')
		.eq('id', params.commentId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (findErr || !existing) throw new Error('Comentario no encontrado');

	const nowIso = new Date().toISOString();
	const replyStatus = params.replyStatus ?? 'published';
	const { data, error } = await supabase
		.from('public_comments')
		.update({
			public_reply: params.replyText,
			public_reply_status: replyStatus,
			public_replied_at: nowIso,
			updated_at: nowIso
		})
		.eq('id', params.commentId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo responder el comentario');
	return mapPublicComment(data);
}

export async function pgResolvePublicComment(
	supabase: DbClient,
	params: {
		organizationId: string;
		commentId: string;
		status: PublicComment['status'];
	}
): Promise<PublicComment> {
	const { data, error } = await supabase
		.from('public_comments')
		.update({
			status: params.status,
			updated_at: new Date().toISOString()
		})
		.eq('id', params.commentId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Comentario no encontrado');
	return mapPublicComment(data);
}

export async function pgSendDmFromComment(
	supabase: DbClient,
	params: {
		organizationId: string;
		commentId: string;
		userId: string;
		userName: string;
		messageBody: string;
		externalMessageId?: string | null;
		messageStatus?: Message['status'];
	}
): Promise<{
	comment: PublicComment;
	conversation: Conversation;
	message: Message;
	contact: Contact;
}> {
	const { data: commentRow, error: commentErr } = await supabase
		.from('public_comments')
		.select('*')
		.eq('id', params.commentId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (commentErr || !commentRow) throw new Error('Comentario no encontrado');

	const nowIso = new Date().toISOString();
	let contactRow: Tables['contacts']['Row'] | null = null;

	if (commentRow.contact_id) {
		const { data } = await supabase
			.from('contacts')
			.select('*')
			.eq('id', commentRow.contact_id)
			.eq('organization_id', params.organizationId)
			.maybeSingle();
		contactRow = data;
	}

	if (!contactRow) {
		const { data: createdContact, error: contactErr } = await supabase
			.from('contacts')
			.insert({
				organization_id: params.organizationId,
				name: commentRow.author_name,
				company: '',
				role_title: '',
				owner_user_id: isUuid(params.userId) ? params.userId : null,
				tags: ['Comentario'],
				lead_score: 55,
				lead_summary: `Contacto creado desde comentario en ${commentRow.platform}.`,
				ai_intent_label: 'Explorando',
				next_step_title: 'Seguimiento DM'
			})
			.select('*')
			.single();
		if (contactErr || !createdContact) {
			throw new Error(contactErr?.message ?? 'No se pudo crear el contacto');
		}
		contactRow = createdContact;

		if (commentRow.author_handle) {
			await supabase.from('contact_identities').insert({
				organization_id: params.organizationId,
				contact_id: contactRow.id,
				platform: commentRow.platform,
				external_user_id: `${commentRow.platform}_${commentRow.author_handle.replace(/^@/, '')}`,
				username_or_phone: commentRow.author_handle
			});
		}
	}

	let channelId = commentRow.channel_id;
	if (channelId) {
		const { data: ch } = await supabase
			.from('connected_channels')
			.select('id')
			.eq('id', channelId)
			.eq('organization_id', params.organizationId)
			.maybeSingle();
		if (!ch) channelId = null;
	}
	if (!channelId) {
		const { data: platCh } = await supabase
			.from('connected_channels')
			.select('id')
			.eq('organization_id', params.organizationId)
			.eq('platform', commentRow.platform)
			.limit(1)
			.maybeSingle();
		channelId = platCh?.id ?? null;
	}
	if (!channelId) {
		const { data: anyCh } = await supabase
			.from('connected_channels')
			.select('id')
			.eq('organization_id', params.organizationId)
			.limit(1)
			.maybeSingle();
		channelId = anyCh?.id ?? null;
	}
	if (!channelId) throw new Error('No hay canal conectado para enviar DM');

	let convRow: Tables['conversations']['Row'] | null = null;
	if (commentRow.dm_conversation_id) {
		const { data } = await supabase
			.from('conversations')
			.select('*')
			.eq('id', commentRow.dm_conversation_id)
			.eq('organization_id', params.organizationId)
			.maybeSingle();
		convRow = data;
	}

	if (!convRow) {
		let postTitle: string | null = null;
		if (commentRow.post_id) {
			const { data: postRow } = await supabase
				.from('content_posts')
				.select('title')
				.eq('id', commentRow.post_id)
				.eq('organization_id', params.organizationId)
				.maybeSingle();
			postTitle = postRow?.title ?? null;
		}
		const { data: createdConv, error: convErr } = await supabase
			.from('conversations')
			.insert({
				organization_id: params.organizationId,
				channel_id: channelId,
				contact_id: contactRow.id,
				external_thread_id: `thr_cmt_${commentRow.id}`,
				platform: commentRow.platform,
				status: 'open',
				assigned_to: isUuid(params.userId) ? params.userId : null,
				needs_reply: false,
				ai_paused: true,
				ai_handoff_reason: 'DM iniciado desde comentario',
				last_inbound_at: nowIso,
				last_message_preview: params.messageBody.slice(0, 140),
				last_message_at: nowIso,
				unread_count: 0,
				source_post_id: commentRow.post_id,
				source_comment_id: commentRow.id,
				origin_type: 'comment',
				origin_label: postTitle
					? `Comentario en «${postTitle}»`
					: `Comentario de ${commentRow.author_handle || commentRow.author_name}`
			})
			.select('*')
			.single();
		if (convErr || !createdConv) {
			throw new Error(convErr?.message ?? 'No se pudo iniciar la conversación');
		}
		convRow = createdConv;
	} else {
		const { data: updatedConv, error: convErr } = await supabase
			.from('conversations')
			.update({
				ai_paused: true,
				needs_reply: false,
				last_message_preview: params.messageBody.slice(0, 140),
				last_message_at: nowIso,
				updated_at: nowIso
			})
			.eq('id', convRow.id)
			.eq('organization_id', params.organizationId)
			.select('*')
			.single();
		if (convErr || !updatedConv) {
			throw new Error(convErr?.message ?? 'No se pudo actualizar la conversación');
		}
		convRow = updatedConv;
	}

	const { data: updatedComment, error: updCmtErr } = await supabase
		.from('public_comments')
		.update({
			contact_id: contactRow.id,
			dm_conversation_id: convRow.id,
			updated_at: nowIso
		})
		.eq('id', commentRow.id)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (updCmtErr || !updatedComment) {
		throw new Error(updCmtErr?.message ?? 'No se pudo vincular el comentario');
	}

	const { data: msgRow, error: msgErr } = await supabase
		.from('messages')
		.insert({
			organization_id: params.organizationId,
			conversation_id: convRow.id,
			channel_id: channelId,
			external_message_id: params.externalMessageId ?? null,
			direction: 'outbound',
			sender_type: 'agent',
			sender_user_id: isUuid(params.userId) ? params.userId : null,
			sender_label: params.userName,
			body: params.messageBody,
			attachments: [],
			status: params.messageStatus ?? 'sent'
		})
		.select('*')
		.single();
	if (msgErr || !msgRow) {
		throw new Error(msgErr?.message ?? 'No se pudo guardar el mensaje enviado');
	}

	return {
		comment: mapPublicComment(updatedComment),
		conversation: mapConversation(convRow),
		message: mapMessage(msgRow),
		contact: mapContact(contactRow)
	};
}

export async function pgReplyToReview(
	supabase: DbClient,
	params: {
		organizationId: string;
		reviewId: string;
		userId: string;
		replyText: string;
		replyStatus?: Review['reply_status'];
	}
): Promise<Review> {
	const { data: existing, error: findErr } = await supabase
		.from('reviews')
		.select('*')
		.eq('id', params.reviewId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (findErr || !existing) throw new Error('Reseña no encontrada');

	const nowIso = new Date().toISOString();
	const replyStatus = params.replyStatus ?? 'published';
	const { data, error } = await supabase
		.from('reviews')
		.update({
			public_reply: params.replyText,
			reply_status: replyStatus,
			replied_at: nowIso,
			replied_by: isUuid(params.userId) ? params.userId : null,
			updated_at: nowIso
		})
		.eq('id', params.reviewId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo guardar la respuesta');
	return mapReview(data);
}

export async function pgGetPublicCommentById(
	supabase: DbClient,
	organizationId: string,
	commentId: string
): Promise<PublicComment | null> {
	const { data, error } = await supabase
		.from('public_comments')
		.select('*')
		.eq('id', commentId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (error || !data) return null;
	return mapPublicComment(data);
}

export async function pgGetReviewById(
	supabase: DbClient,
	organizationId: string,
	reviewId: string
): Promise<Review | null> {
	const { data, error } = await supabase
		.from('reviews')
		.select('*')
		.eq('id', reviewId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (error || !data) return null;
	return mapReview(data);
}

export async function pgIngestInboundComment(params: {
	externalAccountId: string;
	externalCommentId: string;
	externalPostId?: string;
	platform: CommentPlatform;
	authorName: string;
	authorHandle: string;
	body: string;
}): Promise<{ id: string; organizationId: string; deduplicated: boolean } | null> {
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	const admin = requireAdminDb();
	const { data: existing } = await admin
		.from('public_comments')
		.select('id')
		.eq('organization_id', channel.organization_id)
		.eq('external_comment_id', params.externalCommentId)
		.maybeSingle();
	if (existing) {
		return { id: existing.id, organizationId: channel.organization_id, deduplicated: true };
	}

	let postId: string | null = null;
	if (params.externalPostId) {
		const { data: linkedPost } = await admin
			.from('content_posts')
			.select('id')
			.eq('organization_id', channel.organization_id)
			.eq('external_post_id', params.externalPostId)
			.limit(1)
			.maybeSingle();
		postId = linkedPost?.id ?? null;
	}

	const { data: inserted, error } = await admin
		.from('public_comments')
		.insert({
			organization_id: channel.organization_id,
			channel_id: channel.id,
			post_id: postId,
			external_comment_id: params.externalCommentId,
			external_post_id: params.externalPostId ?? null,
			platform: params.platform,
			author_name: params.authorName.trim() || 'Cliente',
			author_handle: params.authorHandle.trim(),
			body: params.body,
			public_reply_status: 'none',
			status: 'open',
			is_demo: false
		})
		.select('id')
		.single();
	if (error || !inserted) return null;
	return { id: inserted.id, organizationId: channel.organization_id, deduplicated: false };
}

export async function pgIngestInboundReview(params: {
	externalAccountId: string;
	externalReviewId: string;
	providerPlatform: 'google' | 'facebook';
	authorName: string;
	rating: number;
	body: string;
}): Promise<{ id: string; organizationId: string; deduplicated: boolean } | null> {
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	const admin = requireAdminDb();
	const { data: existing } = await admin
		.from('reviews')
		.select('id')
		.eq('organization_id', channel.organization_id)
		.eq('external_review_id', params.externalReviewId)
		.maybeSingle();
	if (existing) {
		return { id: existing.id, organizationId: channel.organization_id, deduplicated: true };
	}

	const { data: inserted, error } = await admin
		.from('reviews')
		.insert({
			organization_id: channel.organization_id,
			channel_id: channel.id,
			external_review_id: params.externalReviewId,
			provider_platform: params.providerPlatform,
			author_name: params.authorName.trim() || 'Cliente',
			rating: Math.min(5, Math.max(1, Math.round(params.rating))),
			body: params.body,
			reply_status: 'unanswered',
			is_demo: false
		})
		.select('id')
		.single();
	if (error || !inserted) return null;
	return { id: inserted.id, organizationId: channel.organization_id, deduplicated: false };
}

export async function pgUpsertSyncedComments(
	supabase: DbClient,
	organizationId: string,
	comments: Array<{
		externalCommentId: string;
		externalPostId: string;
		externalAccountId: string;
		platform: CommentPlatform;
		authorName: string;
		authorHandle: string;
		body: string;
		createdAt: string;
	}>
): Promise<number> {
	if (comments.length === 0) return 0;
	const { data: channels } = await supabase
		.from('connected_channels')
		.select('id, external_account_id')
		.eq('organization_id', organizationId);
	const channelByExt = new Map<string, string>();
	for (const ch of channels ?? []) {
		channelByExt.set(ch.external_account_id, ch.id);
	}

	const { data: posts } = await supabase
		.from('content_posts')
		.select('id, external_post_id')
		.eq('organization_id', organizationId)
		.not('external_post_id', 'is', null);
	const postByExt = new Map<string, string>();
	for (const p of posts ?? []) {
		if (p.external_post_id) postByExt.set(p.external_post_id, p.id);
	}

	const dedupedComments = Array.from(
		new Map(comments.map((item) => [item.externalCommentId, item])).values()
	);
	const externalIds = dedupedComments.map((c) => c.externalCommentId);
	const { data: existingRows } = await supabase
		.from('public_comments')
		.select('id, external_comment_id')
		.eq('organization_id', organizationId)
		.in('external_comment_id', externalIds);

	const existingIdByExt = new Map<string, string>();
	for (const row of existingRows ?? []) {
		if (row.external_comment_id) existingIdByExt.set(row.external_comment_id, row.id);
	}

	const nowIso = new Date().toISOString();
	const toInsert: Array<Tables['public_comments']['Insert']> = [];
	const toUpdate: Array<{ id: string; item: (typeof dedupedComments)[number]; postId: string | null }> = [];

	for (const item of dedupedComments) {
		const channelId = channelByExt.get(item.externalAccountId) ?? null;
		const postId = postByExt.get(item.externalPostId) ?? null;
		const existingId = existingIdByExt.get(item.externalCommentId);

		if (existingId) {
			toUpdate.push({ id: existingId, item, postId });
		} else {
			toInsert.push({
				organization_id: organizationId,
				channel_id: channelId,
				post_id: postId,
				external_comment_id: item.externalCommentId,
				external_post_id: item.externalPostId || null,
				platform: item.platform,
				author_name: item.authorName || 'Cliente',
				author_handle: item.authorHandle || '',
				body: item.body,
				public_reply_status: 'none',
				status: 'open',
				is_demo: false,
				created_at: item.createdAt
			});
		}
	}

	if (toInsert.length > 0) {
		await supabase.from('public_comments').insert(toInsert);
	}

	await mapWithConcurrency(toUpdate, 8, async ({ id, item, postId }) => {
		await supabase
			.from('public_comments')
			.update({
				body: item.body,
				...(postId ? { post_id: postId } : {}),
				...(item.externalPostId ? { external_post_id: item.externalPostId } : {}),
				updated_at: nowIso
			})
			.eq('id', id)
			.eq('organization_id', organizationId);
	});

	return toInsert.length + toUpdate.length;
}

export async function pgUpsertSyncedReviews(
	supabase: DbClient,
	organizationId: string,
	reviews: Array<{
		externalReviewId: string;
		externalAccountId: string;
		providerPlatform: 'google' | 'facebook';
		authorName: string;
		rating: number;
		body: string;
		publicReply: string | null;
		repliedAt: string | null;
		createdAt: string;
	}>
): Promise<number> {
	if (reviews.length === 0) return 0;
	const { data: channels } = await supabase
		.from('connected_channels')
		.select('id, external_account_id')
		.eq('organization_id', organizationId);
	const channelByExt = new Map<string, string>();
	for (const ch of channels ?? []) {
		channelByExt.set(ch.external_account_id, ch.id);
	}

	const dedupedReviews = Array.from(
		new Map(reviews.map((item) => [item.externalReviewId, item])).values()
	);
	const externalIds = dedupedReviews.map((r) => r.externalReviewId);
	const { data: existingRows } = await supabase
		.from('reviews')
		.select('id, external_review_id, public_reply')
		.eq('organization_id', organizationId)
		.in('external_review_id', externalIds);

	const existingByExt = new Map<string, { id: string; public_reply: string | null }>();
	for (const row of existingRows ?? []) {
		if (row.external_review_id) {
			existingByExt.set(row.external_review_id, {
				id: row.id,
				public_reply: row.public_reply
			});
		}
	}

	const nowIso = new Date().toISOString();
	const toInsert: Array<Tables['reviews']['Insert']> = [];
	const toUpdate: Array<{
		existing: { id: string; public_reply: string | null };
		item: (typeof dedupedReviews)[number];
	}> = [];

	for (const item of dedupedReviews) {
		const channelId = channelByExt.get(item.externalAccountId) ?? null;
		const existing = existingByExt.get(item.externalReviewId);

		if (existing) {
			toUpdate.push({ existing, item });
		} else {
			toInsert.push({
				organization_id: organizationId,
				channel_id: channelId,
				external_review_id: item.externalReviewId,
				provider_platform: item.providerPlatform,
				author_name: item.authorName || 'Cliente',
				rating: Math.min(5, Math.max(1, Math.round(item.rating))),
				body: item.body,
				public_reply: item.publicReply,
				reply_status: item.publicReply ? 'published' : 'unanswered',
				replied_at: item.repliedAt,
				is_demo: false,
				created_at: item.createdAt
			});
		}
	}

	if (toInsert.length > 0) {
		await supabase.from('reviews').insert(toInsert);
	}

	await mapWithConcurrency(toUpdate, 8, async ({ existing, item }) => {
		await supabase
			.from('reviews')
			.update({
				body: item.body,
				rating: item.rating,
				...(item.publicReply && !existing.public_reply
					? {
							public_reply: item.publicReply,
							reply_status: 'published',
							replied_at: item.repliedAt ?? nowIso
						}
					: {}),
				updated_at: nowIso
			})
			.eq('id', existing.id)
			.eq('organization_id', organizationId);
	});

	return toInsert.length + toUpdate.length;
}
