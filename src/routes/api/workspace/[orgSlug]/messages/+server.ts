import { NO_STORE_HEADERS } from '$lib/server/auth';
import { getConversationMessagesPage, resolveWorkspaceAccess } from '$lib/server/crm/repository';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const messagesQuerySchema = z
	.object({
		conversationId: z.string().min(1),
		afterId: z.coerce.number().int().nonnegative().optional(),
		beforeId: z.coerce.number().int().positive().optional(),
		limit: z.coerce.number().int().min(1).max(100).optional().default(40)
	})
	.refine(
		(query) => query.beforeId === undefined || query.afterId === undefined,
		'Usa un solo cursor'
	);

export const GET: RequestHandler = async ({ url, params, locals }) => {
	const parsed = messagesQuerySchema.safeParse({
		conversationId: url.searchParams.get('conversationId'),
		afterId: url.searchParams.get('afterId') ?? undefined,
		beforeId: url.searchParams.get('beforeId') || undefined,
		limit: url.searchParams.get('limit') || undefined
	});
	if (!parsed.success) {
		return json(
			{ error: 'Parámetros de mensajes inválidos' },
			{ status: 400, headers: NO_STORE_HEADERS }
		);
	}

	const access = await resolveWorkspaceAccess(params.orgSlug, locals);
	if (!access.authorized) {
		return json({ error: 'Acceso denegado' }, { status: 403, headers: NO_STORE_HEADERS });
	}

	const page = await getConversationMessagesPage(
		access.org.id,
		parsed.data.conversationId,
		{
			beforeId: parsed.data.beforeId,
			afterId: parsed.data.afterId,
			limit: parsed.data.limit
		},
		locals
	);

	return json({ ok: true, ...page }, { headers: NO_STORE_HEADERS });
};
