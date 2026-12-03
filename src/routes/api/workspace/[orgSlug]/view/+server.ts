import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { NO_STORE_HEADERS } from '$lib/server/auth';
import { resolveWorkspaceAccess } from '$lib/server/crm/repository';
import { readWorkspaceView, viewQuerySchema } from '$lib/server/workspace-views';

export const GET: RequestHandler = async ({ url, params, locals }) => {
	const parsed = viewQuerySchema.safeParse({ name: url.searchParams.get('name'), id: url.searchParams.get('id') || undefined });
	if (!parsed.success) return json({ error: 'Vista inválida' }, { status: 400, headers: NO_STORE_HEADERS });
	const access = await resolveWorkspaceAccess(params.orgSlug, locals);
	if (!access.authorized) return json({ error: 'Acceso denegado' }, { status: 403, headers: NO_STORE_HEADERS });
	return readWorkspaceView(parsed.data.name, parsed.data.id, access, locals);
};
