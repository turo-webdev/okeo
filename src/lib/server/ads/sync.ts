import type { ChannelProvider, ExternalAdCampaignSummary } from '$lib/server/channels/provider';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { pgUpsertSyncedAdCampaigns } from '$lib/server/crm/postgres';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { ConnectedChannel } from '$lib/types/domain';

export type LiveMetaChannelRef = Pick<
	ConnectedChannel,
	'status' | 'platform' | 'external_account_id'
>;

export interface SyncOrgAdCampaignsResult {
	syncedCount: number;
	channelsScanned: number;
	errors: string[];
}

export interface AdsSyncTargetOrg {
	organizationId: string;
	channels: LiveMetaChannelRef[];
}

export interface AdsMetricsSyncSummary {
	skipped: boolean;
	reason?: 'zernio_not_configured' | 'supabase_admin_unavailable';
	orgsProcessed: number;
	channelsScanned: number;
	campaignsSynced: number;
	errors: Array<{ organizationId: string; error: string }>;
}

export interface AdsMetricsSyncDeps {
	isZernioConfigured: () => boolean;
	getProvider: () => Pick<ChannelProvider, 'listAdCampaigns'>;
	listTargetOrgChannels: (maxOrgs: number) => Promise<AdsSyncTargetOrg[]>;
	upsertCampaigns: (
		organizationId: string,
		campaigns: ExternalAdCampaignSummary[]
	) => Promise<number>;
	nowIso: () => string;
}

const DEFAULT_MAX_ORGS = 25;
const DEFAULT_CONCURRENCY = 3;

export function isLiveAdsChannel(channel: LiveMetaChannelRef): boolean {
	return (
		channel.status === 'active' &&
		(channel.platform === 'instagram' ||
			channel.platform === 'facebook' ||
			channel.platform === 'metaads' ||
			channel.platform === 'googleads' ||
			channel.platform === 'tiktokads') &&
		Boolean(channel.external_account_id) &&
		!channel.external_account_id.startsWith('acc_mock_') &&
		!channel.external_account_id.startsWith('acc_ws_') &&
		!channel.external_account_id.startsWith('acc_ct_')
	);
}

/**
 * Sincroniza campañas y métricas de Ads desde Zernio para los canales de Ads activos de un workspace.
 */
export async function syncOrgAdCampaigns(params: {
	channels: LiveMetaChannelRef[];
	provider?: Pick<ChannelProvider, 'listAdCampaigns'>;
	upsertCampaigns: (campaigns: ExternalAdCampaignSummary[]) => Promise<number>;
	nowIso?: string;
}): Promise<SyncOrgAdCampaignsResult> {
	const liveChannels = params.channels.filter(isLiveAdsChannel);
	if (liveChannels.length === 0) {
		return { syncedCount: 0, channelsScanned: 0, errors: [] };
	}

	const provider = params.provider ?? getChannelProvider();
	const syncTimestamp = params.nowIso ?? new Date().toISOString();
	const settled = await Promise.allSettled(
		liveChannels.map((ch) =>
			provider.listAdCampaigns({
				externalAccountId: ch.external_account_id,
				liveStatus: true
			})
		)
	);

	const deduped = new Map<string, ExternalAdCampaignSummary>();
	const errors: string[] = [];

	for (const res of settled) {
		if (res.status === 'fulfilled') {
			for (const item of res.value) {
				if (!deduped.has(item.externalCampaignId)) {
					deduped.set(item.externalCampaignId, {
						...item,
						metrics: {
							...item.metrics,
							lastSyncedAt: syncTimestamp
						}
					});
				}
			}
		} else if (res.reason instanceof Error) {
			errors.push(res.reason.message);
		} else {
			errors.push(String(res.reason));
		}
	}

	if (deduped.size === 0) {
		return {
			syncedCount: 0,
			channelsScanned: liveChannels.length,
			errors
		};
	}

	const syncedCount = await params.upsertCampaigns(Array.from(deduped.values()));
	return {
		syncedCount,
		channelsScanned: liveChannels.length,
		errors
	};
}

