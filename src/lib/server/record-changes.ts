function comparable(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(comparable);
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value)
				.filter(([key]) => key !== 'lastSyncedAt')
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([key, item]) => [key, comparable(item)])
		);
	}
	return value;
}

/** Compare provider-owned fields only, ignoring a sync timestamp that changes on every read. */
export function hasRecordChanges(existing: object, patch: object): boolean {
	return Object.entries(patch).some(
		([key, value]) =>
			JSON.stringify(comparable((existing as Record<string, unknown>)[key])) !==
			JSON.stringify(comparable(value))
	);
}
