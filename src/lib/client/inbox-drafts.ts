export interface InboxDraft { reply: string; note: string }

/** Text only, held for this Inbox instance; never persisted to browser storage. */
export function createInboxDrafts() {
	const drafts = new Map<string, InboxDraft>();
	let activeId = '';
	function remember(id: string, draft: InboxDraft) {
		drafts.delete(id);
		while (drafts.size >= 8) drafts.delete(drafts.keys().next().value!);
		drafts.set(id, { ...draft });
	}
	return {
		select(id: string, current: InboxDraft): InboxDraft | null {
			if (id === activeId) return null;
			if (activeId) remember(activeId, current);
			activeId = id;
			return { ...(drafts.get(id) ?? { reply: '', note: '' }) };
		},
		restoreReply(id: string, reply: string) {
			const draft = drafts.get(id);
			if (!draft?.reply) remember(id, { reply, note: draft?.note ?? '' });
		},
		clear() { drafts.clear(); activeId = ''; }
	};
}
