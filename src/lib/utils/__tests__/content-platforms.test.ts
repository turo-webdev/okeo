import { describe, expect, it } from 'vitest';
import type { ConnectedChannel, ContentPost } from '$lib/types/domain';
import {
	getCalendarFilterPlatformOptions,
	getComposerPlatformOptions
} from '../content-platforms';

function makeChannel(
	platform: ConnectedChannel['platform'],
	status: ConnectedChannel['status'] = 'active'
): ConnectedChannel {
	return {
		id: `ch_${platform}`,
		organization_id: 'org_1',
		provider: 'zernio',
		platform,
		external_account_id: `ext_${platform}`,
		display_name: platform,
		handle_or_phone: `@${platform}`,
		status,
		metadata: {},
		created_at: '2026-12-01T00:00:00.000Z',
		updated_at: '2026-12-01T00:00:00.000Z'
	};
}

function makePost(platform: ContentPost['platform'], status: ContentPost['status'] = 'scheduled'): ContentPost {
	return {
		id: `post_${platform}_${status}`,
		organization_id: 'org_1',
		title: 'Post',
		caption: '',
		channel_ids: [],
		platform,
		media_urls: [],
		status,
		scheduled_at: '2026-12-02T12:00:00.000Z',
		published_at: null,
		timezone: 'America/Mexico_City',
		external_post_id: null,
		publish_error: null,
		is_demo: false,
		created_by: null,
		created_at: '2026-12-01T00:00:00.000Z',
		updated_at: '2026-12-01T00:00:00.000Z'
	};
}

describe('content-platforms (QW-1)', () => {
	it('muestra solo la red conectada en el composer (1 red)', () => {
		const options = getComposerPlatformOptions({
			connectedChannels: [makeChannel('instagram'), makeChannel('whatsapp')],
			zernioLive: true
		});
		expect(options.map((o) => o.id)).toEqual(['instagram']);
	});

	it('muestra multiples redes conectadas excluyendo whatsapp y canales desconectados', () => {
		const options = getComposerPlatformOptions({
			connectedChannels: [
				makeChannel('facebook'),
				makeChannel('instagram'),
				makeChannel('linkedin', 'disconnected'),
				makeChannel('whatsapp')
			],
			zernioLive: true
		});
		expect(options.map((o) => o.id)).toEqual(['instagram', 'facebook']);
	});

	it('conserva la plataforma del post al editar un borrador legacy cuya red se desconecto', () => {
		const options = getComposerPlatformOptions({
			connectedChannels: [makeChannel('instagram')],
			zernioLive: true,
			editingPlatform: 'tiktok'
		});
		expect(options).toEqual([
			{ id: 'instagram', label: 'Instagram' },
			{ id: 'tiktok', label: 'TikTok', legacyDisconnected: true }
		]);
	});

	it('devuelve lista vacia en vivo cuando no hay redes publicables conectadas', () => {
		const options = getComposerPlatformOptions({
			connectedChannels: [makeChannel('whatsapp')],
			zernioLive: true
		});
		expect(options).toEqual([]);
	});

	it('filtra el selector del calendario por redes conectadas y plataformas con posts historicos', () => {
		const optsNoHistory = getCalendarFilterPlatformOptions({
			connectedChannels: [makeChannel('instagram'), makeChannel('whatsapp')],
			posts: []
		});
		expect(optsNoHistory.map((o) => o.id)).toEqual(['instagram']);

		const optsWithHistory = getCalendarFilterPlatformOptions({
			connectedChannels: [makeChannel('instagram')],
			posts: [makePost('facebook', 'published'), makePost('whatsapp', 'published')]
		});
		expect(optsWithHistory.map((o) => o.id)).toEqual(['instagram', 'facebook', 'whatsapp']);
	});
});
