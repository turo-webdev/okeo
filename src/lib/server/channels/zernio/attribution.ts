import Zernio from '@zernio/node';
import {
	type CreateTrackingSiteInput,
	type ExternalTrackingSite,
	type GetStripeSalesConnectUrlInput,
	type SendConversionEventsInput,
	type SendConversionEventsResult,
	type UpdateTrackingSiteInput
} from '../provider';

import { formatZernioError, mapZernioTrackingSite } from './mappers';
export class ZernioAttribution {
	constructor(private client: Zernio) {}
	async sendConversionEvents(
		input: SendConversionEventsInput
	): Promise<SendConversionEventsResult> {
		try {
			const res = await this.client.conversions.sendEvents({
				body: {
					profileId: input.profileId,
					destinations: input.destinations.map((dest) => ({
						accountId: dest.accountId,
						destinationId: dest.destinationId
					})),
					events: input.events.map((ev) => ({
						eventName: ev.eventName,
						eventTime: ev.eventTime,
						eventId: ev.eventId,
						...(typeof ev.value === 'number' && ev.value > 0 ? { value: ev.value } : {}),
						...(ev.currency ? { currency: ev.currency } : {}),
						...(ev.sourceUrl ? { sourceUrl: ev.sourceUrl } : {}),
						user: ev.user,
						...(ev.campaign ? { campaign: ev.campaign } : {}),
						...(ev.actionSource ? { actionSource: ev.actionSource } : {}),
						...(ev.messaging ? { messaging: ev.messaging } : {}),
						...(ev.platformData ? { platformData: ev.platformData } : {})
					})),
					mode: input.mode ?? 'sync'
				},
				...(input.idempotencyKey
					? {
							headers: {
								'Idempotency-Key': input.idempotencyKey
							}
						}
					: {})
			});
			if (res.error) {
				throw res.error;
			}
			const data = res.data;
			const rawDestinations = Array.isArray(data?.destinations)
				? (data.destinations as Array<{
						accountId?: string;
						destinationId?: string;
						platform?: string;
						eventsSent?: number;
						eventsFailed?: number;
						eventsDropped?: number;
						error?: string;
					}>)
				: [];
			return {
				eventsReceived: data?.eventsReceived ?? input.events.length,
				stored: Boolean(data?.stored ?? true),
				destinations: rawDestinations.map((dest) => ({
					accountId: dest.accountId,
					destinationId: dest.destinationId,
					platform: dest.platform,
					eventsSent: dest.eventsSent ?? 0,
					eventsFailed: dest.eventsFailed ?? 0,
					eventsDropped: dest.eventsDropped ?? 0,
					...(dest.error ? { error: dest.error } : {})
				}))
			};
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo enviar evento de conversión'));
		}
	}

	async createTrackingSite(input: CreateTrackingSiteInput): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.createTrackingSite({
				body: {
					profileId: input.profileId,
					url: input.url
				},
				headers: {
					'Idempotency-Key': input.idempotencyKey
				}
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo crear el sitio de tracking'));
		}
	}

	async getTrackingSite(siteId: string): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.getTrackingSite({
				path: { siteId }
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo consultar el sitio de tracking'));
		}
	}

	async updateTrackingSite(input: UpdateTrackingSiteInput): Promise<ExternalTrackingSite> {
		try {
			const res = await this.client.conversions.updateTrackingSite({
				path: { siteId: input.siteId },
				body: {
					...(input.customHostname !== undefined ? { customHostname: input.customHostname } : {}),
					...(input.domains !== undefined ? { domains: input.domains } : {}),
					...(input.consentMode !== undefined ? { consentMode: input.consentMode } : {})
				}
			});
			if (res.error) throw res.error;
			return mapZernioTrackingSite(res.data?.site);
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo actualizar el dominio de tracking'));
		}
	}

	async deleteTrackingSite(siteId: string): Promise<void> {
		try {
			const res = await this.client.conversions.deleteTrackingSite({
				path: { siteId }
			});
			if (res.error) throw res.error;
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo eliminar el sitio de tracking'));
		}
	}

	async getStripeSalesConnectUrl(
		input: GetStripeSalesConnectUrlInput
	): Promise<{ authUrl: string }> {
		try {
			const res = await this.client.connect.getStripeConnectUrl({
				query: {
					profileId: input.profileId,
					redirect_url: input.redirectUri,
					...(input.reconnectAccountId ? { reconnectAccountId: input.reconnectAccountId } : {})
				}
			});
			if (res.error) throw res.error;
			const authUrl = res.data?.authUrl;
			if (!authUrl) {
				throw new Error('Okeo no devolvió URL de autorización de Stripe.');
			}
			return { authUrl };
		} catch (err) {
			throw new Error(formatZernioError(err, 'No se pudo iniciar la conexión de Stripe'));
		}
	}
}
