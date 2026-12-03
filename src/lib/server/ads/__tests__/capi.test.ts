import { describe, expect, it, vi } from 'vitest';
import {
	buildCapiEventId,
	processCapiConversionJob,
	shouldDispatchCapiEvent,
	type CapiStatusPatch,
	type LoadedCapiContext
} from '../capi';

function makeBaseContext(overrides?: Partial<LoadedCapiContext>): LoadedCapiContext {
	return {
		event: {
			id: 42,
			organization_id: '00000000-0000-4000-8000-000000000001',
			deal_id: '00000000-0000-4000-8000-000000000010',
			contact_id: '00000000-0000-4000-8000-000000000020',
			ad_campaign_id: '00000000-0000-4000-8000-000000000030',
			event_id: 'okeo_00000000-0000-4000-8000-000000000010_ganado',
			event_name: 'Purchase',
			value_cents: 249900,
			currency: 'MXN',
			status: 'queued',
			created_at: '2026-12-02T15:00:00.000Z'
		},
		org: {
			id: '00000000-0000-4000-8000-000000000001',
			zernio_profile_id: 'prof_test_1',
			currency: 'MXN'
		},
		contact: {
			id: '00000000-0000-4000-8000-000000000020',
			name: 'Ana López García',
			email: 'ana@example.com',
			phone: '+525511223344'
		},
		destinations: [
			{
				id: 'dest_row_1',
				platform: 'metaads',
				external_account_id: 'acc_meta_1',
				destination_id: 'pixel_987654'
			}
		],
		campaign: {
			id: '00000000-0000-4000-8000-000000000030',
			external_campaign_id: 'cmp_meta_1',
			name: 'Campaña Botox Dic'
		},
		...overrides
	};
}

