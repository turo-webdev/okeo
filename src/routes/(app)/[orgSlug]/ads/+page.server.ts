import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isLiveAdsChannel, syncOrgAdCampaigns } from '$lib/server/ads/sync';
import type { ExternalAdAccount } from '$lib/server/channels/provider';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { materializeContentMediaUrlsForExternal } from '$lib/server/content-media';
import { requireMemberForAction } from '$lib/server/crm/actions';
import { isSafeContentMediaUrlForOrg } from '$lib/server/storage';
import {
	createAdCampaign,
	deleteAdCampaign,
	deleteAdCapiDestination,
	getAdCampaignById,
	getContentPostById,
	getWorkspaceSnapshot,
	isUuid,
	listAdCapiDestinations,
	listAdConversionEvents,
	listWorkspaceChannels,
	updateAdCampaignStatus,
	updateStageCapiMappings,
	upsertAdCapiDestination,
	upsertSyncedAdCampaigns
} from '$lib/server/crm/repository';
import {
	createAdCampaignSchema,
	deleteAdCampaignSchema,
	deleteCapiDestinationSchema,
	updateAdCampaignStatusSchema,
	updateStageCapiMappingSchema,
	upsertCapiDestinationSchema
} from '$lib/validation/schemas';

export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const parentData = await parent();
	if (parentData.accessDenied) {
		return { denied: true as const };
	}

	const rawTab = url.searchParams.get('tab');
	const activeTab: 'campaigns' | 'results' = rawTab === 'results' ? 'results' : 'campaigns';

	const snapshot = await getWorkspaceSnapshot(parentData.org.id, locals, parentData.org);
	const channels = snapshot?.channels ?? [];
	const liveAdsChannels = channels.filter(isLiveAdsChannel);
	const zernioLive =
		isZernioConfigured() && locals.authMode === 'supabase' && isUuid(parentData.org.id);

	let adAccounts: ExternalAdAccount[] = [];
	let adAccountsError: string | null = null;

	if (zernioLive && liveAdsChannels.length > 0) {
		const provider = getChannelProvider();
		const settled = await Promise.allSettled(
			liveAdsChannels.map((ch) =>
				provider.listAdAccounts({
					externalAccountId: ch.external_account_id,
					platform: ch.platform as 'instagram' | 'facebook' | 'metaads' | 'googleads' | 'tiktokads'
				})
			)
		);
		const dedup = new Map<string, ExternalAdAccount>();
		const errors: string[] = [];
		for (const res of settled) {
			if (res.status === 'fulfilled') {
				for (const acc of res.value) {
					if (!dedup.has(acc.adAccountId)) {
						dedup.set(acc.adAccountId, acc);
					}
				}
			} else if (res.reason instanceof Error) {
				errors.push(res.reason.message);
			}
		}
		adAccounts = Array.from(dedup.values());
		if (adAccounts.length === 0 && errors.length > 0) {
			adAccountsError = errors[0];
		}
	}

	const [capiDestinations, conversionEvents] = await Promise.all([
		listAdCapiDestinations(parentData.org.id, locals),
		listAdConversionEvents(parentData.org.id, 20, locals)
	]);

	return {
		denied: false as const,
		org: parentData.org,
		effectiveRole: parentData.effectiveRole,
		activeTab,
		zernioLive,
		adAccounts,
		adAccountsError,
		channels,
		initialCompose: url.searchParams.get('compose') === '1',
		initialPostId: url.searchParams.get('postId') || null,
		initialCampaignId: url.searchParams.get('campaignId') || null,
		campaigns: snapshot?.adCampaigns ?? [],
		posts: snapshot?.contentPosts ?? [],
		conversations: snapshot?.conversations ?? [],
		contacts: snapshot?.contacts ?? [],
		deals: snapshot?.deals ?? [],
		stages: snapshot?.stages ?? [],
		capiDestinations,
		conversionEvents
	};
};

