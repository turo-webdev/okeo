import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runProactiveFollowupSweep } from '$lib/server/ai/followups';
import { isAuthorizedInternalWorkerRequest } from '$lib/server/internal-auth';
import { getRequestId, logEvent } from '$lib/server/observability';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const startedAt = Date.now();
	const requestId = locals?.requestId || getRequestId(request);
	const authorized = await isAuthorizedInternalWorkerRequest(request, platform);
	if (!authorized) {
		logEvent('warn', 'cron.ai_followups.unauthorized', { requestId });
		return json({ error: 'No autorizado para ejecutar seguimientos IA' }, { status: 401 });
	}

	try {
		const summary = await runProactiveFollowupSweep();
		logEvent('info', 'cron.ai_followups.completed', {
			requestId,
			durationMs: Date.now() - startedAt,
			summary
		});
		return json({ ok: true, summary });
	} catch (err) {
		logEvent('error', 'cron.ai_followups.failed', {
			requestId,
			durationMs: Date.now() - startedAt,
			error: err
		});
		return json(
			{
				error: err instanceof Error ? err.message : 'Error ejecutando follow-ups proactivos'
			},
			{ status: 500 }
		);
	}
};
