import { mergeAttributionData } from '$lib/server/ads/attribution';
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
	type Contact,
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
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapMediaAsset,
	mapStage,
	requireAdminDb,
	type DbClient,
	type Tables
} from './shared';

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
	const { data: orgChannels } = await supabase
		.from('connected_channels')
		.select('id, external_account_id')
		.eq('organization_id', organizationId);
	const channelByExtId = new Map<string, string>();
	for (const ch of orgChannels ?? []) {
		channelByExtId.set(ch.external_account_id, ch.id);
	}

	const dedupedPosts = Array.from(
		new Map(posts.map((item) => [item.externalPostId, item])).values()
	);
	const externalIds = dedupedPosts.map((p) => p.externalPostId);
	const { data: existingRows } = await supabase
		.from('content_posts')
		.select('id, external_post_id, published_at, channel_ids')
		.eq('organization_id', organizationId)
		.in('external_post_id', externalIds);

	const existingByExt = new Map<
		string,
		{ id: string; published_at: string | null; channel_ids: string[] | null }
	>();
	for (const row of existingRows ?? []) {
		if (row.external_post_id) {
			existingByExt.set(row.external_post_id, {
				id: row.id,
				published_at: row.published_at,
				channel_ids: row.channel_ids
			});
		}
	}

	const nowIso = new Date().toISOString();
	const createdBy = isUuid(userId) ? userId : null;
	const toInsert: Array<Tables['content_posts']['Insert']> = [];
	const toUpdate: Array<{
		existing: { id: string; published_at: string | null; channel_ids: string[] | null };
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
		await supabase.from('content_posts').insert(toInsert);
	}

	await mapWithConcurrency(toUpdate, 8, async ({ existing, item, nextChannelIds }) => {
		await supabase
			.from('content_posts')
			.update({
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
				updated_at: nowIso
			})
			.eq('id', existing.id)
			.eq('organization_id', organizationId);
	});

	return toInsert.length + toUpdate.length;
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
	const { data: existingRows } = await supabase
		.from('ad_campaigns')
		.select('id, external_campaign_id, metrics, daily_budget_cents')
		.eq('organization_id', organizationId)
		.in('external_campaign_id', externalIds);

	const existingByExt = new Map<string, { id: string; metrics: Json; daily_budget_cents: number }>();
	for (const row of existingRows ?? []) {
		if (row.external_campaign_id) {
			existingByExt.set(row.external_campaign_id, {
				id: row.id,
				metrics: row.metrics,
				daily_budget_cents: row.daily_budget_cents
			});
		}
	}

	const nowIso = new Date().toISOString();
	const createdBy = isUuid(userId) ? userId : null;
	const toInsert: Array<Tables['ad_campaigns']['Insert']> = [];
	const toUpdate: Array<{
		existing: { id: string; metrics: Json; daily_budget_cents: number };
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
		await supabase.from('ad_campaigns').insert(toInsert);
	}

	await mapWithConcurrency(toUpdate, 8, async ({ existing, item }) => {
		const prevMetrics =
			typeof existing.metrics === 'object' &&
			existing.metrics !== null &&
			!Array.isArray(existing.metrics)
				? (existing.metrics as Record<string, unknown>)
				: {};
		await supabase
			.from('ad_campaigns')
			.update({
				name: item.name,
				status: item.status,
				...(item.dailyBudgetCents > 0 ? { daily_budget_cents: item.dailyBudgetCents } : {}),
				...(item.adAccountId ? { external_ad_account_id: item.adAccountId } : {}),
				external_account_id: item.externalAccountId,
				metrics: { ...prevMetrics, ...item.metrics } as unknown as NonNullable<Json>,
				updated_at: nowIso
			})
			.eq('id', existing.id)
			.eq('organization_id', organizationId);
	});

	return toInsert.length + toUpdate.length;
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

