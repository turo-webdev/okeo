import { getChannelProvider } from '$lib/server/channels/zernio';
import {
	MAX_CONTENT_MEDIA_BYTES,
	downloadPrivateStorageBytes,
	parseContentMediaUrl
} from '$lib/server/storage';

const EXTENSION_MIME_MAP: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif',
	mp4: 'video/mp4',
	mov: 'video/quicktime'
};

function inferContentTypeFromFileName(fileName: string): string {
	const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
	return EXTENSION_MIME_MAP[ext] ?? 'application/octet-stream';
}

/**
 * Materializa URLs internas de `/api/media/content?...` en URLs públicas temporales
 * de Zernio justo al momento de publicar, programar o lanzar un anuncio en Meta/TikTok.
 * Mantiene `content_posts.media_urls` en DB apuntando al recurso permanente de Okeo.
 */
export async function materializeContentMediaUrlsForExternal(
	organizationId: string,
	urls: string[]
): Promise<string[]> {
	if (urls.length === 0) return [];

	const provider = getChannelProvider();
	const materialized: string[] = [];

	for (const rawUrl of urls) {
		const trimmed = rawUrl.trim();
		if (!trimmed) continue;

		if (trimmed.startsWith('/api/media/content')) {
			const parsed = parseContentMediaUrl(trimmed);
			if (!parsed || parsed.organizationId !== organizationId) {
				throw new Error('La URL del medio no pertenece a este workspace.');
			}

			const fileName = parsed.storagePath.split('/').pop() || 'media.jpg';
			const bytes = await downloadPrivateStorageBytes(
				organizationId,
				parsed.storagePath,
				'content-media',
				MAX_CONTENT_MEDIA_BYTES
			);
			if (!bytes) {
				throw new Error(`No pudimos leer "${fileName}" desde el almacenamiento de Medios.`);
			}

			const contentType = inferContentTypeFromFileName(fileName);
			const presign = await provider.getMediaPresignedUrl({
				filename: fileName,
				contentType,
				size: bytes.byteLength
			});

			const uploadResponse = await fetch(presign.uploadUrl, {
				method: 'PUT',
				headers: {
					'Content-Type': contentType
				},
				body: bytes as unknown as BodyInit
			});

			if (!uploadResponse.ok) {
				throw new Error(`No se pudo transferir "${fileName}" para su publicación externa.`);
			}

			materialized.push(presign.publicUrl);
			continue;
		}

		materialized.push(trimmed);
	}

	return materialized;
}
