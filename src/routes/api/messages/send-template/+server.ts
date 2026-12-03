import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { deliverWhatsAppTemplateMessage, OutboundDeliveryError } from '$lib/server/crm/outbound';

const sendTemplateSchema = z.object({
	organizationId: z.string().min(1),
	conversationId: z.string().min(1),
	templateName: z.string().trim().min(1).max(120),
	language: z.string().trim().min(2).max(16),
	parameters: z.array(z.string().trim().min(1).max(300)).max(10).optional().default([]),
	renderedPreview: z.string().trim().max(1500).optional()
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, sendTemplateSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'agent');

	const components =
		body.parameters.length > 0
			? [
					{
						type: 'body',
						parameters: body.parameters.map((text) => ({
							type: 'text',
							text
						}))
					}
				]
			: undefined;

	try {
		const message = await deliverWhatsAppTemplateMessage(
			{
				organizationId: org.id,
				conversationId: body.conversationId,
				userId: user.id,
				templateName: body.templateName,
				language: body.language,
				components,
				renderedPreview: body.renderedPreview
			},
			event.locals
		);
		return json({ ok: true, message }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		if (err instanceof OutboundDeliveryError) {
			return json(
				{ error: err.message, code: err.code },
				{ status: err.statusCode, headers: NO_STORE_HEADERS }
			);
		}
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo enviar la plantilla' },
			{ status: 500, headers: NO_STORE_HEADERS }
		);
	}
};
