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


export async function pgListMediaAssets(
	supabase: DbClient,
	organizationId: string
): Promise<MediaAsset[]> {
	const { data, error } = await supabase
		.from('media_assets')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false })
		.limit(200);
	if (error || !data) return [];
	return data.map(mapMediaAsset);
}

export async function pgCreateMediaAsset(
	supabase: DbClient,
	params: {
		id?: string;
		organizationId: string;
		userId: string;
		storagePath: string;
		fileName: string;
		mimeType: string;
		mediaKind: MediaAssetKind;
		sizeBytes: number;
		originalSizeBytes?: number | null;
		width?: number | null;
		height?: number | null;
	}
): Promise<MediaAsset> {
	const { data, error } = await supabase
		.from('media_assets')
		.insert({
			...(params.id && isUuid(params.id) ? { id: params.id } : {}),
			organization_id: params.organizationId,
			storage_path: params.storagePath,
			file_name: params.fileName,
			mime_type: params.mimeType,
			media_kind: params.mediaKind,
			size_bytes: params.sizeBytes,
			original_size_bytes: params.originalSizeBytes ?? null,
			width: params.width ?? null,
			height: params.height ?? null,
			created_by: isUuid(params.userId) ? params.userId : null
		})
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo registrar el archivo en Medios');
	return mapMediaAsset(data);
}

export async function pgDeleteMediaAsset(
	supabase: DbClient,
	params: { organizationId: string; assetId: string }
): Promise<MediaAsset> {
	const { data, error } = await supabase
		.from('media_assets')
		.delete()
		.eq('id', params.assetId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.maybeSingle();
	if (error || !data) throw new Error('Archivo no encontrado en Medios');
	return mapMediaAsset(data);
}

