import { readResponseBytesWithLimit, validateSafeExternalUrl } from '$lib/server/ai/rag';
import { logEvent } from '$lib/server/observability';
import type { MessageAttachment } from '$lib/types/domain';
import { getSupabaseAdminClient } from './supabase-admin';

export type StorageBucket = 'dm-media' | 'knowledge-files' | 'content-media' | 'user-avatars';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_CONTENT_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

const AVATAR_MIME_EXT: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/jpg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp'
};

export function isAvatarPathOwnedByUser(storagePath: string, userId: string): boolean {
	const normalized = storagePath.trim();
	return (
		Boolean(userId.trim()) &&
		normalized.startsWith(`${userId.trim()}/`) &&
		!normalized.includes('..') &&
		!normalized.includes('\\')
	);
}

export function buildUserAvatarUrl(userId: string, storagePath: string, version?: number): string {
	const v = version ? `&v=${version}` : '';
	return `/api/media/avatar?user=${encodeURIComponent(userId)}&path=${encodeURIComponent(storagePath)}${v}`;
}

export function parseUserAvatarUrl(
	rawUrl: string
): { userId: string; storagePath: string } | null {
	const trimmed = rawUrl.trim();
	if (!trimmed.startsWith('/api/media/avatar?')) return null;
	try {
		const parsed = new URL(trimmed, 'https://okeo.local');
		if (parsed.pathname !== '/api/media/avatar') return null;
		const userId = parsed.searchParams.get('user')?.trim() ?? '';
		const storagePath = parsed.searchParams.get('path')?.trim() ?? '';
		if (!userId || !storagePath) return null;
		if (!isAvatarPathOwnedByUser(storagePath, userId)) return null;
		return { userId, storagePath };
	} catch {
		return null;
	}
}

export async function uploadUserAvatarFile(params: {
	userId: string;
	bytes: Uint8Array;
	mimeType: string;
}): Promise<{ storagePath: string; sizeBytes: number }> {
	const cleanMime = params.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
	const ext = AVATAR_MIME_EXT[cleanMime];
	if (!ext) {
		throw new Error('Formato no permitido para avatar. Usa JPG, PNG o WebP.');
	}
	if (params.bytes.byteLength === 0) {
		throw new Error('La imagen seleccionada está vacía.');
	}
	if (params.bytes.byteLength > MAX_AVATAR_BYTES) {
		throw new Error('La imagen de perfil excede el límite máximo de 2 MB.');
	}

	const storagePath = `${params.userId.trim()}/avatar.${ext}`;
	const admin = getSupabaseAdminClient();
	if (admin) {
		const { error } = await admin.storage
			.from('user-avatars')
			.upload(storagePath, params.bytes, {
				contentType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
				upsert: true
			});
		if (error) {
			throw new Error(`No se pudo guardar el avatar en Storage: ${error.message}`);
		}
	}

	return {
		storagePath,
		sizeBytes: params.bytes.byteLength
	};
}

export async function createSignedUserAvatarUrl(params: {
	userId: string;
	storagePath: string;
	expiresInSeconds?: number;
}): Promise<{ signedUrl: string; expiresInSeconds: number; mode: 'supabase' | 'mock' } | null> {
	if (!isAvatarPathOwnedByUser(params.storagePath, params.userId)) {
		return null;
	}

	const expires = Math.min(Math.max(params.expiresInSeconds ?? 300, 60), 900);
	const admin = getSupabaseAdminClient();
	if (admin) {
		const { data, error } = await admin.storage
			.from('user-avatars')
			.createSignedUrl(params.storagePath, expires);
		if (error || !data?.signedUrl) {
			throw new Error(error?.message ?? 'No se pudo generar la Signed URL del avatar');
		}
		return {
			signedUrl: data.signedUrl,
			expiresInSeconds: expires,
			mode: 'supabase'
		};
	}

	return {
		signedUrl: `/api/media/mock?path=${encodeURIComponent(params.storagePath)}`,
		expiresInSeconds: expires,
		mode: 'mock'
	};
}

export function buildContentMediaUrl(organizationId: string, storagePath: string): string {
	return `/api/media/content?org=${encodeURIComponent(organizationId)}&path=${encodeURIComponent(storagePath)}`;
}

export function parseContentMediaUrl(
	rawUrl: string
): { organizationId: string; storagePath: string } | null {
	const trimmed = rawUrl.trim();
	if (!trimmed.startsWith('/api/media/content?')) return null;
	try {
		const parsed = new URL(trimmed, 'https://okeo.local');
		if (parsed.pathname !== '/api/media/content') return null;
		const organizationId = parsed.searchParams.get('org')?.trim() ?? '';
		const storagePath = parsed.searchParams.get('path')?.trim() ?? '';
		if (!organizationId || !storagePath) return null;
		if (!isPathOwnedByOrganization(storagePath, organizationId)) return null;
		return { organizationId, storagePath };
	} catch {
		return null;
	}
}

