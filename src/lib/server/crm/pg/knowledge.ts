import { GEMINI_EMBEDDING_MODEL } from '$lib/server/ai/client';
import {
	buildKnowledgeIndex,
	embedKnowledgeChunks,
	MAX_DOCUMENT_EMBEDDINGS,
	recordKnowledgeEmbeddingUsage
} from '$lib/server/ai/knowledge-index';
import {
	ingestKnowledgeSource,
	reingestKnowledgeFileOrUrl,
	type KnowledgeUploadedFile
} from '$lib/server/ai/knowledge-ingest';
import { formatPgVector, validateSafeExternalUrl } from '$lib/server/ai/rag';
import { TRIAL_KB_DOCUMENT_LIMIT } from '$lib/server/billing/plans';
import { deletePrivateStorageFile } from '$lib/server/storage';
import type { Json } from '$lib/types/database.types';
import type { KnowledgeDocument } from '$lib/types/domain';
import { isUuid, mapKnowledgeDoc, type DbClient } from './shared';

async function syncKnowledgeChunksWithEmbeddings(
	supabase: DbClient,
	organizationId: string,
	documentId: string,
	content: string,
	expectedUpdatedAt: string
): Promise<KnowledgeDocument> {
	const rows = await buildKnowledgeIndex(organizationId, content);
	const { data, error } = await supabase.rpc('replace_knowledge_index_rpc', {
		p_org_id: organizationId,
		p_document_id: documentId,
		p_expected_updated_at: expectedUpdatedAt,
		p_chunks: rows as Json
	});
	if (error || !data)
		throw new Error(error?.message ?? 'No se pudo guardar el índice de conocimiento.');
	return mapKnowledgeDoc(data as unknown as Parameters<typeof mapKnowledgeDoc>[0]);
}

async function markIndexError(
	supabase: DbClient,
	organizationId: string,
	documentId: string,
	expectedUpdatedAt: string,
	failure: unknown
) {
	const detail = failure instanceof Error ? failure.message : 'No se pudo indexar la fuente.';
	const result = await supabase
		.from('knowledge_documents')
		.update({ status: 'error', error_detail: detail.slice(0, 300) })
		.eq('organization_id', organizationId)
		.eq('id', documentId)
		.eq('updated_at', expectedUpdatedAt);
	if (result.error) console.warn('[knowledge.index] No se pudo registrar el estado de error.');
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

		if (fetchErr) throw new Error(fetchErr.message);

		if (!existingChunks || existingChunks.length === 0) {
			const doc = await supabase
				.from('knowledge_documents')
				.select('updated_at, content_preview, status')
				.eq('organization_id', organizationId)
				.eq('id', documentId)
				.single();
			if (doc.error || !doc.data) throw new Error('No se pudo leer la fuente.');
			if (doc.data.status !== 'ready') return;
			await syncKnowledgeChunksWithEmbeddings(
				supabase,
				organizationId,
				documentId,
				doc.data.content_preview ?? content,
				doc.data.updated_at
			);
			return;
		}
		const { data: missing, error: missingError } = await supabase
			.from('knowledge_chunks')
			.select('id')
			.eq('organization_id', organizationId)
			.eq('document_id', documentId)
			.in(
				'id',
				existingChunks.map((chunk) => chunk.id)
			)
			.is('embedding', null);
		if (missingError) throw new Error(missingError.message);
		const missingIds = new Set((missing ?? []).map((chunk) => chunk.id));

		const targetChunks = existingChunks.filter((chunk) => missingIds.has(chunk.id));
		const embeddingResults = await embedKnowledgeChunks(targetChunks.map((chunk) => chunk.content));

		const totalEmbedTokens = embeddingResults.reduce(
			(sum, result) => sum + (result?.inputTokens ?? 0),
			0
		);
		await recordKnowledgeEmbeddingUsage(organizationId, totalEmbedTokens);
		const updates: Array<Promise<unknown>> = [];
		for (let i = 0; i < targetChunks.length; i++) {
			const emb = embeddingResults[i];
			if (!emb) continue;
			updates.push(
				Promise.resolve(
					supabase
						.from('knowledge_chunks')
						.update({ embedding: formatPgVector(emb.values) })
						.eq('id', targetChunks[i].id)
						.eq('organization_id', organizationId)
						.is('embedding', null)
						.then(({ error }) => {
							if (error) throw new Error(error.message);
						})
				)
			);
		}
		if (updates.length > 0) {
			await Promise.all(updates);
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

	if (orgLimitRes.error || docCountRes.error)
		throw new Error('No se pudo verificar el límite de conocimiento. Intenta nuevamente.');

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
			status: 'processing'
		})
		.select('*')
		.single();
	if (error || !docRow) throw new Error(error?.message ?? 'No se pudo guardar el documento');

	try {
		return await syncKnowledgeChunksWithEmbeddings(
			supabase,
			params.organizationId,
			docRow.id,
			ingested.fullText,
			docRow.updated_at
		);
	} catch (failure) {
		await markIndexError(supabase, params.organizationId, docRow.id, docRow.updated_at, failure);
		throw failure;
	}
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

	const contentChanged =
		trimmedContent !== (existing.content_preview ?? '') || sourceUrl !== existing.source_url;
	if (!contentChanged && trimmedTitle === existing.title && existing.status === 'ready')
		return mapKnowledgeDoc(existing);
	const { data: updatedRow, error: updateErr } = await supabase
		.from('knowledge_documents')
		.update({
			title: trimmedTitle,
			content_preview: trimmedContent,
			source_url: sourceUrl,
			status: contentChanged ? 'processing' : existing.status,
			error_detail: null
		})
		.eq('id', params.documentId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (updateErr || !updatedRow) {
		throw new Error(updateErr?.message ?? 'No se pudo actualizar la fuente');
	}

	if (!contentChanged) return mapKnowledgeDoc(updatedRow);
	try {
		return await syncKnowledgeChunksWithEmbeddings(
			supabase,
			params.organizationId,
			params.documentId,
			trimmedContent,
			updatedRow.updated_at
		);
	} catch (failure) {
		await markIndexError(
			supabase,
			params.organizationId,
			params.documentId,
			updatedRow.updated_at,
			failure
		);
		throw failure;
	}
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
				status: 'processing',
				error_detail: null
			})
			.eq('id', documentId)
			.eq('organization_id', organizationId)
			.select('*')
			.single();
		if (updateErr || !updatedRow) {
			throw new Error(updateErr?.message ?? 'No se pudo actualizar la fuente');
		}

		try {
			return await syncKnowledgeChunksWithEmbeddings(
				supabase,
				organizationId,
				documentId,
				reingested.fullText,
				updatedRow.updated_at
			);
		} catch (failure) {
			await markIndexError(supabase, organizationId, documentId, updatedRow.updated_at, failure);
			throw failure;
		}
	} catch (err) {
		const detail = err instanceof Error ? err.message : 'Error al reintentar indexación';
		await supabase
			.from('knowledge_documents')
			.update({ status: 'error', error_detail: detail.slice(0, 300) })
			.eq('id', documentId)
			.eq('organization_id', organizationId)
			.eq('updated_at', existing.updated_at);
		throw err instanceof Error ? err : new Error(detail);
	}
}
