import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { runAdsMetricsSyncSweep } from '$lib/server/ads/sync';
import { isAuthorizedInternalWorkerRequest } from '$lib/server/internal-auth';
import { getRequestId, logEvent } from '$lib/server/observability';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const startedAt = Date.now();
	const requestId = locals?.requestId || getRequestId(request);
	const authorized = await isAuthorizedInternalWorkerRequest(request, platform);
	if (!authorized) {
		logEvent('warn', 'cron.ads_metrics_sync.unauthorized', { requestId });
		return json({ error: 'No autorizado para sincronizar métricas de Ads' }, { status: 401 });
	}

	try {
		const summary = await runAdsMetricsSyncSweep();
		logEvent('info', 'cron.ads_metrics_sync.completed', {
			requestId,
			durationMs: Date.now() - startedAt,
			summary
		});
		return json({ ok: true, summary });
	} catch (err) {
		logEvent('error', 'cron.ads_metrics_sync.failed', {
			requestId,
			durationMs: Date.now() - startedAt,
			error: err
		});
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'Error sincronizando métricas de campañas en Zernio'
			},
			{ status: 500 }
		);
	}
};
