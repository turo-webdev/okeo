import type { PageLoad } from './$types';
import { loadWorkspaceView } from '$lib/client/workspace-cache';

export const load: PageLoad = async ({ url, params, parent, fetch, depends }) => {
	depends(`app:view:${params.orgSlug}:inbox`);
	const parentData = await parent();
	if (parentData.accessDenied) {
		return { denied: true as const };
	}

	const inboxData = await loadWorkspaceView({
		fetch,
		userId: parentData.user.id,
		orgSlug: params.orgSlug,
		view: 'inbox',
		loadNonce: parentData.loadNonce,
		maxFreshMs: 2_000
	});

	const rawView = url.searchParams.get('view');
	const viewMode: 'messages' | 'comments' | 'reviews' =
		rawView === 'comments' || rawView === 'reviews' ? rawView : 'messages';

	const requestedChatId = url.searchParams.get('chat');
	const adFilterId = url.searchParams.get('ad') || null;
	const activeConv =
		inboxData.conversations.find((c) => c.id === requestedChatId) ??
		(adFilterId
			? inboxData.conversations.find((c) => c.source_ad_id === adFilterId)
			: null) ??
		inboxData.conversations[0] ??
		null;

	return {
		denied: false as const,
		loadNonce: parentData.loadNonce,
		org: parentData.org,
		effectiveRole: parentData.effectiveRole,
		viewMode,
		adFilterId,
		conversations: inboxData.conversations,
		activeConversationId: activeConv?.id ?? null,
		contacts: inboxData.contacts,
		identities: inboxData.identities,
		messages: inboxData.messages,
		notes: inboxData.notes,
		deals: inboxData.deals,
		stages: inboxData.stages,
		timelineEvents: inboxData.timelineEvents,
		channels: inboxData.channels,
		members: inboxData.members,
		comments: inboxData.comments ?? [],
		reviews: inboxData.reviews ?? [],
		posts: inboxData.posts ?? [],
		campaigns: inboxData.campaigns ?? [],
		knowledgeDocsCount: inboxData.knowledgeDocsCount ?? 0,
		hasExplicitChatParam: Boolean(requestedChatId)
	};
};
