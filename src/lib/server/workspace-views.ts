import { getConfiguredGeminiModel, isGeminiConfigured } from '$lib/server/ai/client';
import { isWithinMeta24hWindow } from '$lib/server/ai/processor';
import { NO_STORE_HEADERS } from '$lib/server/auth';
import { isStripeConfigured } from '$lib/server/billing/stripe';
import { isZernioConfigured } from '$lib/server/channels/zernio';
import { getAdDetailData, getAdsConnectionsData } from '$lib/server/crm/ads-context';
import { getAiRoiData } from '$lib/server/crm/ai-roi';
import {
	getInboxContactPageData,
	getInboxListData,
	getInboxThreadData,
	type InboxListQuery
} from '$lib/server/crm/inbox-context';
import {
	getAiPageData,
	getContactDetailPageData,
	getContactsPageData,
	getInboxPageData,
	getPipelinePageData,
	getSettingsPageData,
	listUserOrganizations,
	resolveWorkspaceAccess
} from '$lib/server/crm/repository';
import { isEmailDeliveryConfigured } from '$lib/server/email/invitations';
import { json } from '@sveltejs/kit';
import { z } from 'zod';

export const viewQuerySchema = z.object({
	name: z.enum([
		'inbox',
		'inbox-list',
		'inbox-thread',
		'inbox-contact-page',
		'pipeline',
		'contacts',
		'contact',
		'ai',
		'ai-roi',
		'settings',
		'ads-connections',
		'ad-detail'
	]),
	id: z.string().min(1).optional(),
	view: z.enum(['messages', 'comments', 'reviews']).optional(),
	status: z.enum(['open', 'resolved', 'all', 'unanswered', 'replied']).optional(),
	q: z.string().trim().max(120).optional(),
	filter: z.enum(['pending', 'needs_reply', 'mine', 'all']).optional(),
	platform: z.string().min(1).max(30).optional(),
	ad: z.string().min(1).max(100).optional(),
	offset: z.coerce.number().int().min(0).max(1000000).optional()
});

type WorkspaceAccess = Extract<
	Awaited<ReturnType<typeof resolveWorkspaceAccess>>,
	{ authorized: true }
>;

