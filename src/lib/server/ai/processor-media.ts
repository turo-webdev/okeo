import type { MessageAttachment } from '$lib/types/domain';
import type { InboundMediaPart } from './client';
import type { AiDebounceJob,AiProcessorContext,AiProcessorDeps } from './processor';

export async function prepareInboundMedia(job: AiDebounceJob, ctx: AiProcessorContext, inboundMsg: AiProcessorContext['recentMessages'][number] | null | undefined, deps: AiProcessorDeps) {
		const rawAtts = (job.rawAttachments ?? []).slice(0, 3);
		const mirroredAttachments: MessageAttachment[] = [];
		const mediaParts: InboundMediaPart[] = [];
		let hasInboundAudio =
			rawAtts.some((a) => a.kind === 'audio') ||
			Boolean(inboundMsg?.attachments.some((a) => a.kind === 'audio'));

		const mirrorResults = await Promise.all(
			rawAtts.map((att) =>
				att.url
					? deps.mirrorAttachment({
							organizationId: ctx.org.id,
							conversationId: ctx.conv.id,
							messageId: job.messageId,
							sourceUrl: att.url,
							mimeType: att.mimeType,
							fileName: att.fileName,
							kind: att.kind
						})
					: Promise.resolve(null)
			)
		);

		for (const mirrored of mirrorResults) {
			if (!mirrored) continue;
			mirroredAttachments.push(mirrored.attachment);
			if (mirrored.attachment.kind === 'audio') {
				hasInboundAudio = true;
			}
			if (
				(mirrored.attachment.kind === 'image' ||
					(mirrored.attachment.kind === 'audio' &&
						ctx.aiSettings.handle_inbound_audio === 'transcribe_and_reply')) &&
				mirrored.attachment.size_bytes <= 5 * 1024 * 1024
			) {
				mediaParts.push({
					mimeType: mirrored.attachment.mime_type,
					base64Data: mirrored.base64Data
				});
			}
		}

		if (mirroredAttachments.length > 0) {
			await deps.saveInboundAttachments(ctx.org.id, job.messageId, mirroredAttachments);
		} else if (mediaParts.length === 0 && inboundMsg && inboundMsg.attachments.length > 0) {
			const existingToDownload = inboundMsg.attachments.slice(0, 3);
			for (const existingAtt of existingToDownload) {
				if (existingAtt.kind === 'audio') hasInboundAudio = true;
			}
			const downloaded = await Promise.all(
				existingToDownload
					.filter(
						(att) =>
							att.kind === 'image' ||
							(att.kind === 'audio' &&
								ctx.aiSettings.handle_inbound_audio === 'transcribe_and_reply')
					)
					.map(async (att) => ({
						mimeType: att.mime_type,
						base64Data: await deps.downloadPrivateMedia(ctx.org.id, att.storage_path, 'dm-media')
					}))
			);
			for (const part of downloaded) {
				if (part.base64Data) {
					mediaParts.push({ mimeType: part.mimeType, base64Data: part.base64Data });
				}
			}
		}

return { hasInboundAudio, mediaParts };
}
