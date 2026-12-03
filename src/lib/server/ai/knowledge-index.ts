import { mapWithConcurrency } from '$lib/server/concurrency';
import { generateTextEmbedding } from './embeddings';
import { chunkKnowledgeText, formatPgVector } from './rag';
import { GEMINI_EMBEDDING_MODEL } from './transport';
import { recordAiUsageLedger } from './usage';

export const KNOWLEDGE_CHUNK_CHARS = 1200;
export const KNOWLEDGE_CHUNK_OVERLAP = 150;
export const MAX_DOCUMENT_EMBEDDINGS = 12;
export const EMBEDDING_CONCURRENCY = 3;

/** Shared ingestion/backfill policy; a failed vector still leaves text search available. */
export function embedKnowledgeChunks(chunks: string[], embed = generateTextEmbedding) {
	return mapWithConcurrency(chunks.slice(0, MAX_DOCUMENT_EMBEDDINGS), EMBEDDING_CONCURRENCY, embed);
}

export async function recordKnowledgeEmbeddingUsage(organizationId: string, inputTokens: number) {
	if (inputTokens > 0)
		await recordAiUsageLedger({
			organizationId,
			action: 'embed',
			billableUnits: 0,
			model: GEMINI_EMBEDDING_MODEL,
			inputTokens,
			outputTokens: 0
		});
}

/** Prepare outside the DB transaction; publish the entire text index atomically. */
export async function buildKnowledgeIndex(organizationId: string, content: string) {
	const chunks = chunkKnowledgeText(content, KNOWLEDGE_CHUNK_CHARS, KNOWLEDGE_CHUNK_OVERLAP);
	const embeddings = await embedKnowledgeChunks(chunks);
	await recordKnowledgeEmbeddingUsage(
		organizationId,
		embeddings.reduce((sum, result) => sum + (result?.inputTokens ?? 0), 0)
	);
	return chunks.map((chunk, index) => ({
		content: chunk,
		embedding: embeddings[index] ? formatPgVector(embeddings[index]!.values) : null
	}));
}
