import { isWithinMeta24hWindow } from '$lib/server/ai/qualification';
import { isUuid } from '$lib/server/ids';
import type { InboxListPayload, InboxThreadPayload } from '$lib/types/workspace-views';
import { error } from '@sveltejs/kit';
import { requireMem, resolveDbForOrg, type RepoContext } from './context';
import {
	mapContact,
	mapContentPost,
	mapConversation,
	mapPublicComment,
	mapReview,
	type Tables
} from './pg/shared';
import {
	getAdCampaignById,
	getContactDetailPageData,
	getContentPostById,
	getConversationMessagesPage
} from './repository';

export interface InboxListQuery {
	view?: 'messages' | 'comments' | 'reviews';
	status?: 'open' | 'resolved' | 'all' | 'unanswered' | 'replied';
	q?: string;
	filter?: 'pending' | 'needs_reply' | 'mine' | 'all';
	platform?: string;
	ad?: string;
	offset?: number;
}

export async function getInboxListData(
	organizationId: string,
	userId: string,
	query: InboxListQuery = {},
	ctx?: RepoContext
): Promise<InboxListPayload> {
	if (
		query.status &&
		((query.view === 'comments' && !['open', 'resolved', 'all'].includes(query.status)) ||
			(query.view === 'reviews' && !['unanswered', 'replied', 'all'].includes(query.status)))
	) {
		throw error(400, 'Filtro inválido para esta sección del Inbox.');
	}
	const { view = 'messages', q = '', filter = 'pending', platform = 'all', ad, offset = 0 } = query;
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		if (ad && !isUuid(ad)) throw error(400, 'Anuncio inválido.');
		const { data, error: failure } = await db.rpc('get_inbox_list_rpc', {
			p_org_id: organizationId,
			p_view: view,
			p_query: q,
			p_filter:
				view === 'comments'
					? (query.status ?? 'open')
					: view === 'reviews'
						? (query.status ?? 'all')
						: filter,
			p_platform: platform,
			p_ad_id: ad,
			p_offset: offset,
			p_limit: 50
		});
		if (failure || !data || typeof data !== 'object' || Array.isArray(data))
			throw error(503, 'No se pudo cargar el Inbox. Intenta nuevamente.');
		const result = data as unknown as Omit<
			InboxListPayload,
			'conversations' | 'contacts' | 'comments' | 'reviews' | 'posts'
		> & {
			conversations?: Tables['conversations']['Row'][];
			contacts?: Tables['contacts']['Row'][];
			comments?: Tables['public_comments']['Row'][];
			reviews?: Tables['reviews']['Row'][];
			posts?: Tables['content_posts']['Row'][];
		};
		return {
			...result,
			conversations: (result.conversations ?? []).map((row) => ({
				...mapConversation(row),
				within24h: isWithinMeta24hWindow(row.last_inbound_at)
			})),
			contacts: (result.contacts ?? []).map(mapContact),
			comments: (result.comments ?? []).map(mapPublicComment),
			reviews: (result.reviews ?? []).map(mapReview),
			posts: (result.posts ?? []).map(mapContentPost)
		};
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	const contacts = new Map((snapshot?.contacts ?? []).map((contact) => [contact.id, contact]));
	const conversations =
		view !== 'messages'
			? []
			: (snapshot?.conversations ?? [])
					.filter((conversation) => {
						const contact = contacts.get(conversation.contact_id);
						return (
							(filter !== 'pending' || conversation.status !== 'closed') &&
							(filter !== 'needs_reply' || conversation.needs_reply) &&
							(filter !== 'mine' || conversation.assigned_to === userId) &&
							(platform === 'all' || conversation.platform === platform) &&
							(!ad || conversation.source_ad_id === ad) &&
							(!q.trim() ||
								`${contact?.name} ${contact?.company} ${contact?.email} ${contact?.phone} ${conversation.last_message_preview}`
									.toLowerCase()
									.includes(q.trim().toLowerCase()))
						);
					})
					.sort(
						(a, b) => b.last_message_at.localeCompare(a.last_message_at) || b.id.localeCompare(a.id)
					);
	const comments =
		view === 'comments'
			? (snapshot?.publicComments ?? []).filter(
					(item) =>
						(query.status === 'all' || item.status === (query.status ?? 'open')) &&
						`${item.author_name} ${item.author_handle} ${item.body}`
							.toLowerCase()
							.includes(q.trim().toLowerCase())
				)
			: [];
	const reviews =
		view === 'reviews'
			? (snapshot?.reviews ?? []).filter(
					(item) =>
						(query.status !== 'unanswered' || item.reply_status === 'unanswered') &&
						(query.status !== 'replied' || item.reply_status !== 'unanswered') &&
						`${item.author_name} ${item.body}`.toLowerCase().includes(q.trim().toLowerCase())
				)
			: [];
	const selected = conversations.slice(offset, offset + 50);
	const selectedComments = comments.slice(offset, offset + 50);
	return {
		conversations: selected.map((conversation) => ({
			...conversation,
			within24h: isWithinMeta24hWindow(conversation.last_inbound_at)
		})),
		contacts: [...contacts.values()].filter((contact) =>
			selected.some((conversation) => conversation.contact_id === contact.id)
		),
		comments: selectedComments,
		reviews: reviews.slice(offset, offset + 50),
		posts: (snapshot?.contentPosts ?? []).filter((post) =>
			selectedComments.some((comment) => comment.post_id === post.id)
		),
		hasMore:
			(view === 'messages' ? conversations : view === 'comments' ? comments : reviews).length >
			offset + 50,
		openCommentsCount: (snapshot?.publicComments ?? []).filter(
			(comment) => comment.status === 'open'
		).length,
		unansweredReviewsCount: (snapshot?.reviews ?? []).filter(
			(review) => review.reply_status === 'unanswered'
		).length,
		knowledgeDocsCount: snapshot?.knowledgeDocuments.length ?? 0,
		postsCount: snapshot?.contentPosts.length ?? 0,
		conversationsCount: snapshot?.conversations.length ?? 0
	};
}

