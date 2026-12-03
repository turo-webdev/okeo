/** Compare JSON payloads without retaining a second serialized copy in caches. */
export function equalJson(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object')
		return false;
	if (Array.isArray(left) || Array.isArray(right)) {
		return (
			Array.isArray(left) &&
			Array.isArray(right) &&
			left.length === right.length &&
			left.every((value, index) => equalJson(value, right[index]))
		);
	}
	const first = left as Record<string, unknown>;
	const second = right as Record<string, unknown>;
	const keys = Object.keys(first);
	return (
		keys.length === Object.keys(second).length &&
		keys.every(
			(key) =>
				Object.prototype.hasOwnProperty.call(second, key) && equalJson(first[key], second[key])
		)
	);
}
