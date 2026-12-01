import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runBillingLifecycleSweep } from '$lib/server/billing/lifecycle';
import { isAuthorizedInternalWorkerRequest } from '$lib/server/internal-auth';
import { getRequestId, logEvent } from '$lib/server/observability';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const startedAt = Date.now();
	const requestId = locals?.requestId || getRequestId(request);
	const authorized = await isAuthorizedInternalWorkerRequest(request, platform);
	if (!authorized) {
		logEvent('warn', 'cron.billing_lifecycle.unauthorized', { requestId });
		return json({ error: 'No autorizado para ejecutar limpieza de billing' }, { status: 401 });
	}

	try {
		const summary = await runBillingLifecycleSweep();
		logEvent('info', 'cron.billing_lifecycle.completed', {
			requestId,
			durationMs: Date.now() - startedAt,
			summary
		});
		return json({ ok: true, summary });
	} catch (err) {
		logEvent('error', 'cron.billing_lifecycle.failed', {
			requestId,
			durationMs: Date.now() - startedAt,
			error: err
		});
		return json(
			{
				error:
					err instanceof Error ? err.message : 'Error ejecutando limpieza de ciclos y Zernio'
			},
			{ status: 500 }
		);
	}
};
