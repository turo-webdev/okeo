import type { Json } from '$lib/types/database.types';
import type { KnowledgeDocument } from '$lib/types/domain';
import { GEMINI_EMBEDDING_MODEL } from '$lib/server/ai/client';
import { embedKnowledgeChunks, KNOWLEDGE_CHUNK_CHARS, KNOWLEDGE_CHUNK_OVERLAP, MAX_DOCUMENT_EMBEDDINGS } from '$lib/server/ai/knowledge-index';
import { ingestKnowledgeSource, reingestKnowledgeFileOrUrl, type KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { chunkKnowledgeText, formatPgVector, validateSafeExternalUrl } from '$lib/server/ai/rag';
import { recordAiUsageLedger } from '$lib/server/ai/usage';
import { TRIAL_KB_DOCUMENT_LIMIT } from '$lib/server/billing/plans';
import { deletePrivateStorageFile } from '$lib/server/storage';
import { isUuid, mapKnowledgeDoc, type DbClient } from './shared';

async function syncKnowledgeChunksWithEmbeddings(
	supabase: DbClient,
	organizationId: string,
	documentId: string,
	content: string
): Promise<void> {
	const chunks = chunkKnowledgeText(content, KNOWLEDGE_CHUNK_CHARS, KNOWLEDGE_CHUNK_OVERLAP);
	if (chunks.length === 0) return;

	const embeddingResults = await embedKnowledgeChunks(chunks);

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
			.order('id', { ascending: true })
			.limit(MAX_DOCUMENT_EMBEDDINGS);

		if (fetchErr) return;

		if (!existingChunks || existingChunks.length === 0) {
			await syncKnowledgeChunksWithEmbeddings(supabase, organizationId, documentId, content);
			return;
		}
		const { data: missing, error: missingError } = await supabase.from('knowledge_chunks')
			.select('id').eq('organization_id', organizationId).eq('document_id', documentId)
			.in('id', existingChunks.map((chunk) => chunk.id)).is('embedding', null);
		if (missingError) throw new Error(missingError.message);
		const missingIds = new Set((missing ?? []).map((chunk) => chunk.id));

		const targetChunks = existingChunks.filter((chunk) => missingIds.has(chunk.id));
		const embeddingResults = await embedKnowledgeChunks(targetChunks.map((chunk) => chunk.content));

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

	const contentChanged = trimmedContent !== (existing.content_preview ?? '') || sourceUrl !== existing.source_url;
	if (!contentChanged && trimmedTitle === existing.title && existing.status === 'ready') return mapKnowledgeDoc(existing);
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

	if (contentChanged) {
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

	}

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

