import { computeAiRoiMetrics } from '$lib/server/ai/roi';
import { GEMINI_EMBEDDING_MODEL, generateTextEmbedding } from '$lib/server/ai/client';
import {
	ingestKnowledgeSource,
	reingestKnowledgeFileOrUrl,
	type KnowledgeUploadedFile
} from '$lib/server/ai/knowledge-ingest';
import { chunkKnowledgeText, formatPgVector, validateSafeExternalUrl } from '$lib/server/ai/rag';
import { recordAiUsageLedger } from '$lib/server/ai/usage';
import { TRIAL_KB_DOCUMENT_LIMIT } from '$lib/server/billing/plans';
import { deletePrivateStorageFile } from '$lib/server/storage';
import type { Database, Json } from '$lib/types/database.types';
import {
	DEFAULT_DM_REPLY_VARIATIONS,
	DEMO_SIM_CONTACT_EMAIL,
	DEMO_SIM_CONTACT_NAME,
	DEMO_SIM_DEAL_TITLE,
	type AiMode,
	type AiSettings,
	type AdCampaignObjective,
	type BotGoal,
	type CommentAiMode,
	type CommentNegativePolicy,
	type CommentPersonality,
	type CopywriterStyle,
	type DemoLeadState,
	type KnowledgeDocument,
	type OfferType,
	type PipelineStage,
	type WorkspaceEvent
} from '$lib/types/domain';
import { matchOpenStage, scoreForDemoStage } from '../demo-lead';
import { pgListCommentAutomations } from './comment-automations';
import {
	isUuid,
	mapAiSettings,
	mapChannel,
	mapKnowledgeDoc,
	mapStage,
	mapWorkspaceEvent,
	type DbClient
} from './shared';

export async function pgGetAiPageData(
	supabase: DbClient,
	organizationId: string,
	demoEmail: string
) {
	const [
		orgRes,
		aiRes,
		kbRes,
		stagesRes,
		demoContactRes,
		eventsRes,
		channelsRes,
		commentAutomations,
		convsRes,
		dealsRes,
		usageLedgerRes
	] = await Promise.all([
		supabase.from('organizations').select('currency').eq('id', organizationId).maybeSingle(),
		supabase.from('ai_settings').select('*').eq('organization_id', organizationId).maybeSingle(),
		supabase
			.from('knowledge_documents')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		supabase
			.from('contacts')
			.select('id, email')
			.eq('organization_id', organizationId)
			.eq('email', demoEmail)
			.maybeSingle(),
		supabase
			.from('workspace_events')
			.select('*')
			.eq('organization_id', organizationId)
			.order('starts_at', { ascending: true }),
		supabase
			.from('connected_channels')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: true }),
		pgListCommentAutomations(supabase, organizationId),
		supabase
			.from('conversations')
			.select(
				'id, contact_id, ai_reply_count, ai_paused, ai_pause_source, ai_handoff_reason, followup_sent_at, followup_count, last_inbound_at, origin_type'
			)
			.eq('organization_id', organizationId),
		supabase
			.from('deals')
			.select('id, contact_id, conversation_id, stage_id, value_cents')
			.eq('organization_id', organizationId),
		supabase
			.from('ai_usage_ledger')
			.select('agent_role, billable_units')
			.eq('organization_id', organizationId)
			.gt('billable_units', 0)
			.order('created_at', { ascending: false })
			.limit(1000)
	]);

	const allStages = (stagesRes.data ?? []).map(mapStage);
	const openStages = allStages.filter((s) => !s.is_terminal);
	const demoContact = demoContactRes.data;
	const demoDeal = demoContact
		? (
				await supabase
					.from('deals')
					.select('id, stage_id, contact_id')
					.eq('organization_id', organizationId)
					.eq('contact_id', demoContact.id)
					.order('position', { ascending: true })
					.limit(1)
					.maybeSingle()
			).data ?? undefined
		: undefined;
	const demoStage = demoDeal ? openStages.find((s) => s.id === demoDeal.stage_id) : undefined;
	const initialDemoLead: DemoLeadState | null =
		demoContact && demoDeal && demoStage
			? {
					contactId: demoContact.id,
					dealId: demoDeal.id,
					stageId: demoStage.id,
					stageName: demoStage.name,
					stageSlug: demoStage.slug
				}
			: null;

	const usageByAgent = { kindred: 0, pebble: 0, nook: 0, reach: 0 };
	for (const row of usageLedgerRes.data ?? []) {
		const units = Math.max(0, Number(row.billable_units ?? 0) || 0);
		if (row.agent_role === 'pebble') usageByAgent.pebble += units;
		else if (row.agent_role === 'nook') usageByAgent.nook += units;
		else if (row.agent_role === 'reach') usageByAgent.reach += units;
		else usageByAgent.kindred += units;
	}

	const roiMetrics = computeAiRoiMetrics({
		conversations: (convsRes.data ?? []).map((c) => ({
			id: c.id,
			contact_id: c.contact_id,
			ai_reply_count: c.ai_reply_count,
			ai_paused: c.ai_paused,
			ai_pause_source: (c.ai_pause_source as Parameters<typeof computeAiRoiMetrics>[0]['conversations'][number]['ai_pause_source']) ?? null,
			ai_handoff_reason: c.ai_handoff_reason,
			followup_sent_at: c.followup_sent_at ?? null,
			followup_count: c.followup_count ?? 0,
			last_inbound_at: c.last_inbound_at,
			origin_type: (c.origin_type as Parameters<typeof computeAiRoiMetrics>[0]['conversations'][number]['origin_type']) ?? 'direct'
		})),
		deals: dealsRes.data ?? [],
		stages: allStages,
		currency: orgRes.data?.currency || 'MXN',
		usageByAgent
	});

	return {
		aiSettings: aiRes.data ? mapAiSettings(aiRes.data) : null,
		knowledgeDocuments: (kbRes.data ?? []).map(mapKnowledgeDoc),
		stages: openStages,
		initialDemoLead,
		events: (eventsRes.data ?? []).map(mapWorkspaceEvent),
		channels: (channelsRes.data ?? []).map(mapChannel),
		commentAutomations,
		roiMetrics
	};
}

