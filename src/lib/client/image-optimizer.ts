import type { MediaAsset } from '$lib/types/domain';

export const MAX_IMAGE_DIMENSION = 2048;
export const JPEG_QUALITY = 0.9;
export const SKIP_RECOMPRESS_MAX_BYTES = 500 * 1024; // 500 KB

export interface OptimizedMediaResult {
	file: File;
	optimized: boolean;
	originalSizeBytes: number;
	finalSizeBytes: number;
	width: number | null;
	height: number | null;
	mediaKind: 'image' | 'video';
}

export function computeFitDimensions(
	width: number,
	height: number,
	maxDimension = MAX_IMAGE_DIMENSION
): { width: number; height: number; resized: boolean } {
	if (width <= 0 || height <= 0) {
		return {
			width: Math.max(1, Math.round(width)),
			height: Math.max(1, Math.round(height)),
			resized: false
		};
	}

	const longSide = Math.max(width, height);
	if (longSide <= maxDimension) {
		return { width: Math.round(width), height: Math.round(height), resized: false };
	}

	const scale = maxDimension / longSide;
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
		resized: true
	};
}

export function isJpegMedia(mimeType: string, fileName: string): boolean {
	const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
	if (normalizedMime === 'image/jpeg' || normalizedMime === 'image/jpg') {
		return true;
	}
	return /\.(jpe?g)$/i.test(fileName.trim());
}

export function shouldSkipImageRecompression(params: {
	mimeType: string;
	fileName: string;
	sizeBytes: number;
	width: number;
	height: number;
}): boolean {
	return (
		isJpegMedia(params.mimeType, params.fileName) &&
		Math.max(params.width, params.height) <= MAX_IMAGE_DIMENSION &&
		params.sizeBytes > 0 &&
		params.sizeBytes <= SKIP_RECOMPRESS_MAX_BYTES
	);
}

export function replaceExtensionWithJpg(fileName: string): string {
	const trimmed = fileName.trim() || 'imagen';
	const lastDot = trimmed.lastIndexOf('.');
	if (lastDot <= 0) return `${trimmed}.jpg`;
	return `${trimmed.slice(0, lastDot)}.jpg`;
}

function isVideoFile(file: File): boolean {
	return file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name);
}

function isGifFile(file: File): boolean {
	return file.type === 'image/gif' || /\.gif$/i.test(file.name);
}

async function decodeImageForCanvas(file: File): Promise<{
	source: CanvasImageSource;
	width: number;
	height: number;
	cleanup: () => void;
}> {
	if (typeof createImageBitmap === 'function') {
		try {
			const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
			return {
				source: bitmap,
				width: bitmap.width,
				height: bitmap.height,
				cleanup: () => bitmap.close()
			};
		} catch {
			// Fallback to HTMLImageElement below
		}
	}

	const objectUrl = URL.createObjectURL(file);
	const img = new Image();
	img.decoding = 'async';

	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve();
		img.onerror = () => reject(new Error('No pudimos decodificar la imagen seleccionada.'));
		img.src = objectUrl;
	});

	return {
		source: img,
		width: img.naturalWidth || img.width,
		height: img.naturalHeight || img.height,
		cleanup: () => URL.revokeObjectURL(objectUrl)
	};
}

async function encodeCanvasToJpeg(
	canvas: HTMLCanvasElement,
	quality = JPEG_QUALITY
): Promise<Blob | null> {
	return await new Promise<Blob | null>((resolve) => {
		canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
	});
}

/**
 * Optimiza imágenes en el navegador antes de subirlas a Supabase Storage:
 * - Videos (MP4/MOV) y GIFs animados pasan sin tocar.
 * - JPEGs ya <= 2048 px y <= 500 KB pasan intactos sin recomprimir.
 * - Imágenes más grandes o PNG/WebP se ajustan a máx. 2048 px y se exportan a JPEG 0.90 con fondo blanco.
 */