export async function pgAttributeConversationFromReferral(params: {
	externalAccountId: string;
	externalThreadId?: string;
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
	referralCtwaClid?: string;
	referralSourceUrl?: string;
}): Promise<boolean> {
	if (!params.externalThreadId || (!params.referralAdId && !params.referralCtwaClid)) return false;
	const channel = await pgFindChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	const admin = requireAdminDb();
	const { data: conv } = await admin
		.from('conversations')
		.select('id, contact_id, source_ad_id, attribution')
		.eq('organization_id', channel.organization_id)
		.eq('channel_id', channel.id)
		.eq('external_thread_id', params.externalThreadId)
		.maybeSingle();
	if (!conv) return false;

	const incomingAttr: AttributionData | null =
		params.referralCtwaClid || params.referralSourceUrl
			? {
					...(params.referralCtwaClid ? { ctwa_clid: params.referralCtwaClid } : {}),
					...(params.referralSourceUrl ? { landing_url: params.referralSourceUrl } : {}),
					captured_at: new Date().toISOString()
				}
			: null;

	const mergedConvAttr = incomingAttr
		? mergeAttributionData(
				(typeof conv.attribution === 'object' && conv.attribution !== null && !Array.isArray(conv.attribution)
					? conv.attribution
					: {}) as AttributionData,
				incomingAttr
			)
		: null;

	let matchedCampaign: { id: string; name: string; source_post_id: string | null } | null = null;
	if (!conv.source_ad_id && params.referralAdId) {
		const [byAdRes, byCampaignRes] = await Promise.all([
			admin
				.from('ad_campaigns')
				.select('id, name, source_post_id')
				.eq('organization_id', channel.organization_id)
				.eq('external_ad_id', params.referralAdId)
				.limit(1)
				.maybeSingle(),
			admin
				.from('ad_campaigns')
				.select('id, name, source_post_id')
				.eq('organization_id', channel.organization_id)
				.eq('external_campaign_id', params.referralAdId)
				.limit(1)
				.maybeSingle()
		]);
		matchedCampaign = byAdRes.data ?? byCampaignRes.data ?? null;
	}

	if (!matchedCampaign && !mergedConvAttr) return false;

	await admin
		.from('conversations')
		.update({
			...(matchedCampaign
				? {
						source_ad_id: matchedCampaign.id,
						source_post_id: matchedCampaign.source_post_id,
						origin_type: 'ad',
						origin_label: matchedCampaign.name || params.referralTitle || 'Anuncio'
					}
				: {}),
			...(mergedConvAttr ? { attribution: mergedConvAttr as unknown as NonNullable<Json> } : {}),
			updated_at: new Date().toISOString()
		})
		.eq('id', conv.id)
		.eq('organization_id', channel.organization_id);

	if (incomingAttr && conv.contact_id) {
		await pgMergeContactAttribution({
			organizationId: channel.organization_id,
			contactId: conv.contact_id,
			attribution: incomingAttr
		});
	}

	return Boolean(matchedCampaign);
}

export async function pgMergeContactAttribution(params: {
	organizationId: string;
	contactId: string;
	attribution: AttributionData;
}): Promise<void> {
	const admin = requireAdminDb();
	const { data: contact } = await admin
		.from('contacts')
		.select('id, attribution')
		.eq('organization_id', params.organizationId)
		.eq('id', params.contactId)
		.maybeSingle();
	if (!contact) return;
	const current =
		typeof contact.attribution === 'object' &&
		contact.attribution !== null &&
		!Array.isArray(contact.attribution)
			? (contact.attribution as AttributionData)
			: {};
	const merged = mergeAttributionData(current, params.attribution);
	await admin
		.from('contacts')
		.update({
			attribution: merged as unknown as NonNullable<Json>,
			updated_at: new Date().toISOString()
		})
		.eq('organization_id', params.organizationId)
		.eq('id', params.contactId);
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

export async function pgListAdCapiDestinations(
	supabase: DbClient,
	organizationId: string
): Promise<AdCapiDestination[]> {
	const { data, error } = await supabase
		.from('ad_capi_destinations')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false });
	if (error || !data) return [];
	return data.map(mapAdCapiDestination);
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
	if (error || !data) return [];
	return data.map(mapAdConversionEvent);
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

