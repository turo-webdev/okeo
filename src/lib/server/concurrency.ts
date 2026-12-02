/**
 * Ejecuta `worker` sobre `items` con un límite máximo de concurrencia en vuelo,
 * preservando el orden original de resultados.
 */
export async function mapWithConcurrency<T, R>(
	items: readonly T[],
	concurrency: number,
	worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
	if (items.length === 0) return [];
	const limit = Math.max(1, Math.min(Math.floor(concurrency), items.length));
	const results = new Array<R>(items.length);
	let cursor = 0;

	async function runLane() {
		while (true) {
			const idx = cursor++;
			if (idx >= items.length) return;
			results[idx] = await worker(items[idx], idx);
		}
	}

	await Promise.all(Array.from({ length: limit }, () => runLane()));
	return results;
}
