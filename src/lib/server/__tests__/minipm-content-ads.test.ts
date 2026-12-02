import { describe, expect, it } from 'vitest';
import {
	attributeConversationFromReferral,
	createAdCampaign,
	createContentPost,
	createMediaAsset,
	deleteAdCampaign,
	deleteContentPost,
	deleteMediaAsset,
	getWorkspaceSnapshot,
	listMediaAssets,
	updateAdCampaignStatus,
	updateAdCampaignStatusByExternalId,
	updateContentPost,
	updateContentPostByExternalId,
	upsertSyncedAdCampaigns,
	upsertSyncedContentPosts
} from '$lib/server/crm/memory';
import {
	buildContentMediaUrl,
	isSafeContentMediaUrlForOrg,
	parseContentMediaUrl
} from '$lib/server/storage';
import {
	createAdCampaignSchema,
	createContentPostSchema
} from '$lib/validation/schemas';

describe('MiniPM Phase 2: Content & Ads domain CRUD and validation', () => {
	it('creates, updates, schedules, publishes and deletes content posts with org scoping', () => {
		const created = createContentPost({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			title: 'Colección Primavera',
			caption: 'Nuevo lanzamiento de diseño para marcas independientes.',
			platform: 'instagram',
			mediaUrls: ['/product/sample-media/sample-media-01.webp'],
			status: 'draft',
			timezone: 'America/Mexico_City'
		});

		expect(created.title).toBe('Colección Primavera');
		expect(created.status).toBe('draft');
		expect(created.is_demo).toBe(false);
		expect(created.scheduled_at).toBeNull();

		const scheduledAt = new Date(Date.now() + 86400_000).toISOString();
		const scheduled = updateContentPost({
			organizationId: 'org_wunderside',
			postId: created.id,
			status: 'scheduled',
			scheduledAt
		});
		expect(scheduled.status).toBe('scheduled');
		expect(scheduled.scheduled_at).toBe(scheduledAt);

		const published = updateContentPost({
			organizationId: 'org_wunderside',
			postId: created.id,
			status: 'published'
		});
		expect(published.status).toBe('published');
		expect(published.published_at).not.toBeNull();

		// Cross-tenant isolation check
		expect(() =>
			updateContentPost({
				organizationId: 'org_cafe_terral',
				postId: created.id,
				status: 'draft'
			})
		).toThrow();

		deleteContentPost({ organizationId: 'org_wunderside', postId: created.id });
		const snap = getWorkspaceSnapshot('org_wunderside');
		expect(snap?.contentPosts.some((p) => p.id === created.id)).toBe(false);
	});

	it('creates ad campaigns linked to source_post_id, computes budget cents, and toggles status', () => {
		const campaign = createAdCampaign({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			sourcePostId: 'post_ws_crece',
			name: 'Campaña Crece a tu ritmo',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			dailyBudgetAmount: 180,
			durationDays: 10,
			audienceLabel: 'CDMX · +15 km',
			status: 'active'
		});

		expect(campaign.source_post_id).toBe('post_ws_crece');
		expect(campaign.daily_budget_cents).toBe(18_000);
		expect(campaign.duration_days).toBe(10);
		expect(campaign.status).toBe('active');
		expect(campaign.starts_at).not.toBeNull();
		expect(campaign.metrics.max_spend_cents).toBe(180_000);

		const paused = updateAdCampaignStatus({
			organizationId: 'org_wunderside',
			campaignId: campaign.id,
			status: 'paused'
		});
		expect(paused.status).toBe('paused');

		// Cross-org sourcePostId rejection
		expect(() =>
			createAdCampaign({
				organizationId: 'org_cafe_terral',
				userId: 'usr_arturo',
				sourcePostId: 'post_ws_crece',
				name: 'Cross-tenant test',
				platform: 'instagram',
				objective: 'messages',
				currency: 'MXN',
				dailyBudgetAmount: 100,
				durationDays: 5,
				status: 'draft'
			})
		).toThrow();
	});

	it('rejects invalid content schedules, unsafe image URLs, and invalid campaign budgets in Zod schemas', () => {
		const missingSchedule = createContentPostSchema.safeParse({
			organizationId: 'org_wunderside',
			title: 'Post sin fecha',
			status: 'scheduled',
			scheduledAt: null
		});
		expect(missingSchedule.success).toBe(false);

		const unsafeMedia = createContentPostSchema.safeParse({
			organizationId: 'org_wunderside',
			title: 'Post inseguro',
			status: 'draft',
			mediaUrls: ['javascript:alert(1)']
		});
		expect(unsafeMedia.success).toBe(false);

		const lowBudget = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'Barato',
			dailyBudgetAmount: 5,
			durationDays: 7,
			status: 'active'
		});
		expect(lowBudget.success).toBe(false);

		const badDuration = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'Largo',
			dailyBudgetAmount: 100,
			durationDays: 500,
			status: 'active'
		});
		expect(badDuration.success).toBe(false);

		const badLink = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'Tráfico inseguro',
			objective: 'traffic',
			dailyBudgetAmount: 100,
			durationDays: 7,
			linkUrl: 'http://insecure.example.com',
			status: 'active'
		});
		expect(badLink.success).toBe(false);

		const jsLink = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'XSS Link',
			objective: 'traffic',
			dailyBudgetAmount: 100,
			durationDays: 7,
			linkUrl: 'javascript:alert(1)',
			status: 'active'
		});
		expect(jsLink.success).toBe(false);

		const badCountry = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'País inválido',
			dailyBudgetAmount: 100,
			durationDays: 7,
			countryCode: 'MEXICO',
			status: 'active'
		});
		expect(badCountry.success).toBe(false);

		const validAdMeta = createAdCampaignSchema.safeParse({
			organizationId: 'org_wunderside',
			name: 'Campaña válida',
			objective: 'traffic',
			dailyBudgetAmount: 150,
			durationDays: 7,
			adAccountId: 'act_123456',
			countryCode: 'mx',
			linkUrl: 'https://wunderside.mx/agenda',
			status: 'active'
		});
		expect(validAdMeta.success).toBe(true);
		if (validAdMeta.success) {
			expect(validAdMeta.data.countryCode).toBe('MX');
			expect(validAdMeta.data.adAccountId).toBe('act_123456');
		}
	});

	it('persists Zernio external IDs, syncs posts/ads, and attributes conversations from ad referrals', () => {
		const extPost = createContentPost({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			title: 'Post Zernio Sync',
			caption: 'Contenido real',
			platform: 'instagram',
			mediaUrls: ['https://cdn.example.com/img.jpg'],
			status: 'scheduled',
			scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
			externalPostId: 'post_mock_sync_1'
		});
		expect(extPost.external_post_id).toBe('post_mock_sync_1');

		expect(
			updateContentPostByExternalId({
				externalPostId: 'post_mock_sync_1',
				status: 'published',
				publishedAt: '2026-12-01T12:00:00.000Z'
			})
		).toBe(true);
		const snapAfterPost = getWorkspaceSnapshot('org_wunderside');
		expect(
			snapAfterPost?.contentPosts.find((p) => p.id === extPost.id)?.status
		).toBe('published');

		const postCount = upsertSyncedContentPosts('org_wunderside', 'usr_arturo', [
			{
				externalPostId: 'post_mock_sync_1',
				title: 'Post Zernio Actualizado',
				content: 'Nuevo caption',
				platform: 'instagram',
				externalAccountId: 'acc_ws_ig',
				mediaUrls: ['https://cdn.example.com/img.jpg'],
				status: 'published',
				scheduledAt: null,
				publishedAt: '2026-12-01T12:00:00.000Z',
				timezone: 'America/Mexico_City'
			}
		]);
		expect(postCount).toBe(1);

		const extCampaign = createAdCampaign({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			sourcePostId: extPost.id,
			name: 'Campaña Meta Real',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			dailyBudgetAmount: 200,
			durationDays: 10,
			status: 'active',
			externalCampaignId: 'camp_mock_real_1',
			externalAdId: 'ad_mock_real_1',
			externalAdAccountId: 'act_mock_1',
			externalAccountId: 'acc_ws_ig'
		});
		expect(extCampaign.external_campaign_id).toBe('camp_mock_real_1');
		expect(extCampaign.external_ad_id).toBe('ad_mock_real_1');

		expect(
			updateAdCampaignStatusByExternalId({
				externalCampaignId: 'camp_mock_real_1',
				status: 'paused'
			})
		).toBe(true);

		const adCount = upsertSyncedAdCampaigns('org_wunderside', 'usr_arturo', [
			{
				externalCampaignId: 'camp_mock_real_1',
				externalAccountId: 'acc_ws_ig',
				adAccountId: 'act_mock_1',
				name: 'Campaña Meta Real',
				platform: 'instagram',
				status: 'active',
				currency: 'MXN',
				dailyBudgetCents: 20_000,
				metrics: { spend: 145.5, impressions: 3200, clicks: 48 }
			}
		]);
		expect(adCount).toBe(1);

		const snapBeforeRef = getWorkspaceSnapshot('org_wunderside');
		const unattributedConv = snapBeforeRef?.conversations.find(
			(c) => !c.source_ad_id && c.channel_id === 'ch_ws_wa'
		);
		expect(unattributedConv).toBeDefined();

		const attributed = attributeConversationFromReferral({
			externalAccountId: 'acc_ws_wa',
			externalThreadId: unattributedConv!.external_thread_id,
			referralAdId: 'ad_mock_real_1',
			referralTitle: 'Campaña Meta Real'
		});
		expect(attributed).toBe(true);

		const snapAfterRef = getWorkspaceSnapshot('org_wunderside');
		const updatedConv = snapAfterRef?.conversations.find(
			(c) => c.id === unattributedConv!.id
		);
		expect(updatedConv?.source_ad_id).toBe(extCampaign.id);
		expect(updatedConv?.source_post_id).toBe(extPost.id);
		expect(updatedConv?.origin_type).toBe('ad');
	});

	it('deleteAdCampaign deletes local draft campaigns and rejects launched or non-draft campaigns', () => {
		const localDraft = createAdCampaign({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			name: 'Borrador local eliminable',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			dailyBudgetAmount: 100,
			durationDays: 5,
			status: 'draft'
		});
		deleteAdCampaign({
			organizationId: 'org_wunderside',
			campaignId: localDraft.id
		});

		const snapAfterDelete = getWorkspaceSnapshot('org_wunderside')!;
		expect(snapAfterDelete.adCampaigns.some((c) => c.id === localDraft.id)).toBe(false);

		const launched = createAdCampaign({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			name: 'Campaña ya lanzada',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			dailyBudgetAmount: 150,
			durationDays: 7,
			status: 'draft',
			externalCampaignId: 'camp_launched_1'
		});
		expect(() =>
			deleteAdCampaign({
				organizationId: 'org_wunderside',
				campaignId: launched.id
			})
		).toThrow();
	});

	it('clears scheduled_at and sets published_at when promoting a scheduled post to published', () => {
		const scheduled = createContentPost({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			title: 'Post programado a publicar ahora',
			caption: 'Contenido de prueba',
			platform: 'instagram',
			mediaUrls: ['https://cdn.example.com/promote.jpg'],
			status: 'scheduled',
			scheduledAt: '2026-12-03T08:53:00.000Z'
		});
		expect(scheduled.scheduled_at).toBe('2026-12-03T08:53:00.000Z');

		const published = updateContentPost({
			organizationId: 'org_wunderside',
			postId: scheduled.id,
			status: 'published',
			scheduledAt: '2026-12-03T08:53:00.000Z'
		});
		expect(published.status).toBe('published');
		expect(published.scheduled_at).toBeNull();
		expect(published.published_at).toBeTruthy();
	});

	it('builds, parses and validates org-scoped internal content media URLs and schemas', () => {
		const storagePath = 'org_wunderside/asset_123/product-shoot.jpg';
		const url = buildContentMediaUrl('org_wunderside', storagePath);

		expect(url).toContain('/api/media/content?');
		expect(parseContentMediaUrl(url)).toEqual({
			organizationId: 'org_wunderside',
			storagePath
		});
		expect(isSafeContentMediaUrlForOrg(url, 'org_wunderside')).toBe(true);
		expect(isSafeContentMediaUrlForOrg(url, 'org_other')).toBe(false);
		expect(
			parseContentMediaUrl('/api/media/content?org=org_wunderside&path=org_other%2Fasset%2Fa.jpg')
		).toBeNull();
		expect(
			parseContentMediaUrl('/api/media/content?org=org_wunderside&path=org_wunderside%2F..%2Fa.jpg')
		).toBeNull();
		expect(parseContentMediaUrl('https://evil.example.com/api/media/content?org=a&path=a/b.jpg')).toBeNull();

		const parsedPost = createContentPostSchema.safeParse({
			organizationId: 'org_wunderside',
			title: 'Post con Storage propio',
			caption: 'Desde Medios en Supabase',
			platform: 'instagram',
			mediaUrls: [url],
			status: 'draft',
			timezone: 'America/Mexico_City'
		});
		expect(parsedPost.success).toBe(true);
	});

	it('creates, lists and deletes media_assets with cross-org isolation', () => {
		const created = createMediaAsset({
			organizationId: 'org_wunderside',
			userId: 'usr_arturo',
			storagePath: 'org_wunderside/asset_m1/campana.jpg',
			fileName: 'campana.jpg',
			mimeType: 'image/jpeg',
			mediaKind: 'image',
			sizeBytes: 185000,
			originalSizeBytes: 940000,
			width: 1920,
			height: 1080
		});

		expect(created.url).toBe(
			buildContentMediaUrl('org_wunderside', 'org_wunderside/asset_m1/campana.jpg')
		);

		const list = listMediaAssets('org_wunderside');
		expect(list.some((a) => a.id === created.id)).toBe(true);
		expect(listMediaAssets('org_other').some((a) => a.id === created.id)).toBe(false);

		expect(() =>
			deleteMediaAsset({ organizationId: 'org_other', assetId: created.id })
		).toThrow();

		const deleted = deleteMediaAsset({
			organizationId: 'org_wunderside',
			assetId: created.id
		});
		expect(deleted.id).toBe(created.id);
		expect(listMediaAssets('org_wunderside').some((a) => a.id === created.id)).toBe(false);
	});
});
