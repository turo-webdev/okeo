import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertApiOrgMember, requireApiSession } from '$lib/server/auth';
import { createSignedStorageUrl, isPathOwnedByOrganization } from '$lib/server/storage';

export const GET: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const organizationId = event.url.searchParams.get('org')?.trim() ?? '';
	const storagePath = event.url.searchParams.get('path')?.trim() ?? '';

	if (!organizationId || !storagePath) {
		throw error(400, 'Parámetros org y path requeridos');
	}

	await assertApiOrgMember(event, organizationId, user.id, 'viewer');

	if (!isPathOwnedByOrganization(storagePath, organizationId)) {
		throw error(403, 'Acceso denegado fuera del workspace');
	}

	const signed = await createSignedStorageUrl({
		organizationId,
		storagePath,
		bucket: 'content-media',
		expiresInSeconds: 300
	});

	if (!signed) {
		throw error(404, 'Archivo no encontrado en Medios');
	}

	return new Response(null, {
		status: 302,
		headers: {
			Location: signed.signedUrl,
			'Cache-Control': 'private, max-age=240'
		}
	});
};
