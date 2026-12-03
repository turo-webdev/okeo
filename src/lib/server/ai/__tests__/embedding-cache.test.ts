import { describe, expect, it, vi } from 'vitest';
import {
	EMBEDDING_CONCURRENCY,
	embedKnowledgeChunks,
	MAX_DOCUMENT_EMBEDDINGS
} from '../knowledge-index';
import { createQueryEmbeddingCache } from '../query-embeddings';

describe('bounded query vector cache', () => {
	it('deduplicates concurrent queries, isolates tenants, and expires vectors', async () => {
		let now = 0;
		const embed = vi.fn(async () => ({ values: [1, 2], inputTokens: 3 }));
		const query = createQueryEmbeddingCache(embed, { now: () => now, ttlMs: 10, capacity: 2 });
		await Promise.all([query('org-a', 'hello'), query('org-a', 'hello')]);
		expect(embed).toHaveBeenCalledTimes(1);
		await query('org-b', 'hello');
		expect(embed).toHaveBeenCalledTimes(2);
		now = 11;
		await query('org-a', 'hello');
		expect(embed).toHaveBeenCalledTimes(3);
	});
	it('evicts old entries and retries empty or failed embeddings', async () => {
		const embed = vi
			.fn()
			.mockResolvedValue(null)
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ values: [1], inputTokens: 1 });
		const query = createQueryEmbeddingCache(embed, { capacity: 1 });
		await query('org', 'a');
		await query('org', 'a');
		expect(embed).toHaveBeenCalledTimes(2);
		await query('org', 'b');
		await query('org', 'a');
		expect(embed).toHaveBeenCalledTimes(4);
	});
});

describe('knowledge embedding policy', () => {
	it('bounds both batch size and concurrency while preserving chunk order', async () => {
		let active = 0;
		let peak = 0;
		const embed = vi.fn(async (text: string) => {
			active += 1;
			peak = Math.max(peak, active);
			await new Promise((resolve) => setTimeout(resolve, 1));
			active -= 1;
			return { values: [Number(text)], inputTokens: 1 };
		});
		const result = await embedKnowledgeChunks(
			Array.from({ length: 30 }, (_, index) => String(index)),
			embed
		);
		expect(result).toHaveLength(MAX_DOCUMENT_EMBEDDINGS);
		expect(peak).toBeLessThanOrEqual(EMBEDDING_CONCURRENCY);
		expect(result.map((item) => item?.values[0])).toEqual(
			Array.from({ length: MAX_DOCUMENT_EMBEDDINGS }, (_, index) => index)
		);
	});
});
