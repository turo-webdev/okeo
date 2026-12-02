import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertApiOrgMember, requireApiSession } from '$lib/server/auth';
import { createMediaAsset } from '$lib/server/crm/repository';
import {
	MAX_CONTENT_MEDIA_BYTES,
	deletePrivateStorageFile,
	uploadPrivateStorageFile
} from '$lib/server/storage';
import type { MediaAssetKind } from '$lib/types/domain';

const ALLOWED_MIME_KINDS: Record<string, MediaAssetKind> = {
	'image/jpeg': 'image',
	'image/png': 'image',
	'image/webp': 'image',
	'image/gif': 'image',
	'video/mp4': 'video',
	'video/quicktime': 'video'
};

const EXT_FALLBACK_MIMES: Record<string, { mime: string; kind: MediaAssetKind }> = {
	jpg: { mime: 'image/jpeg', kind: 'image' },
	jpeg: { mime: 'image/jpeg', kind: 'image' },
	png: { mime: 'image/png', kind: 'image' },
	webp: { mime: 'image/webp', kind: 'image' },
	gif: { mime: 'image/gif', kind: 'image' },
	mp4: { mime: 'video/mp4', kind: 'video' },
	mov: { mime: 'video/quicktime', kind: 'video' }
};

function resolveMediaType(
	fileName: string,
	rawMime: string
): { mimeType: string; mediaKind: MediaAssetKind } | null {
	const cleanMime = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
	const kind = ALLOWED_MIME_KINDS[cleanMime];
	if (kind) return { mimeType: cleanMime, mediaKind: kind };

	const ext = fileName.split('.').pop()?.trim().toLowerCase() ?? '';
	const fallback = EXT_FALLBACK_MIMES[ext];
	return fallback ? { mimeType: fallback.mime, mediaKind: fallback.kind } : null;
}

function parseOptionalPositiveInt(value: FormDataEntryValue | null): number | null {
	if (typeof value !== 'string') return null;
	const parsed = Number.parseInt(value.trim(), 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export const POST: RequestHandler = async (event) => {
	const user = await requireApiSession(event);

	let formData: FormData;
	try {
		formData = await event.request.formData();
	} catch {
		throw error(400, 'Multipart inválido');
	}

	const organizationId = String(formData.get('organizationId') ?? '').trim();
	if (!organizationId) {
		throw error(400, 'Falta organizationId');
	}

	await assertApiOrgMember(event, organizationId, user.id, 'agent');

	const file = formData.get('file');
	if (!(file instanceof File)) {
		throw error(400, 'Falta archivo multimedia');
	}
	if (file.size === 0) {
		throw error(400, 'El archivo está vacío');
	}
	if (file.size > MAX_CONTENT_MEDIA_BYTES) {
		throw error(413, 'El archivo supera el límite de 25 MB');
	}

	const resolved = resolveMediaType(file.name, file.type);
	if (!resolved) {
		throw error(415, 'Formato no soportado. Usa JPG, PNG, WebP, GIF, MP4 o MOV.');
	}

	const originalSizeBytes = parseOptionalPositiveInt(formData.get('originalSizeBytes'));
	const width = parseOptionalPositiveInt(formData.get('width'));
	const height = parseOptionalPositiveInt(formData.get('height'));

	const assetId = crypto.randomUUID();
	const bytes = new Uint8Array(await file.arrayBuffer());

	const stored = await uploadPrivateStorageFile({
		organizationId,
		resourceId: assetId,
		fileName: file.name || `media-${Date.now()}`,
		bytes,
		mimeType: resolved.mimeType,
		bucket: 'content-media',
		maxBytes: MAX_CONTENT_MEDIA_BYTES
	});

	try {
		const asset = await createMediaAsset(
			{
				id: assetId,
				organizationId,
				userId: user.id,
				storagePath: stored.storagePath,
				fileName: stored.fileName,
				mimeType: resolved.mimeType,
				mediaKind: resolved.mediaKind,
				sizeBytes: stored.sizeBytes,
				originalSizeBytes: originalSizeBytes ?? stored.sizeBytes,
				width,
				height
			},
			event.locals
		);

		return json({
			asset,
			publicUrl: asset.url,
			storagePath: asset.storage_path,
			fileName: asset.file_name,
			contentType: asset.mime_type,
			sizeBytes: asset.size_bytes,
			mediaKind: asset.media_kind
		});
	} catch (err) {
		await deletePrivateStorageFile(organizationId, stored.storagePath, 'content-media');
		throw error(
			500,
			err instanceof Error ? err.message : 'No se pudo registrar el archivo en Medios'
		);
	}
};
