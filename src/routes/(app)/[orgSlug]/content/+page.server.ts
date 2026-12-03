import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isMockExternalAccountId } from '$lib/server/channels/config';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { materializeContentMediaUrlsForExternal } from '$lib/server/content-media';
import { requireMemberForAction } from '$lib/server/crm/actions';
import {
	createContentPost,
	deleteContentPost,
	deleteMediaAsset,
	getContentPageData,
	getContentPostById,
	isUuid,
	listWorkspaceChannels,
	updateContentPost,
	upsertSyncedContentPosts
} from '$lib/server/crm/repository';
import { isSafeContentMediaUrlForOrg } from '$lib/server/storage';
import type { ConnectedChannel, ContentPlatform, ContentPost } from '$lib/types/domain';
import { formatPlatformLabel } from '$lib/utils/format';
import {
	createContentPostSchema,
	deleteContentPostSchema,
	deleteMediaAssetSchema,
	updateContentPostSchema
} from '$lib/validation/schemas';

const LIVE_CONTENT_PLATFORMS = new Set<ContentPlatform>([
	'instagram',
	'facebook',
	'tiktok',
	'youtube',
	'linkedin',
	'googlebusiness'
]);

function isLiveSocialChannel(channel: ConnectedChannel): boolean {
	return (
		channel.status === 'active' &&
		LIVE_CONTENT_PLATFORMS.has(channel.platform as ContentPlatform) &&
		channel.platform !== 'whatsapp' &&
		!isMockExternalAccountId(channel.external_account_id)
	);
}

function resolveSocialChannelForPost(
	channels: ConnectedChannel[],
	platform: Exclude<ContentPlatform, 'whatsapp'>,
	preferredChannelId?: string
): ConnectedChannel | null {
	const live = channels.filter(isLiveSocialChannel);
	if (preferredChannelId) {
		const exact = live.find((c) => c.id === preferredChannelId && c.platform === platform);
		if (exact) return exact;
	}
	return live.find((c) => c.platform === platform) ?? null;
}

export const load: PageServerLoad = async ({ parent, url, locals, depends }) => {
	depends('app:content');
	const parentData = await parent();
	if (parentData.accessDenied) {
		return { denied: true as const };
	}

	const rawTab = url.searchParams.get('tab');
	const activeTab: 'calendar' | 'drafts' | 'media' =
		rawTab === 'drafts' || rawTab === 'media' ? rawTab : 'calendar';

	const channels = parentData.channels;
	const contentData = await getContentPageData(parentData.org.id, locals);
	const zernioLive =
		isZernioConfigured() && locals.authMode === 'supabase' && isUuid(parentData.org.id);

	return {
		denied: false as const,
		org: parentData.org,
		effectiveRole: parentData.effectiveRole,
		activeTab,
		zernioLive,
		connectedSocialChannels: channels.filter(isLiveSocialChannel),
		initialCompose: url.searchParams.get('compose') === '1',
		initialMedia: url.searchParams.get('media') || null,
		initialPostId: url.searchParams.get('postId') || null,
		initialDay: url.searchParams.get('day') || null,
		posts: contentData.posts,
		mediaAssets: contentData.mediaAssets,
		campaigns: contentData.campaigns,
		conversations: contentData.conversations,
		deals: contentData.deals,
		channels
	};
};

function parseMediaUrlsFromForm(fd: FormData): string[] {
	const single = fd.get('mediaUrl');
	if (typeof single === 'string' && single.trim()) {
		return [single.trim()];
	}
	const jsonRaw = fd.get('mediaUrlsJson');
	if (typeof jsonRaw === 'string' && jsonRaw.trim()) {
		try {
			const parsed = JSON.parse(jsonRaw);
			if (Array.isArray(parsed)) {
				return parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
			}
		} catch {
			return [];
		}
	}
	return [];
}

