import type { OrganicPlatform } from '$lib/types/domain';
import Zernio, { ZernioApiError } from '@zernio/node';
import { isMockExternalAccountId } from '../config';
import {
	type ExternalChannelAccount,
	type ExternalFacebookPage,
	type ExternalWhatsAppPhone,
	type GetConnectUrlInput,
	type SelectedChannelAccount
} from '../provider';
import { toSupportedPlatform } from '../webhook';

import { defaultPlatformLabel } from './mappers';
export class ZernioAccounts {
	constructor(private client: Zernio) {}
	async createProfile(orgName: string): Promise<{ profileId: string }> {
		const res = await this.client.profiles.createProfile({
			body: {
				name: orgName.trim().slice(0, 80) || 'Okeo Workspace'
			}
		});
		const profileId = res.data?.profile?._id;
		if (!profileId) {
			throw new Error('El proveedor no devolvió un profileId válido al crear el perfil');
		}
		return { profileId };
	}

	async getConnectUrl(params: GetConnectUrlInput): Promise<{ authUrl: string }> {
		const redirectUrl = new URL(params.redirectUri);
		if (params.state && !redirectUrl.searchParams.has('state')) {
			redirectUrl.searchParams.set('state', params.state);
		}

		if (
			params.platform === 'metaads' ||
			params.platform === 'googleads' ||
			params.platform === 'tiktokads'
		) {
			const adsPathPlatform =
				params.platform === 'metaads'
					? 'facebook'
					: params.platform === 'tiktokads'
						? 'tiktok'
						: 'googleads';
			const adsRes = await this.client.connect.connectAds({
				path: { platform: adsPathPlatform },
				query: {
					profileId: params.profileId,
					redirect_url: redirectUrl.toString(),
					...(params.platform === 'metaads' ? { loginMode: 'business' } : {}),
					welcome: false
				}
			});
			const adsPayload = adsRes.data as
				| {
						authUrl?: string;
						alreadyConnected?: boolean;
						accountId?: string;
				  }
				| undefined;
			if (adsPayload?.authUrl) {
				return { authUrl: adsPayload.authUrl };
			}
			if (adsPayload?.alreadyConnected && adsPayload.accountId) {
				redirectUrl.searchParams.set('accountId', adsPayload.accountId);
				redirectUrl.searchParams.set('platform', params.platform);
				return { authUrl: redirectUrl.toString() };
			}
			throw new Error('No se recibió authUrl para conectar la cuenta publicitaria');
		}

		const isRealZernioAccountId = !isMockExternalAccountId(params.reconnectAccountId);

		const useHeadless = Boolean(
			params.headless && (params.platform === 'facebook' || params.platform === 'whatsapp')
		);
		const useHostedWhatsApp = Boolean(
			!useHeadless && params.signupHosted && params.platform === 'whatsapp'
		);

		const res = await this.client.connect.getConnectUrl({
			path: { platform: params.platform as OrganicPlatform },
			query: {
				profileId: params.profileId,
				redirect_url: redirectUrl.toString(),
				...(isRealZernioAccountId ? { reconnectAccountId: params.reconnectAccountId } : {}),
				...(params.oauthAppId ? { oauthAppId: params.oauthAppId } : {}),
				...(useHeadless
					? { headless: true }
					: useHostedWhatsApp
						? {
								signup: 'hosted',
								...(params.brandName ? { brandName: params.brandName } : {}),
								...(params.primaryColor ? { primaryColor: params.primaryColor } : {}),
								...(params.language ? { language: params.language } : {})
							}
						: { welcome: false })
			}
		});

		if (res.data?.authUrl) {
			return { authUrl: res.data.authUrl };
		}

		// Zernio may re-enable a previously disconnected WhatsApp account directly instead of returning authUrl.
		const directAccount = (res.data as { account?: { _id?: string } } | undefined)?.account;
		if (directAccount?._id) {
			redirectUrl.searchParams.set('accountId', directAccount._id);
			redirectUrl.searchParams.set('platform', params.platform);
			return { authUrl: redirectUrl.toString() };
		}

		throw new Error('No se recibió authUrl para conectar el canal');
	}

	async listPendingFacebookPages(params: {
		profileId: string;
		tempToken: string;
	}): Promise<{ pages: ExternalFacebookPage[]; truncated: boolean }> {
		const res = await this.client.connect.facebook.listFacebookPages({
			query: { profileId: params.profileId },
			headers: { 'X-Temp-Token': params.tempToken }
		});
		if (res.error && !res.data) {
			throw new Error('No se pudieron consultar las páginas de Facebook');
		}

		const pages: ExternalFacebookPage[] = [];
		for (const page of res.data?.pages ?? []) {
			if (!page.id || !page.name) continue;
			pages.push({
				pageId: page.id,
				name: page.name,
				...(page.username ? { username: page.username } : {}),
				...(page.category ? { category: page.category } : {})
			});
		}

		return {
			pages,
			truncated: Boolean(res.data?.truncated)
		};
	}

