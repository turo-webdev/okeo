export interface FormActionResult {
	ok: boolean;
	type?: string;
	data?: unknown;
}

/**
 * Envía un `FormData` a una FormAction de SvelteKit parseando el JSON resultante
 * y evaluando `res.ok` + `payload.type` de forma uniforme.
 */
export async function postFormAction(
	url: string,
	body: FormData,
	fetchFn: typeof globalThis.fetch = fetch
): Promise<FormActionResult> {
	const res = await fetchFn(url, {
		method: 'POST',
		headers: { 'x-sveltekit-action': 'true' },
		body
	});
	let payload: { type?: string; data?: unknown } | undefined;
	try {
		payload = (await res.json()) as { type?: string; data?: unknown };
	} catch {
		payload = undefined;
	}
	const type = payload?.type;
	const ok = res.ok && type !== 'failure' && type !== 'error';
	return { ok, type, data: payload?.data };
}
