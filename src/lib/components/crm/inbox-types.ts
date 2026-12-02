import type { AdCampaign, ContentPost } from '$lib/types/domain';
import type { InboxConversationItem } from '$lib/types/workspace-views';

export type InboxStreamTab = 'messages' | 'comments' | 'reviews';
export type InboxViewFilter = 'pending' | 'needs_reply' | 'mine' | 'all';

export type InboxConvPatch = Partial<
	Pick<
		InboxConversationItem,
		| 'ai_paused'
		| 'status'
		| 'assigned_to'
		| 'last_message_preview'
		| 'needs_reply'
		| 'unread_count'
	>
>;

export interface InboxHistoryMeta {
	hasMore: boolean;
	nextBeforeId: number | null;
	loading: boolean;
	loaded: boolean;
}

export interface InboxConvOrigin {
	post: ContentPost | null;
	campaign: AdCampaign | null;
	hasOrigin: boolean;
	badgeLabel: string;
}
