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

import { pgListMediaAssets } from './media-assets';

export async function pgGetContentPostById(
	supabase: DbClient,
	organizationId: string,
	postId: string
): Promise<ContentPost | null> {
	const { data, error } = await supabase
		.from('content_posts')
		.select('*')
		.eq('id', postId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (error || !data) return null;
	return mapContentPost(data);
}

export async function pgCreateContentPost(
	supabase: DbClient,
	params: {
		organizationId: string;
		userId: string;
		title: string;
		caption: string;
		platform: ContentPost['platform'];
		channelIds?: string[];
		mediaUrls?: string[];
		status: ContentPost['status'];
		scheduledAt?: string | null;
		timezone?: string;
		externalPostId?: string | null;
		publishError?: string | null;
	}
): Promise<ContentPost> {
	const nowIso = new Date().toISOString();
	const { data, error } = await supabase
		.from('content_posts')
		.insert({
			organization_id: params.organizationId,
			title: params.title,
			caption: params.caption,
			channel_ids: (params.channelIds ?? []).filter(isUuid),
			platform: params.platform,
			media_urls: (params.mediaUrls ?? []) as unknown as NonNullable<Json>,
			status: params.status,
			scheduled_at: params.status === 'scheduled' ? (params.scheduledAt ?? null) : null,
			published_at: params.status === 'published' ? nowIso : null,
			timezone: params.timezone ?? 'America/Mexico_City',
			external_post_id: params.externalPostId ?? null,
			publish_error: params.publishError ?? null,
			is_demo: false,
			created_by: isUuid(params.userId) ? params.userId : null
		})
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo crear la publicación');
	return mapContentPost(data);
}

export async function pgUpdateContentPost(
	supabase: DbClient,
	params: {
		organizationId: string;
		postId: string;
		title?: string;
		caption?: string;
		platform?: ContentPost['platform'];
		channelIds?: string[];
		mediaUrls?: string[];
		status?: ContentPost['status'];
		scheduledAt?: string | null;
		timezone?: string;
		externalPostId?: string | null;
		publishError?: string | null;
	}
): Promise<ContentPost> {
	const { data: existing, error: findErr } = await supabase
		.from('content_posts')
		.select('*')
		.eq('id', params.postId)
		.eq('organization_id', params.organizationId)
		.maybeSingle();
	if (findErr || !existing) throw new Error('Publicación no encontrada');

	const nowIso = new Date().toISOString();
	const patch: Tables['content_posts']['Update'] = { updated_at: nowIso };
	if (params.title !== undefined) patch.title = params.title;
	if (params.caption !== undefined) patch.caption = params.caption;
	if (params.platform !== undefined) patch.platform = params.platform;
	if (params.channelIds !== undefined) patch.channel_ids = params.channelIds.filter(isUuid);
	if (params.mediaUrls !== undefined)
		patch.media_urls = params.mediaUrls as unknown as NonNullable<Json>;
	if (params.timezone !== undefined) patch.timezone = params.timezone;
	if (params.externalPostId !== undefined) patch.external_post_id = params.externalPostId;
	if (params.publishError !== undefined) patch.publish_error = params.publishError;
	const effectiveStatus = params.status ?? existing.status;
	if (params.scheduledAt !== undefined) {
		patch.scheduled_at = params.scheduledAt;
	}
	if (params.status !== undefined) {
		patch.status = params.status;
		if (params.status === 'published' && !existing.published_at) {
			patch.published_at = nowIso;
		}
	}
	if (effectiveStatus === 'draft' || effectiveStatus === 'published') {
		patch.scheduled_at = null;
	}

	const { data, error } = await supabase
		.from('content_posts')
		.update(patch)
		.eq('id', params.postId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo actualizar la publicación');
	return mapContentPost(data);
}

export async function pgDeleteContentPost(
	supabase: DbClient,
	params: { organizationId: string; postId: string }
): Promise<void> {
	const { error } = await supabase
		.from('content_posts')
		.delete()
		.eq('id', params.postId)
		.eq('organization_id', params.organizationId);
	if (error) throw new Error(error.message ?? 'No se pudo eliminar la publicación');
}

export async function pgUpsertSyncedContentPosts(
	supabase: DbClient,
	organizationId: string,
	userId: string,
	posts: Array<{
		externalPostId: string;
		title: string;
		content: string;
		platform: ContentPlatform;
		externalAccountId: string | null;
		mediaUrls: string[];
		status: ContentPost['status'];
		scheduledAt: string | null;
		publishedAt: string | null;
		timezone: string;
	}>
): Promise<number> {
	if (posts.length === 0) return 0;
	const { data: orgChannels, error: channelsError } = await supabase
		.from('connected_channels')
		.select('id, external_account_id')
		.eq('organization_id', organizationId);
	if (channelsError) throw new Error(channelsError.message);
	const channelByExtId = new Map<string, string>();
	for (const ch of orgChannels ?? []) {
		channelByExtId.set(ch.external_account_id, ch.id);
	}

	const dedupedPosts = Array.from(
		new Map(posts.map((item) => [item.externalPostId, item])).values()
	);
	const externalIds = dedupedPosts.map((p) => p.externalPostId);
	const { data: existingRows, error: readError } = await supabase
		.from('content_posts')
		.select('id, external_post_id, published_at, channel_ids, title, caption, platform, media_urls, status, scheduled_at, timezone, publish_error')
		.eq('organization_id', organizationId)
		.in('external_post_id', externalIds);

	if (readError) throw new Error(readError.message);
	const existingByExt = new Map((existingRows ?? []).filter((row) => row.external_post_id).map((row) => [row.external_post_id!, row]));

	const nowIso = new Date().toISOString();
	const createdBy = isUuid(userId) ? userId : null;
	const toInsert: Array<Tables['content_posts']['Insert']> = [];
	const toUpdate: Array<{
		existing: NonNullable<typeof existingRows>[number];
		item: (typeof dedupedPosts)[number];
		nextChannelIds: string[];
	}> = [];

	for (const item of dedupedPosts) {
		const matchedChannelId = item.externalAccountId
			? channelByExtId.get(item.externalAccountId)
			: undefined;
		const nextChannelIds = matchedChannelId ? [matchedChannelId] : [];
		const existing = existingByExt.get(item.externalPostId);

		if (existing) {
			toUpdate.push({ existing, item, nextChannelIds });
		} else {
			toInsert.push({
				organization_id: organizationId,
				title: item.title,
				caption: item.content,
				channel_ids: nextChannelIds,
				platform: item.platform,
				media_urls: item.mediaUrls as unknown as NonNullable<Json>,
				status: item.status,
				scheduled_at: item.scheduledAt,
				published_at: item.publishedAt,
				timezone: item.timezone,
				external_post_id: item.externalPostId,
				publish_error: null,
				is_demo: false,
				created_by: createdBy
			});
		}
	}

	if (toInsert.length > 0) {
		const { error } = await supabase.from('content_posts').insert(toInsert);
		if (error) throw new Error(error.message);
	}

	let written = toInsert.length;
	await mapWithConcurrency(toUpdate, 4, async ({ existing, item, nextChannelIds }) => {
		const patch = {
				title: item.title,
				caption: item.content,
				platform: item.platform,
				media_urls: item.mediaUrls as unknown as NonNullable<Json>,
				status: item.status,
				scheduled_at: item.scheduledAt,
				published_at: item.publishedAt ?? existing.published_at,
				timezone: item.timezone,
				publish_error: item.status === 'failed' ? 'Error al publicar en plataforma' : null,
				...(nextChannelIds.length > 0 && (!existing.channel_ids || existing.channel_ids.length === 0)
					? { channel_ids: nextChannelIds }
					: {}),
			};
		if (!hasRecordChanges(existing, patch)) return;
		const { error } = await supabase.from('content_posts').update({ ...patch, updated_at: nowIso })
			.eq('id', existing.id).eq('organization_id', organizationId);
		if (error) throw new Error(error.message);
		written += 1;
	});

	return written;
}

export async function pgUpdateContentPostByExternalId(params: {
	externalPostId: string;
	externalAccountId?: string;
	status: ContentPost['status'];
	publishedAt?: string;
	publishError?: string | null;
}): Promise<boolean> {
	let organizationId: string | null = null;
	if (params.externalAccountId) {
		const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
		if (!channel) return false;
		organizationId = channel.organization_id;
	}

	const admin = requireAdminDb();
	let selectQuery = admin
		.from('content_posts')
		.select('id, organization_id, published_at')
		.eq('external_post_id', params.externalPostId);
	if (organizationId) {
		selectQuery = selectQuery.eq('organization_id', organizationId);
	}
	const { data: existing } = await selectQuery.maybeSingle();
	if (!existing) return false;

	await admin
		.from('content_posts')
		.update({
			status: params.status,
			...(params.status === 'published' ? { scheduled_at: null } : {}),
			published_at:
				params.publishedAt ??
				(params.status === 'published'
					? (existing.published_at ?? new Date().toISOString())
					: existing.published_at),
			publish_error:
				params.status === 'failed'
					? (params.publishError ?? 'Error al publicar en plataforma')
					: null,
			updated_at: new Date().toISOString()
		})
		.eq('id', existing.id)
		.eq('organization_id', existing.organization_id);
	return true;
}

export async function pgGetContentPageData(
	supabase: DbClient,
	organizationId: string
): Promise<{
	posts: ContentPost[];
	mediaAssets: MediaAsset[];
	campaigns: AdCampaign[];
	conversations: Conversation[];
	deals: Deal[];
}> {
	const [postsRes, mediaAssets, campaignsRes, convsRes, dealsRes] = await Promise.all([
		supabase
			.from('content_posts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		pgListMediaAssets(supabase, organizationId),
		supabase
			.from('ad_campaigns')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('last_message_at', { ascending: false })
			.limit(100),
		supabase
			.from('deals')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true })
			.limit(200)
	]);

	return {
		posts: (postsRes.data ?? []).map(mapContentPost),
		mediaAssets,
		campaigns: (campaignsRes.data ?? []).map(mapAdCampaign),
		conversations: (convsRes.data ?? []).map(mapConversation),
		deals: (dealsRes.data ?? []).map(mapDeal)
	};
}

