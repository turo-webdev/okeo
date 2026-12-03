import { fail } from '@sveltejs/kit';
import type { AiMode } from '$lib/types/domain';
import type { Actions } from './$types';
import type { KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { parseOrgFormData, requireMemberForAction } from '$lib/server/crm/actions';
import {
	addKnowledgeDocument,
	createCommentAutomation,
	createWorkspaceEvent,
	deleteCommentAutomation,
	deleteKnowledgeDocument,
	deleteWorkspaceEvent,
	getWorkspaceSnapshot,
	listCommentAutomations,
	retryKnowledgeDocument,
	toggleCommentAutomation,
	toggleWorkspaceEvent,
	updateAdsStrategistSettings,
	updateAiMode,
	updateAiPreferences,
	updateCommunityAiSettings,
	updateCopywriterAiSettings,
	updateKnowledgeDocument,
	updatePipelineQualificationRules,
	updateStageCapiMappings
} from '$lib/server/crm/repository';
import { MAX_UPLOAD_BYTES } from '$lib/server/storage';
import {
	addKnowledgeSchema,
	createCommentAutomationSchema,
	createWorkspaceEventSchema,
	deleteCommentAutomationSchema,
	deleteKnowledgeSchema,
	deleteWorkspaceEventSchema,
	retryKnowledgeSchema,
	toggleCommentAutomationSchema,
	toggleWorkspaceEventSchema,
	updateAdsStrategistSettingsSchema,
	updateAiModeSchema,
	updateAiPreferencesSchema,
	updateCommunityAiSchema,
	updateCopywriterAiSchema,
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
		const parseOptionalHours = (raw: FormDataEntryValue | null): number | null | undefined => {
			if (raw === null) return undefined;
			const trimmed = String(raw).trim();
			if (trimmed === '' || trimmed === 'never') return null;
			return Number(trimmed);
		};

		const parsed = updateAiPreferencesSchema.safeParse({
			organizationId: fd.get('organizationId'),
			tone: fd.get('tone'),
			autoQualifyEnabled: fd.get('autoQualifyEnabled') === 'on' || fd.get('autoQualifyEnabled') === 'true',
			maxAiRepliesPerThread: fd.get('maxAiRepliesPerThread'),
			handoffRules: fd.get('handoffRules') ?? '',
			businessContext: String(fd.get('businessContext') ?? ''),
			...(fd.has('botGoal') ? { botGoal: fd.get('botGoal') } : {}),
			...(fd.has('offerType') ? { offerType: fd.get('offerType') } : {}),
			...(fd.has('primaryCtaUrl') ? { primaryCtaUrl: String(fd.get('primaryCtaUrl') ?? '') } : {}),
			...(fd.has('handoffMessage') ? { handoffMessage: String(fd.get('handoffMessage') ?? '') } : {}),
			...(fd.has('autoResumeAfterHours')
				? { autoResumeAfterHours: parseOptionalHours(fd.get('autoResumeAfterHours')) }
				: {}),
			...(fd.has('autoResumeAfterHumanHours')
				? { autoResumeAfterHumanHours: parseOptionalHours(fd.get('autoResumeAfterHumanHours')) }
				: {}),
			...(fd.has('assistantName') ? { assistantName: String(fd.get('assistantName') ?? '') } : {}),
			discloseAiIdentity:
				fd.get('discloseAiIdentity') === 'on' || fd.get('discloseAiIdentity') === 'true',
			interactiveButtonsEnabled:
				fd.get('interactiveButtonsEnabled') === 'on' ||
				fd.get('interactiveButtonsEnabled') === 'true',
			followupEnabled:
				fd.get('followupEnabled') === 'on' || fd.get('followupEnabled') === 'true',
			...(fd.has('followupDelayHours') && String(fd.get('followupDelayHours') ?? '').trim() !== ''
				? { followupDelayHours: Number(fd.get('followupDelayHours')) }
				: {}),
			...(fd.has('followupMessage') ? { followupMessage: String(fd.get('followupMessage') ?? '') } : {})
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'updatePreferences', error: 'Preferencias inválidas' });
		}
		await updateAiPreferences(parsed.data, locals);
		return { ok: true, action: 'updatePreferences' };
	},

	updateCommunitySettings: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateCommunityAiSchema.safeParse({
			organizationId: fd.get('organizationId'),
			commentAiMode: fd.get('commentAiMode'),
			commentPersonality: fd.get('commentPersonality'),
			commentDmHandoffEnabled:
				fd.get('commentDmHandoffEnabled') === 'on' ||
				fd.get('commentDmHandoffEnabled') === 'true',
			commentDmReplyVariationsRaw: String(fd.get('commentDmReplyVariationsRaw') ?? ''),
			commentAutoReplyPositive:
				fd.get('commentAutoReplyPositive') === 'on' ||
				fd.get('commentAutoReplyPositive') === 'true',
			commentAutoReplyPlayful:
				fd.get('commentAutoReplyPlayful') === 'on' ||
				fd.get('commentAutoReplyPlayful') === 'true',
			commentNegativePolicy: fd.get('commentNegativePolicy'),
			reviewAiMode: fd.get('reviewAiMode')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'updateCommunitySettings',
				error: 'Configuración de Pebble inválida'
			});
		}

		const variations = parsed.data.commentDmReplyVariationsRaw
			.split('\n')
			.map((v) => v.trim())
			.filter(Boolean)
			.slice(0, 6);

		await updateCommunityAiSettings(
			{
				organizationId: org.id,
				commentAiMode: parsed.data.commentAiMode,
				commentPersonality: parsed.data.commentPersonality,
				commentDmHandoffEnabled: parsed.data.commentDmHandoffEnabled,
				commentDmReplyVariations: variations,
				commentAutoReplyPositive: parsed.data.commentAutoReplyPositive,
				commentAutoReplyPlayful: parsed.data.commentAutoReplyPlayful,
				commentNegativePolicy: parsed.data.commentNegativePolicy,
				reviewAiMode: parsed.data.reviewAiMode
			},
			locals
		);
		return { ok: true, action: 'updateCommunitySettings' };
	},

	updateCopywriterSettings: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateCopywriterAiSchema.safeParse({
			organizationId: fd.get('organizationId'),
			copywriterStyle: fd.get('copywriterStyle'),
			copywriterInstructions: String(fd.get('copywriterInstructions') ?? '')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'updateCopywriterSettings',
				error: 'Configuración de Nook inválida'
			});
		}
		await updateCopywriterAiSettings(parsed.data, locals);
		return { ok: true, action: 'updateCopywriterSettings' };
	},

	updateAdsStrategistSettings: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateAdsStrategistSettingsSchema.safeParse({
			organizationId: fd.get('organizationId'),
			adsFocusGoal: fd.get('adsFocusGoal'),
			adsInstructions: String(fd.get('adsInstructions') ?? '')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'updateAdsStrategistSettings',
				error: 'Configuración de Reach inválida'
			});
		}
		await updateAdsStrategistSettings(parsed.data, locals);
		return { ok: true, action: 'updateAdsStrategistSettings' };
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
	},

	createCommentAutomation: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = createCommentAutomationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			channelId: fd.get('channelId'),
			name: fd.get('name'),
			triggerType: fd.get('triggerType') || 'comment',
			platformPostId: fd.get('platformPostId') ?? '',
			keywordsRaw: fd.get('keywordsRaw') ?? '',
			matchMode: fd.get('matchMode') || 'contains',
			publicReply: fd.get('publicReply') ?? '',
			dmMessage: fd.get('dmMessage'),
			ctaTitle: fd.get('ctaTitle') ?? '',
			ctaUrl: fd.get('ctaUrl') ?? ''
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'createCommentAutomation',
				error: parsed.success
					? 'Organización inválida'
					: (parsed.error.issues[0]?.message ?? 'Completa los campos de la automatización')
			});
		}

		const snapshot = await getWorkspaceSnapshot(org.id, locals, org);
		const channel = snapshot?.channels.find(
			(c) =>
				c.id === parsed.data.channelId &&
				(c.platform === 'instagram' || c.platform === 'facebook')
		);
		if (!channel) {
			return fail(400, {
				action: 'createCommentAutomation',
				error: 'Selecciona un canal conectado de Instagram o Facebook.'
			});
		}

		const keywords = parsed.data.keywordsRaw
			.split(',')
			.map((k) => k.trim())
			.filter(Boolean)
			.slice(0, 15);
		const ctaUrl = parsed.data.ctaUrl.trim();
		const ctaTitle = parsed.data.ctaTitle.trim().slice(0, 20);
		if (ctaUrl && !ctaUrl.startsWith('https://')) {
			return fail(400, {
				action: 'createCommentAutomation',
				error: 'El enlace del botón debe comenzar con https://'
			});
		}
		const dmButtons = ctaUrl && ctaTitle ? [{ title: ctaTitle, url: ctaUrl }] : [];
		const platform = channel.platform === 'facebook' ? 'facebook' : 'instagram';

		let externalAutomationId: string | null = null;
		if (isZernioConfigured() && org.zernio_profile_id && channel.status === 'active') {
			try {
				const remote = await getChannelProvider().createCommentAutomation({
					profileId: org.zernio_profile_id,
					externalAccountId: channel.external_account_id,
					platform,
					name: parsed.data.name,
					triggerType: parsed.data.triggerType,
					platformPostId: parsed.data.platformPostId || null,
					keywords,
					matchMode: parsed.data.matchMode,
					publicReply: parsed.data.publicReply,
					dmMessage: parsed.data.dmMessage,
					dmButtons,
					isActive: true
				});
				externalAutomationId = remote.externalAutomationId;
			} catch {
				// Respaldo transparente: si Zernio rechaza creación remota, Okeo lo ejecuta vía webhook `comment.received`
				externalAutomationId = null;
			}
		}

		try {
			await createCommentAutomation(
				{
					organizationId: org.id,
					channelId: channel.id,
					platform,
					name: parsed.data.name,
					externalAutomationId,
					triggerType: parsed.data.triggerType,
					platformPostId: parsed.data.platformPostId || null,
					keywords,
					matchMode: parsed.data.matchMode,
					publicReply: parsed.data.publicReply,
					dmMessage: parsed.data.dmMessage,
					dmButtons,
					isActive: true
				},
				locals
			);
			return { ok: true, action: 'createCommentAutomation' };
		} catch (err) {
			return fail(400, {
				action: 'createCommentAutomation',
				error: err instanceof Error ? err.message : 'No se pudo guardar la automatización'
			});
		}
	},

	toggleCommentAutomation: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = toggleCommentAutomationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			automationId: fd.get('automationId'),
			isActive: fd.get('isActive') === 'true'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'toggleCommentAutomation', error: 'Automatización inválida' });
		}
		try {
			const updated = await toggleCommentAutomation(
				{
					organizationId: org.id,
					automationId: parsed.data.automationId,
					isActive: parsed.data.isActive
				},
				locals
			);
			if (updated.external_automation_id && isZernioConfigured()) {
				await getChannelProvider()
					.updateCommentAutomation({
						externalAutomationId: updated.external_automation_id,
						isActive: updated.is_active
					})
					.catch(() => {});
			}
			return { ok: true, action: 'toggleCommentAutomation' };
		} catch (err) {
			return fail(400, {
				action: 'toggleCommentAutomation',
				error: err instanceof Error ? err.message : 'No se pudo actualizar la automatización'
			});
		}
	},

	deleteCommentAutomation: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteCommentAutomationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			automationId: fd.get('automationId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteCommentAutomation', error: 'Automatización inválida' });
		}
		try {
			const existing = (await listCommentAutomations(org.id, locals)).find(
				(a) => a.id === parsed.data.automationId
			);
			if (existing?.external_automation_id && isZernioConfigured()) {
				await getChannelProvider()
					.deleteCommentAutomation(existing.external_automation_id)
					.catch(() => {});
			}
			await deleteCommentAutomation(org.id, parsed.data.automationId, locals);
			return { ok: true, action: 'deleteCommentAutomation' };
		} catch (err) {
			return fail(400, {
				action: 'deleteCommentAutomation',
				error: err instanceof Error ? err.message : 'No se pudo eliminar la automatización'
			});
		}
	}
};
