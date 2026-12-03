import Zernio, { ZernioApiError } from '@zernio/node';
import {
	WebhookSignatureError,
	type CreateWhatsAppTemplateInput,
	type MediaPresignInput,
	type MediaPresignResult,
	type NormalizedWebhookEvent,
	type SendMessageInput,
	type WhatsAppTemplateSummary
} from '../provider';
import {
	extractZernioSignatureHeader,
	isRecord,
	normalizeZernioWebhookPayload,
	verifyZernioHmacSignature
} from '../webhook';

import {
	buildZernioSendMessageBody,
	formatZernioError,
	summarizeWhatsAppComponents
} from './mappers';
export class ZernioMessaging {
	constructor(private client: Zernio) {}
	async sendMessage(
		params: SendMessageInput
	): Promise<{ externalMessageId: string; sentAt: string }> {
		const res = await this.client.messages.sendInboxMessage({
			path: {
				conversationId: params.externalThreadId
			},
			headers: params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : undefined,
			body: buildZernioSendMessageBody(params)
		});

		const externalMessageId =
			res.data?.data?.messageId ?? `zernio_${params.platform}_${Date.now()}`;
		return {
			externalMessageId,
			sentAt: new Date().toISOString()
		};
	}

	async verifyAndParseWebhook(
		request: Request,
		rawBody: string,
		secret: string
	): Promise<NormalizedWebhookEvent> {
		const signature = extractZernioSignatureHeader(request.headers);
		const valid = await verifyZernioHmacSignature(rawBody, signature, secret);
		if (!valid) {
			throw new WebhookSignatureError('Firma X-Zernio-Signature inválida');
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(rawBody);
		} catch {
			throw new Error('Payload JSON de webhook inválido');
		}
		if (!isRecord(parsed)) {
			throw new Error('Payload de webhook debe ser un objeto JSON');
		}

		return normalizeZernioWebhookPayload(
			request.headers.get('x-zernio-event'),
			request.headers.get('x-zernio-event-id'),
			parsed
		);
	}

	async getMediaPresignedUrl(params: MediaPresignInput): Promise<MediaPresignResult> {
		try {
			const res = await this.client.media.getMediaPresignedUrl({
				body: {
					filename: params.filename,
					contentType: params.contentType as never,
					...(params.size !== undefined ? { size: params.size } : {})
				}
			});
			const data = res.data;
			if (!data?.uploadUrl || !data?.publicUrl) {
				throw new Error(
					formatZernioError(res.error, 'No se obtuvieron URLs para subir el archivo')
				);
			}
			return {
				uploadUrl: data.uploadUrl,
				publicUrl: data.publicUrl,
				key: data.key,
				expiresIn: data.expiresIn
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo obtener la URL de subida'));
		}
	}

	async listWhatsAppTemplates(params: {
		externalAccountId: string;
		status?: 'APPROVED' | 'PENDING' | 'REJECTED';
	}): Promise<WhatsAppTemplateSummary[]> {
		try {
			const res = await this.client.whatsapp.getWhatsAppTemplates({
				query: {
					accountId: params.externalAccountId,
					...(params.status ? { status: params.status } : {})
				}
			});
			const rows = res.data?.templates ?? [];
			const out: WhatsAppTemplateSummary[] = [];
			for (const tpl of rows) {
				if (!tpl.name) continue;
				const components = Array.isArray(tpl.components) ? tpl.components : [];
				const { bodyPreview, parameterCount } = summarizeWhatsAppComponents(components);
				out.push({
					id: tpl.id ?? `${tpl.name}_${tpl.language ?? 'es'}`,
					name: tpl.name,
					status: tpl.status ?? 'PENDING',
					category: tpl.category ?? 'UTILITY',
					language: tpl.language ?? 'es_MX',
					bodyPreview,
					parameterCount,
					components
				});
			}
			return out;
		} catch (err) {
			throw new Error(
				formatZernioError(err, 'No se pudieron consultar las plantillas de WhatsApp')
			);
		}
	}

	async createWhatsAppTemplate(
		input: CreateWhatsAppTemplateInput
	): Promise<WhatsAppTemplateSummary> {
		try {
			const isLibrary = Boolean(input.libraryTemplateName?.trim());
			const cleanBody = input.bodyText?.trim() || '';
			const res = await this.client.whatsapp.createWhatsAppTemplate({
				body: {
					accountId: input.externalAccountId,
					name: input.name.trim(),
					category: input.category,
					language: input.language.trim(),
					...(isLibrary
						? { library_template_name: input.libraryTemplateName!.trim() }
						: {
								components: [
									{
										type: 'body',
										text: cleanBody
									}
								]
							})
				}
			});
			const tpl = res.data?.template;
			if (!tpl?.name) {
				throw new Error(formatZernioError(res.error, 'No se recibió la plantilla creada'));
			}
			const matches = cleanBody.match(/\{\{\s*\d+\s*\}\}/g) ?? [];
			return {
				id: tpl.id ?? `${tpl.name}_${tpl.language ?? input.language}`,
				name: tpl.name,
				status: tpl.status ?? (isLibrary ? 'APPROVED' : 'PENDING'),
				category: tpl.category ?? input.category,
				language: tpl.language ?? input.language,
				bodyPreview: cleanBody || `Plantilla oficial (${input.libraryTemplateName})`,
				parameterCount: matches.length,
				components: cleanBody ? [{ type: 'BODY', text: cleanBody }] : []
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear la plantilla de WhatsApp'));
		}
	}

	async deleteWhatsAppTemplate(params: {
		externalAccountId: string;
		templateName: string;
		language?: string;
	}): Promise<void> {
		try {
			await this.client.whatsapp.deleteWhatsAppTemplate({
				path: { templateName: params.templateName },
				query: {
					accountId: params.externalAccountId,
					...(params.language ? { language: params.language } : {})
				}
			});
		} catch (err) {
			if (err instanceof ZernioApiError && err.isNotFound()) return;
			throw new Error(formatZernioError(err, 'No se pudo eliminar la plantilla de WhatsApp'));
		}
	}
}
