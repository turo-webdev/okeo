import { generateTextEmbedding } from './embeddings';
import { mapWithConcurrency } from '$lib/server/concurrency';

export const KNOWLEDGE_CHUNK_CHARS = 1200;
export const KNOWLEDGE_CHUNK_OVERLAP = 150;
export const MAX_DOCUMENT_EMBEDDINGS = 12;
export const EMBEDDING_CONCURRENCY = 3;

/** Shared ingestion/backfill policy; a failed vector still leaves text search available. */
export function embedKnowledgeChunks(chunks: string[], embed = generateTextEmbedding) {
	return mapWithConcurrency(chunks.slice(0, MAX_DOCUMENT_EMBEDDINGS), EMBEDDING_CONCURRENCY, embed);
}
