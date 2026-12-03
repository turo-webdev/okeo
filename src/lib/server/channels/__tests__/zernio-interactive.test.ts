import { describe, expect, it } from 'vitest';
import { MockChannelProvider } from '../mock';
import { buildZernioSendMessageBody } from '../zernio';

describe('Zernio interactive buttons, WhatsApp templates, and Comment automations', () => {
	it('builds Instagram inline button payloads cleanly within Meta length limits', () => {
		const payload = buildZernioSendMessageBody({
			externalAccountId: 'acc_ig_1',
			externalThreadId: 'thr_ig_1',
			platform: 'instagram',
			body: '¿Qué plan te interesa explorar?',
			buttons: [
				{ type: 'postback', title: 'Plan 1 Canal ($9)', payload: 'okeo_reply:plan_1' },
				{ type: 'url', title: 'Ver demo en vivo y precios completos', url: 'https://okeo.ai/demo' },
				{ type: 'url', title: 'Inseguro HTTP', url: 'http://evil.local/phish' }
			]
		});

		expect(payload).toEqual({
			accountId: 'acc_ig_1',
			message: '¿Qué plan te interesa explorar?',
			buttons: [
				{ type: 'postback', title: 'Plan 1 Canal ($9)', payload: 'okeo_reply:plan_1' },
				{ type: 'url', title: 'Ver demo en vivo y p', url: 'https://okeo.ai/demo' }
			]
		});
	});

	it('maps WhatsApp cta_url, reply buttons (dropping url type), and approved templates properly', () => {
		const ctaBody = buildZernioSendMessageBody({
			externalAccountId: 'acc_wa_1',
			externalThreadId: 'thr_wa_1',
			platform: 'whatsapp',
			body: 'Aquí puedes apartar tu sesión de bienvenida.',
			interactiveCtaUrl: {
				displayText: 'Agendar cita ahora mismo',
				url: 'https://cal.okeo.ai/equipo'
			}
		});
		expect(ctaBody).toEqual({
			accountId: 'acc_wa_1',
			interactive: {
				type: 'cta_url',
				body: { text: 'Aquí puedes apartar tu sesión de bienvenida.' },
				action: {
					name: 'cta_url',
					parameters: {
						display_text: 'Agendar cita ahora m',
						url: 'https://cal.okeo.ai/equipo'
					}
				}
			}
		});

		const waButtons = buildZernioSendMessageBody({
			externalAccountId: 'acc_wa_1',
			externalThreadId: 'thr_wa_1',
			platform: 'whatsapp',
			body: '¿Cuál prefieres?',
			buttons: [
				{ type: 'postback', title: 'WhatsApp', payload: 'opt_wa' },
				{ type: 'url', title: 'Web Link', url: 'https://okeo.ai' }
			]
		});
		expect(waButtons.buttons).toEqual([
			{ type: 'postback', title: 'WhatsApp', payload: 'opt_wa' }
		]);

		const tplBody = buildZernioSendMessageBody({
			externalAccountId: 'acc_wa_1',
			externalThreadId: 'thr_wa_1',
			platform: 'whatsapp',
			body: '',
			whatsappTemplate: {
				name: 'seguimiento_consulta',
				language: 'es_MX',
				components: [
					{
						type: 'body',
						parameters: [{ type: 'text', text: 'Sofía' }]
					}
				]
			}
		});
		expect(tplBody).toEqual({
			accountId: 'acc_wa_1',
			template: {
				elements: [
					{
						name: 'seguimiento_consulta',
						language: 'es_MX',
						components: [
							{
								type: 'body',
								parameters: [{ type: 'text', text: 'Sofía' }]
							}
						]
					}
				]
			}
		});
	});

	it('supports comment automations and WhatsApp templates lifecycle in MockChannelProvider', async () => {
		const mock = new MockChannelProvider();

		const createdAuto = await mock.createCommentAutomation({
			profileId: 'prof_1',
			externalAccountId: 'acc_ig_1',
			platform: 'instagram',
			name: 'Keyword PRECIO',
			triggerType: 'comment',
			keywords: ['precio'],
			matchMode: 'word',
			dmMessage: '¡Hola! Aquí tienes los precios.'
		});
		expect(createdAuto.isActive).toBe(true);
		expect((await mock.listCommentAutomations({ profileId: 'prof_1' })).length).toBe(1);

		await mock.updateCommentAutomation({
			externalAutomationId: createdAuto.externalAutomationId,
			isActive: false
		});
		expect((await mock.listCommentAutomations({ profileId: 'prof_1' }))[0]?.isActive).toBe(false);

		await mock.deleteCommentAutomation(createdAuto.externalAutomationId);
		expect((await mock.listCommentAutomations({ profileId: 'prof_1' })).length).toBe(0);

		const templates = await mock.listWhatsAppTemplates({
			externalAccountId: 'acc_wa_test',
			status: 'APPROVED'
		});
		expect(templates.length).toBeGreaterThanOrEqual(2);

		const libTpl = await mock.createWhatsAppTemplate({
			externalAccountId: 'acc_wa_test',
			name: 'cita_rapida',
			category: 'UTILITY',
			language: 'es_MX',
			libraryTemplateName: 'appointment_reminder'
		});
		expect(libTpl.status).toBe('APPROVED');
		await mock.deleteWhatsAppTemplate({
			externalAccountId: 'acc_wa_test',
			templateName: 'cita_rapida'
		});
		const afterDelete = await mock.listWhatsAppTemplates({ externalAccountId: 'acc_wa_test' });
		expect(afterDelete.some((t) => t.name === 'cita_rapida')).toBe(false);
	});
});
