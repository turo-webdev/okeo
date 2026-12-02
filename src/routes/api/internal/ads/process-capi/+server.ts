import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { processCapiConversionJob } from '$lib/server/ads/capi';
import { isAuthorizedInternalWorkerRequest } from '$lib/server/internal-auth';

const processCapiSchema = z.object({
	type: z.literal('send_capi_event').optional(),
	organizationId: z.string().min(1),
	conversionEventId: z.coerce.number().int().positive()
});

export const POST: RequestHandler = async ({ request, platform }) => {
	const authorized = await isAuthorizedInternalWorkerRequest(request, platform);
	if (!authorized) {
		return json({ error: 'No autorizado para procesar cola CAPI interna' }, { status: 401 });
	}

	let rawPayload: unknown;
	try {
		rawPayload = await request.json();
	} catch {
		return json({ error: 'JSON inválido en job CAPI' }, { status: 400 });
	}

	const parsed = processCapiSchema.safeParse(rawPayload);
	if (!parsed.success) {
		return json(
			{ error: 'Payload de job CAPI inválido', details: parsed.error.flatten() },
			{ status: 400 }
		);
	}

	try {
		const result = await processCapiConversionJob({
			organizationId: parsed.data.organizationId,
			conversionEventId: parsed.data.conversionEventId
		});
		return json({ ok: true, result });
	} catch (err) {
		console.error('[api/internal/ads/process-capi] Error procesando job CAPI:', err);
		return json(
			{
				error: err instanceof Error ? err.message : 'Error procesando evento CAPI'
			},
			{ status: 500 }
		);
	}
};
