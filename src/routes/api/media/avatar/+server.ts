import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '$lib/server/auth';
import { createSignedUserAvatarUrl, isAvatarPathOwnedByUser } from '$lib/server/storage';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';

async function canAccessUserAvatar(
	requesterUserId: string,
	targetUserId: string,
	locals: App.Locals
): Promise<boolean> {
	if (requesterUserId === targetUserId) return true;

	const admin = getSupabaseAdminClient();
	if (admin) {
		const [{ data: mine }, { data: theirs }] = await Promise.all([
			admin
				.from('organization_members')
				.select('organization_id')
				.eq('user_id', requesterUserId),
			admin
				.from('organization_members')
				.select('organization_id')
				.eq('user_id', targetUserId)
		]);
		const myOrgs = new Set((mine ?? []).map((r) => r.organization_id));
		return (theirs ?? []).some((r) => myOrgs.has(r.organization_id));
	}

	if (locals.supabase) {
		const { data } = await locals.supabase
			.from('organization_members')
			.select('organization_id')
			.eq('user_id', targetUserId)
			.limit(1);
		return Boolean(data && data.length > 0);
	}

	return false;
}

export const GET: RequestHandler = async (event) => {
	const user = await requireApiSession(event);
	const targetUserId = event.url.searchParams.get('user')?.trim() ?? '';
	const storagePath = event.url.searchParams.get('path')?.trim() ?? '';

	if (!targetUserId || !storagePath) {
		throw error(400, 'Parámetros user y path requeridos');
	}

	if (!isAvatarPathOwnedByUser(storagePath, targetUserId)) {
		throw error(403, 'Acceso denegado fuera del perfil del usuario');
	}

	const allowed = await canAccessUserAvatar(user.id, targetUserId, event.locals);
	if (!allowed) {
		throw error(403, 'Sin permisos para ver este avatar');
	}

	const signed = await createSignedUserAvatarUrl({
		userId: targetUserId,
		storagePath,
		expiresInSeconds: 300
	});

	if (!signed) {
		throw error(404, 'Avatar no encontrado');
	}

	return new Response(null, {
		status: 302,
		headers: {
			Location: signed.signedUrl,
			'Cache-Control': 'private, max-age=240'
		}
	});
};
