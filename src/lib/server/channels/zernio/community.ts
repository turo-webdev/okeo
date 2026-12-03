import type {
CommentPlatform
} from '$lib/types/domain';
import Zernio,{ ZernioApiError } from '@zernio/node';
import {
type CreateCommentAutomationInput,
type ExternalCommentAutomation,
type ExternalCommentSummary,
type ExternalReviewSummary,
type OutboundMessageButton,
type UpdateCommentAutomationInput
} from '../provider';



import { formatZernioError,sanitizeButtonsForZernio } from './mappers';
export class ZernioCommunity {
	constructor(private client: Zernio) {}
	async replyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyCommentId: string }> {
		try {
			const res = await this.client.comments.replyToInboxPost({
				path: { postId: params.externalPostId },
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					accountId: params.externalAccountId,
					commentId: params.externalCommentId,
					message: params.message.trim()
				}
			});
			const replyCommentId =
				res.data?.data?.commentId ?? `cmt_reply_${Date.now()}`;
			return { replyCommentId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al comentario'));
		}
	}

	async sendPrivateReplyToComment(params: {
		externalAccountId: string;
		externalPostId: string;
		externalCommentId: string;
		message: string;
		buttons?: OutboundMessageButton[];
	}): Promise<{ externalMessageId: string }> {
		try {
			const cleanMessage = params.message.trim();
			const safeButtons =
				cleanMessage.length <= 640
					? sanitizeButtonsForZernio(params.buttons, 'instagram')
					: undefined;
			const res = await this.client.comments.sendPrivateReplyToComment({
				path: {
					postId: params.externalPostId,
					commentId: params.externalCommentId
				},
				body: {
					accountId: params.externalAccountId,
					message: cleanMessage,
					...(safeButtons ? { buttons: safeButtons } : {})
				}
			});
			const externalMessageId =
				res.data?.messageId ?? `dm_cmt_${Date.now()}`;
			return { externalMessageId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo enviar el mensaje privado desde el comentario'));
		}
	}

	async listCommentAutomations(params: {
		profileId?: string;
		accountId?: string;
	}): Promise<ExternalCommentAutomation[]> {
		try {
			const res = await this.client.commentautomations.listCommentAutomations({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {})
				}
			});
			const list = res.data?.automations ?? [];
			const out: ExternalCommentAutomation[] = [];
			for (const a of list) {
				if (!a.id) continue;
				const platform = a.platform === 'facebook' ? 'facebook' : 'instagram';
				out.push({
					externalAutomationId: a.id,
					name: a.name ?? 'Automatización',
					platform,
					triggerType: a.trigger ?? 'comment',
					platformPostId: a.platformPostId ?? null,
					keywords: a.keywords ?? [],
					matchMode: a.matchMode ?? 'contains',
					publicReply: a.commentReply ?? '',
					dmMessage: a.dmMessage ?? '',
					dmButtons: (Array.isArray(a.buttons)
						? (a.buttons as Array<{ type?: string; title?: string; url?: string }>)
						: []
					)
						.filter(
							(b): b is { type: string; title: string; url: string } =>
								b.type === 'url' && typeof b.url === 'string' && typeof b.title === 'string'
						)
						.map((b) => ({ title: b.title, url: b.url })),
					isActive: Boolean(a.isActive ?? true),
					triggeredCount: a.stats?.triggered ?? 0
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar automatizaciones'));
		}
	}

	async createCommentAutomation(
		input: CreateCommentAutomationInput
	): Promise<ExternalCommentAutomation> {
		try {
			const buttons = (input.dmButtons ?? [])
				.filter((b) => b.title.trim() && b.url.trim().startsWith('https://'))
				.slice(0, 3)
				.map((b) => ({
					type: 'url' as const,
					title: b.title.trim().slice(0, 20),
					url: b.url.trim()
				}));
			const res = await this.client.commentautomations.createCommentAutomation({
				body: {
					profileId: input.profileId,
					accountId: input.externalAccountId,
					name: input.name.trim(),
					trigger: input.triggerType,
					...(input.platformPostId?.trim() ? { platformPostId: input.platformPostId.trim() } : {}),
					keywords: input.keywords,
					matchMode: input.matchMode,
					...(input.publicReply?.trim() ? { commentReply: input.publicReply.trim() } : {}),
					dmMessage: input.dmMessage.trim(),
					...(buttons.length > 0 ? { buttons } : {}),
					isActive: input.isActive ?? true
				}
			});
			const a = res.data?.automation;
			if (!a?.id) {
				throw new Error(formatZernioError(res.error, 'No se recibió el ID de la automatización'));
			}
			return {
				externalAutomationId: a.id,
				name: a.name ?? input.name,
				platform: input.platform,
				triggerType: a.trigger ?? input.triggerType,
				platformPostId: a.platformPostId ?? input.platformPostId ?? null,
				keywords: a.keywords ?? input.keywords,
				matchMode: a.matchMode ?? input.matchMode,
				publicReply: a.commentReply ?? input.publicReply ?? '',
				dmMessage: a.dmMessage ?? input.dmMessage,
				dmButtons: input.dmButtons ?? [],
				isActive: Boolean(a.isActive ?? true),
				triggeredCount: 0
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la automatización de comentarios'));
		}
	}

	async updateCommentAutomation(
		input: UpdateCommentAutomationInput
	): Promise<{ externalAutomationId: string; isActive: boolean }> {
		try {
			const res = await this.client.commentautomations.updateCommentAutomation({
				path: { automationId: input.externalAutomationId },
				body: {
					...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
					...(input.name !== undefined ? { name: input.name } : {}),
					...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
					...(input.dmMessage !== undefined ? { dmMessage: input.dmMessage } : {}),
					...(input.publicReply !== undefined ? { commentReply: input.publicReply } : {})
				}
			});
			return {
				externalAutomationId: input.externalAutomationId,
				isActive: Boolean(res.data?.automation?.isActive ?? input.isActive ?? true)
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar la automatización'));
		}
	}

	async deleteCommentAutomation(externalAutomationId: string): Promise<void> {
		try {
			await this.client.commentautomations.deleteCommentAutomation({
				path: { automationId: externalAutomationId }
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) return;
			throw new Error(formatZernioError(err, 'No se pudo eliminar la automatización'));
		}
	}

	async listComments(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalCommentSummary[]> {
		try {
			const postRes = await this.client.comments.listInboxComments({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: Math.min(params.limit ?? 10, 10)
				}
			});
			const rawPosts = (postRes.data?.data ?? []) as Array<{
				id?: string;
				accountId?: string;
				platform?: string;
			}>;
			const supportedCommentPlatforms = new Set<CommentPlatform>([
				'instagram',
				'facebook',
				'tiktok',
				'youtube',
				'linkedin'
			]);
			const posts = rawPosts.filter(
				(p) =>
					Boolean(p.id) &&
					Boolean(p.accountId) &&
					typeof p.platform === 'string' &&
					supportedCommentPlatforms.has(p.platform as CommentPlatform)
			);
			if (posts.length === 0) return [];

			const settled = await Promise.allSettled(
				posts.slice(0, 10).map(async (postItem) => {
					const postId = postItem.id!;
					const accountId = postItem.accountId!;
					const platform = postItem.platform as CommentPlatform;
					const commentsRes = await this.client.comments.getInboxPostComments({
						path: { postId },
						query: {
							accountId,
							limit: 20
						}
					});
					const out: ExternalCommentSummary[] = [];
					for (const c of commentsRes.data?.comments ?? []) {
						if (!c.id || c.from?.isOwner) continue;
						out.push({
							externalCommentId: c.id,
							externalPostId: postId,
							externalAccountId: accountId,
							platform,
							authorName: c.from?.name?.trim() || c.from?.username?.trim() || 'Cliente',
							authorHandle: c.from?.username?.trim() || '',
							body: c.message ?? '',
							createdAt: c.createdTime ?? new Date().toISOString(),
							isOwnAccount: Boolean(c.from?.isOwner)
						});
					}
					return out;
				})
			);

			const merged: ExternalCommentSummary[] = [];
			for (const res of settled) {
				if (res.status === 'fulfilled') {
					merged.push(...res.value);
				}
			}
			return merged;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar los comentarios'));
		}
	}

	async listReviews(params: {
		profileId?: string;
		accountId?: string;
		limit?: number;
	}): Promise<ExternalReviewSummary[]> {
		try {
			const res = await this.client.reviews.listInboxReviews({
				query: {
					...(params.profileId ? { profileId: params.profileId } : {}),
					...(params.accountId ? { accountId: params.accountId } : {}),
					limit: params.limit ?? 50
				}
			});
			const items = res.data?.data ?? [];
			const out: ExternalReviewSummary[] = [];
			for (const item of items) {
				if (!item.id || !item.accountId) continue;
				const providerPlatform: 'google' | 'facebook' =
					item.platform === 'facebook' ? 'facebook' : 'google';
				const rawRating = typeof item.rating === 'number' ? item.rating : 5;
				out.push({
					externalReviewId: item.id,
					externalAccountId: item.accountId,
					providerPlatform,
					authorName: item.reviewer?.name?.trim() || 'Cliente',
					rating: Math.min(5, Math.max(1, Math.round(rawRating))),
					body: item.text ?? '',
					publicReply: item.reply?.text ?? null,
					repliedAt: item.reply?.created ?? null,
					createdAt: item.created ?? new Date().toISOString()
				});
			}
			return out;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudieron consultar los reviews'));
		}
	}

	async replyToReview(params: {
		externalAccountId: string;
		externalReviewId: string;
		message: string;
		idempotencyKey?: string;
	}): Promise<{ replyId: string }> {
		try {
			const res = await this.client.reviews.replyToInboxReview({
				path: { reviewId: params.externalReviewId },
				headers: params.idempotencyKey
					? { 'Idempotency-Key': params.idempotencyKey }
					: undefined,
				body: {
					accountId: params.externalAccountId,
					message: params.message.trim()
				}
			});
			const replyId = res.data?.reply?.id ?? `rev_reply_${Date.now()}`;
			return { replyId };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo publicar la respuesta al review'));
		}
	}


}
