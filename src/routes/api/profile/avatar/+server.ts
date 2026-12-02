import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '$lib/server/auth';
import { updateUserProfile } from '$lib/server/crm/repository';
import {
	buildUserAvatarUrl,
	MAX_AVATAR_BYTES,
	uploadUserAvatarFile
} from '$lib/server/storage';

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);

	let fd: FormData;
	try {
		fd = await event.request.formData();
	} catch {
		return json({ error: 'Solicitud multipart inválida.' }, { status: 400 });
	}

	const rawFile = fd.get('file');
	if (!(rawFile instanceof File) || rawFile.size === 0) {
		return json({ error: 'Selecciona una imagen válida para tu foto de perfil.' }, { status: 400 });
	}

	if (rawFile.size > MAX_AVATAR_BYTES) {
		return json({ error: 'La foto de perfil excede el límite de 2 MB.' }, { status: 413 });
	}

	const cleanMime = rawFile.type.split(';')[0]?.trim().toLowerCase() ?? '';
	if (!ALLOWED_AVATAR_MIMES.has(cleanMime)) {
		return json(
			{ error: 'Formato no permitido. Usa JPG, PNG o WebP.' },
			{ status: 415 }
		);
	}

	try {
		const bytes = new Uint8Array(await rawFile.arrayBuffer());
		const uploaded = await uploadUserAvatarFile({
			userId: user.id,
			bytes,
			mimeType: cleanMime
		});
		const avatarUrl = buildUserAvatarUrl(user.id, uploaded.storagePath, Date.now());
		const updated = await updateUserProfile(
			user.id,
			{ avatarUrl },
			event.locals
		);
		return json({
			ok: true,
			avatarUrl: updated.avatar_url ?? avatarUrl,
			profile: updated
		});
	} catch (err) {
		return json(
			{
				error: err instanceof Error ? err.message : 'No se pudo actualizar la foto de perfil.'
			},
			{ status: 400 }
		);
	}
};
