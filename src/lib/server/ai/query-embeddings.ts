import { generateTextEmbedding } from './embeddings';
import { GEMINI_EMBEDDING_MODEL } from './transport';

type Embedding = NonNullable<Awaited<ReturnType<typeof generateTextEmbedding>>>;

/** Bounded per-worker cache of query vectors only. Knowledge results are never cached here. */
export function createQueryEmbeddingCache(
	embed = generateTextEmbedding,
	options: { ttlMs?: number; capacity?: number; now?: () => number; model?: string } = {}
) {
	const entries = new Map<string, { expiresAt: number; promise: Promise<Embedding | null> }>();
	const now = options.now ?? Date.now;
	const ttl = options.ttlMs ?? 60_000;
	const capacity = Math.max(1, options.capacity ?? 32);
	return async (organizationId: string, query: string): Promise<Embedding | null> => {
		const text = query.trim().slice(0, 8000);
		if (!text) return null;
		const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
		const digest = Array.from(new Uint8Array(hash), (byte) =>
			byte.toString(16).padStart(2, '0')
		).join('');
		const key = `${organizationId}:${options.model ?? GEMINI_EMBEDDING_MODEL}:query:${digest}`;
		const cached = entries.get(key);
		if (cached && cached.expiresAt > now()) return cached.promise;
		entries.delete(key);
		while (entries.size >= capacity) entries.delete(entries.keys().next().value!);
		const entry = { expiresAt: Infinity, promise: null as unknown as Promise<Embedding | null> };
		entry.promise = embed(text).then(
			(result) => {
				if (!result) {
					if (entries.get(key) === entry) entries.delete(key);
				} else entry.expiresAt = now() + ttl;
				return result;
			},
			(error) => {
				if (entries.get(key) === entry) entries.delete(key);
				throw error;
			}
		);
		entries.set(key, entry);
		return entry.promise;
	};
}

export const getQueryEmbedding = createQueryEmbeddingCache();