export async function pgIngestWebLeadFromWebhook(params: {
	profileId?: string;
	email?: string;
	phone?: string;
	name?: string;
	sourceUrl?: string;
	visitorId?: string;
	clickIds?: Record<string, string>;
	utm?: Record<string, string>;
}): Promise<{ organizationId: string; contactId: string } | null> {
	if (!params.profileId || (!params.email && !params.phone)) return null;
	const admin = requireAdminDb();
	const { data: org } = await admin
		.from('organizations')
		.select('id')
		.eq('zernio_profile_id', params.profileId)
		.maybeSingle();
	if (!org) return null;

	const cleanEmail = params.email?.trim().toLowerCase() || null;
	const cleanPhone = params.phone?.trim() || null;

	let existingContact: { id: string; attribution: unknown } | null = null;
	if (cleanEmail) {
		const { data } = await admin
			.from('contacts')
			.select('id, attribution')
			.eq('organization_id', org.id)
			.ilike('email', cleanEmail)
			.limit(1)
			.maybeSingle();
		existingContact = data;
	}
	if (!existingContact && cleanPhone) {
		const { data } = await admin
			.from('contacts')
			.select('id, attribution')
			.eq('organization_id', org.id)
			.eq('phone', cleanPhone)
			.limit(1)
			.maybeSingle();
		existingContact = data;
	}

	const incomingAttr: AttributionData = {
		...(params.clickIds?.fbc ? { fbc: params.clickIds.fbc } : {}),
		...(params.clickIds?.fbp ? { fbp: params.clickIds.fbp } : {}),
		...(params.clickIds?.fbclid ? { fbclid: params.clickIds.fbclid } : {}),
		...(params.clickIds?.gclid ? { gclid: params.clickIds.gclid } : {}),
		...(params.clickIds?.gbraid ? { gbraid: params.clickIds.gbraid } : {}),
		...(params.clickIds?.wbraid ? { wbraid: params.clickIds.wbraid } : {}),
		...(params.clickIds?.ttclid ? { ttclid: params.clickIds.ttclid } : {}),
		...(params.visitorId ? { visitor_id: params.visitorId } : {}),
		...(params.utm?.utm_source ? { utm_source: params.utm.utm_source } : {}),
		...(params.utm?.utm_medium ? { utm_medium: params.utm.utm_medium } : {}),
		...(params.utm?.utm_campaign ? { utm_campaign: params.utm.utm_campaign } : {}),
		...(params.sourceUrl ? { landing_url: params.sourceUrl } : {}),
		captured_at: new Date().toISOString()
	};

	if (existingContact) {
		const currentAttr =
			typeof existingContact.attribution === 'object' &&
			existingContact.attribution !== null &&
			!Array.isArray(existingContact.attribution)
				? (existingContact.attribution as AttributionData)
				: {};
		const merged = mergeAttributionData(currentAttr, incomingAttr);
		await admin
			.from('contacts')
			.update({
				attribution: merged as unknown as NonNullable<Json>,
				updated_at: new Date().toISOString()
			})
			.eq('organization_id', org.id)
			.eq('id', existingContact.id);
		return { organizationId: org.id, contactId: existingContact.id };
	}

	const { data: created } = await admin
		.from('contacts')
		.insert({
			organization_id: org.id,
			name: params.name?.trim() || cleanEmail || cleanPhone || 'Lead Web',
			email: cleanEmail,
			phone: cleanPhone,
			tags: ['web-lead'],
			attribution: incomingAttr as unknown as NonNullable<Json>
		})
		.select('id')
		.single();

	if (!created) return null;
	return { organizationId: org.id, contactId: created.id };
}

export async function pgGetAdsPageData(
	supabase: DbClient,
	organizationId: string
): Promise<{
	campaigns: AdCampaign[];
	posts: ContentPost[];
	conversations: Conversation[];
	contacts: Contact[];
	deals: Deal[];
	stages: PipelineStage[];
	capiDestinations: AdCapiDestination[];
	conversionEvents: AdConversionEvent[];
	trackingSites: AdTrackingSite[];
	salesSources: AdSalesSource[];
}> {
	const [
		campaignsRes,
		postsRes,
		convsRes,
		contactsRes,
		dealsRes,
		stagesRes,
		capiDestinations,
		conversionEvents,
		trackingSites,
		salesSources
	] = await Promise.all([
		supabase
			.from('ad_campaigns')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('content_posts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('last_message_at', { ascending: false })
			.limit(150),
		supabase
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(250),
		supabase
			.from('deals')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true })
			.limit(200),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		pgListAdCapiDestinations(supabase, organizationId),
		pgListAdConversionEvents(supabase, organizationId, 20),
		pgListAdTrackingSites(supabase, organizationId),
		pgListAdSalesSources(supabase, organizationId)
	]);

	return {
		campaigns: (campaignsRes.data ?? []).map(mapAdCampaign),
		posts: (postsRes.data ?? []).map(mapContentPost),
		conversations: (convsRes.data ?? []).map(mapConversation),
		contacts: (contactsRes.data ?? []).map(mapContact),
		deals: (dealsRes.data ?? []).map(mapDeal),
		stages: (stagesRes.data ?? []).map(mapStage),
		capiDestinations,
		conversionEvents,
		trackingSites,
		salesSources
	};
}
