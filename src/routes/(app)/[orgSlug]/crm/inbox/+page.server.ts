import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { queueDealStageConversionEvent } from '$lib/server/ads/capi';
import { isMockExternalAccountId } from '$lib/server/channels/config';
import { getChannelProvider, isZernioConfigured } from '$lib/server/channels/zernio';
import { parseOrgFormData, requireMemberForAction } from '$lib/server/crm/actions';
import { deliverManualMessage } from '$lib/server/crm/outbound';
import {
	addInternalNote,
	createDeal,
	createRoleChangeRequest,
	getContactById,
	getContentPostById,
	getPublicCommentById,
	getReviewById,
	isUuid,
	listWorkspaceChannels,
	replyToPublicComment,
	replyToReview,
	resolvePublicComment,
	sendDmFromComment,
	updateContact,
	updateConversationState,
	updateDeal,
	upsertSyncedComments,
	upsertSyncedReviews
} from '$lib/server/crm/repository';
import { logEvent } from '$lib/server/observability';
import type { ConnectedChannel } from '$lib/types/domain';
import {
	createDealSchema,
	messageAttachmentSchema,
	replyPublicCommentSchema,
	replyReviewSchema,
	requestRoleChangeSchema,
	resolvePublicCommentSchema,
	saveNoteSchema,
	sendCommentDmSchema,
	sendMessageSchema,
	updateClientMetaSchema,
	updateConversationSchema,
	updateDealStageSchema
} from '$lib/validation/schemas';

function isZernioLiveForOrg(orgId: string, locals: App.Locals): boolean {
	return isZernioConfigured() && locals.authMode === 'supabase' && isUuid(orgId);
}

function isLiveChannel(ch: ConnectedChannel): boolean {
	return ch.status === 'active' && !isMockExternalAccountId(ch.external_account_id);
}

