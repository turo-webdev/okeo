import { env } from '$env/dynamic/private';
import type { Platform } from '$lib/types/domain';

export function isMockExternalAccountId(externalAccountId?: string | null): boolean {
	return (
		!externalAccountId ||
		externalAccountId.startsWith('acc_mock_') ||
		externalAccountId.startsWith('acc_ws_') ||
		externalAccountId.startsWith('acc_ct_')
	);
}

export const OKEO_CONNECT_BRANDING = {
	brandName: 'Okeo',
	primaryColor: '#30312E',
	accentColor: '#0099FF',
	pageColor: '#fffcf3',
	cardColor: '#ffffff',
	textColor: '#30312e',
	cornerRadius: 12,
	language: 'es'
} as const;

export interface ChannelConnectOptions {
	headless: boolean;
	oauthAppId?: string;
	signupHosted: boolean;
	brandName?: string;
	primaryColor?: string;
	language?: 'es' | 'en' | 'pt-BR';
}

function parseBoolEnv(raw: string | undefined, defaultValue: boolean): boolean {
	const normalized = raw?.trim().toLowerCase();
	if (!normalized) return defaultValue;
	if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
	if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
	return defaultValue;
}

export function isFacebookHeadlessEnabled(): boolean {
	return parseBoolEnv(env.CHANNEL_HEADLESS_FACEBOOK, true);
}

export function isWhatsAppHeadlessEnabled(): boolean {
	return parseBoolEnv(env.CHANNEL_HEADLESS_WHATSAPP, true);
}

export function isWhatsAppHostedSignupEnabled(): boolean {
	return parseBoolEnv(env.CHANNEL_WHATSAPP_HOSTED_SIGNUP, false);
}

export function getConfiguredOAuthAppId(platform: Platform): string | undefined {
	if (platform === 'facebook') {
		return env.ZERNIO_FACEBOOK_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'instagram') {
		return env.ZERNIO_INSTAGRAM_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'whatsapp') {
		return env.ZERNIO_WHATSAPP_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'tiktok') {
		return env.ZERNIO_TIKTOK_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'youtube') {
		return env.ZERNIO_YOUTUBE_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'linkedin') {
		return env.ZERNIO_LINKEDIN_OAUTH_APP_ID?.trim() || undefined;
	}
	if (platform === 'googlebusiness') {
		return env.ZERNIO_GOOGLEBUSINESS_OAUTH_APP_ID?.trim() || undefined;
	}
	return undefined;
}

/**
 * Configuracion por canal mantenida exclusivamente dentro de src/lib/server/channels/ (AGENTS.md §4).
 * Respeta las restricciones del proveedor: nunca mezcla brandName/signupHosted con headless=true.
 */
export function getChannelConnectOptions(platform: Platform): ChannelConnectOptions {
	if (platform === 'facebook') {
		return {
			headless: isFacebookHeadlessEnabled(),
			oauthAppId: getConfiguredOAuthAppId('facebook'),
			signupHosted: false
		};
	}

	if (platform === 'instagram') {
		return {
			headless: false,
			oauthAppId: getConfiguredOAuthAppId('instagram'),
			signupHosted: false
		};
	}

	if (platform === 'whatsapp') {
		const signupHosted = isWhatsAppHostedSignupEnabled();
		if (signupHosted) {
			return {
				headless: false,
				oauthAppId: undefined,
				signupHosted: true,
				brandName: OKEO_CONNECT_BRANDING.brandName,
				primaryColor: OKEO_CONNECT_BRANDING.primaryColor,
				language: OKEO_CONNECT_BRANDING.language
			};
		}
		return {
			headless: isWhatsAppHeadlessEnabled(),
			oauthAppId: getConfiguredOAuthAppId('whatsapp'),
			signupHosted: false
		};
	}

	return {
		headless: false,
		oauthAppId: getConfiguredOAuthAppId(platform),
		signupHosted: false
	};
}