export async function pgListWorkspaceEvents(
	supabase: DbClient,
	organizationId: string,
	onlyActiveFuture = false
): Promise<WorkspaceEvent[]> {
	let query = supabase
		.from('workspace_events')
		.select('*')
		.eq('organization_id', organizationId)
		.order('starts_at', { ascending: true });

	if (onlyActiveFuture) {
		query = query.eq('is_active', true).gte('ends_at', new Date().toISOString()).limit(5);
	}

	const { data, error } = await query;
	if (error) throw new Error(error.message);
	return (data ?? []).map(mapWorkspaceEvent);
}

export async function pgCreateWorkspaceEvent(
	supabase: DbClient,
	params: {
		organizationId: string;
		createdBy: string | null;
		title: string;
		description: string;
		locationOrUrl?: string;
		ctaInstructions?: string;
		startsAt: string;
		endsAt: string;
	}
): Promise<WorkspaceEvent> {
	const { data, error } = await supabase
		.from('workspace_events')
		.insert({
			organization_id: params.organizationId,
			created_by: params.createdBy,
			title: params.title,
			description: params.description,
			location_or_url: params.locationOrUrl?.trim() || null,
			cta_instructions: params.ctaInstructions?.trim() || null,
			starts_at: new Date(params.startsAt).toISOString(),
			ends_at: new Date(params.endsAt).toISOString(),
			is_active: true
		})
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo crear el evento');
	}
	return mapWorkspaceEvent(data);
}

export async function pgToggleWorkspaceEvent(
	supabase: DbClient,
	params: {
		organizationId: string;
		eventId: string;
		isActive: boolean;
	}
): Promise<WorkspaceEvent> {
	const { data, error } = await supabase
		.from('workspace_events')
		.update({ is_active: params.isActive })
		.eq('id', params.eventId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'Evento no encontrado');
	}
	return mapWorkspaceEvent(data);
}

