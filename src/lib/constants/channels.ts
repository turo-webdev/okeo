import type { AdsPlatform, ContentPlatform, OrganicPlatform, Platform } from '$lib/types/domain';

export interface PlatformConnectMeta {
	id: Platform;
	label: string;
	shortHint: string;
	category: 'organic' | 'ads';
}

export const ORGANIC_PLATFORM_OPTIONS: Array<PlatformConnectMeta & { id: OrganicPlatform }> = [
	{
		id: 'whatsapp',
		label: 'WhatsApp',
		shortHint: 'WhatsApp Business (Meta)',
		category: 'organic'
	},
	{
		id: 'instagram',
		label: 'Instagram',
		shortHint: 'DMs, posts y comentarios',
		category: 'organic'
	},
	{
		id: 'facebook',
		label: 'Facebook',
		shortHint: 'Messenger, posts y comentarios',
		category: 'organic'
	},
	{
		id: 'googlebusiness',
		label: 'Google Business',
		shortHint: 'Reseñas y ficha local',
		category: 'organic'
	},
	{
		id: 'tiktok',
		label: 'TikTok',
		shortHint: 'Videos y comentarios',
		category: 'organic'
	},
	{
		id: 'youtube',
		label: 'YouTube',
		shortHint: 'Shorts, videos y comentarios',
		category: 'organic'
	},
	{
		id: 'linkedin',
		label: 'LinkedIn',
		shortHint: 'Posts y comentarios',
		category: 'organic'
	}
];

export const ADS_PLATFORM_OPTIONS: Array<PlatformConnectMeta & { id: AdsPlatform }> = [
	{
		id: 'metaads',
		label: 'Meta Ads',
		shortHint: 'Business Manager (FB / IG)',
		category: 'ads'
	},
	{
		id: 'googleads',
		label: 'Google Ads',
		shortHint: 'Campañas Search y tráfico',
		category: 'ads'
	},
	{
		id: 'tiktokads',
		label: 'TikTok Ads',
		shortHint: 'TikTok Ads Manager',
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
