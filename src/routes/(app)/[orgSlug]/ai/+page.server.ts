import { fail } from '@sveltejs/kit';
import type { AiMode } from '$lib/types/domain';
import type { Actions } from './$types';
import type { KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { parseOrgFormData, requireMemberForAction } from '$lib/server/crm/actions';
import {
	addKnowledgeDocument,
	createWorkspaceEvent,
	deleteKnowledgeDocument,
	deleteWorkspaceEvent,
	retryKnowledgeDocument,
	toggleWorkspaceEvent,
	updateAiMode,
	updateAiPreferences,
	updateKnowledgeDocument,
	updatePipelineQualificationRules,
	updateStageCapiMappings
} from '$lib/server/crm/repository';
import { MAX_UPLOAD_BYTES } from '$lib/server/storage';
import {
	addKnowledgeSchema,
	createWorkspaceEventSchema,
	deleteKnowledgeSchema,
	deleteWorkspaceEventSchema,
	retryKnowledgeSchema,
	toggleWorkspaceEventSchema,
	updateAiModeSchema,
	updateAiPreferencesSchema,
	updateKnowledgeSchema,
	updatePipelineRulesSchema,
	updateStageCapiMappingSchema
} from '$lib/validation/schemas';

export const actions: Actions = {
	updateMode: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const rawMode = fd.get('mode');
		const parsed = updateAiModeSchema.safeParse({
			organizationId: fd.get('organizationId'),
			mode: typeof rawMode === 'string' && rawMode ? rawMode : undefined,
			autoReplyEnabled:
				fd.get('autoReplyEnabled') !== null ? fd.get('autoReplyEnabled') === 'true' : undefined
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'updateMode', error: 'Modo inválido' });
		}
		const targetMode: AiMode =
			parsed.data.mode ?? (parsed.data.autoReplyEnabled ? 'auto' : 'copilot');
		await updateAiMode(org.id, targetMode, locals);
		return { ok: true, action: 'updateMode', mode: targetMode };
	},

	updatePreferences: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateAiPreferencesSchema.safeParse({
			organizationId: fd.get('organizationId'),
			tone: fd.get('tone'),
			autoQualifyEnabled: fd.get('autoQualifyEnabled') === 'on' || fd.get('autoQualifyEnabled') === 'true',
			maxAiRepliesPerThread: fd.get('maxAiRepliesPerThread'),
			handoffRules: fd.get('handoffRules') ?? '',
			businessContext: String(fd.get('businessContext') ?? '')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'updatePreferences', error: 'Preferencias inválidas' });
		}
		await updateAiPreferences(parsed.data, locals);
		return { ok: true, action: 'updatePreferences' };
	},

	updateRules: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const orgId = String(fd.get('organizationId') ?? '');
		const rules: Record<string, string> = {};
		const capiMappings: Record<string, string> = {};
		for (const [k, v] of fd.entries()) {
			if (k.startsWith('rule_')) {
				rules[k.slice(5)] = String(v);
			} else if (k.startsWith('capi_')) {
				capiMappings[k.slice(5)] = String(v);
			}
		}
		const parsed = updatePipelineRulesSchema.safeParse({ organizationId: orgId, rules });
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'updateRules', error: 'Reglas inválidas' });
		}
		await updatePipelineQualificationRules(org.id, parsed.data.rules, locals);
		if (Object.keys(capiMappings).length > 0) {
			const parsedCapi = updateStageCapiMappingSchema.safeParse({
				organizationId: orgId,
				mappings: capiMappings
			});
			if (parsedCapi.success) {
				await updateStageCapiMappings(org.id, parsedCapi.data.mappings, locals);
			}
		}
		return { ok: true, action: 'updateRules' };
	},

	addKnowledge: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = addKnowledgeSchema.safeParse({
			organizationId: fd.get('organizationId'),
			sourceType: fd.get('sourceType'),
			title: fd.get('title') ?? '',
			question: fd.get('question') ?? '',
			answer: fd.get('answer') ?? '',
			content: fd.get('content') ?? '',
			url: fd.get('url') ?? ''
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'addKnowledge', error: 'Completa los campos del documento' });
		}

		let uploadedFile: KnowledgeUploadedFile | null = null;
		const rawFile = fd.get('file');
		if (rawFile instanceof File && rawFile.size > 0) {
			if (rawFile.size > MAX_UPLOAD_BYTES) {
				return fail(400, {
					action: 'addKnowledge',
					error: 'El archivo excede el límite máximo de 10 MB.'
				});
			}
			uploadedFile = {
				name: rawFile.name,
				mimeType: rawFile.type,
				bytes: new Uint8Array(await rawFile.arrayBuffer())
			};
		}

		try {
			await addKnowledgeDocument(
				{
					...parsed.data,
					file: uploadedFile
				},
				locals
			);
			return { ok: true, action: 'addKnowledge' };
		} catch (err) {
			return fail(400, {
				action: 'addKnowledge',
				error: err instanceof Error ? err.message : 'Error al guardar fuente'
			});
		}
	},

	updateKnowledge: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateKnowledgeSchema.safeParse({
			organizationId: fd.get('organizationId'),
			documentId: fd.get('documentId'),
			title: fd.get('title') ?? '',
			content: fd.get('content') ?? '',
			url: fd.has('url') ? String(fd.get('url') ?? '') : undefined
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'updateKnowledge',
				error: parsed.success
					? 'Organización inválida'
					: (parsed.error.issues[0]?.message ?? 'Completa título y contenido')
			});
		}
		try {
			await updateKnowledgeDocument(parsed.data, locals);
			return { ok: true, action: 'updateKnowledge' };
		} catch (err) {
			return fail(400, {
				action: 'updateKnowledge',
				error: err instanceof Error ? err.message : 'No se pudo actualizar la fuente'
			});
		}
	},

	deleteKnowledge: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteKnowledgeSchema.safeParse({
			organizationId: fd.get('organizationId'),
			documentId: fd.get('documentId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteKnowledge', error: 'Documento inválido' });
		}
		try {
			await deleteKnowledgeDocument(org.id, parsed.data.documentId, locals);
			return { ok: true, action: 'deleteKnowledge' };
		} catch (err) {
			return fail(400, {
				action: 'deleteKnowledge',
				error: err instanceof Error ? err.message : 'No se pudo eliminar la fuente'
			});
		}
	},

	retryKnowledge: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = parseOrgFormData(
			org.id,
			retryKnowledgeSchema,
			{
				organizationId: fd.get('organizationId'),
				documentId: fd.get('documentId')
			},
			{ actionName: 'retryKnowledge', fallbackError: 'Documento inválido' }
		);
		if (!parsed.ok) return parsed.failure;
		try {
			await retryKnowledgeDocument(org.id, parsed.data.documentId, locals);
			return { ok: true, action: 'retryKnowledge' };
		} catch (err) {
			return fail(400, {
				action: 'retryKnowledge',
				error: err instanceof Error ? err.message : 'No se pudo reintentar la indexación'
			});
		}
	},

	createEvent: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = createWorkspaceEventSchema.safeParse({
			organizationId: fd.get('organizationId'),
			title: fd.get('title'),
			description: fd.get('description'),
			locationOrUrl: fd.get('locationOrUrl') ?? '',
			ctaInstructions: fd.get('ctaInstructions') ?? '',
			startsAt: fd.get('startsAt'),
			endsAt: fd.get('endsAt')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'createEvent',
				error: parsed.success
					? 'Organización inválida'
					: (parsed.error.issues[0]?.message ?? 'Revisa los datos del evento')
			});
		}
		try {
			await createWorkspaceEvent(
				{
					organizationId: org.id,
					createdBy: user.id,
					title: parsed.data.title,
					description: parsed.data.description,
					locationOrUrl: parsed.data.locationOrUrl,
					ctaInstructions: parsed.data.ctaInstructions,
					startsAt: parsed.data.startsAt,
					endsAt: parsed.data.endsAt
				},
				locals
			);
			return { ok: true, action: 'createEvent' };
		} catch (err) {
			return fail(400, {
				action: 'createEvent',
				error: err instanceof Error ? err.message : 'No se pudo crear el evento'
			});
		}
	},

	toggleEvent: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = toggleWorkspaceEventSchema.safeParse({
			organizationId: fd.get('organizationId'),
			eventId: fd.get('eventId'),
			isActive: fd.get('isActive') === 'true'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'toggleEvent', error: 'Evento inválido' });
		}
		try {
			await toggleWorkspaceEvent(
				{
					organizationId: org.id,
					eventId: parsed.data.eventId,
					isActive: parsed.data.isActive
				},
				locals
			);
			return { ok: true, action: 'toggleEvent' };
		} catch (err) {
			return fail(400, {
				action: 'toggleEvent',
				error: err instanceof Error ? err.message : 'No se pudo actualizar el evento'
			});
		}
	},

	deleteEvent: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteWorkspaceEventSchema.safeParse({
			organizationId: fd.get('organizationId'),
			eventId: fd.get('eventId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteEvent', error: 'Evento inválido' });
		}
		try {
			await deleteWorkspaceEvent(org.id, parsed.data.eventId, locals);
			return { ok: true, action: 'deleteEvent' };
		} catch (err) {
			return fail(400, {
				action: 'deleteEvent',
				error: err instanceof Error ? err.message : 'No se pudo eliminar el evento'
			});
		}
	}
};
