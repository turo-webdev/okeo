import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	buildDefaultAllowedDomains,
	generatePrefixedToken,
	normalizeDomainHost,
	sha256Hex
} from '$lib/server/ads/attribution';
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
	deleteAdSalesSource,
	deleteAdTrackingSite,
	getAdCampaignById,
	getAdsPageData,
	getContentPostById,
	isUuid,
	listAdTrackingSites,
	listWorkspaceChannels,
	updateAdCampaignStatus,
	updateOrganizationZernioProfileId,
	updateStageCapiMappings,
	upsertAdCapiDestination,
	upsertAdSalesSource,
	upsertAdTrackingSite,
	upsertSyncedAdCampaigns
} from '$lib/server/crm/repository';
import {
	createAdCampaignSchema,
	createTrackingSiteSchema,
	deleteAdCampaignSchema,
	deleteCapiDestinationSchema,
	deleteSalesSourceSchema,
	deleteTrackingSiteSchema,
	generateConversionWebhookSchema,
	refreshTrackingSiteSchema,
	updateAdCampaignStatusSchema,
	updateStageCapiMappingSchema,
	updateTrackingSiteCustomDomainSchema,
	upsertCapiDestinationSchema
} from '$lib/validation/schemas';

export const load: PageServerLoad = async ({ parent, url, locals, depends }) => {
	depends('app:ads');
	const parentData = await parent();
	if (parentData.accessDenied) {
		return { denied: true as const };
	}

	const rawTab = url.searchParams.get('tab');
	const activeTab: 'campaigns' | 'results' = rawTab === 'results' ? 'results' : 'campaigns';

	const channels = parentData.channels;
	const liveAdsChannels = channels.filter(isLiveAdsChannel);
	const zernioLive =
		isZernioConfigured() && locals.authMode === 'supabase' && isUuid(parentData.org.id);

	const adAccountsPromise = (async (): Promise<{
		adAccounts: ExternalAdAccount[];
		adAccountsError: string | null;
	}> => {
		if (!zernioLive || liveAdsChannels.length === 0) {
			return { adAccounts: [], adAccountsError: null };
		}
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
		const adAccounts = Array.from(dedup.values());
		return {
			adAccounts,
			adAccountsError: adAccounts.length === 0 && errors.length > 0 ? errors[0] : null
		};
	})();

	const [adsData, { adAccounts, adAccountsError }] = await Promise.all([
		getAdsPageData(parentData.org.id, locals),
		adAccountsPromise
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
		campaigns: adsData.campaigns,
		posts: adsData.posts,
		conversations: adsData.conversations,
		contacts: adsData.contacts,
		deals: adsData.deals,
		stages: adsData.stages,
		capiDestinations: adsData.capiDestinations,
		conversionEvents: adsData.conversionEvents,
		trackingSites: adsData.trackingSites,
		salesSources: adsData.salesSources,
		salesBanner:
			url.searchParams.get('salesConnected') === 'stripe'
				? { ok: true, text: 'Stripe conectado como fuente de ventas (solo lectura).' }
				: url.searchParams.get('salesError')
					? { ok: false, text: `Error al conectar Stripe: ${url.searchParams.get('salesError')}` }
					: null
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
			adHeadline: fd.get('adHeadline') ? String(fd.get('adHeadline')) : '',
			adBody: fd.get('adBody') ? String(fd.get('adBody')) : '',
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
						headline: parsed.data.adHeadline || sourcePost?.title || parsed.data.name,
						body: parsed.data.adBody || sourcePost?.caption || parsed.data.name,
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
							: 'No se pudo lanzar la campaña.'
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
								: 'No se pudo actualizar el estado de la campaña.'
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
				error: 'La sincronización de campañas requiere un workspace con canales conectados en Okeo.'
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
	},

	createTrackingSite: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = createTrackingSiteSchema.safeParse({
			organizationId: fd.get('organizationId'),
			domain: fd.get('domain'),
			captureForms: fd.get('captureForms') === null ? true : fd.get('captureForms') === 'true' || fd.get('captureForms') === 'on'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'createTrackingSite',
				error: parsed.success ? 'Organización inválida' : (parsed.error.issues[0]?.message ?? 'Dominio inválido')
			});
		}

		const domain = normalizeDomainHost(parsed.data.domain);
		if (!domain) {
			return fail(400, {
				action: 'createTrackingSite',
				error: 'Ingresa un dominio válido (ej. tudominio.com)'
			});
		}

		const allowedDomains = buildDefaultAllowedDomains(domain);
		const publicKey = generatePrefixedToken('ok_site', 12);
		const liveMode = isZernioConfigured() && isUuid(org.id);

		let zernioSiteId: string | null = null;
		let zernioSiteKey: string | null = null;
		let installSnippet: string | null = null;
		let setupStatus: 'pending' | 'ready' | 'failed' = 'pending';
		let checks: Array<{ key?: string; status?: 'pending' | 'passed' | 'failed'; detail?: string | null; checkedAt?: string }> = [];
		let zernioWarning: string | null = null;

		if (liveMode) {
			const provider = getChannelProvider();
			let profileId = org.zernio_profile_id;
			try {
				if (!profileId || profileId.startsWith('zernio_prof_')) {
					const created = await provider.createProfile(org.name);
					profileId = created.profileId;
					await updateOrganizationZernioProfileId(org.id, profileId, locals);
				}
				const ext = await provider.createTrackingSite({
					profileId,
					url: `https://${domain}`,
					idempotencyKey: `okeo_ts_${org.id}_${domain}`
				});
				zernioSiteId = ext.id;
				zernioSiteKey = ext.siteKey || null;
				installSnippet = ext.snippet;
				setupStatus = ext.setupStatus;
				checks = ext.checks;
			} catch (err) {
				zernioWarning = err instanceof Error ? err.message : null;
			}
		}

		const site = await upsertAdTrackingSite(
			{
				organizationId: org.id,
				mode: 'okeo_pixel',
				domain,
				allowedDomains,
				publicKey,
				zernioSiteId,
				zernioSiteKey,
				installSnippet,
				setupStatus,
				checks,
				captureForms: parsed.data.captureForms,
				isActive: true
			},
			locals
		);

		return {
			ok: true,
			action: 'createTrackingSite',
			site,
			...(zernioWarning ? { warning: zernioWarning } : {})
		};
	},

	setTrackingCustomHostname: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = updateTrackingSiteCustomDomainSchema.safeParse({
			organizationId: fd.get('organizationId'),
			siteRowId: fd.get('siteRowId'),
			customHostname: fd.get('customHostname')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				action: 'setTrackingCustomHostname',
				error: parsed.success ? 'Organización inválida' : (parsed.error.issues[0]?.message ?? 'Subdominio inválido')
			});
		}

		const customHostname = normalizeDomainHost(parsed.data.customHostname);
		if (!customHostname) {
			return fail(400, {
				action: 'setTrackingCustomHostname',
				error: 'Ingresa un subdominio válido (ej. t.tudominio.com)'
			});
		}

		const sites = await listAdTrackingSites(org.id, locals);
		const existing = sites.find((s) => s.id === parsed.data.siteRowId);
		if (!existing) {
			return fail(404, { action: 'setTrackingCustomHostname', error: 'Sitio no encontrado' });
		}

		if (!existing.zernio_site_id) {
			return fail(400, {
				action: 'setTrackingCustomHostname',
				error: 'Este sitio solo está configurado en modo píxel sin DNS. Activa la conexión publicitaria en Okeo o recrea el sitio para usar subdominio 1st-party.'
			});
		}

		try {
			const ext = await getChannelProvider().updateTrackingSite({
				siteId: existing.zernio_site_id,
				customHostname
			});
			const updated = await upsertAdTrackingSite(
				{
					organizationId: org.id,
					mode: 'custom_domain',
					domain: existing.domain,
					allowedDomains: existing.allowed_domains,
					publicKey: existing.public_key,
					zernioSiteId: ext.id,
					zernioSiteKey: ext.siteKey || existing.zernio_site_key,
					customHostname: ext.customHostname ?? customHostname,
					customHostnameStatus: ext.customHostnameStatus ?? 'pending',
					dnsCnameName: ext.dnsCnameName ?? customHostname.split('.')[0] ?? 't',
					dnsCnameTarget: ext.dnsCnameTarget,
					installSnippet: ext.snippet ?? existing.install_snippet,
					setupStatus: ext.setupStatus,
					checks: ext.checks,
					captureForms: existing.capture_forms,
					isActive: true
				},
				locals
			);
			return { ok: true, action: 'setTrackingCustomHostname', site: updated };
		} catch (err) {
			return fail(400, {
				action: 'setTrackingCustomHostname',
				error: err instanceof Error ? err.message : 'No se pudo configurar el subdominio 1st-party'
			});
		}
	},

	refreshTrackingSite: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = refreshTrackingSiteSchema.safeParse({
			organizationId: fd.get('organizationId'),
			siteRowId: fd.get('siteRowId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'refreshTrackingSite', error: 'Sitio inválido' });
		}

		const sites = await listAdTrackingSites(org.id, locals);
		const existing = sites.find((s) => s.id === parsed.data.siteRowId);
		if (!existing) {
			return fail(404, { action: 'refreshTrackingSite', error: 'Sitio no encontrado' });
		}
		if (!existing.zernio_site_id) {
			return { ok: true, action: 'refreshTrackingSite', site: existing };
		}

		try {
			const ext = await getChannelProvider().getTrackingSite(existing.zernio_site_id);
			const updated = await upsertAdTrackingSite(
				{
					organizationId: org.id,
					mode: ext.customHostname ? 'custom_domain' : existing.mode,
					domain: existing.domain,
					allowedDomains: existing.allowed_domains,
					publicKey: existing.public_key,
					zernioSiteId: ext.id,
					zernioSiteKey: ext.siteKey || existing.zernio_site_key,
					customHostname: ext.customHostname ?? existing.custom_hostname,
					customHostnameStatus: ext.customHostnameStatus ?? existing.custom_hostname_status,
					dnsCnameName: ext.dnsCnameName ?? existing.dns_cname_name,
					dnsCnameTarget: ext.dnsCnameTarget ?? existing.dns_cname_target,
					installSnippet: ext.snippet ?? existing.install_snippet,
					setupStatus: ext.setupStatus,
					checks: ext.checks,
					captureForms: existing.capture_forms,
					isActive: existing.is_active
				},
				locals
			);
			return { ok: true, action: 'refreshTrackingSite', site: updated };
		} catch (err) {
			return fail(400, {
				action: 'refreshTrackingSite',
				error: err instanceof Error ? err.message : 'No se pudo verificar el estado del sitio'
			});
		}
	},

	deleteTrackingSite: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteTrackingSiteSchema.safeParse({
			organizationId: fd.get('organizationId'),
			siteRowId: fd.get('siteRowId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteTrackingSite', error: 'Sitio inválido' });
		}

		const sites = await listAdTrackingSites(org.id, locals);
		const existing = sites.find((s) => s.id === parsed.data.siteRowId);
		if (existing?.zernio_site_id && isZernioConfigured()) {
			await getChannelProvider().deleteTrackingSite(existing.zernio_site_id).catch(() => {});
		}
		await deleteAdTrackingSite({ organizationId: org.id, siteRowId: parsed.data.siteRowId }, locals);
		return { ok: true, action: 'deleteTrackingSite' };
	},

	generateConversionWebhook: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = generateConversionWebhookSchema.safeParse({
			organizationId: fd.get('organizationId'),
			label: fd.get('label') ? String(fd.get('label')) : 'Webhook de Ventas'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'generateConversionWebhook', error: 'Datos inválidos' });
		}

		const rawToken = generatePrefixedToken('ok_wh', 24);
		const tokenHash = await sha256Hex(rawToken);
		const tokenPrefix = rawToken.slice(0, 12);

		const source = await upsertAdSalesSource(
			{
				organizationId: org.id,
				sourceType: 'webhook',
				label: parsed.data.label,
				webhookTokenHash: tokenHash,
				webhookTokenPrefix: tokenPrefix,
				isActive: true,
				metadata: { rotatedAt: new Date().toISOString() }
			},
			locals
		);

		return {
			ok: true,
			action: 'generateConversionWebhook',
			source,
			webhookToken: rawToken
		};
	},

	deleteSalesSource: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'admin');
		const fd = await request.formData();
		const parsed = deleteSalesSourceSchema.safeParse({
			organizationId: fd.get('organizationId'),
			sourceRowId: fd.get('sourceRowId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { action: 'deleteSalesSource', error: 'Fuente inválida' });
		}
		await deleteAdSalesSource({ organizationId: org.id, sourceRowId: parsed.data.sourceRowId }, locals);
		return { ok: true, action: 'deleteSalesSource' };
	}
};
