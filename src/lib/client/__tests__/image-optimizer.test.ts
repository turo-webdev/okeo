import { describe, expect, it } from 'vitest';
import {
	MAX_IMAGE_DIMENSION,
	SKIP_RECOMPRESS_MAX_BYTES,
	computeFitDimensions,
	formatBytesCompact,
	isVideoMediaUrl,
	replaceExtensionWithJpg,
	shouldSkipImageRecompression
} from '$lib/client/image-optimizer';

describe('Content Media browser optimizer helpers', () => {
	it('keeps dimensions within MAX_IMAGE_DIMENSION unchanged and scales oversized landscape/portrait proportionally', () => {
		expect(computeFitDimensions(1600, 1200)).toEqual({
			width: 1600,
			height: 1200,
			resized: false
		});

		expect(computeFitDimensions(4096, 2048)).toEqual({
			width: MAX_IMAGE_DIMENSION,
			height: 1024,
			resized: true
		});

		expect(computeFitDimensions(1500, 3000)).toEqual({
			width: 1024,
			height: MAX_IMAGE_DIMENSION,
			resized: true
		});
	});

	it('skips recompression only for JPEGs already <= 2048px and <= 500 KB', () => {
		expect(
			shouldSkipImageRecompression({
				mimeType: 'image/jpeg',
				fileName: 'hero.jpg',
				sizeBytes: 320 * 1024,
				width: 1920,
				height: 1080
			})
		).toBe(true);

		expect(
			shouldSkipImageRecompression({
				mimeType: 'image/png',
				fileName: 'design.png',
				sizeBytes: 200 * 1024,
				width: 1080,
				height: 1080
			})
		).toBe(false);

		expect(
			shouldSkipImageRecompression({
				mimeType: 'image/webp',
				fileName: 'banner.webp',
				sizeBytes: 180 * 1024,
				width: 1200,
				height: 800
			})
		).toBe(false);

		expect(
			shouldSkipImageRecompression({
				mimeType: 'image/jpeg',
				fileName: 'photo.jpeg',
				sizeBytes: SKIP_RECOMPRESS_MAX_BYTES + 1024,
				width: 1920,
				height: 1080
			})
		).toBe(false);

		expect(
			shouldSkipImageRecompression({
				mimeType: 'image/jpeg',
				fileName: 'camera.jpg',
				sizeBytes: 400 * 1024,
				width: 3200,
				height: 2400
			})
		).toBe(false);
	});

	it('replaces image extension with .jpg consistently', () => {
		expect(replaceExtensionWithJpg('photo.png')).toBe('photo.jpg');
		expect(replaceExtensionWithJpg('banner.webp')).toBe('banner.jpg');
		expect(replaceExtensionWithJpg('noext')).toBe('noext.jpg');
	});

	it('detects video URLs including URL-encoded internal content-media paths', () => {
		expect(isVideoMediaUrl('https://cdn.example.com/reel.mp4')).toBe(true);
		expect(
			isVideoMediaUrl(
				'/api/media/content?org=org_1&path=org_1%2Fasset_1%2Fclip-final.mov'
			)
		).toBe(true);
		expect(
			isVideoMediaUrl('/api/media/content?org=org_1&path=org_1%2Fasset_2%2Fbanner.jpg')
		).toBe(false);
	});

	it('formats byte sizes cleanly across B, KB and MB', () => {
		expect(formatBytesCompact(512)).toBe('512 B');
		expect(formatBytesCompact(245 * 1024)).toBe('245 KB');
		expect(formatBytesCompact(2.5 * 1024 * 1024)).toBe('2.5 MB');
	});
});
