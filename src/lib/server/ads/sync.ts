import type { ChannelProvider, ExternalAdCampaignSummary } from '$lib/server/channels/provider';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { mapWithConcurrency } from '$lib/server/concurrency';
import { pgUpsertSyncedAdCampaigns } from '$lib/server/crm/postgres';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { ConnectedChannel } from '$lib/types/domain';
import { isLiveAdsChannel } from '$lib/utils/channel-capabilities';
import { adsSyncLease, type AdsSyncLease } from './sync-lease';
export { isLiveAdsChannel } from '$lib/utils/channel-capabilities';

export type LiveMetaChannelRef = Pick<
	ConnectedChannel,
	'status' | 'platform' | 'external_account_id'
>;

export interface SyncOrgAdCampaignsResult {
	syncedCount: number;
	channelsScanned: number;
	errors: string[];
	skipped?: 'busy' | 'fresh';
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
	lease: AdsSyncLease;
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

/**
 * Sincroniza campañas y métricas de Ads desde Zernio para los canales de Ads activos de un workspace.
 */
interface OrgSyncParams {
	organizationId: string;
	force?: boolean;
	lease?: AdsSyncLease;
	channels: LiveMetaChannelRef[];
	provider?: Pick<ChannelProvider, 'listAdCampaigns'>;
	upsertCampaigns: (campaigns: ExternalAdCampaignSummary[]) => Promise<number>;
	nowIso?: string;
}

export async function syncOrgAdCampaigns(params: OrgSyncParams): Promise<SyncOrgAdCampaignsResult> {
	if (!params.channels.some(isLiveAdsChannel))
		return { syncedCount: 0, channelsScanned: 0, errors: [] };
	const lease = params.lease ?? adsSyncLease;
	const claimed = await lease.claim(params.organizationId, params.force ?? false);
	if (!claimed.acquired || !claimed.leaseId)
		return { syncedCount: 0, channelsScanned: 0, errors: [], skipped: claimed.reason ?? 'busy' };
	const token = claimed.leaseId;
	let success = false;
	let leaseLost = false;
	const heartbeat = setInterval(() => {
		void lease.renew(params.organizationId, token).then(
			(valid) => {
				if (!valid) leaseLost = true;
			},
			() => {
				leaseLost = true;
			}
		);
	}, 45_000);
	try {
		const result = await runOrgSync(params, async () => {
			if (leaseLost || !(await lease.renew(params.organizationId, token)))
				throw new Error('La sincronización caducó. Intenta nuevamente.');
		});
		success = result.errors.length === 0;
		return result;
	} finally {
		clearInterval(heartbeat);
		await lease.finish(params.organizationId, token, success);
	}
}

async function runOrgSync(
	params: OrgSyncParams,
	beforePersist: () => Promise<void>
): Promise<SyncOrgAdCampaignsResult> {
	const liveChannels = params.channels.filter(isLiveAdsChannel);
	if (liveChannels.length === 0) {
		return { syncedCount: 0, channelsScanned: 0, errors: [] };
	}

	const provider = params.provider ?? getChannelProvider();
	const syncTimestamp = params.nowIso ?? new Date().toISOString();
	const settled = await mapWithConcurrency(liveChannels, 3, async (channel) => {
		try {
			return {
				status: 'fulfilled' as const,
				value: await provider.listAdCampaigns({
					externalAccountId: channel.external_account_id,
					liveStatus: true
				})
			};
		} catch (reason) {
			return { status: 'rejected' as const, reason };
		}
	});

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

	await beforePersist();
	const syncedCount = await params.upsertCampaigns(Array.from(deduped.values()));
	return {
		syncedCount,
		channelsScanned: liveChannels.length,
		errors
	};
}

function createDefaultAdsSyncDeps(): AdsMetricsSyncDeps {
	return {
		lease: adsSyncLease,
		isZernioConfigured,
		getProvider: () => getChannelProvider(),
		nowIso: () => new Date().toISOString(),

		async listTargetOrgChannels(maxOrgs) {
			const admin = getSupabaseAdminClient();
			if (!admin) return [];

			const { data: orgRows, error: orgError } = await admin.rpc('list_ads_sync_targets_rpc', {
				p_limit: maxOrgs
			});
			if (orgError)
				throw new Error('No se pudieron cargar los workspaces pendientes de sincronización.');
			const targetIds = (orgRows ?? []).map((row) => row.organization_id);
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
						organizationId: target.organizationId,
						lease: deps.lease,
						channels: target.channels,
						provider,
						nowIso,
						upsertCampaigns: (campaigns) => deps.upsertCampaigns(target.organizationId, campaigns)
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
