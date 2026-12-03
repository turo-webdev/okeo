import type { ContentPlatform } from '$lib/types/domain';
import Zernio, { ZernioApiError } from '@zernio/node';
import { isMockExternalAccountId } from '../config';
import {
	type CreateExternalPostInput,
	type ExternalPostResult,
	type ExternalPostSummary,
	type UpdateExternalPostInput
} from '../provider';
import { isRecord } from '../webhook';
import { SUPPORTED_POST_PLATFORMS } from './mappers';

import {
	formatZernioError,
	inferMediaItem,
	mapExternalSyncedPost,
	mapZernioPostStatus,
	sanitizeProviderBrand
} from './mappers';
export class ZernioContent {
	constructor(private client: Zernio) {}
	async createPost(params: CreateExternalPostInput): Promise<ExternalPostResult> {
		const mediaItems = (params.mediaUrls ?? []).map(inferMediaItem);
		const scheduleFields =
			params.status === 'published'
				? { publishNow: true }
				: params.status === 'scheduled' && params.scheduledAt
					? { scheduledFor: params.scheduledAt }
					: { isDraft: true };

		try {
			const res = await this.client.posts.createPost({
				headers: params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : undefined,
				body: {
					...(params.title ? { title: params.title } : {}),
					content: params.content,
					...(mediaItems.length > 0 ? { mediaItems } : {}),
					platforms: [
						{
							platform: params.platform,
							accountId: params.externalAccountId,
							...(params.platform === 'youtube' && params.title
								? { platformSpecificData: { title: params.title } }
								: {})
						}
					],
					...scheduleFields,
					...(params.timezone ? { timezone: params.timezone } : {})
				}
			});
			const payload = res.data as
				| {
						post?: {
							_id?: string;
							status?: string;
							scheduledFor?: string;
						};
						error?: string;
						warnings?: string[];
				  }
				| undefined;
			const post = payload?.post;
			if (!post?._id) {
				throw new Error(formatZernioError(res.error ?? payload, 'No se pudo crear la publicación'));
			}
			const mappedStatus = mapZernioPostStatus(post.status ?? params.status);
			if (mappedStatus === 'failed' && params.status !== 'draft') {
				throw new Error(
					sanitizeProviderBrand(payload?.error || 'La plataforma rechazó la publicación')
				);
			}
			return {
				externalPostId: post._id,
				status: mappedStatus,
				scheduledAt:
					post.scheduledFor ??
					(params.status === 'scheduled' ? (params.scheduledAt ?? null) : null),
				publishedAt: mappedStatus === 'published' ? new Date().toISOString() : null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la publicación'));
		}
	}

	async updatePost(params: UpdateExternalPostInput): Promise<ExternalPostResult> {
		const mediaItems =
			params.mediaUrls !== undefined ? params.mediaUrls.map(inferMediaItem) : undefined;
		const scheduleFields =
			params.status === 'published'
				? { publishNow: true }
				: params.status === 'scheduled' && params.scheduledAt
					? { scheduledFor: params.scheduledAt }
					: params.status === 'draft'
						? { isDraft: true }
						: params.scheduledAt !== undefined && params.scheduledAt !== null
							? { scheduledFor: params.scheduledAt }
							: {};

		try {
			const res = await this.client.posts.updatePost({
				path: { postId: params.externalPostId },
				body: {
					...(params.title !== undefined ? { title: params.title } : {}),
					...(params.content !== undefined ? { content: params.content } : {}),
					...(mediaItems !== undefined ? { mediaItems } : {}),
					...(params.platform && params.externalAccountId
						? {
								platforms: [
									{
										platform: params.platform,
										accountId: params.externalAccountId,
										...(params.platform === 'youtube' && params.title
											? { platformSpecificData: { title: params.title } }
											: {})
									}
								]
							}
						: {}),
					...scheduleFields,
					...(params.timezone ? { timezone: params.timezone } : {})
				}
			});
			const payload = res.data as
				| {
						post?: {
							_id?: string;
							status?: string;
							scheduledFor?: string;
						};
						error?: string;
						warnings?: string[];
				  }
				| undefined;
			const post = payload?.post;
			if (!post?._id) {
				throw new Error(
					formatZernioError(res.error ?? payload, 'No se pudo actualizar la publicación')
				);
			}
			const mappedStatus = mapZernioPostStatus(post.status ?? params.status);
			return {
				externalPostId: post._id,
				status: mappedStatus,
				scheduledAt: post.scheduledFor ?? params.scheduledAt ?? null,
				publishedAt: mappedStatus === 'published' ? new Date().toISOString() : null,
				warnings: payload?.warnings
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar la publicación'));
		}
	}

	async deletePost(externalPostId: string): Promise<void> {
		if (
			!externalPostId ||
			externalPostId.startsWith('post_mock_') ||
			externalPostId.startsWith('demo_post_')
		) {
			return;
		}
		try {
			await this.client.posts.deletePost({
				path: { postId: externalPostId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && (err.isNotFound() || err.statusCode === 400)) {
				return;
			}
			throw new Error(formatZernioError(err, 'No se pudo eliminar la publicación'));
		}
	}

	async listPosts(params: {
		profileId?: string;
		accountId?: string;
		accountIds?: string[];
		includeExternal?: boolean;
		timezone?: string;
		limit?: number;
	}): Promise<ExternalPostSummary[]> {
		const fallbackTimezone = params.timezone ?? 'America/Mexico_City';
		try {
			const res = await this.client.posts.listPosts({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: params.limit ?? 50
				}
			});
			const posts = (res.data?.posts ?? []) as Array<{
				_id?: string;
				title?: string | null;
				content?: string | null;
				status?: string;
				scheduledFor?: string;
				publishedAt?: string;
				updatedAt?: string;
				createdAt?: string;
				timezone?: string;
				platforms?: Array<{
					platform?: string;
					accountId?: unknown;
					platformPostId?: string;
					publishedAt?: string;
				}>;
				mediaItems?: Array<{ url?: string }>;
			}>;
			const out: ExternalPostSummary[] = [];
			const knownZernioPostIds = new Set<string>();
			const knownPlatformPostIds = new Set<string>();

			for (const post of posts) {
				if (!post._id) continue;
				knownZernioPostIds.add(post._id);
				for (const t of post.platforms ?? []) {
					if (typeof t.platformPostId === 'string' && t.platformPostId.trim()) {
						knownPlatformPostIds.add(t.platformPostId.trim());
					}
				}
				const socialTarget = (post.platforms ?? []).find(
					(t) =>
						typeof t.platform === 'string' &&
						SUPPORTED_POST_PLATFORMS.has(t.platform as ContentPlatform)
				);
				if (!socialTarget || typeof socialTarget.platform !== 'string') {
					continue;
				}
				const mappedPlatform = socialTarget.platform as ContentPlatform;
				const accountRef = socialTarget.accountId;
				const externalAccountId =
					typeof accountRef === 'string'
						? accountRef
						: isRecord(accountRef) && typeof accountRef._id === 'string'
							? accountRef._id
							: null;
				const mediaUrls = (post.mediaItems ?? [])
					.map((item) => item.url)
					.filter((u): u is string => typeof u === 'string' && u.length > 0);
				const status = mapZernioPostStatus(post.status);
				const titleText =
					post.title?.trim() ||
					post.content?.trim().split('\n')[0]?.slice(0, 80) ||
					'Publicación sincronizada';
				out.push({
					externalPostId: post._id,
					title: titleText,
					content: post.content ?? '',
					platform: mappedPlatform,
					externalAccountId,
					mediaUrls,
					status,
					scheduledAt: post.scheduledFor ?? null,
					publishedAt:
						status === 'published'
							? (socialTarget.publishedAt ??
								post.publishedAt ??
								post.updatedAt ??
								post.createdAt ??
								null)
							: null,
					timezone: post.timezone ?? fallbackTimezone
				});
			}

			if (params.includeExternal) {
				const rawAccountIds = params.accountIds ?? (params.accountId ? [params.accountId] : []);
				const targetAccountIds = Array.from(
					new Set(
						rawAccountIds
							.map((id) => id.trim())
							.filter((id) => Boolean(id) && !isMockExternalAccountId(id))
					)
				);

				if (targetAccountIds.length > 0) {
					const settled = await Promise.allSettled(
						targetAccountIds.map(async (accountId) => {
							let syncedExternalPosts: unknown[] = [];
							let listedExternalPosts: unknown[] = [];

							if (this.client.analytics?.syncExternalPosts) {
								try {
									const syncRes = await this.client.analytics.syncExternalPosts({
										body: { accountId }
									});
									if (Array.isArray(syncRes.data?.posts)) {
										syncedExternalPosts = syncRes.data.posts;
									}
								} catch {
									// Best-effort refresh; still fall back to cached external posts listing
								}
							}

							try {
								const extRes = await this.client.posts.listPosts({
									query: {
										source: 'external',
										accountId,
										limit: params.limit ?? 50
									}
								});
								if (Array.isArray(extRes.data?.posts)) {
									listedExternalPosts = extRes.data.posts;
								}
							} catch {
								// Ignore unsupported or failing account external listing
							}

							return {
								accountId,
								items: [...syncedExternalPosts, ...listedExternalPosts]
							};
						})
					);

					const seenExternalIds = new Set<string>();
					for (const result of settled) {
						if (result.status !== 'fulfilled') continue;
						for (const rawItem of result.value.items) {
							const mapped = mapExternalSyncedPost(
								rawItem,
								result.value.accountId,
								fallbackTimezone,
								knownZernioPostIds,
								knownPlatformPostIds,
								seenExternalIds
							);
							if (mapped) {
								out.push(mapped);
							}
						}
					}
				}
			}

			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar las publicaciones'));
		}
	}
}
