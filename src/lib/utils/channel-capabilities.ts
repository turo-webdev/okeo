import { CONTENT_PLATFORM_OPTIONS } from '$lib/constants/channels';
import type { ConnectedChannel, Platform } from '$lib/types/domain';

export const ORGANIC_PUBLISH_PLATFORMS = new Set<Platform>(
	CONTENT_PLATFORM_OPTIONS.filter((option) => option.id !== 'whatsapp').map((option) => option.id)
);
export const ADS_CHANNEL_PLATFORMS = new Set<Platform>([
	'instagram',
	'facebook',
	'metaads',
	'googleads',
	'tiktokads'
]);
export function isMockExternalAccountId(id?: string | null): boolean {
	return !id || ['acc_mock_', 'acc_ws_', 'acc_ct_'].some((prefix) => id.startsWith(prefix));
}
type ChannelRef = Pick<ConnectedChannel, 'status' | 'platform' | 'external_account_id'>;
export function isLiveSocialChannel(channel: ChannelRef): boolean {
	return (
		channel.status === 'active' &&
		ORGANIC_PUBLISH_PLATFORMS.has(channel.platform) &&
		!isMockExternalAccountId(channel.external_account_id)
	);
}
export function isLiveAdsChannel(channel: ChannelRef): boolean {
	return (
		channel.status === 'active' &&
		ADS_CHANNEL_PLATFORMS.has(channel.platform) &&
		!isMockExternalAccountId(channel.external_account_id)
	);
}