export function isSafeContentMediaUrlForOrg(rawUrl: string, organizationId: string): boolean {
	const parsed = parseContentMediaUrl(rawUrl);
	return parsed !== null && parsed.organizationId === organizationId;
}

export function uint8ToBase64(bytes: Uint8Array): string {
	const CHUNK = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += CHUNK) {
		const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
		binary += String.fromCharCode(...slice);
	}
	return btoa(binary);
}

export function sanitizeStorageFileName(fileName: string, fallback = 'archivo.bin'): string {
	const base = fileName.split(/[\\/]/).pop()?.trim() ?? '';
	const clean = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '').slice(0, 80);
	return clean || fallback;
}

function defaultMimeForKind(kind: MessageAttachment['kind']): string {
	if (kind === 'audio') return 'audio/ogg';
	if (kind === 'image') return 'image/jpeg';
	return 'application/octet-stream';
}

function extensionForMime(mimeType: string, kind: MessageAttachment['kind']): string {
	const lower = mimeType.toLowerCase();
	if (lower.includes('ogg')) return 'ogg';
	if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
	if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
	if (lower.includes('wav')) return 'wav';
	if (lower.includes('png')) return 'png';
	if (lower.includes('webp')) return 'webp';
	if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
	if (lower.includes('pdf')) return 'pdf';
	if (kind === 'audio') return 'ogg';
	if (kind === 'image') return 'jpg';
	return 'bin';
}

/**
 * Capa de almacenamiento privado (buckets `dm-media` y `knowledge-files`).
 * Toda ruta debe comenzar con `{organizationId}/...` y servirse vía Signed URLs.
 */
export function isPathOwnedByOrganization(storagePath: string, organizationId: string): boolean {
	const normalized = storagePath.trim();
	return (
		Boolean(organizationId) &&
		normalized.startsWith(`${organizationId}/`) &&
		!normalized.includes('..') &&
		!normalized.includes('\\')
	);
}

export async function createSignedStorageUrl(params: {
	organizationId: string;
	storagePath: string;
	bucket?: StorageBucket;
	expiresInSeconds?: number;
}): Promise<{ signedUrl: string; expiresInSeconds: number; mode: 'supabase' | 'mock' } | null> {
	if (!isPathOwnedByOrganization(params.storagePath, params.organizationId)) {
		return null;
	}

	const expires = Math.min(Math.max(params.expiresInSeconds ?? 300, 60), 900);
	const bucket: StorageBucket = params.bucket ?? 'dm-media';
	const admin = getSupabaseAdminClient();

	if (admin) {
		const { data, error } = await admin.storage
			.from(bucket)
			.createSignedUrl(params.storagePath, expires);
		if (error || !data?.signedUrl) {
			throw new Error(error?.message ?? 'No se pudo generar la Signed URL en Storage');
		}
		return {
			signedUrl: data.signedUrl,
			expiresInSeconds: expires,
			mode: 'supabase'
		};
	}

	return {
		signedUrl: `/api/media/mock?path=${encodeURIComponent(params.storagePath)}`,
		expiresInSeconds: expires,
		mode: 'mock'
	};
}

/**
 * Descarga adjuntos entrantes desde URLs temporales externas (validadas contra SSRF)
 * y los espeja en el bucket privado `dm-media` bajo `{organization_id}/...`.
 */
export async function mirrorExternalMediaToPrivateStorage(params: {
	organizationId: string;
	conversationId: string;
	messageId: number;
	sourceUrl: string;
	mimeType?: string;
	fileName?: string;
	kind: MessageAttachment['kind'];
}): Promise<{ attachment: MessageAttachment; base64Data: string } | null> {
	const urlCheck = validateSafeExternalUrl(params.sourceUrl);
	if (!urlCheck.ok) {
		logEvent('warn', 'storage.mirror.ssrf_rejected', {
			organizationId: params.organizationId,
			reason: urlCheck.reason
		});
		return null;
	}

	try {
		const res = await fetch(urlCheck.url.toString(), {
			method: 'GET',
			redirect: 'error',
			signal: AbortSignal.timeout(10_000)
		});
		if (!res.ok) {
			logEvent('warn', 'storage.mirror.http_error', {
				organizationId: params.organizationId,
				status: res.status
			});
			return null;
		}

		const contentLen = Number(res.headers.get('content-length') ?? 0);
		if (Number.isFinite(contentLen) && contentLen > MAX_UPLOAD_BYTES) {
			logEvent('warn', 'storage.mirror.size_limit_exceeded', {
				organizationId: params.organizationId,
				contentLen
			});
			return null;
		}

		const bytes = await readResponseBytesWithLimit(res, MAX_UPLOAD_BYTES);
		if (!bytes || bytes.byteLength === 0) {
			return null;
		}
		const mimeType =
			params.mimeType?.trim() ||
			res.headers.get('content-type')?.split(';')[0]?.trim() ||
			defaultMimeForKind(params.kind);

		const ext = extensionForMime(mimeType, params.kind);
		const rawName = params.fileName?.trim() || `media-${params.messageId}.${ext}`;
		const safeName = sanitizeStorageFileName(rawName, `file.${ext}`);
		const storagePath = `${params.organizationId}/${params.conversationId}/${params.messageId}-${safeName}`;

		const admin = getSupabaseAdminClient();
		if (admin) {
			const { error } = await admin.storage
				.from('dm-media')
				.upload(storagePath, bytes, { contentType: mimeType, upsert: true });
			if (error) {
				logEvent('warn', 'storage.mirror.upload_failed', {
					organizationId: params.organizationId,
					error: error.message
				});
				return null;
			}
		}

		return {
			attachment: {
				storage_path: storagePath,
				mime_type: mimeType,
				file_name: safeName,
				size_bytes: bytes.byteLength,
				kind: params.kind
			},
			base64Data: uint8ToBase64(bytes)
		};
	} catch (err) {
		logEvent('warn', 'storage.mirror.exception', {
			organizationId: params.organizationId,
			error: err
		});
		return null;
	}
}

