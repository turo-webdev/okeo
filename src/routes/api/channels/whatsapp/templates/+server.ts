import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import {
	assertApiOrgMember,
	NO_STORE_HEADERS,
	parseValidatedBody,
	requireApiSession
} from '$lib/server/auth';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { getWorkspaceSnapshot } from '$lib/server/crm/repository';

const createTemplateSchema = z
	.object({
		organizationId: z.string().min(1),
		channelId: z.string().min(1),
		name: z
			.string()
			.trim()
			.min(2, 'Nombre requerido')
			.max(120)
			.regex(/^[a-z][a-z0-9_]*$/, 'Usa solo minúsculas, números y guion bajo (empezando con letra)'),
		category: z.enum(['UTILITY', 'MARKETING', 'AUTHENTICATION']).default('UTILITY'),
		language: z.string().trim().min(2).max(16).default('es_MX'),
		bodyText: z.string().trim().max(1024).optional().default(''),
		libraryTemplateName: z.string().trim().max(120).optional().default('')
	})
	.refine((v) => Boolean(v.libraryTemplateName) || v.bodyText.length >= 4, {
		message: 'Escribe el texto de la plantilla o indica una plantilla de biblioteca Meta.'
	});

const deleteTemplateSchema = z.object({
	organizationId: z.string().min(1),
	channelId: z.string().min(1),
	templateName: z.string().trim().min(1),
	language: z.string().trim().optional()
});

async function resolveOrgWhatsAppChannel(
	organizationId: string,
	channelId: string,
	locals: App.Locals,
	org: Parameters<typeof getWorkspaceSnapshot>[2]
) {
	const snapshot = await getWorkspaceSnapshot(organizationId, locals, org);
	const channel = snapshot?.channels.find((c) => c.id === channelId && c.platform === 'whatsapp');
	return channel ?? null;
}

export const GET: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const organizationId = event.url.searchParams.get('organizationId')?.trim() || '';
	const channelId = event.url.searchParams.get('channelId')?.trim() || '';
	if (!organizationId || !channelId) {
		return json(
			{ error: 'organizationId y channelId son requeridos' },
			{ status: 400, headers: NO_STORE_HEADERS }
		);
	}

	const { org } = await assertApiOrgMember(event, organizationId, user.id, 'agent');
	const channel = await resolveOrgWhatsAppChannel(org.id, channelId, event.locals, org);
	if (!channel) {
		return json(
			{ error: 'Canal de WhatsApp no encontrado en este workspace' },
			{ status: 404, headers: NO_STORE_HEADERS }
		);
	}

	try {
		const templates = await getChannelProvider().listWhatsAppTemplates({
			externalAccountId: channel.external_account_id
		});
		return json({ ok: true, templates }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudieron cargar las plantillas de WhatsApp'
			},
			{ status: 502, headers: NO_STORE_HEADERS }
		);
	}
};

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, createTemplateSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'admin');
	const channel = await resolveOrgWhatsAppChannel(org.id, body.channelId, event.locals, org);
	if (!channel || channel.status !== 'active') {
		return json(
			{ error: 'El canal de WhatsApp no está activo en este workspace' },
			{ status: 422, headers: NO_STORE_HEADERS }
		);
	}

	try {
		const template = await getChannelProvider().createWhatsAppTemplate({
			externalAccountId: channel.external_account_id,
			name: body.name,
			category: body.category,
			language: body.language,
			...(body.libraryTemplateName
				? { libraryTemplateName: body.libraryTemplateName }
				: { bodyText: body.bodyText })
		});
		return json({ ok: true, template }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error: err instanceof Error ? err.message : 'No se pudo crear la plantilla de WhatsApp'
			},
			{ status: 502, headers: NO_STORE_HEADERS }
		);
	}
};

export const DELETE: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const body = await parseValidatedBody(event.request, deleteTemplateSchema);
	const { org } = await assertApiOrgMember(event, body.organizationId, user.id, 'admin');
	const channel = await resolveOrgWhatsAppChannel(org.id, body.channelId, event.locals, org);
	if (!channel) {
		return json(
			{ error: 'Canal de WhatsApp no encontrado en este workspace' },
			{ status: 404, headers: NO_STORE_HEADERS }
		);
	}

	try {
		await getChannelProvider().deleteWhatsAppTemplate({
			externalAccountId: channel.external_account_id,
			templateName: body.templateName,
			language: body.language
		});
		return json({ ok: true }, { headers: NO_STORE_HEADERS });
	} catch (err) {
		return json(
			{
				error: err instanceof Error ? err.message : 'No se pudo eliminar la plantilla'
			},
			{ status: 502, headers: NO_STORE_HEADERS }
		);
	}
};
