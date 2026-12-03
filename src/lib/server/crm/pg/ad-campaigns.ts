import { mergeAttributionData } from '$lib/server/ads/attribution';
import { hasRecordChanges } from '$lib/server/record-changes';
import { mapWithConcurrency } from '$lib/server/concurrency';
import type { Database, Json } from '$lib/types/database.types';
import { pgFindChannelByExternalAccountId } from './channels';
import {
	type AdCampaign,
	type AdCampaignPlatform,
	type AdCapiDestination,
	type AdConversionEvent,
	type AdSalesSource,
	type AdTrackingSite,
	type AdsPlatform,
	type AttributionData,
	type CapiEventName,
	type ContentPlatform,
	type ContentPost,
	type Conversation,
	type Deal,
	type MediaAsset,
	type MediaAssetKind,
	type PipelineStage,
	type SalesSourceType,
	type TrackingSiteMode
} from '$lib/types/domain';
import {
	isUuid,
	mapAdCampaign,
	mapAdCapiDestination,
	mapAdConversionEvent,
	mapAdSalesSource,
	mapAdTrackingSite,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapMediaAsset,
	mapStage,
	requireAdminDb,
	type DbClient,
	type Tables
} from './shared';


export async function pgGetAdCampaignById(
	supabase: DbClient,
	organizationId: string,
	campaignId: string
): Promise<AdCampaign | null> {
	const { data, error } = await supabase
		.from('ad_campaigns')
		.select('*')
		.eq('id', campaignId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (error || !data) return null;
	return mapAdCampaign(data);
}

export async function pgCreateAdCampaign(
	supabase: DbClient,
	params: {
		organizationId: string;
		userId: string;
		sourcePostId?: string | null;
		name: string;
		platform: AdCampaign['platform'];
		objective: AdCampaign['objective'];
		currency: 'MXN' | 'USD';
		dailyBudgetAmount: number;
		durationDays: number;
		audienceLabel?: string;
		status: AdCampaign['status'];
		externalCampaignId?: string | null;
		externalAdId?: string | null;
		externalAdAccountId?: string | null;
		externalAccountId?: string | null;
		extraMetrics?: Record<string, unknown>;
	}
): Promise<AdCampaign> {
	if (params.sourcePostId) {
		const { data: post } = await supabase
			.from('content_posts')
			.select('id')
			.eq('id', params.sourcePostId)
			.eq('organization_id', params.organizationId)
			.maybeSingle();
		if (!post) throw new Error('La publicación de origen no pertenece a este workspace');
	}

	const nowMs = Date.now();
	const nowIso = new Date(nowMs).toISOString();
	const dailyBudgetCents = Math.round(params.dailyBudgetAmount * 100);
	const { data, error } = await supabase
		.from('ad_campaigns')
		.insert({
			organization_id: params.organizationId,
			source_post_id: params.sourcePostId ?? null,
			name: params.name,
			platform: params.platform,
			objective: params.objective,
			currency: params.currency,
			daily_budget_cents: dailyBudgetCents,
			duration_days: params.durationDays,
			status: params.status,
			external_campaign_id: params.externalCampaignId ?? null,
			external_ad_id: params.externalAdId ?? null,
			external_ad_account_id: params.externalAdAccountId ?? null,
			external_account_id: params.externalAccountId ?? null,
			metrics: {
				audience: params.audienceLabel || 'Ciudad de México · +10 km',
				max_spend_cents: dailyBudgetCents * params.durationDays,
				conversations_started: 0,
				spend_cents: 0,
				...(params.extraMetrics ?? {})
			} as unknown as NonNullable<Json>,
			starts_at: params.status === 'active' ? nowIso : null,
			ends_at:
				params.status === 'active'
					? new Date(nowMs + params.durationDays * 86400_000).toISOString()
					: null,
			is_demo: false,
			created_by: isUuid(params.userId) ? params.userId : null
		})
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo crear la campaña');
	return mapAdCampaign(data);
}

export async function pgUpdateAdCampaignStatus(
	supabase: DbClient,
	params: {
		organizationId: string;
		campaignId: string;
		status: Extract<AdCampaign['status'], 'draft' | 'active' | 'paused' | 'completed'>;
		extraMetrics?: Record<string, unknown>;
	}
): Promise<AdCampaign> {
	const { data: existing, error: findErr } = await supabase
		.from('ad_campaigns')
		.select('*')
		.eq('id', params.campaignId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (findErr || !existing) throw new Error('Campaña no encontrada');

	const nowMs = Date.now();
	const nowIso = new Date(nowMs).toISOString();
	const patch: Tables['ad_campaigns']['Update'] = {
		status: params.status,
		updated_at: nowIso
	};
	if (params.status === 'active' && !existing.starts_at) {
		patch.starts_at = nowIso;
		patch.ends_at = new Date(nowMs + existing.duration_days * 86400_000).toISOString();
	}
	if (params.extraMetrics) {
		const prevMetrics =
			typeof existing.metrics === 'object' &&
			existing.metrics !== null &&
			!Array.isArray(existing.metrics)
				? (existing.metrics as Record<string, unknown>)
				: {};
		patch.metrics = {
			...prevMetrics,
			...params.extraMetrics
		} as unknown as NonNullable<Json>;
	}

	const { data, error } = await supabase
		.from('ad_campaigns')
		.update(patch)
		.eq('id', params.campaignId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo actualizar la campaña');
	return mapAdCampaign(data);
}

export async function pgUpsertSyncedAdCampaigns(
	supabase: DbClient,
	organizationId: string,
	userId: string,
	campaigns: Array<{
		externalCampaignId: string;
		externalAccountId: string;
		adAccountId: string | null;
		name: string;
		platform: AdCampaignPlatform;
		status: AdCampaign['status'];
		currency: string;
		dailyBudgetCents: number;
		metrics: Record<string, unknown>;
	}>
): Promise<number> {
	if (campaigns.length === 0) return 0;
	const dedupedCampaigns = Array.from(
		new Map(campaigns.map((item) => [item.externalCampaignId, item])).values()
	);
	const externalIds = dedupedCampaigns.map((c) => c.externalCampaignId);
	const { data: existingRows, error: readError } = await supabase
		.from('ad_campaigns')
		.select('id, external_campaign_id, metrics, daily_budget_cents, name, status, external_ad_account_id, external_account_id')
		.eq('organization_id', organizationId)
		.in('external_campaign_id', externalIds);

	if (readError) throw new Error(readError.message);
	const existingByExt = new Map((existingRows ?? []).filter((row) => row.external_campaign_id).map((row) => [row.external_campaign_id!, row]));

	const nowIso = new Date().toISOString();
	const createdBy = isUuid(userId) ? userId : null;
	const toInsert: Array<Tables['ad_campaigns']['Insert']> = [];
	const toUpdate: Array<{
		existing: NonNullable<typeof existingRows>[number];
		item: (typeof dedupedCampaigns)[number];
	}> = [];

	for (const item of dedupedCampaigns) {
		const existing = existingByExt.get(item.externalCampaignId);
		if (existing) {
			toUpdate.push({ existing, item });
		} else {
			toInsert.push({
				organization_id: organizationId,
				source_post_id: null,
				name: item.name,
				platform: item.platform,
				objective: 'messages',
				currency: item.currency === 'USD' ? 'USD' : 'MXN',
				daily_budget_cents: item.dailyBudgetCents,
				duration_days: 7,
				status: item.status,
				external_campaign_id: item.externalCampaignId,
				external_ad_id: null,
				external_ad_account_id: item.adAccountId,
				external_account_id: item.externalAccountId,
				metrics: item.metrics as unknown as NonNullable<Json>,
				starts_at: item.status === 'active' ? nowIso : null,
				ends_at: null,
				is_demo: false,
				created_by: createdBy
			});
		}
	}

	if (toInsert.length > 0) {
		const { error } = await supabase.from('ad_campaigns').insert(toInsert);
		if (error) throw new Error(error.message);
	}

	let written = toInsert.length;
	await mapWithConcurrency(toUpdate, 4, async ({ existing, item }) => {
		const prevMetrics =
			typeof existing.metrics === 'object' &&
			existing.metrics !== null &&
			!Array.isArray(existing.metrics)
				? (existing.metrics as Record<string, unknown>)
				: {};
		const patch = {
				name: item.name,
				status: item.status,
				...(item.dailyBudgetCents > 0 ? { daily_budget_cents: item.dailyBudgetCents } : {}),
				...(item.adAccountId ? { external_ad_account_id: item.adAccountId } : {}),
				external_account_id: item.externalAccountId,
				metrics: { ...prevMetrics, ...item.metrics } as unknown as NonNullable<Json>,
			};
		if (!hasRecordChanges(existing, patch)) return;
		const { error } = await supabase.from('ad_campaigns').update({ ...patch, updated_at: nowIso })
			.eq('id', existing.id).eq('organization_id', organizationId);
		if (error) throw new Error(error.message);
		written += 1;
	});

	return written;
}

export async function pgUpdateAdCampaignStatusByExternalId(params: {
	externalCampaignId: string;
	externalAccountId?: string;
	status: AdCampaign['status'];
}): Promise<boolean> {
	let organizationId: string | null = null;
	if (params.externalAccountId) {
		const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
		if (!channel) return false;
		organizationId = channel.organization_id;
	}

	const admin = requireAdminDb();
	let selectQuery = admin
		.from('ad_campaigns')
		.select('id, organization_id')
		.eq('external_campaign_id', params.externalCampaignId);
	if (organizationId) {
		selectQuery = selectQuery.eq('organization_id', organizationId);
	}
	const { data: existing } = await selectQuery.maybeSingle();
	if (!existing) return false;

	await admin
		.from('ad_campaigns')
		.update({
			status: params.status,
			updated_at: new Date().toISOString()
		})
		.eq('id', existing.id)
		.eq('organization_id', existing.organization_id);
	return true;
}

export async function pgDeleteAdCampaign(
	supabase: DbClient,
	params: { organizationId: string; campaignId: string }
): Promise<void> {
	const { data: existing, error: findErr } = await supabase
		.from('ad_campaigns')
		.select('id, status, external_campaign_id')
		.eq('id', params.campaignId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (findErr || !existing) throw new Error('Campaña no encontrada');
	if (existing.status !== 'draft' || existing.external_campaign_id) {
		throw new Error('Solo puedes eliminar borradores locales que aún no se han lanzado.');
	}

	const { error } = await supabase
		.from('ad_campaigns')
		.delete()
		.eq('id', params.campaignId)
		.eq('organization_id', params.organizationId);
	if (error) throw new Error(error.message ?? 'No se pudo eliminar el borrador');
}