/** Shared payload construction for direct navigation and selective bootstrap. */
export async function readWorkspaceView(
	name: z.infer<typeof viewQuerySchema>['name'],
	id: string | undefined,
	access: WorkspaceAccess,
	locals: App.Locals,
	query?: InboxListQuery
): Promise<Response> {
	const orgId = access.org.id;
	switch (name) {
		case 'ads-connections':
			return json(
				{ ok: true, data: { org: access.org, ...(await getAdsConnectionsData(orgId, locals)) } },
				{ headers: NO_STORE_HEADERS }
			);
		case 'ad-detail': {
			if (!id)
				return json({ error: 'Campaña requerida' }, { status: 400, headers: NO_STORE_HEADERS });
			const detail = await getAdDetailData(orgId, id, locals);
			return detail
				? json({ ok: true, data: detail }, { headers: NO_STORE_HEADERS })
				: json({ error: 'Campaña no encontrada' }, { status: 404, headers: NO_STORE_HEADERS });
		}
		case 'inbox-list':
			return json(
				{ ok: true, data: await getInboxListData(orgId, access.userId, query, locals) },
				{ headers: NO_STORE_HEADERS }
			);
		case 'inbox-contact-page': {
			if (!id)
				return json(
					{ error: 'Conversación requerida' },
					{ status: 400, headers: NO_STORE_HEADERS }
				);
			const context = await getInboxContactPageData(orgId, id, query?.offset ?? 0, locals);
			return context
				? json({ ok: true, data: context }, { headers: NO_STORE_HEADERS })
				: json({ error: 'Contacto no encontrado' }, { status: 404, headers: NO_STORE_HEADERS });
		}
		case 'inbox-thread': {
			if (!id)
				return json(
					{ error: 'Conversación requerida' },
					{ status: 400, headers: NO_STORE_HEADERS }
				);
			const thread = await getInboxThreadData(orgId, id, locals);
			return thread
				? json({ ok: true, data: thread }, { headers: NO_STORE_HEADERS })
				: json({ error: 'Conversación no encontrada' }, { status: 404, headers: NO_STORE_HEADERS });
		}
		case 'ai-roi':
			return json(
				{ ok: true, data: await getAiRoiData(orgId, access.org.currency, locals) },
				{ headers: NO_STORE_HEADERS }
			);
		case 'inbox': {
			const inboxData = await getInboxPageData(orgId, locals);
			if (!inboxData) {
				return json(
					{ error: 'Workspace no encontrado' },
					{ status: 404, headers: NO_STORE_HEADERS }
				);
			}
			return json(
				{
					ok: true,
					data: {
						conversations: inboxData.conversations.map((conv) => ({
							...conv,
							within24h: isWithinMeta24hWindow(conv.last_inbound_at)
						})),
						contacts: inboxData.contacts,
						identities: inboxData.identities,
						messages: inboxData.messages,
						notes: inboxData.notes,
						deals: inboxData.deals,
						stages: inboxData.stages,
						timelineEvents: inboxData.timelineEvents,
						channels: inboxData.channels,
						members: inboxData.members,
						comments: inboxData.comments,
						reviews: inboxData.reviews,
						posts: inboxData.posts,
						campaigns: inboxData.campaigns,
						knowledgeDocsCount: inboxData.knowledgeDocsCount ?? 0
					}
				},
				{ headers: NO_STORE_HEADERS }
			);
		}
		case 'pipeline': {
			const pipelineData = await getPipelinePageData(orgId, locals);
			if (!pipelineData) {
				return json(
					{ error: 'Workspace no encontrado' },
					{ status: 404, headers: NO_STORE_HEADERS }
				);
			}
			return json({ ok: true, data: pipelineData }, { headers: NO_STORE_HEADERS });
		}
		case 'contacts': {
			const contactsData = await getContactsPageData(orgId, locals);
			if (!contactsData) {
				return json(
					{ error: 'Workspace no encontrado' },
					{ status: 404, headers: NO_STORE_HEADERS }
				);
			}
			return json({ ok: true, data: contactsData }, { headers: NO_STORE_HEADERS });
		}
		case 'contact': {
			if (!id) {
				return json({ error: 'Contacto requerido' }, { status: 400, headers: NO_STORE_HEADERS });
			}
			const detail = await getContactDetailPageData(orgId, id, locals);
			if (!detail) {
				return json(
					{ error: 'Contacto no encontrado' },
					{ status: 404, headers: NO_STORE_HEADERS }
				);
			}
			return json({ ok: true, data: detail }, { headers: NO_STORE_HEADERS });
		}
		case 'ai': {
			const aiData = await getAiPageData(orgId, locals);
			if (!aiData || !aiData.aiSettings) {
				return json(
					{ error: 'Ajustes de IA no encontrados' },
					{ status: 404, headers: NO_STORE_HEADERS }
				);
			}
			return json(
				{
					ok: true,
					data: {
						geminiConfigured: isGeminiConfigured(),
						geminiModel: getConfiguredGeminiModel(),
						initialDemoLead: aiData.initialDemoLead,
						aiSettings: aiData.aiSettings,
						knowledgeDocuments: aiData.knowledgeDocuments,
						stages: aiData.stages,
						events: aiData.events ?? [],
						channels: aiData.channels ?? [],
						commentAutomations: aiData.commentAutomations ?? [],
						roiMetrics: aiData.roiMetrics
					}
				},
				{ headers: NO_STORE_HEADERS }
			);
		}
		case 'settings': {
			const [settingsData, organizations] = await Promise.all([
				getSettingsPageData(access.org, locals),
				listUserOrganizations(access.userId, locals)
			]);
			return json(
				{
					ok: true,
					data: {
						organizations,
						zernioConfigured: isZernioConfigured(),
						stripeConfigured: isStripeConfigured(),
						emailConfigured: isEmailDeliveryConfigured(),
						channels: settingsData.channels,
						members: settingsData.members,
						invitations: settingsData.invitations,
						roleChangeRequests: settingsData.roleChangeRequests,
						usageSummary: settingsData.usageSummary
					}
				},
				{ headers: NO_STORE_HEADERS }
			);
		}
	}
}