export async function pgDeleteWorkspaceEvent(
	supabase: DbClient,
	organizationId: string,
	eventId: string
): Promise<{ deletedId: string }> {
	const { error } = await supabase
		.from('workspace_events')
		.delete()
		.eq('id', eventId)
		.eq('organization_id', organizationId);
	if (error) throw new Error(error.message);
	return { deletedId: eventId };
}

export async function pgUpdateAiMode(
	supabase: DbClient,
	organizationId: string,
	modeOrAutoReply: AiMode | boolean
): Promise<AiSettings> {
	const patch =
		typeof modeOrAutoReply === 'boolean'
			? { enabled: true, auto_reply_enabled: modeOrAutoReply }
			: modeOrAutoReply === 'paused'
				? { enabled: false, auto_reply_enabled: false }
				: modeOrAutoReply === 'auto'
					? { enabled: true, auto_reply_enabled: true }
					: { enabled: true, auto_reply_enabled: false };

	const { data, error } = await supabase
		.from('ai_settings')
		.update(patch)
		.eq('organization_id', organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Ajustes de IA no encontrados');
	return mapAiSettings(data);
}

export async function pgUpdateAiPreferences(
	supabase: DbClient,
	params: {
		organizationId: string;
		tone: 'friendly' | 'professional' | 'direct';
		autoQualifyEnabled: boolean;
		maxAiRepliesPerThread: number;
		handoffRules: string;
		businessContext?: string;
		botGoal?: BotGoal;
		offerType?: OfferType;
		primaryCtaUrl?: string;
		handoffMessage?: string;
		autoResumeAfterHours?: number | null;
		autoResumeAfterHumanHours?: number | null;
		assistantName?: string;
		discloseAiIdentity?: boolean;
		interactiveButtonsEnabled?: boolean;
		followupEnabled?: boolean;
		followupDelayHours?: number;
		followupMessage?: string;
	}
): Promise<AiSettings> {
	const updatePayload: Database['public']['Tables']['ai_settings']['Update'] = {
		tone: params.tone,
		auto_qualify_enabled: params.autoQualifyEnabled,
		max_ai_replies_per_thread: params.maxAiRepliesPerThread,
		handoff_rules: params.handoffRules
	};
	if (params.businessContext !== undefined) {
		updatePayload.business_context = params.businessContext;
	}
	if (params.botGoal !== undefined) {
		updatePayload.bot_goal = params.botGoal;
	}
	if (params.offerType !== undefined) {
		updatePayload.offer_type = params.offerType;
	}
	if (params.primaryCtaUrl !== undefined) {
		updatePayload.primary_cta_url = params.primaryCtaUrl;
	}
	if (params.handoffMessage !== undefined) {
		updatePayload.handoff_message = params.handoffMessage;
	}
	if (params.autoResumeAfterHours !== undefined) {
		updatePayload.auto_resume_after_hours = params.autoResumeAfterHours;
	}
	if (params.autoResumeAfterHumanHours !== undefined) {
		updatePayload.auto_resume_after_human_hours = params.autoResumeAfterHumanHours;
	}
	if (params.assistantName !== undefined) {
		updatePayload.assistant_name = params.assistantName;
	}
	if (params.discloseAiIdentity !== undefined) {
		updatePayload.disclose_ai_identity = params.discloseAiIdentity;
	}
	if (params.interactiveButtonsEnabled !== undefined) {
		updatePayload.interactive_buttons_enabled = params.interactiveButtonsEnabled;
	}
	if (params.followupEnabled !== undefined) {
		updatePayload.followup_enabled = params.followupEnabled;
	}
	if (params.followupDelayHours !== undefined) {
		updatePayload.followup_delay_hours = params.followupDelayHours;
	}
	if (params.followupMessage !== undefined) {
		updatePayload.followup_message = params.followupMessage;
	}

	const { data, error } = await supabase
		.from('ai_settings')
		.update(updatePayload)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Ajustes de IA no encontrados');
	return mapAiSettings(data);
}

export async function pgUpdateCommunityAiSettings(
	supabase: DbClient,
	params: {
		organizationId: string;
		commentAiMode: CommentAiMode;
		commentPersonality: CommentPersonality;
		commentDmHandoffEnabled: boolean;
		commentDmReplyVariations: string[];
		commentAutoReplyPositive: boolean;
		commentAutoReplyPlayful: boolean;
		commentNegativePolicy: CommentNegativePolicy;
		reviewAiMode: CommentAiMode;
	}
): Promise<AiSettings> {
	const cleanedVariations = params.commentDmReplyVariations
		.map((v) => v.trim())
		.filter(Boolean)
		.slice(0, 6);
	const { data, error } = await supabase
		.from('ai_settings')
		.update({
			comment_ai_mode: params.commentAiMode,
			comment_personality: params.commentPersonality,
			comment_dm_handoff_enabled: params.commentDmHandoffEnabled,
			comment_dm_reply_variations:
				cleanedVariations.length > 0 ? cleanedVariations : [...DEFAULT_DM_REPLY_VARIATIONS],
			comment_auto_reply_positive: params.commentAutoReplyPositive,
			comment_auto_reply_playful: params.commentAutoReplyPlayful,
			comment_negative_policy: params.commentNegativePolicy,
			review_ai_mode: params.reviewAiMode
		})
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Ajustes de Pebble no encontrados');
	return mapAiSettings(data);
}

export async function pgUpdateCopywriterAiSettings(
	supabase: DbClient,
	params: {
		organizationId: string;
		copywriterStyle: CopywriterStyle;
		copywriterInstructions: string;
	}
): Promise<AiSettings> {
	const { data, error } = await supabase
		.from('ai_settings')
		.update({
			copywriter_style: params.copywriterStyle,
			copywriter_instructions: params.copywriterInstructions.trim()
		})
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Ajustes de Nook no encontrados');
	return mapAiSettings(data);
}

export async function pgUpdateAdsStrategistSettings(
	supabase: DbClient,
	params: {
		organizationId: string;
		adsFocusGoal: AdCampaignObjective;
		adsInstructions: string;
	}
): Promise<AiSettings> {
	const { data, error } = await supabase
		.from('ai_settings')
		.update({
			ads_focus_goal: params.adsFocusGoal,
			ads_instructions: params.adsInstructions.trim()
		})
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Ajustes de Reach no encontrados');
	return mapAiSettings(data);
}

export async function pgUpdatePipelineQualificationRules(
	supabase: DbClient,
	organizationId: string,
	rules: Record<string, string>
): Promise<PipelineStage[]> {
	await Promise.all(
		Object.entries(rules)
			.filter(([stageId]) => isUuid(stageId))
			.map(([stageId, hint]) =>
				supabase
					.from('pipeline_stages')
					.update({ ai_qualification_hint: hint })
					.eq('id', stageId)
					.eq('organization_id', organizationId)
					.eq('is_terminal', false)
			)
	);
	const { data } = await supabase
		.from('pipeline_stages')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('is_terminal', false)
		.order('position', { ascending: true });
	return (data ?? []).map(mapStage);
}

async function syncKnowledgeChunksWithEmbeddings(
	supabase: DbClient,
	organizationId: string,
	documentId: string,
	content: string
): Promise<void> {
	const chunks = chunkKnowledgeText(content, 1200, 150);
	if (chunks.length === 0) return;

	const MAX_EMBED_CHUNKS = 12;
	const embeddingResults = await Promise.all(
		chunks.slice(0, MAX_EMBED_CHUNKS).map((chunk) => generateTextEmbedding(chunk))
	);

	let totalEmbedTokens = 0;
	const rows = chunks.map((chunk, idx) => {
		const emb = idx < embeddingResults.length ? embeddingResults[idx] : null;
		if (emb) totalEmbedTokens += emb.inputTokens;
		return {
			organization_id: organizationId,
			document_id: documentId,
			content: chunk,
			embedding: emb ? formatPgVector(emb.values) : null
		};
	});

	const { error: insChunkErr } = await supabase.from('knowledge_chunks').insert(rows);
	if (insChunkErr) throw new Error(insChunkErr.message);

	if (totalEmbedTokens > 0) {
		await recordAiUsageLedger({
			organizationId,
			action: 'embed',
			billableUnits: 0,
			model: GEMINI_EMBEDDING_MODEL,
			inputTokens: totalEmbedTokens,
			outputTokens: 0
		});
	}
}

export async function pgBackfillKnowledgeDocumentEmbeddings(
	supabase: DbClient,
	organizationId: string,
	documentId: string,
	content: string
): Promise<void> {
	try {
		const { data: existingChunks, error: fetchErr } = await supabase
			.from('knowledge_chunks')
			.select('id, content')
			.eq('organization_id', organizationId)
			.eq('document_id', documentId)
			.order('id', { ascending: true });

		if (fetchErr) return;

		if (!existingChunks || existingChunks.length === 0) {
			await syncKnowledgeChunksWithEmbeddings(supabase, organizationId, documentId, content);
			return;
		}

		const targetChunks = existingChunks.slice(0, 12);
		const embeddingResults = await Promise.all(
			targetChunks.map((chunk) => generateTextEmbedding(chunk.content))
		);

		let totalEmbedTokens = 0;
		const updates: Array<Promise<unknown>> = [];
		for (let i = 0; i < targetChunks.length; i++) {
			const emb = embeddingResults[i];
			if (!emb) continue;
			totalEmbedTokens += emb.inputTokens;
			updates.push(
				Promise.resolve(
					supabase
						.from('knowledge_chunks')
						.update({ embedding: formatPgVector(emb.values) })
						.eq('id', targetChunks[i].id)
						.eq('organization_id', organizationId)
				)
			);
		}
		if (updates.length > 0) {
			await Promise.all(updates);
		}
		if (totalEmbedTokens > 0) {
			await recordAiUsageLedger({
				organizationId,
				action: 'embed',
				billableUnits: 0,
				model: GEMINI_EMBEDDING_MODEL,
				inputTokens: totalEmbedTokens,
				outputTokens: 0
			});
		}
	} catch (err) {
		console.warn(
			'[pgBackfillKnowledgeDocumentEmbeddings] Continuando solo con FTS:',
			err instanceof Error ? err.message : err
		);
	}
}

export async function pgAddKnowledgeDocument(
	supabase: DbClient,
	params: {
		organizationId: string;
		sourceType: 'faq' | 'text' | 'file' | 'url';
		title: string;
		question: string;
		answer: string;
		content: string;
		url: string;
		file?: KnowledgeUploadedFile | null;
	}
): Promise<KnowledgeDocument> {
	const [orgLimitRes, docCountRes] = await Promise.all([
		supabase
			.from('organizations')
			.select('kb_document_limit')
			.eq('id', params.organizationId)
			.maybeSingle(),
		supabase
			.from('knowledge_documents')
			.select('id', { count: 'exact', head: true })
			.eq('organization_id', params.organizationId)
	]);

	const kbLimit = orgLimitRes.data?.kb_document_limit ?? TRIAL_KB_DOCUMENT_LIMIT;
	const existingCount = docCountRes.count ?? 0;
	if (existingCount >= kbLimit) {
		throw new Error(
			`Alcanzaste el límite de ${kbLimit} fuentes en tu Base de Conocimiento para tu plan actual.`
		);
	}

	const ingested = await ingestKnowledgeSource({
		organizationId: params.organizationId,
		sourceType: params.sourceType,
		title: params.title,
		question: params.question,
		answer: params.answer,
		content: params.content,
		url: params.url,
		file: params.file
	});

	const { data: docRow, error } = await supabase
		.from('knowledge_documents')
		.insert({
			organization_id: params.organizationId,
			title: ingested.title,
			subtitle: ingested.subtitle,
			source_type: params.sourceType,
			source_url: ingested.sourceUrl,
			storage_path: ingested.storagePath,
			content_preview: ingested.contentPreview,
			embedding_model: GEMINI_EMBEDDING_MODEL,
			status: 'ready'
		})
		.select('*')
		.single();
	if (error || !docRow) throw new Error(error?.message ?? 'No se pudo guardar el documento');

	if (ingested.fullText) {
		await syncKnowledgeChunksWithEmbeddings(
			supabase,
			params.organizationId,
			docRow.id,
			ingested.fullText
		);
	}

	return mapKnowledgeDoc(docRow);
}

export async function pgUpdateKnowledgeDocument(
	supabase: DbClient,
	params: {
		organizationId: string;
		documentId: string;
		title: string;
		content: string;
		url?: string;
	}
): Promise<KnowledgeDocument> {
	if (!isUuid(params.documentId)) throw new Error('Fuente no encontrada');

	const { data: existing, error: fetchErr } = await supabase
		.from('knowledge_documents')
		.select('*')
		.eq('id', params.documentId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (fetchErr || !existing) throw new Error(fetchErr?.message ?? 'Fuente no encontrada');

	const trimmedTitle = params.title.trim();
	const trimmedContent = params.content.trim();
	let sourceUrl = existing.source_url;

	if (existing.source_type === 'url' && params.url !== undefined) {
		const rawUrl = params.url.trim();
		if (!rawUrl) throw new Error('Ingresa una URL pública válida');
		const check = validateSafeExternalUrl(rawUrl);
		if (!check.ok) throw new Error(check.reason);
		sourceUrl = check.url.toString();
	}

	const { data: updatedRow, error: updateErr } = await supabase
		.from('knowledge_documents')
		.update({
			title: trimmedTitle,
			content_preview: trimmedContent,
			source_url: sourceUrl,
			status: 'ready',
			error_detail: null
		})
		.eq('id', params.documentId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (updateErr || !updatedRow) {
		throw new Error(updateErr?.message ?? 'No se pudo actualizar la fuente');
	}

	const { error: delChunksErr } = await supabase
		.from('knowledge_chunks')
		.delete()
		.eq('organization_id', params.organizationId)
		.eq('document_id', params.documentId);
	if (delChunksErr) throw new Error(delChunksErr.message);

	await syncKnowledgeChunksWithEmbeddings(
		supabase,
		params.organizationId,
		params.documentId,
		trimmedContent
	);

	return mapKnowledgeDoc(updatedRow);
}

export async function pgDeleteKnowledgeDocument(
	supabase: DbClient,
	organizationId: string,
	documentId: string
): Promise<{ deletedId: string }> {
	if (!isUuid(documentId)) throw new Error('Fuente no encontrada');

	const { data, error } = await supabase
		.from('knowledge_documents')
		.delete()
		.eq('id', documentId)
		.eq('organization_id', organizationId)
		.select('id, storage_path')
		.maybeSingle();
	if (error) throw new Error(error.message);
	if (!data) throw new Error('Fuente no encontrada');

	if (data.storage_path) {
		await deletePrivateStorageFile(organizationId, data.storage_path, 'knowledge-files');
	}

	return { deletedId: data.id };
}

export async function pgRetryKnowledgeDocument(
	supabase: DbClient,
	organizationId: string,
	documentId: string
): Promise<KnowledgeDocument> {
	if (!isUuid(documentId)) throw new Error('Fuente no encontrada');

	const { data: existing, error: fetchErr } = await supabase
		.from('knowledge_documents')
		.select('*')
		.eq('id', documentId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (fetchErr || !existing) throw new Error(fetchErr?.message ?? 'Fuente no encontrada');

	try {
		const reingested = await reingestKnowledgeFileOrUrl({
			organizationId,
			sourceType: existing.source_type as KnowledgeDocument['source_type'],
			sourceUrl: existing.source_url,
			storagePath: existing.storage_path,
			title: existing.title,
			existingContent: existing.content_preview
		});

		const { data: updatedRow, error: updateErr } = await supabase
			.from('knowledge_documents')
			.update({
				content_preview: reingested.contentPreview,
				embedding_model: reingested.embeddingModel,
				status: 'ready',
				error_detail: null
			})
			.eq('id', documentId)
			.eq('organization_id', organizationId)
			.select('*')
			.single();
		if (updateErr || !updatedRow) {
			throw new Error(updateErr?.message ?? 'No se pudo actualizar la fuente');
		}

		const { error: delChunksErr } = await supabase
			.from('knowledge_chunks')
			.delete()
			.eq('organization_id', organizationId)
			.eq('document_id', documentId);
		if (delChunksErr) throw new Error(delChunksErr.message);

		await syncKnowledgeChunksWithEmbeddings(
			supabase,
			organizationId,
			documentId,
			reingested.fullText
		);

		return mapKnowledgeDoc(updatedRow);
	} catch (err) {
		const detail = err instanceof Error ? err.message : 'Error al reintentar indexación';
		await supabase
			.from('knowledge_documents')
			.update({ status: 'error', error_detail: detail.slice(0, 300) })
			.eq('id', documentId)
			.eq('organization_id', organizationId);
		throw err instanceof Error ? err : new Error(detail);
	}
}

async function ensurePgDemoLeadRecords(
	supabase: DbClient,
	organizationId: string,
	ownerUserId: string | null
) {
	const [{ data: stageRows, error: stageErr }, { data: orgRow }] = await Promise.all([
		supabase
			.from('pipeline_stages')
			.select('id, pipeline_id, name, slug, position, is_terminal')
			.eq('organization_id', organizationId)
			.eq('is_terminal', false)
			.order('position', { ascending: true }),
		supabase.from('organizations').select('currency').eq('id', organizationId).maybeSingle()
	]);

	if (stageErr || !stageRows || stageRows.length === 0) {
		throw new Error(stageErr?.message ?? 'No hay etapas activas en el pipeline');
	}

	const firstStage = stageRows[0];
	let { data: contactRow } = await supabase
		.from('contacts')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('email', DEMO_SIM_CONTACT_EMAIL)
		.limit(1)
		.maybeSingle();

	if (!contactRow) {
		const { data: insertedContact, error: contactErr } = await supabase
			.from('contacts')
			.insert({
				organization_id: organizationId,
				name: DEMO_SIM_CONTACT_NAME,
				company: 'Simulador IA',
				role_title: 'Prospecto de prueba',
				email: DEMO_SIM_CONTACT_EMAIL,
				owner_user_id: ownerUserId,
				tags: ['demo-ia'],
				lead_score: 50,
				ai_intent_label: 'Lead nuevo (simulación)',
				lead_summary: 'Listo para iniciar prueba con el asistente IA.',
				next_step_title: 'Esperando primer mensaje de prueba',
				next_step_at: new Date().toISOString()
			})
			.select('*')
			.single();
		if (contactErr || !insertedContact) {
			throw new Error(contactErr?.message ?? 'No se pudo crear el contacto demo');
		}
		contactRow = insertedContact;
	}

	let { data: dealRow } = await supabase
		.from('deals')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('contact_id', contactRow.id)
		.order('created_at', { ascending: false })
		.limit(1)
		.maybeSingle();

	if (!dealRow) {
		const { data: insertedDeal, error: dealErr } = await supabase
			.from('deals')
			.insert({
				organization_id: organizationId,
				pipeline_id: firstStage.pipeline_id,
				stage_id: firstStage.id,
				contact_id: contactRow.id,
				owner_user_id: ownerUserId ?? contactRow.owner_user_id,
				title: DEMO_SIM_DEAL_TITLE,
				deal_type: 'Prueba IA',
				value_cents: 0,
				currency: orgRow?.currency ?? 'MXN',
				position: 1000,
				last_moved_by: 'ai',
				ai_last_reason: 'Lead nuevo listo para probar el asistente IA.',
				next_step_title: 'Esperando primer mensaje de prueba',
				next_step_at: new Date().toISOString()
			})
			.select('*')
			.single();
		if (dealErr || !insertedDeal) {
			throw new Error(dealErr?.message ?? 'No se pudo crear la oportunidad demo');
		}
		dealRow = insertedDeal;
	}

	return { openStages: stageRows, firstStage, contactRow, dealRow };
}

export async function pgEnsureAndResetDemoLead(
	supabase: DbClient,
	organizationId: string,
	ownerUserId: string | null
): Promise<DemoLeadState> {
	const { firstStage, contactRow, dealRow } = await ensurePgDemoLeadRecords(
		supabase,
		organizationId,
		ownerUserId
	);
	const nowIso = new Date().toISOString();

	const [{ error: cErr }, { error: dErr }] = await Promise.all([
		supabase
			.from('contacts')
			.update({
				name: DEMO_SIM_CONTACT_NAME,
				company: 'Simulador IA',
				tags: ['demo-ia'],
				owner_user_id: ownerUserId ?? contactRow.owner_user_id,
				lead_score: 50,
				ai_intent_label: 'Lead nuevo (simulación)',
				lead_summary: 'Listo para iniciar prueba con el asistente IA.',
				next_step_title: 'Esperando primer mensaje de prueba',
				next_step_at: nowIso
			})
			.eq('id', contactRow.id)
			.eq('organization_id', organizationId),
		supabase
			.from('deals')
			.update({
				stage_id: firstStage.id,
				owner_user_id: ownerUserId ?? dealRow.owner_user_id,
				last_moved_by: 'ai',
				ai_last_reason: 'Lead nuevo listo para probar el asistente IA.',
				next_step_title: 'Esperando primer mensaje de prueba',
				next_step_at: nowIso,
				qualification_data: {},
				updated_at: nowIso
			})
			.eq('id', dealRow.id)
			.eq('organization_id', organizationId)
	]);

	if (cErr) throw new Error(cErr.message);
	if (dErr) throw new Error(dErr.message);

	return {
		contactId: contactRow.id,
		dealId: dealRow.id,
		stageId: firstStage.id,
		stageName: firstStage.name,
		stageSlug: firstStage.slug
	};
}

export async function pgSyncDemoLeadStageFromAi(
	supabase: DbClient,
	params: {
		organizationId: string;
		ownerUserId: string | null;
		recommendedStageName: string;
		intentSummary: string;
		followUpAction: string;
		needsHumanHandoff: boolean;
	}
): Promise<DemoLeadState> {
	const { openStages, contactRow, dealRow } = await ensurePgDemoLeadRecords(
		supabase,
		params.organizationId,
		params.ownerUserId
	);
	const targetStage = matchOpenStage(openStages, params.recommendedStageName, dealRow.stage_id);
	const nowIso = new Date().toISOString();

	const [{ error: dErr }, { error: cErr }] = await Promise.all([
		supabase
			.from('deals')
			.update({
				stage_id: targetStage.id,
				last_moved_by: 'ai',
				ai_last_reason: params.intentSummary,
				next_step_title: params.followUpAction,
				next_step_at: nowIso,
				qualification_data: {
					demo_simulation: true,
					needs_human_handoff: params.needsHumanHandoff,
					recommended_stage_name: targetStage.name,
					updated_at: nowIso
				},
				updated_at: nowIso
			})
			.eq('id', dealRow.id)
			.eq('organization_id', params.organizationId),
		supabase
			.from('contacts')
			.update({
				ai_intent_label: params.intentSummary,
				lead_summary: params.followUpAction,
				next_step_title: params.followUpAction,
				lead_score: scoreForDemoStage(targetStage.slug)
			})
			.eq('id', contactRow.id)
			.eq('organization_id', params.organizationId)
	]);

	if (dErr) throw new Error(dErr.message);
	if (cErr) throw new Error(cErr.message);

	return {
		contactId: contactRow.id,
		dealId: dealRow.id,
		stageId: targetStage.id,
		stageName: targetStage.name,
		stageSlug: targetStage.slug
	};
}
