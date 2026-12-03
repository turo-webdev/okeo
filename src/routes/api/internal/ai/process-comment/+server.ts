import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { processCommentAiJob } from '$lib/server/ai/community';
import { isAuthorizedInternalWorkerRequest } from '$lib/server/internal-auth';
import { getRequestId, logEvent } from '$lib/server/observability';

const schema = z.object({
	organizationId: z.string().min(1),
	commentId: z.string().min(1)
});

export const POST: RequestHandler = async ({ request, platform }) => {
	const authorized = await isAuthorizedInternalWorkerRequest(request, platform);
	if (!authorized) {
		return json({ error: 'No autorizado para procesar comentario IA' }, { status: 401 });
	}

	let rawPayload: unknown;
	try {
		rawPayload = await request.json();
	} catch {
		return json({ error: 'JSON inválido en job de comentario IA' }, { status: 400 });
	}

	const parsed = schema.safeParse(rawPayload);
	if (!parsed.success) {
		return json({ error: 'Payload inválido', details: parsed.error.flatten() }, { status: 400 });
	}

	try {
		const result = await processCommentAiJob(parsed.data);
		return json({ ok: true, result });
	} catch (err) {
		logEvent('error', 'internal.ai_process_comment.failed', {
			requestId: getRequestId(request),
			organizationId: parsed.data.organizationId,
			commentId: parsed.data.commentId,
			error: err
		});
		return json(
			{ error: err instanceof Error ? err.message : 'Error procesando comentario IA' },
			{ status: 500 }
		);
	}
};
