import type { Message } from '$lib/types/domain';
import type { InboxThreadPayload } from '$lib/types/workspace-views';

export async function loadInboxThread(
	orgSlug: string,
	id: string,
	signal?: AbortSignal
): Promise<InboxThreadPayload> {
	const response = await fetch(
		`/api/workspace/${encodeURIComponent(orgSlug)}/view?name=inbox-thread&id=${encodeURIComponent(id)}`,
		{ signal }
	);
	if (!response.ok)
		throw new Error(
			response.status === 404 ? 'Conversación no encontrada.' : 'No se pudo cargar la conversación.'
		);
	const payload = await response.json();
	if (!payload.data?.conversation) throw new Error('Respuesta de conversación inválida.');
	return payload.data;
}

/** Catch up every new message, including bursts exceeding one page while offline. */
export async function loadInboxMessagesSince(
	orgSlug: string,
	conversationId: string,
	afterId: number,
	signal?: AbortSignal
): Promise<Message[]> {
	const messages: Message[] = [];
	let cursor = afterId;
	for (;;) {
		const query = new URLSearchParams({ conversationId, afterId: String(cursor), limit: '100' });
		const response = await fetch(
			`/api/workspace/${encodeURIComponent(orgSlug)}/messages?${query}`,
			{ signal }
		);
		if (!response.ok) throw new Error('No se pudo actualizar el historial.');
		const page = await response.json();
		if (!Array.isArray(page.messages)) throw new Error('Historial inválido.');
		messages.push(...page.messages);
		if (!page.hasMore) return messages;
		if (!page.nextAfterId || page.nextAfterId <= cursor)
			throw new Error('Cursor de historial inválido.');
		cursor = page.nextAfterId;
	}
}
