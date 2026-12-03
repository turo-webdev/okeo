import {
	type AdCapiDestination,
	type AdConversionEvent,
	type AdsPlatform,
	type CapiEventName,
	type PipelineStage
} from '$lib/types/domain';
import {
	isUuid,
	mapAdCapiDestination,
	mapAdConversionEvent,
	mapStage,
	type DbClient
} from './shared';

export async function pgListAdCapiDestinations(
	supabase: DbClient,
	organizationId: string
): Promise<AdCapiDestination[]> {
	const { data, error } = await supabase
		.from('ad_capi_destinations')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false });
	if (error) throw new Error(error.message);
	return (data ?? []).map(mapAdCapiDestination);
}

export async function pgUpsertAdCapiDestination(
	supabase: DbClient,
	params: {
		organizationId: string;
		channelId?: string | null;
		platform: AdsPlatform;
		externalAccountId: string;
		destinationId: string;
		label?: string;
		isActive?: boolean;
	}
): Promise<AdCapiDestination> {
	const { data, error } = await supabase
		.from('ad_capi_destinations')
		.upsert(
			{
				organization_id: params.organizationId,
				channel_id: params.channelId && isUuid(params.channelId) ? params.channelId : null,
				platform: params.platform,
				external_account_id: params.externalAccountId.trim(),
				destination_id: params.destinationId.trim(),
				label: (params.label ?? '').trim(),
				is_active: params.isActive ?? true
			},
			{ onConflict: 'organization_id,platform,destination_id' }
		)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo guardar el destino CAPI');
	}
	return mapAdCapiDestination(data);
}

export async function pgDeleteAdCapiDestination(
	supabase: DbClient,
	params: { organizationId: string; destinationRowId: string }
): Promise<void> {
	const { error } = await supabase
		.from('ad_capi_destinations')
		.delete()
		.eq('organization_id', params.organizationId)
		.eq('id', params.destinationRowId);
	if (error) throw new Error(error.message);
}

export async function pgListAdConversionEvents(
	supabase: DbClient,
	organizationId: string,
	limit = 20
): Promise<AdConversionEvent[]> {
	const { data, error } = await supabase
		.from('ad_conversion_events')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false })
		.limit(limit);
	if (error) throw new Error(error.message);
	return (data ?? []).map(mapAdConversionEvent);
}

export async function pgUpdateStageCapiMappings(
	supabase: DbClient,
	organizationId: string,
	mappings: Record<string, CapiEventName | ''>
): Promise<PipelineStage[]> {
	await Promise.all(
		Object.entries(mappings)
			.filter(([stageId]) => isUuid(stageId))
			.map(([stageId, rawEvent]) => {
				const value = rawEvent === '' ? null : rawEvent;
				return supabase
					.from('pipeline_stages')
					.update({ capi_event_name: value })
					.eq('id', stageId)
					.eq('organization_id', organizationId);
			})
	);
	const { data } = await supabase
		.from('pipeline_stages')
		.select('*')
		.eq('organization_id', organizationId)
		.order('position', { ascending: true });
	return (data ?? []).map(mapStage);
}