	async selectPendingFacebookPage(params: {
		profileId: string;
		pageId: string;
		tempToken: string;
		userProfile: { id?: string; name?: string; profilePicture?: string };
		scopes?: string;
	}): Promise<SelectedChannelAccount> {
		const res = await this.client.connect.facebook.selectFacebookPage({
			body: {
				profileId: params.profileId,
				pageId: params.pageId,
				tempToken: params.tempToken,
				userProfile: params.userProfile,
				...(params.scopes ? { scopes: params.scopes } : {})
			}
		});
		const account = res.data?.account;
		if (!account?.accountId) {
			throw new Error('No se pudo completar la selección de la página de Facebook');
		}
		const displayName =
			account.selectedPageName?.trim() || account.displayName?.trim() || 'Messenger';
		const handleOrPhone =
			account.username?.trim() || account.selectedPageName?.trim() || account.accountId;

		return {
			externalAccountId: account.accountId,
			displayName,
			handleOrPhone
		};
	}

	async listPendingWhatsAppPhones(params: {
		profileId: string;
		tempToken: string;
		connectToken?: string;
	}): Promise<{ phones: ExternalWhatsAppPhone[] }> {
		const res = await this.client.connect.listWhatsAppPhoneNumbers({
			query: { profileId: params.profileId },
			headers: {
				'X-Temp-Token': params.tempToken,
				...(params.connectToken ? { 'X-Connect-Token': params.connectToken } : {})
			}
		});
		if (res.error && !res.data) {
			throw new Error('No se pudieron consultar los números de WhatsApp Business');
		}

		const phones: ExternalWhatsAppPhone[] = [];
		for (const item of res.data?.phoneNumbers ?? []) {
			if (!item.id || !item.wabaId) continue;
			phones.push({
				phoneNumberId: item.id,
				wabaId: item.wabaId,
				displayPhoneNumber: item.display_phone_number?.trim() || item.id,
				...(item.verified_name ? { verifiedName: item.verified_name } : {}),
				...(item.wabaName ? { wabaName: item.wabaName } : {}),
				...(item.quality_rating ? { qualityRating: item.quality_rating } : {})
			});
		}

		return { phones };
	}

	async selectPendingWhatsAppPhone(params: {
		profileId: string;
		phoneNumberId: string;
		wabaId: string;
		tempToken: string;
		connectToken?: string;
		userProfile?: { id?: string; name?: string; profilePicture?: string };
	}): Promise<SelectedChannelAccount> {
		const res = await this.client.connect.completeWhatsAppPhoneSelection({
			body: {
				profileId: params.profileId,
				phoneNumberId: params.phoneNumberId,
				wabaId: params.wabaId,
				...(params.userProfile ? { userProfile: params.userProfile } : {})
			},
			headers: {
				'X-Temp-Token': params.tempToken,
				...(params.connectToken ? { 'X-Connect-Token': params.connectToken } : {})
			}
		});
		const payload = res.data as
			| {
					account?: {
						accountId?: string;
						displayName?: string;
						username?: string;
						selectedPhoneNumber?: string;
					};
			  }
			| undefined;
		const account = payload?.account;
		if (!account?.accountId) {
			throw new Error('No se pudo completar la selección del número de WhatsApp');
		}

		const displayName =
			account.displayName?.trim() || account.selectedPhoneNumber?.trim() || 'WhatsApp';
		const handleOrPhone =
			account.username?.trim() || account.selectedPhoneNumber?.trim() || account.accountId;

		return {
			externalAccountId: account.accountId,
			displayName,
			handleOrPhone
		};
	}

	async listAccounts(profileId: string): Promise<ExternalChannelAccount[]> {
		const res = await this.client.accounts.listAccounts({
			query: { profileId }
		});
		const accounts = res.data?.accounts ?? [];
		const out: ExternalChannelAccount[] = [];

		for (const acc of accounts) {
			const platform = toSupportedPlatform(acc.platform);
			if (!platform) continue;
			out.push({
				externalAccountId: acc._id,
				platform,
				displayName: acc.displayName?.trim() || defaultPlatformLabel(platform),
				handleOrPhone: acc.username?.trim() || acc.displayName?.trim() || acc._id,
				status: acc.needsReconnection ? 'disconnected' : acc.isActive ? 'active' : 'disconnected'
			});
		}

		return out;
	}

	async disconnectAccount(externalAccountId: string): Promise<void> {
		if (isMockExternalAccountId(externalAccountId)) {
			return;
		}
		try {
			await this.client.accounts.deleteAccount({
				path: { accountId: externalAccountId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) {
				return;
			}
			throw err;
		}
	}
}
