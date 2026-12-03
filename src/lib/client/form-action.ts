import { deserialize } from '$app/forms';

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
		headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
		body
	});
	try {
		const payload = deserialize(await res.text());
		return {
			ok: res.ok && payload.type === 'success',
			type: payload.type,
			data: payload.type === 'success' || payload.type === 'failure' ? payload.data : undefined
		};
	} catch {
		return { ok: false };
	}
}
