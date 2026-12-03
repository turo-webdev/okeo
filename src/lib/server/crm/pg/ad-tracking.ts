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


export async function pgListAdTrackingSites(
	supabase: DbClient,
	organizationId: string
): Promise<AdTrackingSite[]> {
	const { data, error } = await supabase
		.from('ad_tracking_sites')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false });
	if (error || !data) return [];
	return data.map(mapAdTrackingSite);
}

export async function pgUpsertAdTrackingSite(
	supabase: DbClient,
	params: {
		organizationId: string;
		mode?: TrackingSiteMode;
		domain: string;
		allowedDomains?: string[];
		publicKey: string;
		zernioSiteId?: string | null;
		zernioSiteKey?: string | null;
		customHostname?: string | null;
		customHostnameStatus?: 'pending' | 'active' | 'failed' | null;
		dnsCnameName?: string | null;
		dnsCnameTarget?: string | null;
		installSnippet?: string | null;
		setupStatus?: 'pending' | 'ready' | 'failed';
		checks?: AdTrackingSite['checks'];
		captureForms?: boolean;
		isActive?: boolean;
	}
): Promise<AdTrackingSite> {
	const { data, error } = await supabase
		.from('ad_tracking_sites')
		.upsert(
			{
				organization_id: params.organizationId,
				mode: params.mode ?? 'okeo_pixel',
				domain: params.domain.trim().toLowerCase(),
				allowed_domains: params.allowedDomains ?? [params.domain.trim().toLowerCase()],
				public_key: params.publicKey,
				zernio_site_id: params.zernioSiteId ?? null,
				zernio_site_key: params.zernioSiteKey ?? null,
				custom_hostname: params.customHostname ?? null,
				custom_hostname_status: params.customHostnameStatus ?? null,
				dns_cname_name: params.dnsCnameName ?? null,
				dns_cname_target: params.dnsCnameTarget ?? null,
				install_snippet: params.installSnippet ?? null,
				setup_status: params.setupStatus ?? 'pending',
				checks: (params.checks ?? []) as unknown as NonNullable<Json>,
				capture_forms: params.captureForms ?? true,
				is_active: params.isActive ?? true
			},
			{ onConflict: 'organization_id,domain' }
		)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo guardar el sitio de tracking');
	}
	return mapAdTrackingSite(data);
}

export async function pgDeleteAdTrackingSite(
	supabase: DbClient,
	params: { organizationId: string; siteRowId: string }
): Promise<void> {
	const { error } = await supabase
		.from('ad_tracking_sites')
		.delete()
		.eq('organization_id', params.organizationId)
		.eq('id', params.siteRowId);
	if (error) throw new Error(error.message);
}

export async function pgListAdSalesSources(
	supabase: DbClient,
	organizationId: string
): Promise<AdSalesSource[]> {
	const { data, error } = await supabase
		.from('ad_sales_sources')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false });
	if (error || !data) return [];
	return data.map(mapAdSalesSource);
}

export async function pgUpsertAdSalesSource(
	supabase: DbClient,
	params: {
		organizationId: string;
		sourceType: SalesSourceType;
		label: string;
		externalAccountId?: string | null;
		webhookTokenHash?: string | null;
		webhookTokenPrefix?: string | null;
		isActive?: boolean;
		metadata?: Record<string, unknown>;
	}
): Promise<AdSalesSource> {
	const { data, error } = await supabase
		.from('ad_sales_sources')
		.upsert(
			{
				organization_id: params.organizationId,
				source_type: params.sourceType,
				label: params.label.trim(),
				external_account_id: params.externalAccountId ?? null,
				webhook_token_hash: params.webhookTokenHash ?? null,
				webhook_token_prefix: params.webhookTokenPrefix ?? null,
				is_active: params.isActive ?? true,
				metadata: (params.metadata ?? {}) as unknown as NonNullable<Json>
			},
			{ onConflict: 'organization_id,source_type' }
		)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo guardar la fuente de ventas');
	}
	return mapAdSalesSource(data);
}

export async function pgDeleteAdSalesSource(
	supabase: DbClient,
	params: { organizationId: string; sourceRowId: string }
): Promise<void> {
	const { error } = await supabase
		.from('ad_sales_sources')
		.delete()
		.eq('organization_id', params.organizationId)
		.eq('id', params.sourceRowId);
	if (error) throw new Error(error.message);
}