function createDefaultAdsSyncDeps(): AdsMetricsSyncDeps {
	return {
		isZernioConfigured,
		getProvider: () => getChannelProvider(),
		nowIso: () => new Date().toISOString(),

		async listTargetOrgChannels(maxOrgs) {
			const admin = getSupabaseAdminClient();
			if (!admin) return [];

			const { data: campaignRows, error: campError } = await admin
				.from('ad_campaigns')
				.select('organization_id, updated_at')
				.not('external_campaign_id', 'is', null)
				.in('status', ['active', 'paused'])
				.eq('is_demo', false)
				.order('updated_at', { ascending: true })
				.limit(200);

			if (campError || !campaignRows || campaignRows.length === 0) {
				return [];
			}

			const orderedOrgIds: string[] = [];
			const seenOrgIds = new Set<string>();
			for (const row of campaignRows) {
				if (!seenOrgIds.has(row.organization_id)) {
					seenOrgIds.add(row.organization_id);
					orderedOrgIds.push(row.organization_id);
					if (orderedOrgIds.length >= maxOrgs * 2) break;
				}
			}

			const { data: orgRows, error: orgError } = await admin
				.from('organizations')
				.select('id')
				.in('id', orderedOrgIds)
				.in('subscription_status', ['trialing', 'active', 'past_due']);

			if (orgError || !orgRows || orgRows.length === 0) {
				return [];
			}

			const eligibleIds = new Set(orgRows.map((o) => o.id));
			const targetIds = orderedOrgIds.filter((id) => eligibleIds.has(id)).slice(0, maxOrgs);
			if (targetIds.length === 0) return [];

			const { data: channelRows, error: chError } = await admin
				.from('connected_channels')
				.select('organization_id, status, platform, external_account_id')
				.in('organization_id', targetIds)
				.eq('status', 'active')
				.in('platform', ['instagram', 'facebook', 'metaads', 'googleads', 'tiktokads']);

			if (chError || !channelRows || channelRows.length === 0) {
				return [];
			}

			const byOrg = new Map<string, LiveMetaChannelRef[]>();
			for (const ch of channelRows) {
				const ref: LiveMetaChannelRef = {
					status: ch.status as ConnectedChannel['status'],
					platform: ch.platform as ConnectedChannel['platform'],
					external_account_id: ch.external_account_id
				};
				if (!isLiveAdsChannel(ref)) continue;
				const bucket = byOrg.get(ch.organization_id) ?? [];
				bucket.push(ref);
				byOrg.set(ch.organization_id, bucket);
			}

			const targets: AdsSyncTargetOrg[] = [];
			for (const orgId of targetIds) {
				const channels = byOrg.get(orgId);
				if (channels && channels.length > 0) {
					targets.push({ organizationId: orgId, channels });
				}
			}
			return targets;
		},

		async upsertCampaigns(organizationId, campaigns) {
			const admin = getSupabaseAdminClient();
			if (!admin) return 0;
			return pgUpsertSyncedAdCampaigns(admin, organizationId, 'cron', campaigns);
		}
	};
}

/**
 * Barrido periódico para actualizar estado y métricas de campañas Meta Ads desde Zernio.
 */
export async function runAdsMetricsSyncSweep(
	depsOverride?: Partial<AdsMetricsSyncDeps>,
	options?: { maxOrgs?: number; concurrency?: number }
): Promise<AdsMetricsSyncSummary> {
	const deps: AdsMetricsSyncDeps = { ...createDefaultAdsSyncDeps(), ...depsOverride };
	if (!deps.isZernioConfigured()) {
		return {
			skipped: true,
			reason: 'zernio_not_configured',
			orgsProcessed: 0,
			channelsScanned: 0,
			campaignsSynced: 0,
			errors: []
		};
	}

	const maxOrgs = Math.max(1, options?.maxOrgs ?? DEFAULT_MAX_ORGS);
	const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);
	const targets = await deps.listTargetOrgChannels(maxOrgs);
	if (targets.length === 0) {
		return {
			skipped: false,
			orgsProcessed: 0,
			channelsScanned: 0,
			campaignsSynced: 0,
			errors: []
		};
	}

	const provider = deps.getProvider();
	const nowIso = deps.nowIso();
	let orgsProcessed = 0;
	let channelsScanned = 0;
	let campaignsSynced = 0;
	const errors: Array<{ organizationId: string; error: string }> = [];

	for (let i = 0; i < targets.length; i += concurrency) {
		const batch = targets.slice(i, i + concurrency);
		await Promise.all(
			batch.map(async (target) => {
				try {
					const res = await syncOrgAdCampaigns({
						channels: target.channels,
						provider,
						nowIso,
						upsertCampaigns: (campaigns) =>
							deps.upsertCampaigns(target.organizationId, campaigns)
					});
					orgsProcessed++;
					channelsScanned += res.channelsScanned;
					campaignsSynced += res.syncedCount;
					for (const msg of res.errors) {
						errors.push({ organizationId: target.organizationId, error: msg });
					}
				} catch (err) {
					orgsProcessed++;
					errors.push({
						organizationId: target.organizationId,
						error: err instanceof Error ? err.message : String(err)
					});
				}
			})
		);
	}

	return {
		skipped: false,
		orgsProcessed,
		channelsScanned,
		campaignsSynced,
		errors
	};
}