export const actions: Actions = {
	sendMessage: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();

		let parsedAttachment: ReturnType<typeof messageAttachmentSchema.safeParse>['data'] | undefined;
		const rawAtt = fd.get('attachmentJson');
		if (typeof rawAtt === 'string' && rawAtt.trim()) {
			try {
				const attResult = messageAttachmentSchema.safeParse(JSON.parse(rawAtt));
				if (attResult.success) parsedAttachment = attResult.data;
			} catch {
				return fail(400, { error: 'Adjunto inválido' });
			}
		}

		const parsed = sendMessageSchema.safeParse({
			organizationId: fd.get('organizationId'),
			conversationId: fd.get('conversationId'),
			body: fd.get('body') ?? '',
			retryMessageId: fd.get('retryMessageId') || undefined,
			attachment: parsedAttachment
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}
		try {
			await deliverManualMessage(
				{
					organizationId: org.id,
					conversationId: parsed.data.conversationId,
					userId: user.id,
					body: parsed.data.body,
					retryMessageId: parsed.data.retryMessageId,
					attachment: parsed.data.attachment
				},
				locals
			);
			return { ok: true, action: 'sendMessage' };
		} catch (err) {
			return fail(400, { error: err instanceof Error ? err.message : 'No se pudo enviar' });
		}
	},

	saveNote: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = saveNoteSchema.safeParse({
			organizationId: fd.get('organizationId'),
			contactId: fd.get('contactId'),
			conversationId: fd.get('conversationId') || null,
			body: fd.get('body')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Nota inválida' });
		}
		await addInternalNote(
			{
				organizationId: org.id,
				contactId: parsed.data.contactId,
				conversationId: parsed.data.conversationId ?? null,
				userId: user.id,
				body: parsed.data.body
			},
			locals
		);
		return { ok: true, action: 'saveNote' };
	},

	updateConversation: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const rawAssigned = fd.get('assignedTo');
		const rawAiPaused = fd.get('aiPaused');
		const rawStatus = fd.get('status');

		const parsed = updateConversationSchema.safeParse({
			organizationId: fd.get('organizationId'),
			conversationId: fd.get('conversationId'),
			assignedTo:
				rawAssigned === null ? undefined : rawAssigned === '' ? null : String(rawAssigned),
			status: rawStatus ? String(rawStatus) : undefined,
			aiPaused: rawAiPaused === null ? undefined : rawAiPaused === 'true'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Actualización inválida' });
		}
		await updateConversationState(parsed.data, locals);
		return { ok: true, action: 'updateConversation' };
	},

	createDeal: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = createDealSchema.safeParse({
			organizationId: fd.get('organizationId'),
			title: fd.get('title'),
			contactId: fd.get('contactId'),
			stageId: fd.get('stageId'),
			dealType: fd.get('dealType') || 'Servicio',
			valueAmount: fd.get('valueAmount'),
			ownerUserId: fd.get('ownerUserId') || null,
			conversationId: fd.get('conversationId') || null,
			sourcePostId: fd.get('sourcePostId') || null,
			sourceAdId: fd.get('sourceAdId') || null,
			sourceCommentId: fd.get('sourceCommentId') || null
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}
		const deal = await createDeal(
			{
				...parsed.data,
				ownerUserId: parsed.data.ownerUserId ?? null
			},
			locals
		);
		return { ok: true, action: 'createDeal', deal };
	},

	updateDealStage: async ({ request, params, locals, platform }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = parseOrgFormData(
			org.id,
			updateDealStageSchema,
			{
				organizationId: fd.get('organizationId'),
				dealId: fd.get('dealId'),
				stageId: fd.get('stageId')
			},
			{ actionName: 'updateDealStage', fallbackError: 'Datos incompletos' }
		);
		if (!parsed.ok) return parsed.failure;

		await updateDeal(
			{ organizationId: org.id, dealId: parsed.data.dealId, stageId: parsed.data.stageId },
			locals
		);
		await queueDealStageConversionEvent({
			organizationId: org.id,
			dealId: parsed.data.dealId,
			stageId: parsed.data.stageId,
			platform
		}).catch((err) => {
			logEvent('error', 'crm.inbox.capi_queue_error', {
				organizationId: org.id,
				dealId: parsed.data.dealId,
				error: err
			});
		});
		return { ok: true, action: 'updateDealStage' };
	},

	updateClientMeta: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const ownerVal = fd.get('ownerUserId');
		const nextTitle = fd.get('nextStepTitle');
		const nextAt = fd.get('nextStepAtLabel');
		const parsed = parseOrgFormData(
			org.id,
			updateClientMetaSchema,
			{
				organizationId: fd.get('organizationId'),
				contactId: fd.get('contactId'),
				ownerUserId:
					ownerVal !== null ? (ownerVal === '' ? null : String(ownerVal)) : undefined,
				nextStepTitle: nextTitle !== null ? String(nextTitle) : undefined,
				nextStepAtLabel: nextAt !== null ? String(nextAt) : undefined
			},
			{ actionName: 'updateClientMeta', fallbackError: 'Datos de contacto inválidos' }
		);
		if (!parsed.ok) return parsed.failure;

		const existing = await getContactById(org.id, parsed.data.contactId, locals);
		if (!existing) return fail(404, { error: 'Contacto no encontrado' });

		await updateContact(
			{
				organizationId: org.id,
				contactId: existing.id,
				name: existing.name,
				company: existing.company ?? '',
				roleTitle: existing.role_title ?? '',
				email: existing.email ?? '',
				phone: existing.phone ?? '',
				ownerUserId:
					parsed.data.ownerUserId !== undefined
						? parsed.data.ownerUserId
						: existing.owner_user_id,
				nextStepTitle:
					parsed.data.nextStepTitle !== undefined
						? parsed.data.nextStepTitle
						: (existing.next_step_title ?? ''),
				nextStepAtLabel:
					parsed.data.nextStepAtLabel !== undefined
						? parsed.data.nextStepAtLabel
						: (existing.next_step_at_label ?? '')
			},
			locals
		);
		return { ok: true, action: 'updateClientMeta' };
	},

	replyComment: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = replyPublicCommentSchema.safeParse({
			organizationId: fd.get('organizationId'),
			commentId: fd.get('commentId'),
			replyText: fd.get('replyText')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}

		if (isZernioLiveForOrg(org.id, locals)) {
			const comment = await getPublicCommentById(org.id, parsed.data.commentId, locals);
			if (!comment) {
				return fail(404, { error: 'Comentario no encontrado' });
			}
			const channels = await listWorkspaceChannels(org.id, locals);
			const channel =
				channels.find((c) => c.id === comment.channel_id && isLiveChannel(c)) ??
				channels.find((c) => c.platform === comment.platform && isLiveChannel(c)) ??
				null;
			const externalPostId =
				comment.external_post_id ||
				(comment.post_id
					? (await getContentPostById(org.id, comment.post_id, locals))?.external_post_id
					: null);

			if (channel && comment.external_comment_id && externalPostId) {
				try {
					await getChannelProvider().replyToComment({
						externalAccountId: channel.external_account_id,
						externalPostId,
						externalCommentId: comment.external_comment_id,
						message: parsed.data.replyText,
						idempotencyKey: crypto.randomUUID()
					});
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo publicar la respuesta al comentario'
					});
				}
			}
		}

		try {
			const comment = await replyToPublicComment(parsed.data, locals);
			return { ok: true, action: 'replyComment', comment };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo publicar la respuesta'
			});
		}
	},

	resolveComment: async ({ request, params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = resolvePublicCommentSchema.safeParse({
			organizationId: fd.get('organizationId'),
			commentId: fd.get('commentId'),
			status: fd.get('status') || 'resolved'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Comentario inválido' });
		}
		try {
			const comment = await resolvePublicComment(parsed.data, locals);
			return { ok: true, action: 'resolveComment', comment };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo actualizar el comentario'
			});
		}
	},

	sendCommentDm: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = sendCommentDmSchema.safeParse({
			organizationId: fd.get('organizationId'),
			commentId: fd.get('commentId'),
			messageBody: fd.get('messageBody')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}

		let externalMessageId: string | null = null;
		if (isZernioLiveForOrg(org.id, locals)) {
			const comment = await getPublicCommentById(org.id, parsed.data.commentId, locals);
			if (!comment) {
				return fail(404, { error: 'Comentario no encontrado' });
			}
			const channels = await listWorkspaceChannels(org.id, locals);
			const channel =
				channels.find((c) => c.id === comment.channel_id && isLiveChannel(c)) ??
				channels.find((c) => c.platform === comment.platform && isLiveChannel(c)) ??
				null;
			const externalPostId =
				comment.external_post_id ||
				(comment.post_id
					? (await getContentPostById(org.id, comment.post_id, locals))?.external_post_id
					: null);

			if (channel && comment.external_comment_id && externalPostId) {
				try {
					const sent = await getChannelProvider().sendPrivateReplyToComment({
						externalAccountId: channel.external_account_id,
						externalPostId,
						externalCommentId: comment.external_comment_id,
						message: parsed.data.messageBody
					});
					externalMessageId = sent.externalMessageId;
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo enviar el DM desde el comentario'
					});
				}
			}
		}

		try {
			const result = await sendDmFromComment(
				{
					organizationId: org.id,
					commentId: parsed.data.commentId,
					userId: user.id,
					userName: user.full_name,
					messageBody: parsed.data.messageBody,
					externalMessageId
				},
				locals
			);
			return {
				ok: true,
				action: 'sendCommentDm',
				commentId: result.comment.id,
				conversationId: result.conversation.id
			};
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo enviar el DM'
			});
		}
	},

	replyReview: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		const fd = await request.formData();
		const parsed = replyReviewSchema.safeParse({
			organizationId: fd.get('organizationId'),
			reviewId: fd.get('reviewId'),
			replyText: fd.get('replyText')
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, {
				error: parsed.success ? 'Organización inválida' : parsed.error.issues[0]?.message
			});
		}

		if (isZernioLiveForOrg(org.id, locals)) {
			const review = await getReviewById(org.id, parsed.data.reviewId, locals);
			if (!review) {
				return fail(404, { error: 'Reseña no encontrada' });
			}
			const channels = await listWorkspaceChannels(org.id, locals);
			const targetPlatform =
				review.provider_platform === 'google' ? 'googlebusiness' : 'facebook';
			const channel =
				channels.find((c) => c.id === review.channel_id && isLiveChannel(c)) ??
				channels.find((c) => c.platform === targetPlatform && isLiveChannel(c)) ??
				null;

			if (channel && review.external_review_id) {
				try {
					await getChannelProvider().replyToReview({
						externalAccountId: channel.external_account_id,
						externalReviewId: review.external_review_id,
						message: parsed.data.replyText,
						idempotencyKey: crypto.randomUUID()
					});
				} catch (err) {
					return fail(502, {
						error:
							err instanceof Error
								? err.message
								: 'No se pudo publicar la respuesta a la reseña'
					});
				}
			}
		}

		try {
			const review = await replyToReview(
				{
					organizationId: org.id,
					reviewId: parsed.data.reviewId,
					userId: user.id,
					replyText: parsed.data.replyText
				},
				locals
			);
			return { ok: true, action: 'replyReview', review };
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'No se pudo guardar la respuesta'
			});
		}
	},

	syncComments: async ({ params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		if (!isZernioLiveForOrg(org.id, locals) || !org.zernio_profile_id) {
			return fail(422, {
				error: 'Conecta un canal de Instagram o Facebook en Ajustes → Canales para sincronizar comentarios.'
			});
		}
		try {
			const remote = await getChannelProvider().listComments({
				profileId: org.zernio_profile_id,
				limit: 10
			});
			const syncedCount = await upsertSyncedComments(org.id, remote, locals);
			return { ok: true, action: 'syncComments', syncedCount };
		} catch (err) {
			return fail(502, {
				error:
					err instanceof Error
						? err.message
						: 'No se pudieron sincronizar los comentarios'
			});
		}
	},

	syncReviews: async ({ params, locals }) => {
		const { org } = await requireMemberForAction(params.orgSlug, locals, 'agent');
		if (!isZernioLiveForOrg(org.id, locals) || !org.zernio_profile_id) {
			return fail(422, {
				error: 'Conecta Google Business o Facebook en Ajustes → Canales para sincronizar reseñas.'
			});
		}
		try {
			const remote = await getChannelProvider().listReviews({
				profileId: org.zernio_profile_id,
				limit: 50
			});
			const syncedCount = await upsertSyncedReviews(org.id, remote, locals);
			return { ok: true, action: 'syncReviews', syncedCount };
		} catch (err) {
			return fail(502, {
				error:
					err instanceof Error
						? err.message
						: 'No se pudieron sincronizar las reseñas'
			});
		}
	},

	requestAccess: async ({ request, params, locals }) => {
		const { user, org } = await requireMemberForAction(params.orgSlug, locals, 'viewer');
		const fd = await request.formData();
		const parsed = requestRoleChangeSchema.safeParse({
			organizationId: fd.get('organizationId'),
			requestedRole: fd.get('requestedRole') ?? 'agent'
		});
		if (!parsed.success || parsed.data.organizationId !== org.id) {
			return fail(400, { error: 'Solicitud inválida' });
		}
		if (locals.authMode === 'supabase') {
			return fail(501, { action: 'requestAccess', error: 'Pide a un administrador que cambie tu rol en Ajustes → Equipo. Las solicitudes todavía no están disponibles.' });
		}
		await createRoleChangeRequest(
			{
				organizationId: org.id,
				userId: user.id,
				requestedRole: parsed.data.requestedRole
			},
			locals
		);
		return { ok: true, action: 'requestAccess', requested: true };
	}
};