export async function getInboxThreadData(
	organizationId: string,
	conversationId: string,
	ctx?: RepoContext
): Promise<InboxThreadPayload | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db && !isUuid(conversationId)) return null;
	const result = db
		? await db
				.from('conversations')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('id', conversationId)
				.maybeSingle()
		: null;
	if (result?.error) throw error(503, 'No se pudo cargar la conversación.');
	const conversation = db
		? result?.data
			? mapConversation(result.data)
			: null
		: requireMem()
				.getWorkspaceSnapshot(organizationId)
				?.conversations.find((item) => item.id === conversationId);
	if (!conversation) return null;
	const [detail, history, post, campaign] = await Promise.all([
		getContactDetailPageData(organizationId, conversation.contact_id, ctx, {
			offset: 0,
			limit: 50
		}),
		getConversationMessagesPage(organizationId, conversation.id, { limit: 40 }, ctx),
		conversation.source_post_id
			? getContentPostById(organizationId, conversation.source_post_id, ctx)
			: null,
		conversation.source_ad_id
			? getAdCampaignById(organizationId, conversation.source_ad_id, ctx)
			: null
	]);
	if (!detail) return null;
	return {
		...detail,
		conversation: {
			...conversation,
			within24h: isWithinMeta24hWindow(conversation.last_inbound_at)
		},
		messages: history.messages,
		hasMoreMessages: history.hasMore,
		nextBeforeId: history.nextBeforeId,
		posts: post ? [post] : [],
		campaigns: campaign ? [campaign] : []
	};
}

export async function getInboxContactPageData(
	organizationId: string,
	conversationId: string,
	offset: number,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db && !isUuid(conversationId)) return null;
	const result = db
		? await db
				.from('conversations')
				.select('contact_id')
				.eq('organization_id', organizationId)
				.eq('id', conversationId)
				.maybeSingle()
		: null;
	if (result?.error) throw error(503, 'No se pudo cargar el contacto.');
	const contactId = db
		? result?.data?.contact_id
		: requireMem()
				.getWorkspaceSnapshot(organizationId)
				?.conversations.find((item) => item.id === conversationId)?.contact_id;
	return contactId
		? getContactDetailPageData(organizationId, contactId, ctx, { offset, limit: 50 })
		: null;
}
