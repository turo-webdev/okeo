import type { AdsPlatform, ContentPlatform, OrganicPlatform, Platform } from '$lib/types/domain';

export interface PlatformConnectMeta {
	id: Platform;
	label: string;
	shortHint: string;
	capabilities: string[];
	category: 'organic' | 'ads';
}

export const ORGANIC_PLATFORM_OPTIONS: Array<PlatformConnectMeta & { id: OrganicPlatform }> = [
	{
		id: 'whatsapp',
		label: 'WhatsApp',
		shortHint: 'Inbox / DMs y respuestas IA (WhatsApp Business)',
		capabilities: ['Inbox / DMs', 'Respuestas IA'],
		category: 'organic'
	},
	{
		id: 'instagram',
		label: 'Instagram',
		shortHint: 'DMs, comentarios y calendario (Posts, Reels, Stories)',
		capabilities: ['Inbox / DMs', 'Comentarios', 'Calendario'],
		category: 'organic'
	},
	{
		id: 'facebook',
		label: 'Facebook',
		shortHint: 'Messenger, comentarios, reseñas y calendario',
		capabilities: ['Messenger / DMs', 'Comentarios', 'Reseñas', 'Calendario'],
		category: 'organic'
	},
	{
		id: 'googlebusiness',
		label: 'Google Business',
		shortHint: 'Reseñas y publicaciones en tu ficha local',
		capabilities: ['Reseñas', 'Publicaciones'],
		category: 'organic'
	},
	{
		id: 'tiktok',
		label: 'TikTok',
		shortHint: 'DMs Business, comentarios y calendario de videos',
		capabilities: ['DMs (Business)', 'Comentarios', 'Calendario'],
		category: 'organic'
	},
	{
		id: 'youtube',
		label: 'YouTube',
		shortHint: 'Comentarios y calendario de Videos / Shorts',
		capabilities: ['Comentarios', 'Calendario'],
		category: 'organic'
	},
	{
		id: 'linkedin',
		label: 'LinkedIn',
		shortHint: 'Comentarios y calendario (LinkedIn restringe DMs por API)',
		capabilities: ['Comentarios', 'Calendario'],
		category: 'organic'
	}
];

export const ADS_PLATFORM_OPTIONS: Array<PlatformConnectMeta & { id: AdsPlatform }> = [
	{
		id: 'metaads',
		label: 'Meta Ads',
		shortHint: 'Campañas en Facebook e Instagram Ads',
		capabilities: ['Campañas Ads'],
		category: 'ads'
	},
	{
		id: 'googleads',
		label: 'Google Ads',
		shortHint: 'Campañas Search y tráfico en Google Ads',
		capabilities: ['Campañas Ads'],
		category: 'ads'
	},
	{
		id: 'tiktokads',
		label: 'TikTok Ads',
		shortHint: 'Campañas y métricas en TikTok Ads Manager',
		capabilities: ['Campañas Ads'],
		category: 'ads'
	}
];

export const CONTENT_PLATFORM_OPTIONS: Array<{ id: ContentPlatform; label: string }> = [
	{ id: 'instagram', label: 'Instagram' },
	{ id: 'facebook', label: 'Facebook' },
	{ id: 'tiktok', label: 'TikTok' },
	{ id: 'youtube', label: 'YouTube' },
	{ id: 'linkedin', label: 'LinkedIn' },
	{ id: 'googlebusiness', label: 'Google Business' },
	{ id: 'whatsapp', label: 'WhatsApp' }
];