function validateLivePostRequirements(
	organizationId: string,
	platform: ContentPlatform,
	mediaUrls: string[],
	channels: ConnectedChannel[],
	preferredChannelId?: string
):
	| { ok: true; channel: ConnectedChannel; platform: Exclude<ContentPlatform, 'whatsapp'> }
	| { ok: false; error: string } {
	if (platform === 'whatsapp') {
		return {
			ok: false,
			error:
				'WhatsApp es un canal de mensajería; para publicar o programar en el calendario selecciona Instagram, Facebook, TikTok, YouTube, LinkedIn o Google Business.'
		};
	}
	const channel = resolveSocialChannelForPost(channels, platform, preferredChannelId);
	if (!channel) {
		const label = formatPlatformLabel(platform);
		return {
			ok: false,
			error: `Conecta tu cuenta de ${label} en Ajustes → Canales antes de programar o publicar.`
		};
	}
	if (
		mediaUrls.some(
			(u) => !/^https:\/\/[^\s]+$/i.test(u) && !isSafeContentMediaUrlForOrg(u, organizationId)
		)
	) {
		return {
			ok: false,
			error:
				'Para publicar en redes reales los medios deben venir de tu biblioteca Medios o de una URL https:// válida.'
		};
	}
	if (platform === 'instagram' && mediaUrls.length === 0) {
		return {
			ok: false,
			error:
				'Instagram requiere al menos una imagen o video (sube un archivo o usa una URL https://).'
		};
	}
	if ((platform === 'tiktok' || platform === 'youtube') && mediaUrls.length === 0) {
		return {
			ok: false,
			error: `${formatPlatformLabel(platform)} requiere al menos un video o medio https:// válido.`
		};
	}
	return { ok: true, channel, platform };
}

