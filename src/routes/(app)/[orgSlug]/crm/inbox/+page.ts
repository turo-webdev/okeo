import type { PageLoad } from './$types';
import { loadInboxList } from '$lib/client/inbox-data';
import type { InboxViewPayload } from '$lib/types/workspace-views';

export const load: PageLoad = async ({ url, params, parent, fetch, depends }) => {
	depends(`app:view:${params.orgSlug}:inbox`);
	const parentData = await parent();
	if (parentData.accessDenied) return { denied: true as const };
	const viewMode = url.searchParams.get('view') === 'comments' ? 'comments' as const
		: url.searchParams.get('view') === 'reviews' ? 'reviews' as const : 'messages' as const;
	const query = new URLSearchParams(url.searchParams);
	query.set('view', viewMode);
	query.delete('chat');
	const inboxData = await loadInboxList({ fetch, userId: parentData.user.id,
		orgSlug: params.orgSlug, loadNonce: parentData.loadNonce, query });
	const requestedChatId = url.searchParams.get('chat');
	const empty: Pick<InboxViewPayload, 'identities' | 'messages' | 'notes' | 'deals' | 'stages' | 'timelineEvents' | 'campaigns'> = {
		identities: [], messages: [], notes: [], deals: [], stages: [], timelineEvents: [], campaigns: []
	};
	return {
		...empty, ...inboxData,
		denied: false as const, loadNonce: parentData.loadNonce, org: parentData.org,
		effectiveRole: parentData.effectiveRole, viewMode,
		adFilterId: url.searchParams.get('ad') || null,
		activeConversationId: requestedChatId || inboxData.conversations[0]?.id || null,
		channels: parentData.channels, members: parentData.members,
		hasExplicitChatParam: Boolean(requestedChatId),
		listQuery: query.toString(), initialSearch: query.get('q') || '',
		initialFilter: query.get('filter') || 'pending', initialPlatform: query.get('platform') || 'all',
		offset: Number(query.get('offset') || 0)
	};
};
