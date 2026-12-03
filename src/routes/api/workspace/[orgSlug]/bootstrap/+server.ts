import { NO_STORE_HEADERS } from '$lib/server/auth';
import { resolveWorkspaceAccess } from '$lib/server/crm/repository';
import { readWorkspaceView } from '$lib/server/workspace-views';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const viewsSchema = z
	.array(z.enum(['inbox', 'pipeline', 'contacts', 'ai', 'settings']))
	.min(1)
	.max(5);

export const GET: RequestHandler = async ({ params, locals, url }) => {
	const parsed = viewsSchema.safeParse((url.searchParams.get('views') || 'inbox').split(','));
	if (!parsed.success)
		return json({ error: 'Vistas inválidas' }, { status: 400, headers: NO_STORE_HEADERS });
	const access = await resolveWorkspaceAccess(params.orgSlug, locals);
	if (!access.authorized)
		return json({ error: 'Acceso denegado' }, { status: 403, headers: NO_STORE_HEADERS });
	const entries = await Promise.all(
		[...new Set(parsed.data)].map(async (name) => {
			const response = await readWorkspaceView(name, undefined, access, locals);
			if (!response.ok) return { response };
			return { name, data: (await response.json()).data };
		})
	);
	const failed = entries.find((entry) => entry.response);
	if (failed?.response) return failed.response;
	return json(
		{ ok: true, data: Object.fromEntries(entries.map((entry) => [entry.name, entry.data])) },
		{ headers: NO_STORE_HEADERS }
	);
};
