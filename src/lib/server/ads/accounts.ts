import type { ChannelProvider, ExternalAdAccount } from '$lib/server/channels/provider';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { isLiveAdsChannel, type LiveMetaChannelRef } from './sync';

/** Discover accounts only when the campaign creator needs them. */
export async function loadAdAccounts(
	channels: LiveMetaChannelRef[],
	provider?: Pick<ChannelProvider, 'listAdAccounts'>
): Promise<{ adAccounts: ExternalAdAccount[]; adAccountsError: string | null }> {
	const liveChannels = channels.filter(isLiveAdsChannel);
	if (liveChannels.length === 0) return { adAccounts: [], adAccountsError: null };
	const adapter = provider ?? getChannelProvider();
	const settled = await Promise.allSettled(
		liveChannels.map((channel) =>
			adapter.listAdAccounts({
				externalAccountId: channel.external_account_id,
				platform: channel.platform as ExternalAdAccount['platform']
			})
		)
	);
	const accounts = new Map<string, ExternalAdAccount>();
	for (const result of settled) {
		if (result.status === 'fulfilled') {
			for (const account of result.value) {
				if (!accounts.has(account.adAccountId)) accounts.set(account.adAccountId, account);
			}
		}
	}
	const adAccounts = Array.from(accounts.values());
	return {
		adAccounts,
		adAccountsError: adAccounts.length === 0 && settled.some((result) => result.status === 'rejected')
			? 'No se pudieron cargar las cuentas publicitarias. Intenta de nuevo.'
			: null
	};
}
