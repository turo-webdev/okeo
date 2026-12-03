import type { AdCampaignPlatform } from '$lib/types/domain';
import Zernio from '@zernio/node';
import {
	type BoostPostInput,
	type CreateStandaloneAdInput,
	type ExternalAdAccount,
	type ExternalAdCampaignResult,
	type ExternalAdCampaignSummary
} from '../provider';

import {
	buildAdDateWindow,
	formatZernioError,
	mapAdPlatformForZernioStatus,
	mapObjectiveToZernioAds,
	mapZernioAdPlatformToDomain,
	mapZernioAdStatus
} from './mappers';
export class ZernioAds {
	constructor(private client: Zernio) {}
	async listAdAccounts(params: {
		externalAccountId: string;
		platform: AdCampaignPlatform;
	}): Promise<ExternalAdAccount[]> {
		try {
			const res = await this.client.adaccounts.listAdAccounts({
				query: {
					accountId: params.externalAccountId,
					inScopeOnly: true
				}
			});
			const accounts = res.data?.accounts ?? [];
			const out: ExternalAdAccount[] = [];
			for (const acc of accounts) {
				if (!acc.id) continue;
				out.push({
					adAccountId: acc.id,
					name: acc.name?.trim() || acc.id,
					currency: acc.currency?.trim() || 'MXN',
					...(acc.businessName ? { businessName: acc.businessName } : {}),
					...(acc.accountStatus !== undefined ? { status: String(acc.accountStatus) } : {}),
					externalAccountId: params.externalAccountId,
					platform: params.platform
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las cuentas publicitarias'));
		}
	}

	async boostPost(params: BoostPostInput): Promise<ExternalAdCampaignResult> {
		const mapped = mapObjectiveToZernioAds(params.objective, params.platform);
		const { startDate, endDate } = buildAdDateWindow(params.durationDays);
		try {
			const res = await this.client.adcampaigns.boostPost({
				headers: params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : undefined,
				body: {
					postId: params.externalPostId,
					accountId: params.externalAccountId,
					adAccountId: params.adAccountId,
					name: params.name,
					campaignName: params.name,
					goal: mapped.goal,
					destinationType: mapped.destinationType,
					...(mapped.callToAction ? { callToAction: mapped.callToAction } : {}),
					...(params.linkUrl ? { linkUrl: params.linkUrl } : {}),
					budgetAmount: params.dailyBudgetAmount,
					budgetType: 'daily',
					currency: params.currency,
					startDate,
					endDate,
					targeting: {
						countries: [params.countryCode || 'MX']
					},
					status: params.status === 'active' ? 'ACTIVE' : 'PAUSED'
				}
			});
			const payload = res.data as
				| {
						ad?: {
							_id?: string;
							platformCampaignId?: string;
							platformAdId?: string;
							platformAdAccountId?: string;
							status?: string;
							reviewStatus?: string | null;
						};
						warnings?: string[];
				  }
				| undefined;
			const ad = payload?.ad;
			const externalCampaignId = ad?.platformCampaignId || ad?._id;
			if (!externalCampaignId) {
				throw new Error(
					formatZernioError(res.error ?? payload, 'No se recibió el ID de la campaña')
				);
			}
			return {
				externalCampaignId,
				externalAdId: ad?.platformAdId || ad?._id || null,
				externalAdAccountId: ad?.platformAdAccountId || params.adAccountId,
				status: mapZernioAdStatus(ad?.status ?? params.status),
				reviewStatus: ad?.reviewStatus ?? null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo lanzar la campaña desde la publicación'));
		}
	}

	async createStandaloneAd(params: CreateStandaloneAdInput): Promise<ExternalAdCampaignResult> {
		const mapped = mapObjectiveToZernioAds(params.objective, params.platform);
		const { startDate, endDate } = buildAdDateWindow(params.durationDays);
		try {
			const res = await this.client.adcampaigns.createStandaloneAd({
				headers: params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : undefined,
				body: {
					accountId: params.externalAccountId,
					adAccountId: params.adAccountId,
					name: params.name,
					campaignName: params.name,
					headline: params.headline,
					body: params.body,
					...(params.platform === 'googleads'
						? {
								googleHeadline: params.headline,
								googleDescription: params.body
							}
						: {}),
					...(params.imageUrl ? { imageUrl: params.imageUrl } : {}),
					goal: mapped.goal,
					...(mapped.callToAction ? { callToAction: mapped.callToAction } : {}),
					...(params.linkUrl ? { linkUrl: params.linkUrl } : {}),
					budgetAmount: params.dailyBudgetAmount,
					budgetType: 'daily',
					currency: params.currency,
					startDate,
					endDate,
					countries: [params.countryCode || 'MX'],
					status: params.status === 'active' ? 'ACTIVE' : 'PAUSED'
				}
			});
			const payload = res.data as
				| {
						ad?: {
							_id?: string;
							platformCampaignId?: string;
							platformAdId?: string;
							platformAdAccountId?: string;
							status?: string;
							reviewStatus?: string | null;
						};
						message?: string;
				  }
				| undefined;
			const ad = payload?.ad;
			const externalCampaignId = ad?.platformCampaignId || ad?._id;
			if (!externalCampaignId) {
				throw new Error(
					formatZernioError(res.error ?? payload, 'No se recibió el ID de la campaña')
				);
			}
			return {
				externalCampaignId,
				externalAdId: ad?.platformAdId || ad?._id || null,
				externalAdAccountId: ad?.platformAdAccountId || params.adAccountId,
				status: mapZernioAdStatus(ad?.status ?? params.status),
				reviewStatus: ad?.reviewStatus ?? null
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la campaña'));
		}
	}

	async updateAdCampaignStatus(params: {
		externalCampaignId: string;
		platform: AdCampaignPlatform;
		status: 'active' | 'paused';
		idempotencyKey?: string;
	}): Promise<{ status: 'active' | 'paused' }> {
		try {
			const res = await this.client.adcampaigns.updateAdCampaignStatus({
				path: { campaignId: params.externalCampaignId },
				headers: params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : undefined,
				body: {
					status: params.status,
					platform: mapAdPlatformForZernioStatus(params.platform)
				}
			});
			const nextStatus = res.data?.status === 'paused' ? 'paused' : 'active';
			return { status: nextStatus };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar el estado de la campaña'));
		}
	}

	async listAdCampaigns(params: {
		externalAccountId: string;
		adAccountId?: string;
		liveStatus?: boolean;
	}): Promise<ExternalAdCampaignSummary[]> {
		try {
			const res = await this.client.adcampaigns.listAdCampaigns({
				query: {
					accountId: params.externalAccountId,
					...(params.adAccountId ? { adAccountId: params.adAccountId } : {}),
					liveStatus: params.liveStatus ?? true,
					limit: 50
				}
			});
			const campaigns = res.data?.campaigns ?? [];
			const out: ExternalAdCampaignSummary[] = [];
			for (const camp of campaigns) {
				if (!camp.platformCampaignId) continue;
				const platform = mapZernioAdPlatformToDomain(camp.platform);
				const rawBudget = camp.budget?.daily ?? camp.budget?.amount ?? 0;
				const dailyBudgetCents = Math.max(0, Math.round(Number(rawBudget || 0) * 100));
				out.push({
					externalCampaignId: camp.platformCampaignId,
					externalAccountId: camp.accountId || params.externalAccountId,
					adAccountId: camp.platformAdAccountId ?? params.adAccountId ?? null,
					name: camp.campaignName?.trim() || camp.platformCampaignId,
					platform,
					status: mapZernioAdStatus(camp.status),
					currency: camp.currency || 'MXN',
					dailyBudgetCents,
					metrics: {
						...(camp.metrics?.spend !== undefined ? { spend: camp.metrics.spend } : {}),
						...(camp.metrics?.impressions !== undefined
							? { impressions: camp.metrics.impressions }
							: {}),
						...(camp.metrics?.reach !== undefined ? { reach: camp.metrics.reach } : {}),
						...(camp.metrics?.clicks !== undefined ? { clicks: camp.metrics.clicks } : {}),
						...(camp.metrics?.ctr !== undefined ? { ctr: camp.metrics.ctr } : {}),
						...(camp.metrics?.cpc !== undefined ? { cpc: camp.metrics.cpc } : {}),
						...(camp.metrics?.conversions !== undefined
							? { conversions: camp.metrics.conversions }
							: {}),
						lastSyncedAt: camp.metrics?.lastSyncedAt ?? new Date().toISOString()
					}
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las campañas'));
		}
	}
}