export const actions: Actions = {
	createCampaign: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = createAdCampaignSchema.safeParse({
			organizationId: fd.get('organizationId'),
			draftCampaignId: fd.get('draftCampaignId') ? String(fd.get('draftCampaignId')) : undefined,
			sourcePostId: fd.get('sourcePostId') ? String(fd.get('sourcePostId')) : null,
			name: fd.get('name'),
			platform: fd.get('platform') ?? 'instagram',
			objective: fd.get('objective') ?? 'messages',
			currency: fd.get('currency') || org.currency || 'MXN',
			dailyBudgetAmount: fd.get('dailyBudgetAmount'),
			durationDays: fd.get('durationDays'),
			audienceLabel: fd.get('audienceLabel') ?? 'Ciudad de México · +10 km',
			adAccountId: fd.get('adAccountId') ? String(fd.get('adAccountId')) : '',
			countryCode: fd.get('countryCode') ? String(fd.get('countryCode')) : 'MX',
			linkUrl: fd.get('linkUrl') ? String(fd.get('linkUrl')) : '',
			status: fd.get('status') === 'active' ? 'active' : 'draft'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success
					? 'Organización inválida'
					: parsed.error.issues[0]?.message ?? 'Revisa los datos de la campaña'
			});
		}

		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		let externalCampaignId: string | null = null;
		let externalAdId: string | null = null;
		let externalAdAccountId: string | null = parsed.data.adAccountId || null;
		let externalAccountId: string | null = null;
		let finalStatus: 'draft' | 'active' | 'paused' | 'completed' | 'error' = parsed.data.status;

		if (parsed.data.status === 'active' && zernioLive) {
			if (!parsed.data.adAccountId) {
				return fail(422, {
					error: 'Selecciona una cuenta publicitaria conectada antes de lanzar la campaña.'
				});
			}
			if (parsed.data.objective === 'traffic' && !parsed.data.linkUrl) {
				return fail(422, {
					error: 'Las campañas de tráfico requieren una URL de destino https://.'
				});
			}

			const channels = await listWorkspaceChannels(org.id, locals);
			const liveChannels = channels.filter(isLiveAdsChannel);
			const preferredChannel =
				liveChannels.find((c) => c.platform === parsed.data.platform) ??
				((parsed.data.platform === 'instagram' ||
					parsed.data.platform === 'facebook' ||
					parsed.data.platform === 'metaads')
					? liveChannels.find(
							(c) =>
								c.platform === 'metaads' ||
								c.platform === 'instagram' ||
								c.platform === 'facebook'
						)
					: undefined) ??
				liveChannels[0] ??
				null;

			if (!preferredChannel) {
				return fail(422, {
					error:
						'Conecta una cuenta publicitaria (Meta Ads, Google Ads, TikTok Ads, Instagram o Facebook) en Ajustes → Canales antes de lanzar anuncios.'
				});
			}

			const sourcePost = parsed.data.sourcePostId
				? await getContentPostById(org.id, parsed.data.sourcePostId, locals)
				: null;

			const provider = getChannelProvider();
			const idempotencyKey = crypto.randomUUID();
			const canBoostPost =
				Boolean(sourcePost?.external_post_id) &&
				(parsed.data.platform === 'instagram' ||
					parsed.data.platform === 'facebook' ||
					parsed.data.platform === 'metaads');
			try {
				if (canBoostPost && sourcePost?.external_post_id) {
					const launched = await provider.boostPost({
						externalPostId: sourcePost.external_post_id,
						externalAccountId: preferredChannel.external_account_id,
						adAccountId: parsed.data.adAccountId,
						name: parsed.data.name,
						platform: parsed.data.platform === 'facebook' ? 'facebook' : 'instagram',
						objective: parsed.data.objective,
						dailyBudgetAmount: parsed.data.dailyBudgetAmount,
						currency: parsed.data.currency,
						durationDays: parsed.data.durationDays,
						countryCode: parsed.data.countryCode,
						...(parsed.data.linkUrl ? { linkUrl: parsed.data.linkUrl } : {}),
						status: 'active',
						idempotencyKey
					});
					externalCampaignId = launched.externalCampaignId;
					externalAdId = launched.externalAdId;
					externalAdAccountId = launched.externalAdAccountId;
					externalAccountId = preferredChannel.external_account_id;
					finalStatus = launched.status;
				} else {
					const candidateMedia = sourcePost?.media_urls.find(
						(u) => /^https:\/\/[^\s]+$/i.test(u) || isSafeContentMediaUrlForOrg(u, org.id)
					);
					if (!candidateMedia && parsed.data.platform !== 'googleads') {
						return fail(422, {
							error:
								'Para lanzar un anuncio real en Meta o TikTok Ads, selecciona una publicación con media de Medios o imagen https://.'
						});
					}
					const resolvedMediaUrl = candidateMedia
						? (await materializeContentMediaUrlsForExternal(org.id, [candidateMedia]))[0] ?? ''
						: '';
					const launched = await provider.createStandaloneAd({
						externalAccountId: preferredChannel.external_account_id,
						adAccountId: parsed.data.adAccountId,
						name: parsed.data.name,
						headline: sourcePost?.title || parsed.data.name,
						body: sourcePost?.caption || parsed.data.name,
						imageUrl: resolvedMediaUrl,
						platform: parsed.data.platform,
						objective: parsed.data.objective,
						dailyBudgetAmount: parsed.data.dailyBudgetAmount,
						currency: parsed.data.currency,
						durationDays: parsed.data.durationDays,
						countryCode: parsed.data.countryCode,
						...(parsed.data.linkUrl ? { linkUrl: parsed.data.linkUrl } : {}),
						status: 'active',
						idempotencyKey
					});
					externalCampaignId = launched.externalCampaignId;
					externalAdId = launched.externalAdId;
					externalAdAccountId = launched.externalAdAccountId;
					externalAccountId = preferredChannel.external_account_id;
					finalStatus = launched.status;
				}
			} catch (err) {
				return fail(502, {
					error:
						err instanceof Error
							? err.message
							: 'No se pudo lanzar la campaña en Zernio.'
				});
			}
		}

		try {
			const campaign = await createAdCampaign(
				{
					...parsed.data,
					status: finalStatus,
					externalCampaignId,
					externalAdId,
					externalAdAccountId,
					externalAccountId,
					userId: user.id
				},
				locals
			);
			if (parsed.data.draftCampaignId && parsed.data.draftCampaignId !== campaign.id) {
				const existingDraft = await getAdCampaignById(org.id, parsed.data.draftCampaignId, locals);
				if (
					existingDraft &&
					existingDraft.status === 'draft' &&
					!existingDraft.external_campaign_id
				) {
					await deleteAdCampaign(
						{ organizationId: org.id, campaignId: existingDraft.id },
						locals
					);
				}
			}
			return { ok: true, action: 'createCampaign', campaign };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo crear la campaña'
			});
		}
	},

	updateCampaignStatus: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = updateAdCampaignStatusSchema.safeParse({
			organizationId: fd.get('organizationId'),
			campaignId: fd.get('campaignId'),
			status: fd.get('status')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Estado de campaña inválido' });
		}

		const existing = await getAdCampaignById(org.id, parsed.data.campaignId, locals);
		if (!existing) {
			return fail(404, { error: 'Campaña no encontrada' });
		}

		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		if (zernioLive) {
			if (!existing.external_campaign_id && parsed.data.status === 'active') {
				return fail(422, {
					error:
						'Este borrador todavía no se ha lanzado en Meta Ads. Crea y publica la campaña desde «Crear campaña» con una cuenta publicitaria.'
				});
			}
			if (
				existing.external_campaign_id &&
				(parsed.data.status === 'active' || parsed.data.status === 'paused')
			) {
				try {
					await getChannelProvider().updateAdCampaignStatus({
						externalCampaignId: existing.external_campaign_id,
						platform: existing.platform,
						status: parsed.data.status,
						idempotencyKey: crypto.randomUUID()
					});
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo actualizar el estado de la campaña en Zernio.'
					});
				}
			}
		}

		try {
			const campaign = await updateAdCampaignStatus(parsed.data, locals);
			return { ok: true, action: 'updateCampaignStatus', campaign };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo actualizar la campaña'
			});
		}
	},

	syncAds: async ({ params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		if (!zernioLive) {
			return fail(422, {
				error: 'La sincronización de campañas requiere un workspace real con Zernio conectado.'
			});
		}

		const channels = await listWorkspaceChannels(org.id, locals);
		const liveChannels = channels.filter(isLiveAdsChannel);
		if (liveChannels.length === 0) {
			return fail(422, {
				error:
					'Conecta primero una cuenta publicitaria (Meta Ads, Google Ads, TikTok Ads, Instagram o Facebook) en Ajustes → Canales.'
			});
		}

		const result = await syncOrgAdCampaigns({
			channels: liveChannels,
			upsertCampaigns: (campaigns) =>
				upsertSyncedAdCampaigns(org.id, user.id, campaigns, locals)
		});

		if (result.syncedCount === 0 && result.errors.length > 0) {
			return fail(502, { error: result.errors[0] });
		}

		return { ok: true, action: 'syncAds', syncedCount: result.syncedCount };
	},

	deleteCampaign: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = deleteAdCampaignSchema.safeParse({
			organizationId: fd.get('organizationId'),
			campaignId: fd.get('campaignId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Campaña inválida' });
		}
		try {
			await deleteAdCampaign(
				{ organizationId: org.id, campaignId: parsed.data.campaignId },
				locals
			);
			return { ok: true, action: 'deleteCampaign', campaignId: parsed.data.campaignId };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo eliminar el borrador'
			});
		}
	},

	upsertCapiDestination: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = upsertCapiDestinationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			channelId: fd.get('channelId') ? String(fd.get('channelId')) : null,
			platform: fd.get('platform'),
			externalAccountId: fd.get('externalAccountId'),
			destinationId: fd.get('destinationId'),
			label: fd.get('label') ? String(fd.get('label')) : '',
			isActive: fd.get('isActive') === null ? true : fd.get('isActive') === 'true' || fd.get('isActive') === 'on'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'upsertCapiDestination',
				error: parsed.success
					? 'Organización inválida'
					: (parsed.error.issues[0]?.message ?? 'Revisa los datos del destino CAPI')
			});
		}
		try {
			const destination = await upsertAdCapiDestination(parsed.data, locals);
			return { ok: true, action: 'upsertCapiDestination', destination };
		} catch (err) {
			return fail(400, {
				action: 'upsertCapiDestination',
				error: err instanceof Error ? err.message : 'No se pudo guardar el destino CAPI'
			});
		}
	},

	deleteCapiDestination: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteCapiDestinationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			destinationRowId: fd.get('destinationRowId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteCapiDestination', error: 'Destino inválido' });
		}
		try {
			await deleteAdCapiDestination(parsed.data, locals);
			return { ok: true, action: 'deleteCapiDestination' };
		} catch (err) {
			return fail(400, {
				action: 'deleteCapiDestination',
				error: err instanceof Error ? err.message : 'No se pudo eliminar el destino'
			});
		}
	},

	updateStageCapiMappings: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const mappings: Record<string, string> = {};
		for (const [key, value] of fd.entries()) {
			if (key.startsWith('capi_')) {
				mappings[key.slice(5)] = String(value);
			}
		}
		const parsed = updateStageCapiMappingSchema.safeParse({
			organizationId: fd.get('organizationId'),
			mappings
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'updateStageCapiMappings', error: 'Mapeo CAPI inválido' });
		}
		await updateStageCapiMappings(org.id, parsed.data.mappings, locals);
		return { ok: true, action: 'updateStageCapiMappings' };
	}
};
