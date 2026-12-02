export function formatMoneyCents(cents: number, currency = 'MXN'): string {
	const whole = Math.round(cents / 100);
	return `$${whole.toLocaleString('en-US')} ${currency}`;
}

export function formatMoneyShort(cents: number, currency = 'MXN'): string {
	const whole = Math.round(cents / 100);
	return `$${whole.toLocaleString('en-US')}`;
}

export function formatCurrencyName(cents: number, currency = 'MXN'): string {
	return `${formatMoneyShort(cents, currency)} ${currency}`;
}

export function formatRoleLabel(role: string): string {
	switch (role) {
		case 'owner':
			return 'Owner';
		case 'admin':
			return 'Admin';
		case 'agent':
			return 'Agente';
		case 'viewer':
			return 'Solo lectura';
		default:
			return role;
	}
}

export function formatBytesCompact(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatPlatformLabel(platform: string): string {
	switch (platform) {
		case 'whatsapp':
			return 'WhatsApp';
		case 'instagram':
			return 'Instagram';
		case 'facebook':
			return 'Messenger';
		case 'googlebusiness':
			return 'Google Business';
		case 'tiktok':
			return 'TikTok';
		case 'youtube':
			return 'YouTube';
		case 'linkedin':
			return 'LinkedIn';
		case 'metaads':
			return 'Meta Ads';
		case 'googleads':
			return 'Google Ads';
		case 'tiktokads':
			return 'TikTok Ads';
		default:
			return platform;
	}
}