export const actions: Actions = {
	createPost: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = createContentPostSchema.safeParse({
			organizationId: fd.get('organizationId'),
			title: fd.get('title'),
			caption: fd.get('caption') ?? '',
			platform: fd.get('platform') ?? 'instagram',
			channelId: fd.get('channelId') ? String(fd.get('channelId')) : undefined,
			mediaUrls: parseMediaUrlsFromForm(fd),
			status: fd.get('status') ?? 'draft',
			scheduledAt: fd.get('scheduledAt') ? String(fd.get('scheduledAt')) : null,
			timezone: fd.get('timezone') || org.timezone || 'America/Mexico_City'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success
					? 'Organización inválida'
					: parsed.error.issues[0]?.message ?? 'Revisa los datos de la publicación'
			});
		}

		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		let externalPostId: string | null = null;
		let finalStatus: ContentPost['status'] = parsed.data.status;
		let finalChannelIds = parsed.data.channelIds;
		let finalScheduledAt = parsed.data.scheduledAt ?? null;

		if (zernioLive && parsed.data.status !== 'draft') {
			const channels = await listWorkspaceChannels(org.id, locals);
			const check = validateLivePostRequirements(
				org.id,
				parsed.data.platform,
				parsed.data.mediaUrls,
				channels,
				parsed.data.channelId
			);
			if (!check.ok) {
				return fail(422, { error: check.error });
			}
			try {
				const externalMediaUrls = await materializeContentMediaUrlsForExternal(
					org.id,
					parsed.data.mediaUrls
				);
				const createdExt = await getChannelProvider().createPost({
					title: parsed.data.title,
					content: parsed.data.caption || parsed.data.title,
					platform: check.platform,
					externalAccountId: check.channel.external_account_id,
					mediaUrls: externalMediaUrls,
					status: parsed.data.status,
					scheduledAt: finalScheduledAt,
					timezone: parsed.data.timezone,
					idempotencyKey: crypto.randomUUID()
				});
				externalPostId = createdExt.externalPostId;
				finalStatus = createdExt.status === 'failed' ? 'draft' : createdExt.status;
				finalScheduledAt = createdExt.scheduledAt ?? finalScheduledAt;
				finalChannelIds = [check.channel.id];
			} catch (err) {
				return fail(502, {
					error:
						err instanceof Error
							? err.message
							: 'No se pudo enviar la publicación a tus redes.'
				});
			}
		}

		const post = await createContentPost(
			{
				...parsed.data,
				status: finalStatus,
				scheduledAt: finalScheduledAt,
				channelIds: finalChannelIds,
				externalPostId,
				publishError: null,
				userId: user.id
			},
			locals
		);
		return { ok: true, action: 'createPost', post };
	},

	updatePost: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = updateContentPostSchema.safeParse({
			organizationId: fd.get('organizationId'),
			postId: fd.get('postId'),
			title: fd.get('title') ?? undefined,
			caption: fd.get('caption') ?? undefined,
			platform: fd.get('platform') ?? undefined,
			channelId: fd.get('channelId') ? String(fd.get('channelId')) : undefined,
			mediaUrls:
				fd.has('mediaUrl') || fd.has('mediaUrlsJson')
					? parseMediaUrlsFromForm(fd)
					: undefined,
			status: fd.get('status') ?? undefined,
			scheduledAt: fd.has('scheduledAt')
				? fd.get('scheduledAt')
					? String(fd.get('scheduledAt'))
					: null
				: undefined,
			timezone: fd.get('timezone') ? String(fd.get('timezone')) : undefined
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success
					? 'Organización inválida'
					: parsed.error.issues[0]?.message ?? 'No se pudo actualizar la publicación'
			});
		}

		const existing = await getContentPostById(org.id, parsed.data.postId, locals);
		if (!existing) {
			return fail(404, { error: 'Publicación no encontrada' });
		}

		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		const nextPlatform = parsed.data.platform ?? existing.platform;
		const nextTitle = parsed.data.title ?? existing.title;
		const nextCaption = parsed.data.caption ?? existing.caption;
		const nextMediaUrls = parsed.data.mediaUrls ?? existing.media_urls;
		const nextStatus = parsed.data.status ?? existing.status;
		let nextScheduledAt =
			nextStatus === 'published' || nextStatus === 'draft'
				? null
				: parsed.data.scheduledAt !== undefined
					? parsed.data.scheduledAt
					: existing.scheduled_at;
		const nextTimezone = parsed.data.timezone ?? existing.timezone;

		let externalPostIdPatch: string | undefined;
		let channelIdsPatch: string[] | undefined;
		let finalStatus: ContentPost['status'] | undefined = parsed.data.status;

		if (zernioLive) {
			const channels = await listWorkspaceChannels(org.id, locals);
			if (
				!existing.external_post_id &&
				(nextStatus === 'scheduled' || nextStatus === 'published')
			) {
				const check = validateLivePostRequirements(
					org.id,
					nextPlatform,
					nextMediaUrls,
					channels,
					parsed.data.channelId ?? existing.channel_ids[0]
				);
				if (!check.ok) {
					return fail(422, { error: check.error });
				}
				try {
					const externalMediaUrls = await materializeContentMediaUrlsForExternal(
						org.id,
						nextMediaUrls
					);
					const createdExt = await getChannelProvider().createPost({
						title: nextTitle,
						content: nextCaption || nextTitle,
						platform: check.platform,
						externalAccountId: check.channel.external_account_id,
						mediaUrls: externalMediaUrls,
						status: nextStatus,
						scheduledAt: nextScheduledAt,
						timezone: nextTimezone,
						idempotencyKey: crypto.randomUUID()
					});
					externalPostIdPatch = createdExt.externalPostId;
					channelIdsPatch = [check.channel.id];
					finalStatus = createdExt.status === 'failed' ? existing.status : createdExt.status;
					if (finalStatus === 'published' || finalStatus === 'draft') {
						nextScheduledAt = null;
					} else if (createdExt.scheduledAt) {
						nextScheduledAt = createdExt.scheduledAt;
					}
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo enviar la publicación a tus redes.'
					});
				}
			} else if (existing.external_post_id && existing.status !== 'published') {
				const socialPlatform = nextPlatform !== 'whatsapp' ? nextPlatform : undefined;
				const matchedChannel = socialPlatform
					? resolveSocialChannelForPost(
							channels,
							socialPlatform,
							parsed.data.channelId ?? existing.channel_ids[0]
						)
					: null;
				const targetStatus =
					nextStatus === 'draft' || nextStatus === 'scheduled' || nextStatus === 'published'
						? nextStatus
						: undefined;
				try {
					const externalMediaUrls = await materializeContentMediaUrlsForExternal(
						org.id,
						nextMediaUrls
					);
					const updatedExt = await getChannelProvider().updatePost({
						externalPostId: existing.external_post_id,
						title: nextTitle,
						content: nextCaption || nextTitle,
						...(socialPlatform && matchedChannel
							? {
									platform: socialPlatform,
									externalAccountId: matchedChannel.external_account_id
								}
							: {}),
						mediaUrls: externalMediaUrls,
						status: targetStatus,
						scheduledAt: nextScheduledAt,
						timezone: nextTimezone
					});
					finalStatus = updatedExt.status;
					if (finalStatus === 'published' || finalStatus === 'draft') {
						nextScheduledAt = null;
					} else if (updatedExt.scheduledAt) {
						nextScheduledAt = updatedExt.scheduledAt;
					}
					if (matchedChannel) channelIdsPatch = [matchedChannel.id];
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo actualizar la publicación.'
					});
				}
			}
		}

		const post = await updateContentPost(
			{
				...parsed.data,
				scheduledAt: nextScheduledAt,
				...(finalStatus !== undefined ? { status: finalStatus } : {}),
				...(externalPostIdPatch !== undefined ? { externalPostId: externalPostIdPatch } : {}),
				...(channelIdsPatch !== undefined ? { channelIds: channelIdsPatch } : {}),
				publishError: null
			},
			locals
		);
		return { ok: true, action: 'updatePost', post };
	},

	deletePost: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = deleteContentPostSchema.safeParse({
			organizationId: fd.get('organizationId'),
			postId: fd.get('postId')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Publicación inválida' });
		}

		const existing = await getContentPostById(org.id, parsed.data.postId, locals);
		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		if (zernioLive && existing?.external_post_id) {
			try {
				await getChannelProvider().deletePost(existing.external_post_id);
			} catch (err) {
				return fail(502, {
					error:
						err instanceof Error
							? err.message
							: 'No se pudo eliminar la publicación.'
				});
			}
		}

		await deleteContentPost(parsed.data, locals);
		return { ok: true, action: 'deletePost', postId: parsed.data.postId };
	},

	deleteMediaAsset: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = deleteMediaAssetSchema.safeParse({
			organizationId: String(fd.get('organizationId') ?? ''),
			assetId: String(fd.get('assetId') ?? '')
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' });
		}
		if (parsed.data.organizationId !== org.id) {
			return fail(403, { error: 'Sin permisos en este workspace' });
		}

		try {
			await deleteMediaAsset(parsed.data, locals);
			return { ok: true, action: 'deleteMediaAsset', assetId: parsed.data.assetId };
		} catch (err) {
			return fail(404, {
				error: err instanceof Error ? err.message : 'No se pudo eliminar el archivo'
			});
		}
	},

	syncPosts: async ({ params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const zernioLive = isZernioConfigured() && locals.authMode === 'supabase' && isUuid(org.id);
		if (!zernioLive || !org.zernio_profile_id) {
			return fail(422, {
				error: 'Conecta primero un perfil y canal en Ajustes → Canales para sincronizar.'
			});
		}

		try {
			const channels = await listWorkspaceChannels(org.id, locals);
			const liveSocialChannels = channels.filter(isLiveSocialChannel);
			const remotePosts = await getChannelProvider().listPosts({
				profileId: org.zernio_profile_id,
				accountIds: liveSocialChannels.map((c) => c.external_account_id),
				includeExternal: true,
				timezone: org.timezone || 'America/Mexico_City',
				limit: 50
			});
			const syncedCount = await upsertSyncedContentPosts(
				org.id,
				user.id,
				remotePosts,
				locals
			);
			return { ok: true, action: 'syncPosts', syncedCount };
		} catch (err) {
			return fail(502, {
				error:
					err instanceof Error
						? err.message
						: 'No se pudieron sincronizar las publicaciones.'
			});
		}
	}
};
