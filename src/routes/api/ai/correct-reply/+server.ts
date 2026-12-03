import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { addKnowledgeDocument } from '$lib/server/crm/repository';

const correctAiReplySchema = z.object({
	organizationId: z.string().min(1),
	conversationId: z.string().min(1),
	messageId: z.coerce.number().int().optional(),
	customerQuestion: z.string().trim().min(2, 'Describe qué preguntó el cliente').max(400),
	originalReply: z.string().trim().max(2000).optional().default(''),
	correctedAnswer: z
		.string()
		.trim()
		.min(4, 'Escribe la respuesta ideal para que la IA la aprenda')
		.max(2000),
	title: z.string().trim().max(140).optional()
});

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, correctAiReplySchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'admin');

	const cleanTitle =
		body.title?.trim() ||
		`Corrección Inbox: ${body.customerQuestion.slice(0, 64).trim()}`;

	try {
		const document = await addKnowledgeDocument(
			{
				organizationId: org.id,
				sourceType: 'faq',
				title: cleanTitle,
				question: body.customerQuestion,
				answer: body.correctedAnswer,
				content: '',
				url: ''
			},
			event.locals
		);
		return json({ ok: true, document }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudo guardar la corrección en la base de conocimiento'
			},
			{ status: 400, headers: NO_STORE_HEADERS }
		);
	}
};