describe('Ads CAPI conversion feedback loop (Deep Dive 3C)', () => {
	it('genera event_id determinístico y bloquea Disqualified o etapas vacías', () => {
		expect(buildCapiEventId('deal_123', 'ganado')).toBe('okeo_deal_123_ganado');
		expect(buildCapiEventId('deal_123', 'ganado')).toBe(buildCapiEventId('deal_123', 'ganado'));

		expect(shouldDispatchCapiEvent('Lead')).toBe(true);
		expect(shouldDispatchCapiEvent('QualifiedLead')).toBe(true);
		expect(shouldDispatchCapiEvent('Purchase')).toBe(true);
		expect(shouldDispatchCapiEvent('Disqualified')).toBe(false);
		expect(shouldDispatchCapiEvent(null)).toBe(false);
		expect(shouldDispatchCapiEvent(undefined)).toBe(false);
	});

	it('marca skipped y no llama a Zernio cuando el evento es Disqualified', async () => {
		const patches: CapiStatusPatch[] = [];
		const sendSpy = vi.fn();

		const result = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 42 },
			{
				loadContext: async () => {
					const base = makeBaseContext();
					return {
						...base,
						event: { ...base.event, event_name: 'Disqualified' }
					};
				},
				markStatus: async (_orgId, _evId, patch) => {
					patches.push(patch);
				},
				sendConversionEvents: sendSpy
			}
		);

		expect(result).toEqual({ status: 'skipped', reason: 'disqualified_event_blocked' });
		expect(sendSpy).not.toHaveBeenCalled();
		expect(patches[0]?.status).toBe('skipped');
	});

	it('marca skipped si no hay destinos activos o si el contacto no tiene PII', async () => {
		const patchesNoDest: CapiStatusPatch[] = [];
		const sendSpy = vi.fn();

		const resNoDest = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 42 },
			{
				loadContext: async () => makeBaseContext({ destinations: [] }),
				markStatus: async (_orgId, _evId, patch) => {
					patchesNoDest.push(patch);
				},
				sendConversionEvents: sendSpy
			}
		);
		expect(resNoDest).toEqual({ status: 'skipped', reason: 'no_active_destinations' });
		expect(sendSpy).not.toHaveBeenCalled();

		const resNoPii = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 42 },
			{
				loadContext: async () =>
					makeBaseContext({
						contact: {
							id: '00000000-0000-4000-8000-000000000020',
							name: 'Sin Contacto',
							email: null,
							phone: ''
						}
					}),
				markStatus: async () => {},
				sendConversionEvents: sendSpy
			}
		);
		expect(resNoPii).toEqual({ status: 'skipped', reason: 'missing_contact_pii' });
		expect(sendSpy).not.toHaveBeenCalled();
	});

	it('despacha evento CAPI con PII, campaña y event_id idempotente y guarda estado sent', async () => {
		const patches: CapiStatusPatch[] = [];
		const sendSpy = vi.fn(async () => ({
			eventsReceived: 1,
			stored: true,
			destinations: [
				{
					accountId: 'acc_meta_1',
					destinationId: 'pixel_987654',
					platform: 'metaads',
					eventsSent: 1,
					eventsFailed: 0,
					eventsDropped: 0
				}
			]
		}));

		const result = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 42 },
			{
				loadContext: async () => makeBaseContext(),
				markStatus: async (_orgId, _evId, patch) => {
					patches.push(patch);
				},
				sendConversionEvents: sendSpy
			}
		);

		expect(result).toEqual({ status: 'sent' });
		expect(sendSpy).toHaveBeenCalledWith({
			profileId: 'prof_test_1',
			destinations: [{ accountId: 'acc_meta_1', destinationId: 'pixel_987654' }],
			events: [
				{
					eventName: 'Purchase',
					eventTime: Math.floor(Date.parse('2026-12-02T15:00:00.000Z') / 1000),
					eventId: 'okeo_00000000-0000-4000-8000-000000000010_ganado',
					value: 2499,
					currency: 'MXN',
					actionSource: 'crm',
					user: {
						email: 'ana@example.com',
						phone: '+525511223344',
						firstName: 'Ana',
						lastName: 'López García',
						externalId: '00000000-0000-4000-8000-000000000020'
					},
					campaign: {
						id: 'cmp_meta_1',
						name: 'Campaña Botox Dic'
					}
				}
			],
			mode: 'sync',
			idempotencyKey: 'okeo_00000000-0000-4000-8000-000000000010_ganado'
		});
		expect(patches[0]?.status).toBe('sent');
		expect(patches[0]?.sentAt).toBeTruthy();
	});

	it('marca failed y conserva errorDetail cuando el proveedor falla', async () => {
		const patches: CapiStatusPatch[] = [];

		const result = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 42 },
			{
				loadContext: async () => makeBaseContext(),
				markStatus: async (_orgId, _evId, patch) => {
					patches.push(patch);
				},
				sendConversionEvents: async () => {
					throw new Error('Zernio CAPI timeout');
				}
			}
		);

		expect(result).toEqual({ status: 'failed', reason: 'Zernio CAPI timeout' });
		expect(patches[0]).toEqual({
			status: 'failed',
			matchSignals: ['email', 'phone'],
			errorDetail: 'Zernio CAPI timeout'
		});
	});

	it('envía clickIds, visitorId y sourceUrl en eventos web y registra matchSignals', async () => {
		const patches: CapiStatusPatch[] = [];
		const sendSpy = vi.fn(async () => ({
			eventsReceived: 1,
			stored: true,
			destinations: [
				{
					accountId: 'acc_meta_1',
					destinationId: 'pixel_987654',
					platform: 'metaads',
					eventsSent: 1,
					eventsFailed: 0,
					eventsDropped: 0
				}
			]
		}));

		const result = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 77 },
			{
				loadContext: async () =>
					makeBaseContext({
						event: {
							...makeBaseContext().event,
							id: 77,
							action_source: 'web',
							attribution_payload: {
								sourceUrl: 'https://okeo.ai/?fbclid=fb123',
								visitorId: 'zid_999',
								ipAddress: '203.0.113.10',
								userAgent: 'Mozilla/5.0',
								clickIds: {
									fbc: 'fb.1.1764687600000.fb123',
									gclid: 'gcl_abc'
								}
							}
						},
						contact: {
							id: '00000000-0000-4000-8000-000000000020',
							name: 'Sin Email',
							email: null,
							phone: null
						}
					}),
				markStatus: async (_orgId, _evId, patch) => {
					patches.push(patch);
				},
				sendConversionEvents: sendSpy
			}
		);

		expect(result).toEqual({ status: 'sent' });
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				events: [
					expect.objectContaining({
						actionSource: 'web',
						sourceUrl: 'https://okeo.ai/?fbclid=fb123',
						user: expect.objectContaining({
							visitorId: 'zid_999',
							ipAddress: '203.0.113.10',
							userAgent: 'Mozilla/5.0',
							clickIds: {
								fbc: 'fb.1.1764687600000.fb123',
								gclid: 'gcl_abc'
							}
						})
					})
				]
			})
		);
		expect(patches[0]?.matchSignals).toEqual(['visitor_id', 'fbc', 'gclid']);
	});

	it('usa business_messaging con ctwa_clid cuando existe referral de WhatsApp en ventana de 7 días', async () => {
		const patches: CapiStatusPatch[] = [];
		const sendSpy = vi.fn(async () => ({
			eventsReceived: 1,
			stored: true,
			destinations: [
				{
					accountId: 'acc_meta_1',
					destinationId: 'pixel_987654',
					platform: 'metaads',
					eventsSent: 1,
					eventsFailed: 0,
					eventsDropped: 0
				}
			]
		}));

		const result = await processCapiConversionJob(
			{ organizationId: '00000000-0000-4000-8000-000000000001', conversionEventId: 88 },
			{
				loadContext: async () =>
					makeBaseContext({
						conversationAttribution: {
							ctwa_clid: 'ctwa_abc_789',
							captured_at: new Date().toISOString()
						}
					}),
				markStatus: async (_orgId, _evId, patch) => {
					patches.push(patch);
				},
				sendConversionEvents: sendSpy
			}
		);

		expect(result).toEqual({ status: 'sent' });
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				events: [
					expect.objectContaining({
						actionSource: 'business_messaging',
						messaging: {
							channel: 'whatsapp',
							ctwaClid: 'ctwa_abc_789'
						}
					})
				]
			})
		);
		expect(patches[0]?.matchSignals).toContain('ctwa_clid');
	});
});
