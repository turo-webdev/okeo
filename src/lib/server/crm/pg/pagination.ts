/** Paginate explicit projections so PostgREST's row cap cannot silently truncate totals. */
export async function readAllPages<T>(
	read: (
		from: number,
		to: number
	) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
	const rows: T[] = [];
	for (let from = 0; ; from += 500) {
		const result = await read(from, from + 499);
		if (result.error) throw new Error(result.error.message);
		rows.push(...(result.data ?? []));
		if ((result.data?.length ?? 0) < 500) return rows;
	}
}