export async function uploadPrivateStorageFile(params: {
	organizationId: string;
	resourceId: string;
	fileName: string;
	bytes: Uint8Array;
	mimeType: string;
	bucket: StorageBucket;
	maxBytes?: number;
}): Promise<{ storagePath: string; fileName: string; sizeBytes: number }> {
	const effectiveMaxBytes =
		params.maxBytes ?? (params.bucket === 'content-media' ? MAX_CONTENT_MEDIA_BYTES : MAX_UPLOAD_BYTES);

	if (params.bytes.byteLength === 0) {
		throw new Error('El archivo seleccionado está vacío.');
	}
	if (params.bytes.byteLength > effectiveMaxBytes) {
		const maxMb = Math.round(effectiveMaxBytes / (1024 * 1024));
		throw new Error(`El archivo excede el límite máximo de ${maxMb} MB.`);
	}

	const safeName = sanitizeStorageFileName(params.fileName);
	const cleanResource = params.resourceId.replace(/[^a-zA-Z0-9._-]+/g, '') || crypto.randomUUID();
	const storagePath = `${params.organizationId}/${cleanResource}/${safeName}`;

	const admin = getSupabaseAdminClient();
	if (admin) {
		const { error } = await admin.storage
			.from(params.bucket)
			.upload(storagePath, params.bytes, {
				contentType: params.mimeType || 'application/octet-stream',
				upsert: true
			});
		if (error) {
			throw new Error(`No se pudo guardar el archivo en Storage: ${error.message}`);
		}
	}

	return {
		storagePath,
		fileName: safeName,
		sizeBytes: params.bytes.byteLength
	};
}

export async function deletePrivateStorageFile(
	organizationId: string,
	storagePath: string,
	bucket: StorageBucket
): Promise<void> {
	if (!isPathOwnedByOrganization(storagePath, organizationId)) return;
	const admin = getSupabaseAdminClient();
	if (!admin) return;

	try {
		const { error } = await admin.storage.from(bucket).remove([storagePath]);
		if (error) {
			logEvent('warn', 'storage.delete_failed', {
				organizationId,
				bucket,
				error: error.message
			});
		}
	} catch (err) {
		logEvent('warn', 'storage.delete_exception', {
			organizationId,
			bucket,
			error: err
		});
	}
}

export async function downloadPrivateStorageBytes(
	organizationId: string,
	storagePath: string,
	bucket: StorageBucket = 'dm-media',
	maxBytes?: number
): Promise<Uint8Array | null> {
	if (!isPathOwnedByOrganization(storagePath, organizationId)) return null;
	const admin = getSupabaseAdminClient();
	if (!admin) return null;

	const effectiveMaxBytes =
		maxBytes ?? (bucket === 'content-media' ? MAX_CONTENT_MEDIA_BYTES : MAX_UPLOAD_BYTES);

	try {
		const { data, error } = await admin.storage.from(bucket).download(storagePath);
		if (error || !data) return null;
		const buf = await data.arrayBuffer();
		if (buf.byteLength === 0 || buf.byteLength > effectiveMaxBytes) return null;
		return new Uint8Array(buf);
	} catch {
		return null;
	}
}

export async function downloadPrivateMediaAsBase64(
	organizationId: string,
	storagePath: string,
	bucket: StorageBucket = 'dm-media'
): Promise<string | null> {
	const bytes = await downloadPrivateStorageBytes(organizationId, storagePath, bucket);
	if (!bytes) return null;
	return uint8ToBase64(bytes);
}