export async function optimizeContentMediaFile(file: File): Promise<OptimizedMediaResult> {
	if (isVideoFile(file)) {
		return {
			file,
			optimized: false,
			originalSizeBytes: file.size,
			finalSizeBytes: file.size,
			width: null,
			height: null,
			mediaKind: 'video'
		};
	}

	if (isGifFile(file) || typeof document === 'undefined') {
		return {
			file,
			optimized: false,
			originalSizeBytes: file.size,
			finalSizeBytes: file.size,
			width: null,
			height: null,
			mediaKind: 'image'
		};
	}

	let decoded: Awaited<ReturnType<typeof decodeImageForCanvas>> | null = null;
	try {
		decoded = await decodeImageForCanvas(file);
		const { width, height, source } = decoded;

		if (
			shouldSkipImageRecompression({
				mimeType: file.type,
				fileName: file.name,
				sizeBytes: file.size,
				width,
				height
			})
		) {
			return {
				file,
				optimized: false,
				originalSizeBytes: file.size,
				finalSizeBytes: file.size,
				width,
				height,
				mediaKind: 'image'
			};
		}

		const target = computeFitDimensions(width, height, MAX_IMAGE_DIMENSION);
		const canvas = document.createElement('canvas');
		canvas.width = target.width;
		canvas.height = target.height;

		const ctx = canvas.getContext('2d');
		if (!ctx) {
			return {
				file,
				optimized: false,
				originalSizeBytes: file.size,
				finalSizeBytes: file.size,
				width,
				height,
				mediaKind: 'image'
			};
		}

		// Fondo blanco para evitar fondos negros al convertir PNG/WebP con transparencia a JPEG
		ctx.fillStyle = '#FFFFFF';
		ctx.fillRect(0, 0, target.width, target.height);
		ctx.imageSmoothingEnabled = true;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(source, 0, 0, target.width, target.height);

		const blob = await encodeCanvasToJpeg(canvas, JPEG_QUALITY);
		if (!blob || blob.size === 0) {
			return {
				file,
				optimized: false,
				originalSizeBytes: file.size,
				finalSizeBytes: file.size,
				width,
				height,
				mediaKind: 'image'
			};
		}

		const alreadyJpeg = isJpegMedia(file.type, file.name);
		if (alreadyJpeg && !target.resized && blob.size >= file.size) {
			return {
				file,
				optimized: false,
				originalSizeBytes: file.size,
				finalSizeBytes: file.size,
				width,
				height,
				mediaKind: 'image'
			};
		}

		const nextFile = new File([blob], replaceExtensionWithJpg(file.name), {
			type: 'image/jpeg',
			lastModified: Date.now()
		});

		return {
			file: nextFile,
			optimized: true,
			originalSizeBytes: file.size,
			finalSizeBytes: nextFile.size,
			width: target.width,
			height: target.height,
			mediaKind: 'image'
		};
	} catch {
		return {
			file,
			optimized: false,
			originalSizeBytes: file.size,
			finalSizeBytes: file.size,
			width: null,
			height: null,
			mediaKind: 'image'
		};
	} finally {
		decoded?.cleanup();
	}
}

export function isVideoMediaUrl(rawUrl: string): boolean {
	const trimmed = rawUrl.trim();
	if (!trimmed) return false;
	try {
		const decoded = decodeURIComponent(trimmed);
		return /\.(mp4|mov)(\?|$|#)/i.test(decoded) || /\.(mp4|mov)$/i.test(decoded);
	} catch {
		return /\.(mp4|mov)(\?|$|#)/i.test(trimmed);
	}
}

export function formatBytesCompact(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function uploadOptimizedContentMedia(
	organizationId: string,
	file: File
): Promise<{
	asset: MediaAsset;
	publicUrl: string;
	optimization: OptimizedMediaResult;
}> {
	const optimization = await optimizeContentMediaFile(file);
	const fd = new FormData();
	fd.set('organizationId', organizationId);
	fd.set('file', optimization.file);
	fd.set('originalSizeBytes', String(optimization.originalSizeBytes));
	if (optimization.width) fd.set('width', String(optimization.width));
	if (optimization.height) fd.set('height', String(optimization.height));

	const res = await fetch('/api/content/media-upload', {
		method: 'POST',
		body: fd
	});
	const payload = (await res.json().catch(() => ({}))) as {
		asset?: MediaAsset;
		publicUrl?: string;
		error?: string;
	};
	if (!res.ok || !payload.publicUrl || !payload.asset) {
		throw new Error(payload.error || 'No se pudo subir el archivo.');
	}

	return {
		asset: payload.asset,
		publicUrl: payload.publicUrl,
		optimization
	};
}
