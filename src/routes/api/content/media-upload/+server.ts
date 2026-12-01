import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertApiOrgMember, requireApiSession } from '$lib/server/auth';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { isUuid } from '$lib/server/crm/repository';

const MAX_CONTENT_MEDIA_BYTES = 25 * 1024 * 1024;

const ALLOWED_MIMES = new Set([
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif',
	'video/mp4',
	'video/quicktime'
]);

const EXT_TO_MIME: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif',
	mp4: 'video/mp4',
	mov: 'video/quicktime'
};

function resolveContentMime(fileName: string, rawType: string): string | null {
	const cleaned = rawType.split(';')[0]?.trim().toLowerCase() ?? '';
	if (cleaned === 'image/jpg') return 'image/jpeg';
	if (ALLOWED_MIMES.has(cleaned)) return cleaned;
	const ext = fileName.split('.').pop()?.trim().toLowerCase() ?? '';
	return EXT_TO_MIME[ext] ?? null;
}

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);

	let fd: FormData;
	try {
		fd = await event.request.formData();
	} catch {
		return json({ error: 'Solicitud multipart inválida.' }, { status: 400 });
	}

	const organizationId = String(fd.get('organizationId') ?? '').trim();
	const rawFile = fd.get('file');
	if (!organizationId) {
		return json({ error: 'organizationId es requerido.' }, { status: 400 });
	}

	await assertApiOrgMember(event, organizationId, user.id, 'agent');

	if (
		!isZernioConfigured() ||
		event.locals.authMode !== 'supabase' ||
		!isUuid(organizationId)
	) {
		return json(
			{
				error:
					'La subida directa de medios requiere Zernio configurado en un workspace real.'
			},
			{ status: 422 }
		);
	}

	if (!(rawFile instanceof File) || rawFile.size <= 0) {
		return json({ error: 'Selecciona una imagen o video válido para subir.' }, { status: 400 });
	}

	if (rawFile.size > MAX_CONTENT_MEDIA_BYTES) {
		return json({ error: 'El archivo excede el límite de 25 MB.' }, { status: 413 });
	}

	const contentType = resolveContentMime(rawFile.name, rawFile.type);
	if (!contentType) {
		return json(
			{
				error: 'Formato no permitido. Usa JPG, PNG, WebP, GIF, MP4 o MOV.'
			},
			{ status: 415 }
		);
	}

	try {
		const presign = await getChannelProvider().getMediaPresignedUrl({
			filename: rawFile.name.slice(0, 140) || `media-${Date.now()}`,
			contentType,
			size: rawFile.size
		});

		const putRes = await fetch(presign.uploadUrl, {
			method: 'PUT',
			headers: {
				'Content-Type': contentType
			},
			body: await rawFile.arrayBuffer()
		});
		if (!putRes.ok) {
			return json(
				{ error: 'No se pudo completar la subida del archivo al almacenamiento de Zernio.' },
				{ status: 502 }
			);
		}

		return json({
			ok: true,
			publicUrl: presign.publicUrl,
			contentType
		});
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudo subir el medio a Zernio.'
			},
			{ status: 502 }
		);
	}
};
