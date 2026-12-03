import { isMockExternalAccountId } from '$lib/server/channels/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OnboardingPayload } from '$lib/constants/onboarding';
import type { KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { computeAiRoiMetrics } from '$lib/server/ai/roi';
import { getUsageSummary } from '$lib/server/billing/plans';
import { deletePrivateStorageFile } from '$lib/server/storage';
import { getSupabaseAdminClient, isSupabaseAdminConfigured } from '$lib/server/supabase-admin';
import type { Database } from '$lib/types/database.types';
import {
	DEMO_SIM_CONTACT_EMAIL,
	type AdCampaign,
	type AdCampaignObjective,
	type AdCampaignPlatform,
	type AdCapiDestination,
	type AdConversionEvent,
	type AdSalesSource,
	type AdTrackingSite,
	type AdsPlatform,
	type AdsPageTab,
	type AiMode,
	type AiSettings,
	type BotGoal,
	type CapiEventName,
	type CommentAiMode,
	type CommentAutomation,
	type CommentAutomationButton,
	type CommentAutomationMatchMode,
	type CommentAutomationTriggerType,
	type CommentNegativePolicy,
	type CommentPersonality,
	type CommentPlatform,
	type ConnectedChannel,
	type Contact,
	type ContactNote,
	type ContentPlatform,
	type ContentPost,
	type Conversation,
	type CopywriterStyle,
	type Deal,
	type DemoLeadState,
	type KnowledgeDocument,
	type MediaAsset,
	type MediaAssetKind,
	type Message,
	type MessageAttachment,
	type OfferType,
	type Organization,
	type OrganizationInvitation,
	type OrganizationMember,
	type OrgRole,
	type OrgUsagePeriod,
	type PipelineStage,
	type Platform,
	type Profile,
	type PublicComment,
	type Review,
	type RoleChangeRequest,
	type SalesSourceType,
	type TimelineEvent,
	type TrackingSiteMode
} from '$lib/types/domain';
import type * as MemModule from './memory';
import { extractOrgPublicId } from './org-slug';
import * as pg from './postgres';

export { hashTokenSha256, isUuid } from './postgres';

export interface RepoContext {
	supabase?: SupabaseClient<Database> | null;
	authMode?: 'supabase' | 'none';
	requestCache?: Map<string, Promise<unknown>>;
	safeGetAuth?: () => Promise<{
		userId: string;
		email: string;
		authMode: 'supabase' | 'none';
	}>;
}

function memoizeRequest<T>(
	ctx: RepoContext | undefined,
	key: string,
	loader: () => Promise<T>
): Promise<T> {
	const cache = ctx?.requestCache;
	if (!cache) return loader();
	const hit = cache.get(key) as Promise<T> | undefined;
	if (hit) return hit;
	const promise = loader().catch((err) => {
		cache.delete(key);
		throw err;
	});
	cache.set(key, promise);
	return promise;
}

function usePgContext(
	ctx?: RepoContext
): ctx is { supabase: SupabaseClient<Database>; authMode: 'supabase' } {
	return ctx?.authMode === 'supabase' && Boolean(ctx.supabase);
}

function resolveDbForOrg(organizationId: string, ctx?: RepoContext): SupabaseClient<Database> | null {
	if (usePgContext(ctx)) return ctx.supabase;
	if (pg.isUuid(organizationId) && isSupabaseAdminConfigured()) {
		return getSupabaseAdminClient();
	}
	return null;
}

let testMemoryBackend: typeof MemModule | null = null;

export function registerTestMemoryBackend(backend: typeof MemModule | null): void {
	testMemoryBackend = backend;
}

function requireMem(): typeof MemModule {
	if (!testMemoryBackend) {
		throw new Error('Base de datos Supabase requerida en este entorno.');
	}
	return testMemoryBackend;
}

export async function getOrganizationBySlug(
	slug: string,
	ctx?: RepoContext
): Promise<Organization | null> {
	if (usePgContext(ctx)) {
		return pg.pgGetOrganizationBySlug(ctx.supabase, slug);
	}
	return requireMem().getOrganizationBySlug(slug);
}

export async function getOrganizationById(
	organizationId: string,
	ctx?: RepoContext
): Promise<Organization | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetOrganizationById(db, organizationId);
	}
	return requireMem().getOrganizationById(organizationId);
}

export async function listUserOrganizations(
	userId: string,
	ctx?: RepoContext
): Promise<Array<Organization & { role: OrgRole }>> {
	return memoizeRequest(ctx, `userOrgs:${userId}`, async () => {
		if (usePgContext(ctx)) {
			return pg.pgListUserOrganizations(ctx.supabase, userId);
		}
		return requireMem().listUserOrganizations(userId);
	});
}

function getWorkspaceMembersCached(
	db: SupabaseClient<Database>,
	organizationId: string,
	ctx?: RepoContext
): Promise<OrganizationMember[]> {
	return memoizeRequest(ctx, `members:${organizationId}`, () =>
		pg.pgListWorkspaceMembers(db, organizationId)
	);
}

function getWorkspaceChannelsCached(
	db: SupabaseClient<Database>,
	organizationId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel[]> {
	return memoizeRequest(ctx, `channels:${organizationId}`, () =>
		pg.pgListWorkspaceChannels(db, organizationId)
	);
}

function getLatestUsagePeriodCached(
	db: SupabaseClient<Database>,
	organizationId: string,
	ctx?: RepoContext
): Promise<OrgUsagePeriod | null> {
	return memoizeRequest(ctx, `usagePeriod:${organizationId}`, () =>
		pg.pgGetLatestUsagePeriod(db, organizationId)
	);
}

export async function resolveWorkspaceAccess(
	slug: string,
	locals: App.Locals
): Promise<
	| { authorized: true; userId: string; org: Organization; effectiveRole: OrgRole }
	| { authorized: false; userId: string; deniedOrgName: string }
> {
	const auth = await locals.safeGetAuth();
	if (auth.authMode === 'none' || !auth.userId) {
		return { authorized: false as const, userId: '', deniedOrgName: slug };
	}
	return memoizeRequest(locals, `access:${slug}:${auth.userId}`, async () => {
		if (auth.authMode === 'supabase' && locals.supabase) {
			if (locals.requestCache?.has(`userOrgs:${auth.userId}`)) {
				const orgs = await listUserOrganizations(auth.userId, locals);
				const pubId = extractOrgPublicId(slug);
				const matched =
					orgs.find((o) => o.slug === slug) ??
					(pubId ? orgs.find((o) => o.public_id === pubId) : undefined);
				if (!matched) {
					return { authorized: false as const, userId: auth.userId, deniedOrgName: slug };
				}
				const { role, ...org } = matched;
				return {
					authorized: true as const,
					userId: auth.userId,
					org,
					effectiveRole: role
				};
			}

			const access = await pg.pgGetWorkspaceAccessBySlug(locals.supabase, slug, auth.userId);
			if (!access.authorized) {
				return {
					authorized: false as const,
					userId: auth.userId,
					deniedOrgName: access.deniedOrgName
				};
			}
			return {
				authorized: true as const,
				userId: auth.userId,
				org: access.org,
				effectiveRole: access.role
			};
		}

		const org = requireMem().getOrganizationBySlug(slug);
		const membership = org ? requireMem().getMembership(org.id, auth.userId) : null;
		if (!org || !membership) {
			return {
				authorized: false as const,
				userId: auth.userId,
				deniedOrgName: org?.name ?? slug
			};
		}
		return {
			authorized: true as const,
			userId: auth.userId,
			org,
			effectiveRole: membership.role
		};
	});
}

export async function getLayoutWorkspaceData(org: Organization, ctx?: RepoContext) {
	const db = resolveDbForOrg(org.id, ctx);
	if (db) {
		const [members, channels, usagePeriod, unreadBadge] = await Promise.all([
			getWorkspaceMembersCached(db, org.id, ctx),
			getWorkspaceChannelsCached(db, org.id, ctx),
			getLatestUsagePeriodCached(db, org.id, ctx),
			pg.pgCountOpenConversations(db, org.id)
		]);
		const activeChannelsCount = channels.filter((c) => c.status === 'active').length;
		const usageSummary = usagePeriod ? getUsageSummary(org, usagePeriod, activeChannelsCount) : null;
		return { members, channels, usageSummary, unreadBadge };
	}

	const snapshot = requireMem().getWorkspaceSnapshot(org.id);
	if (!snapshot) {
		return { members: [], channels: [], usageSummary: null, unreadBadge: 0 };
	}
	return {
		members: snapshot.members,
		channels: snapshot.channels,
		usageSummary: snapshot.usageSummary,
		unreadBadge: snapshot.conversations.filter((c) => c.status !== 'closed').length
	};
}

export async function getInboxPageData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetInboxPageData(
			db,
			organizationId,
			getWorkspaceMembersCached(db, organizationId, ctx),
			getWorkspaceChannelsCached(db, organizationId, ctx)
		);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	if (!snapshot) return null;
	return {
		members: snapshot.members,
		channels: snapshot.channels,
		conversations: snapshot.conversations,
		contacts: snapshot.contacts,
		identities: snapshot.identities,
		messages: snapshot.messages,
		notes: snapshot.notes,
		deals: snapshot.deals,
		stages: snapshot.stages,
		timelineEvents: snapshot.timelineEvents,
		comments: snapshot.publicComments,
		reviews: snapshot.reviews,
		posts: snapshot.contentPosts,
		campaigns: snapshot.adCampaigns,
		knowledgeDocsCount: snapshot.knowledgeDocuments.length
	};
}

export async function getPipelinePageData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetPipelinePageData(
			db,
			organizationId,
			getWorkspaceMembersCached(db, organizationId, ctx)
		);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	if (!snapshot) return null;
	return {
		members: snapshot.members,
		stages: snapshot.stages,
		deals: snapshot.deals,
		contacts: snapshot.contacts,
		notes: snapshot.notes,
		timelineEvents: snapshot.timelineEvents,
		posts: snapshot.contentPosts,
		campaigns: snapshot.adCampaigns,
		conversations: snapshot.conversations
	};
}

export async function getContactsPageData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetContactsPageData(
			db,
			organizationId,
			getWorkspaceMembersCached(db, organizationId, ctx)
		);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	if (!snapshot) return null;
	return {
		members: snapshot.members,
		contacts: snapshot.contacts,
		identities: snapshot.identities
	};
}

export async function getContactDetailPageData(
	organizationId: string,
	contactId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetContactDetailPageData(
			db,
			organizationId,
			contactId,
			getWorkspaceMembersCached(db, organizationId, ctx)
		);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	if (!snapshot) return null;
	const contact = snapshot.contacts.find((c) => c.id === contactId);
	if (!contact) return null;
	return {
		contact,
		identities: snapshot.identities.filter((i) => i.contact_id === contact.id),
		deals: snapshot.deals.filter((d) => d.contact_id === contact.id),
		stages: snapshot.stages,
		notes: snapshot.notes.filter((n) => n.contact_id === contact.id),
		conversation: snapshot.conversations.find((c) => c.contact_id === contact.id) ?? null,
		timelineEvents: snapshot.timelineEvents.filter((e) => e.contact_id === contact.id),
		members: snapshot.members
	};
}

export async function getAiPageData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetAiPageData(db, organizationId, DEMO_SIM_CONTACT_EMAIL);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	if (!snapshot) return null;
	const openStages = snapshot.stages.filter((s) => !s.is_terminal);
	const demoContact = snapshot.contacts.find((c) => c.email === DEMO_SIM_CONTACT_EMAIL);
	const demoDeal = demoContact
		? snapshot.deals.find((d) => d.contact_id === demoContact.id)
		: undefined;
	const demoStage = demoDeal ? openStages.find((s) => s.id === demoDeal.stage_id) : undefined;
	const initialDemoLead: DemoLeadState | null =
		demoContact && demoDeal && demoStage
			? {
					contactId: demoContact.id,
					dealId: demoDeal.id,
					stageId: demoStage.id,
					stageName: demoStage.name,
					stageSlug: demoStage.slug
				}
			: null;
	return {
		aiSettings: snapshot.aiSettings,
		knowledgeDocuments: snapshot.knowledgeDocuments,
		stages: openStages,
		initialDemoLead,
		events: snapshot.workspaceEvents,
		channels: snapshot.channels,
		commentAutomations: snapshot.commentAutomations,
		roiMetrics: computeAiRoiMetrics({
			conversations: snapshot.conversations,
			deals: snapshot.deals,
			stages: snapshot.stages,
			currency: snapshot.org.currency
		})
	};
}

export async function listCommentAutomations(
	organizationId: string,
	ctx?: RepoContext
): Promise<CommentAutomation[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListCommentAutomations(db, organizationId);
	}
	return requireMem().listCommentAutomations(organizationId);
}

export async function createCommentAutomation(
	params: {
		organizationId: string;
		channelId: string;
		platform: 'instagram' | 'facebook';
		name: string;
		externalAutomationId?: string | null;
		triggerType: CommentAutomationTriggerType;
		platformPostId?: string | null;
		keywords: string[];
		matchMode: CommentAutomationMatchMode;
		publicReply: string;
		dmMessage: string;
		dmButtons?: CommentAutomationButton[];
		isActive?: boolean;
	},
	ctx?: RepoContext
): Promise<CommentAutomation> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateCommentAutomation(db, params);
	}
	return requireMem().createCommentAutomation(params);
}

export async function toggleCommentAutomation(
	params: {
		organizationId: string;
		automationId: string;
		isActive: boolean;
	},
	ctx?: RepoContext
): Promise<CommentAutomation> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateCommentAutomation(db, params);
	}
	return requireMem().updateCommentAutomation(params);
}

export async function deleteCommentAutomation(
	organizationId: string,
	automationId: string,
	ctx?: RepoContext
): Promise<CommentAutomation | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgDeleteCommentAutomation(db, organizationId, automationId);
	}
	return requireMem().deleteCommentAutomation(organizationId, automationId);
}

export async function findMatchingCommentAutomation(params: {
	organizationId: string;
	externalAccountId: string;
	externalPostId?: string;
	commentBody: string;
}): Promise<CommentAutomation | null> {
	if (pg.isUuid(params.organizationId) && isSupabaseAdminConfigured()) {
		return pg.pgFindMatchingCommentAutomation(params);
	}
	const rules = requireMem()
		.listCommentAutomations(params.organizationId)
		.filter((r) => r.is_active && !r.external_automation_id);
	const snap = requireMem().getWorkspaceSnapshot(params.organizationId);
	const channel = snap?.channels.find(
		(c) => c.external_account_id === params.externalAccountId && c.status === 'active'
	);
	if (!channel) return null;
	for (const rule of rules) {
		if (rule.channel_id !== channel.id) continue;
		if (rule.platform_post_id && rule.platform_post_id !== params.externalPostId) continue;
		if (pg.matchCommentAutomationKeyword(params.commentBody, rule.keywords, rule.match_mode)) {
			return rule;
		}
	}
	return null;
}

export async function incrementCommentAutomationTrigger(
	organizationId: string,
	automationId: string
): Promise<void> {
	if (pg.isUuid(organizationId) && isSupabaseAdminConfigured()) {
		await pg.pgIncrementCommentAutomationTrigger(organizationId, automationId);
		return;
	}
	const item = requireMem()
		.listCommentAutomations(organizationId)
		.find((r) => r.id === automationId);
	if (item) {
		item.trigger_count = (item.trigger_count ?? 0) + 1;
		item.last_triggered_at = new Date().toISOString();
	}
}

export async function getContentPageData(organizationId: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetContentPageData(db, organizationId);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	return {
		posts: snapshot?.contentPosts ?? [],
		mediaAssets: requireMem().listMediaAssets(organizationId),
		campaigns: snapshot?.adCampaigns ?? [],
		conversations: snapshot?.conversations ?? [],
		deals: snapshot?.deals ?? []
	};
}

export async function getAdsPageData(
	organizationId: string,
	ctx?: RepoContext,
	tab: AdsPageTab = 'results'
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetAdsPageData(db, organizationId, tab);
	}
	const includeResults = tab === 'results';
	const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
	return {
		campaigns: snapshot?.adCampaigns ?? [],
		posts: snapshot?.contentPosts ?? [],
		conversations: snapshot?.conversations ?? [],
		contacts: snapshot?.contacts ?? [],
		deals: snapshot?.deals ?? [],
		stages: snapshot?.stages ?? [],
		capiDestinations: requireMem().listAdCapiDestinations(organizationId),
		conversionEvents: includeResults ? requireMem().listAdConversionEvents(organizationId, 20) : [],
		trackingSites: includeResults ? requireMem().listAdTrackingSites(organizationId) : [],
		salesSources: includeResults ? requireMem().listAdSalesSources(organizationId) : []
	};
}

export async function getSettingsPageData(org: Organization, ctx?: RepoContext) {
	const db = resolveDbForOrg(org.id, ctx);
	if (db) {
		return pg.pgGetSettingsPageData(
			db,
			org,
			getWorkspaceMembersCached(db, org.id, ctx),
			getWorkspaceChannelsCached(db, org.id, ctx),
			getLatestUsagePeriodCached(db, org.id, ctx)
		);
	}
	const snapshot = requireMem().getWorkspaceSnapshot(org.id);
	if (!snapshot) {
		return {
			members: [],
			channels: [],
			invitations: [],
			roleChangeRequests: [] as RoleChangeRequest[],
			usageSummary: null
		};
	}
	return {
		members: snapshot.members,
		channels: snapshot.channels,
		invitations: snapshot.invitations,
		roleChangeRequests: snapshot.roleChangeRequests,
		usageSummary: snapshot.usageSummary
	};
}

export async function getMembership(
	organizationId: string,
	userId: string,
	ctx?: RepoContext
): Promise<OrganizationMember | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetMembership(db, organizationId, userId);
	}
	return requireMem().getMembership(organizationId, userId);
}

export async function requireOrgMembership(
	organizationId: string,
	userId: string,
	minRole: OrgRole = 'viewer',
	overrideRole?: OrgRole,
	ctx?: RepoContext
): Promise<{ org: Organization; member: OrganizationMember; effectiveRole: OrgRole }> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		// En sesiones reales nunca se aplica demoRole override (AGENTS.md §2).
		return pg.pgRequireOrgMembership(db, organizationId, userId, minRole);
	}
	return requireMem().requireOrgMembership(organizationId, userId, minRole, overrideRole);
}

export async function getWorkspaceSnapshot(
	organizationId: string,
	ctx?: RepoContext,
	knownOrg?: Organization
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetWorkspaceSnapshot(db, organizationId, knownOrg);
	}
	return requireMem().getWorkspaceSnapshot(organizationId);
}

export async function getConversationAndChannel(
	organizationId: string,
	conversationId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetConversationAndChannel(db, organizationId, conversationId);
	}
	return requireMem().getConversationAndChannel(organizationId, conversationId);
}

export async function getContactById(
	organizationId: string,
	contactId: string,
	ctx?: RepoContext
): Promise<Contact | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetContactById(db, organizationId, contactId);
	}
	return requireMem().getContactById(organizationId, contactId);
}

export async function listWorkspaceChannels(
	organizationId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return getWorkspaceChannelsCached(db, organizationId, ctx);
	}
	return requireMem().getWorkspaceSnapshot(organizationId)?.channels ?? [];
}

export async function getChannelById(
	organizationId: string,
	channelId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetChannelById(db, organizationId, channelId);
	}
	return requireMem().getChannelById(organizationId, channelId);
}

export async function getConversationMessagesPage(
	organizationId: string,
	conversationId: string,
	opts: { beforeId?: number; limit?: number } = {},
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetConversationMessagesPage(db, organizationId, conversationId, opts);
	}
	return requireMem().getConversationMessagesPage(organizationId, conversationId, opts);
}

export async function getAiDraftContext(
	org: Organization,
	conversationId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(org.id, ctx);
	if (db) {
		return pg.pgGetAiDraftContext(db, org, conversationId);
	}
	return requireMem().getAiDraftContext(org, conversationId);
}

export async function createWorkspace(
	params: {
		userId: string;
		userEmail?: string;
		userName?: string;
		name: string;
		platform: Platform;
		desiredChannelSlots?: number;
		industry: string;
		language: 'es' | 'en';
		autoReplyEnabled: boolean;
		initialKnowledge: string;
	},
	ctx?: RepoContext
): Promise<Organization> {
	if (usePgContext(ctx) && isSupabaseAdminConfigured()) {
		return pg.pgCreateWorkspace(params);
	}
	return requireMem().createWorkspace(params);
}

export async function upsertOnboardingWorkspace(
	params: {
		userId: string;
		payload: OnboardingPayload;
		onBackgroundTask?: (task: Promise<unknown>) => void;
	},
	ctx?: RepoContext
): Promise<Organization> {
	if (usePgContext(ctx) && isSupabaseAdminConfigured()) {
		return pg.pgUpsertOnboardingWorkspace(params);
	}
	return requireMem().upsertOnboardingWorkspace(params);
}

export async function sendManualMessage(
	params: {
		organizationId: string;
		conversationId: string;
		userId: string;
		body: string;
		attachments?: MessageAttachment[];
		retryMessageId?: number;
		externalMessageId?: string;
		status?: 'delivered' | 'failed';
		errorCode?: string | null;
		errorDetail?: string | null;
	},
	ctx?: RepoContext
): Promise<Message> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgSendManualMessage(db, params);
	}
	return requireMem().sendManualMessage(params);
}

export async function addInternalNote(
	params: {
		organizationId: string;
		contactId: string;
		conversationId: string | null;
		userId: string;
		body: string;
	},
	ctx?: RepoContext
): Promise<ContactNote> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgAddInternalNote(db, params);
	}
	return requireMem().addInternalNote(params);
}

export async function updateConversationState(
	params: {
		organizationId: string;
		conversationId: string;
		assignedTo?: string | null;
		status?: 'open' | 'pending' | 'closed';
		aiPaused?: boolean;
	},
	ctx?: RepoContext
): Promise<Conversation> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateConversationState(db, params);
	}
	return requireMem().updateConversationState(params);
}

export async function createDeal(
	params: {
		organizationId: string;
		title: string;
		contactId: string;
		stageId: string;
		dealType: string;
		valueAmount: number;
		ownerUserId: string | null;
		conversationId?: string | null;
		sourcePostId?: string | null;
		sourceAdId?: string | null;
		sourceCommentId?: string | null;
	},
	ctx?: RepoContext
): Promise<Deal> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateDeal(db, params);
	}
	return requireMem().createDeal(params);
}

export async function updateDeal(
	params: {
		organizationId: string;
		dealId: string;
		stageId?: string;
		contactId?: string;
		dealType?: string;
		ownerUserId?: string | null;
		nextStepTitle?: string;
		nextStepLabel?: string;
	},
	ctx?: RepoContext
): Promise<Deal> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateDeal(db, params);
	}
	return requireMem().updateDeal(params);
}

export async function createContact(
	params: {
		organizationId: string;
		name: string;
		company: string;
		email: string;
		phone: string;
		ownerUserId: string | null;
		nextStepTitle: string;
		nextStepAtLabel: string;
	},
	ctx?: RepoContext
): Promise<Contact> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateContact(db, params);
	}
	return requireMem().createContact(params);
}

export async function updateContact(
	params: {
		organizationId: string;
		contactId: string;
		name: string;
		company: string;
		roleTitle: string;
		email: string;
		phone: string;
		ownerUserId: string | null;
		nextStepTitle: string;
		nextStepAtLabel: string;
	},
	ctx?: RepoContext
): Promise<Contact> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateContact(db, params);
	}
	return requireMem().updateContact(params);
}

export async function updateAiMode(
	organizationId: string,
	modeOrAutoReply: AiMode | boolean,
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdateAiMode(db, organizationId, modeOrAutoReply);
	}
	return requireMem().updateAiMode(organizationId, modeOrAutoReply);
}

export async function updateAiPreferences(
	params: {
		organizationId: string;
		tone: 'friendly' | 'professional' | 'direct';
		autoQualifyEnabled: boolean;
		maxAiRepliesPerThread: number;
		handoffRules: string;
		businessContext?: string;
		botGoal?: BotGoal;
		offerType?: OfferType;
		primaryCtaUrl?: string;
		handoffMessage?: string;
		autoResumeAfterHours?: number | null;
		autoResumeAfterHumanHours?: number | null;
		assistantName?: string;
		discloseAiIdentity?: boolean;
		interactiveButtonsEnabled?: boolean;
		followupEnabled?: boolean;
		followupDelayHours?: number;
		followupMessage?: string;
	},
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateAiPreferences(db, params);
	}
	return requireMem().updateAiPreferences(params);
}

export async function updateCommunityAiSettings(
	params: {
		organizationId: string;
		commentAiMode: CommentAiMode;
		commentPersonality: CommentPersonality;
		commentDmHandoffEnabled: boolean;
		commentDmReplyVariations: string[];
		commentAutoReplyPositive: boolean;
		commentAutoReplyPlayful: boolean;
		commentNegativePolicy: CommentNegativePolicy;
		reviewAiMode: CommentAiMode;
	},
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateCommunityAiSettings(db, params);
	}
	return requireMem().updateCommunityAiSettings(params);
}

export async function updateCopywriterAiSettings(
	params: {
		organizationId: string;
		copywriterStyle: CopywriterStyle;
		copywriterInstructions: string;
	},
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateCopywriterAiSettings(db, params);
	}
	return requireMem().updateCopywriterAiSettings(params);
}

export async function updateAdsStrategistSettings(
	params: {
		organizationId: string;
		adsFocusGoal: AdCampaignObjective;
		adsInstructions: string;
	},
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateAdsStrategistSettings(db, params);
	}
	return requireMem().updateAdsStrategistSettings(params);
}

export async function updatePipelineQualificationRules(
	organizationId: string,
	rules: Record<string, string>,
	ctx?: RepoContext
): Promise<PipelineStage[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdatePipelineQualificationRules(db, organizationId, rules);
	}
	return requireMem().updatePipelineQualificationRules(organizationId, rules);
}

export async function addKnowledgeDocument(
	params: {
		organizationId: string;
		sourceType: 'faq' | 'text' | 'file' | 'url';
		title: string;
		question: string;
		answer: string;
		content: string;
		url: string;
		file?: KnowledgeUploadedFile | null;
	},
	ctx?: RepoContext
): Promise<KnowledgeDocument> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgAddKnowledgeDocument(db, params);
	}
	return requireMem().addKnowledgeDocument(params);
}

export async function updateKnowledgeDocument(
	params: {
		organizationId: string;
		documentId: string;
		title: string;
		content: string;
		url?: string;
	},
	ctx?: RepoContext
): Promise<KnowledgeDocument> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateKnowledgeDocument(db, params);
	}
	return requireMem().updateKnowledgeDocument(params);
}

export async function deleteKnowledgeDocument(
	organizationId: string,
	documentId: string,
	ctx?: RepoContext
): Promise<{ deletedId: string }> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgDeleteKnowledgeDocument(db, organizationId, documentId);
	}
	return requireMem().deleteKnowledgeDocument(organizationId, documentId);
}

export async function retryKnowledgeDocument(
	organizationId: string,
	documentId: string,
	ctx?: RepoContext
): Promise<KnowledgeDocument> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgRetryKnowledgeDocument(db, organizationId, documentId);
	}
	return requireMem().retryKnowledgeDocument(organizationId, documentId);
}

export async function listWorkspaceEvents(
	organizationId: string,
	onlyActiveFuture = false,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListWorkspaceEvents(db, organizationId, onlyActiveFuture);
	}
	return requireMem().listWorkspaceEvents(organizationId, onlyActiveFuture);
}

export async function createWorkspaceEvent(
	params: {
		organizationId: string;
		createdBy: string | null;
		title: string;
		description: string;
		locationOrUrl?: string;
		ctaInstructions?: string;
		startsAt: string;
		endsAt: string;
	},
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateWorkspaceEvent(db, params);
	}
	return requireMem().createWorkspaceEvent(params);
}

export async function toggleWorkspaceEvent(
	params: {
		organizationId: string;
		eventId: string;
		isActive: boolean;
	},
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgToggleWorkspaceEvent(db, params);
	}
	return requireMem().toggleWorkspaceEvent(params);
}

export async function deleteWorkspaceEvent(
	organizationId: string,
	eventId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgDeleteWorkspaceEvent(db, organizationId, eventId);
	}
	return requireMem().deleteWorkspaceEvent(organizationId, eventId);
}

export async function createInvitation(
	params: {
		organizationId: string;
		email: string;
		role: Exclude<OrgRole, 'owner'>;
		invitedByUserId?: string;
		invitedByName: string;
	},
	ctx?: RepoContext
): Promise<OrganizationInvitation> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db && params.invitedByUserId) {
		return pg.pgCreateInvitation(db, {
			organizationId: params.organizationId,
			email: params.email,
			role: params.role,
			invitedByUserId: params.invitedByUserId,
			invitedByName: params.invitedByName
		});
	}
	return requireMem().createInvitation(params);
}

export async function revokeInvitation(
	organizationId: string,
	invitationId: string,
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgRevokeInvitation(db, organizationId, invitationId);
	}
	return requireMem().revokeInvitation(organizationId, invitationId);
}

export async function refreshInvitationToken(
	params: {
		organizationId: string;
		invitationId: string;
		invitedByName: string;
	},
	ctx?: RepoContext
): Promise<OrganizationInvitation> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgRefreshInvitationToken(db, params);
	}
	return requireMem().refreshInvitationToken(params);
}

export async function getInvitationByToken(
	token: string
): Promise<OrganizationInvitation | null> {
	if (isSupabaseAdminConfigured()) {
		return pg.pgGetInvitationByToken(token);
	}
	return requireMem().getInvitationByToken(token);
}

export async function acceptInvitation(
	token: string,
	acceptingUser?: Pick<Profile, 'id' | 'email' | 'full_name'> | null
): Promise<OrganizationInvitation | null> {
	if (isSupabaseAdminConfigured()) {
		if (!acceptingUser) return null;
		const res = await pg.pgAcceptInvitation(token, acceptingUser);
		return res.ok ? res.invitation : null;
	}
	return requireMem().acceptInvitation(token);
}

export async function updateMemberRole(
	organizationId: string,
	userId: string,
	role: OrgRole,
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdateMemberRole(db, organizationId, userId, role);
	}
	return requireMem().updateMemberRole(organizationId, userId, role);
}

export async function createRoleChangeRequest(
	params: {
		organizationId: string;
		userId: string;
		requestedRole: Exclude<OrgRole, 'owner'>;
	},
	ctx?: RepoContext
): Promise<RoleChangeRequest> {
	if (usePgContext(ctx)) {
		return {
			id: `rcr_${Date.now()}`,
			organization_id: params.organizationId,
			user_id: params.userId,
			user_name: 'Miembro',
			user_email: '',
			current_role: 'viewer',
			requested_role: params.requestedRole,
			status: 'pending',
			created_at: new Date().toISOString()
		};
	}
	return requireMem().createRoleChangeRequest(params);
}

export async function resolveRoleChangeRequest(
	organizationId: string,
	requestId: string,
	approve: boolean,
	ctx?: RepoContext
): Promise<void> {
	if (usePgContext(ctx)) return;
	return requireMem().resolveRoleChangeRequest(organizationId, requestId, approve);
}

export async function disconnectChannel(
	organizationId: string,
	channelId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgDisconnectChannel(db, organizationId, channelId);
	}
	return requireMem().disconnectChannel(organizationId, channelId);
}

export async function updateWorkspaceInfo(
	params: {
		organizationId: string;
		name: string;
		industry: string;
		currency: 'MXN' | 'USD';
		language: 'es' | 'en';
		timezone?: string;
	},
	ctx?: RepoContext
): Promise<Organization> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateWorkspaceInfo(db, params);
	}
	return requireMem().updateWorkspaceInfo(params);
}

export async function updateUserProfile(
	userId: string,
	patch: { fullName?: string; avatarUrl?: string | null },
	ctx?: RepoContext
): Promise<Profile> {
	if (usePgContext(ctx) && ctx?.supabase) {
		return pg.pgUpdateUserProfile(ctx.supabase, userId, patch);
	}
	return requireMem().updateUserProfile(userId, patch);
}

export async function updateOrganizationChannelSlots(
	organizationId: string,
	channelSlots: number,
	ctx?: RepoContext
): Promise<Organization> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdateOrganizationChannelSlots(organizationId, channelSlots);
	}
	return requireMem().updateOrganizationChannelSlots(organizationId, channelSlots);
}

export async function updateOrganizationZernioProfileId(
	organizationId: string,
	profileId: string,
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdateOrganizationZernioProfileId(organizationId, profileId);
	}
	return requireMem().updateOrganizationZernioProfileId(organizationId, profileId);
}

export async function findChannelByExternalAccountId(
	externalAccountId: string
): Promise<ConnectedChannel | null> {
	if (!isMockExternalAccountId(externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgFindChannelByExternalAccountId(externalAccountId);
	}
	return requireMem().findChannelByExternalAccountId(externalAccountId);
}

export async function upsertConnectedChannel(
	params: {
		organizationId: string;
		platform: Platform;
		externalAccountId: string;
		displayName: string;
		handleOrPhone: string;
		channelId?: string;
	},
	ctx?: RepoContext
): Promise<
	| { ok: true; channel: ConnectedChannel }
	| { ok: false; code: 'ACCOUNT_IN_OTHER_ORG' | 'CHANNEL_SLOTS_FULL'; error: string }
> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpsertConnectedChannel(params);
	}
	return requireMem().upsertConnectedChannel(params);
}

export async function tryClaimZernioWebhookEvent(
	eventId: string,
	eventType: string,
	externalAccountId = ''
): Promise<boolean> {
	if (!eventId) return true;
	if (!isMockExternalAccountId(externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgTryClaimZernioWebhookEvent(eventId, eventType);
	}
	if (requireMem().hasProcessedWebhookEvent(eventId)) return false;
	requireMem().markWebhookEventProcessed(eventId);
	return true;
}

export async function releaseZernioWebhookEvent(
	eventId: string,
	externalAccountId = ''
): Promise<void> {
	if (!eventId) return;
	if (!isMockExternalAccountId(externalAccountId) && isSupabaseAdminConfigured()) {
		await pg.pgReleaseZernioWebhookEvent(eventId);
		return;
	}
	requireMem().unmarkWebhookEventProcessed(eventId);
}

export async function ingestInboundWebhookMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): Promise<{
	organizationId: string;
	conversationId: string;
	messageId: number;
	deduplicated: boolean;
} | null> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgIngestInboundWebhookMessage(params);
	}
	return requireMem().ingestInboundWebhookMessage(params);
}

export async function ingestExternalEchoMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): Promise<boolean> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgIngestExternalEchoMessage(params);
	}
	return requireMem().ingestExternalEchoMessage(params);
}

export async function updateMessageDeliveryStatus(params: {
	externalAccountId: string;
	externalMessageId: string;
	status: 'delivered' | 'read' | 'failed';
	errorCode?: string;
	errorDetail?: string;
}): Promise<boolean> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgUpdateMessageDeliveryStatus(params);
	}
	return requireMem().updateMessageDeliveryStatus(params);
}

export {
	DEMO_SIM_CONTACT_EMAIL,
	DEMO_SIM_CONTACT_NAME,
	DEMO_SIM_DEAL_TITLE,
	type DemoLeadState
} from '$lib/types/domain';

export async function markChannelDisconnectedByExternalId(params: {
	externalAccountId: string;
	reason?: string;
	disconnectionType?: string;
	gracePeriodEndsAt?: string;
}): Promise<ConnectedChannel | null> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgMarkChannelDisconnectedByExternalId(params);
	}
	return requireMem().markChannelDisconnectedByExternalId(params);
}

export async function ensureAndResetDemoLead(
	organizationId: string,
	ownerUserId: string | null,
	ctx?: RepoContext
): Promise<import('$lib/types/domain').DemoLeadState> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgEnsureAndResetDemoLead(db, organizationId, ownerUserId);
	}
	return requireMem().ensureAndResetDemoLead(organizationId, ownerUserId);
}

export async function syncDemoLeadStageFromAi(
	params: {
		organizationId: string;
		ownerUserId: string | null;
		recommendedStageName: string;
		intentSummary: string;
		followUpAction: string;
		needsHumanHandoff: boolean;
	},
	ctx?: RepoContext
): Promise<import('$lib/types/domain').DemoLeadState> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgSyncDemoLeadStageFromAi(db, params);
	}
	return requireMem().syncDemoLeadStageFromAi(params);
}

export async function replyToPublicComment(
	params: {
		organizationId: string;
		commentId: string;
		replyText: string;
		replyStatus?: PublicComment['public_reply_status'];
	},
	ctx?: RepoContext
): Promise<PublicComment> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgReplyToPublicComment(db, params);
	}
	return requireMem().replyToPublicComment(params);
}

export async function resolvePublicComment(
	params: {
		organizationId: string;
		commentId: string;
		status: PublicComment['status'];
	},
	ctx?: RepoContext
): Promise<PublicComment> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgResolvePublicComment(db, params);
	}
	return requireMem().resolvePublicComment(params);
}

export async function sendDmFromComment(
	params: {
		organizationId: string;
		commentId: string;
		userId: string;
		userName: string;
		messageBody: string;
		externalMessageId?: string | null;
		messageStatus?: Message['status'];
	},
	ctx?: RepoContext
): Promise<{
	comment: PublicComment;
	conversation: Conversation;
	message: Message;
	contact: Contact;
}> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgSendDmFromComment(db, params);
	}
	return requireMem().sendDmFromComment(params);
}

export async function replyToReview(
	params: {
		organizationId: string;
		reviewId: string;
		userId: string;
		replyText: string;
		replyStatus?: Review['reply_status'];
	},
	ctx?: RepoContext
): Promise<Review> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgReplyToReview(db, params);
	}
	return requireMem().replyToReview(params);
}

function isMockExternalEntityId(externalId: string): boolean {
	return (
		!externalId ||
		externalId.startsWith('post_mock_') ||
		externalId.startsWith('demo_post_') ||
		externalId.startsWith('camp_mock_') ||
		externalId.startsWith('demo_ad_') ||
		externalId.startsWith('ad_mock_')
	);
}

export async function getContentPostById(
	organizationId: string,
	postId: string,
	ctx?: RepoContext
): Promise<ContentPost | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetContentPostById(db, organizationId, postId);
	}
	return requireMem().getContentPostById(organizationId, postId);
}

export async function getAdCampaignById(
	organizationId: string,
	campaignId: string,
	ctx?: RepoContext
): Promise<AdCampaign | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetAdCampaignById(db, organizationId, campaignId);
	}
	return requireMem().getAdCampaignById(organizationId, campaignId);
}

export async function createContentPost(
	params: {
		organizationId: string;
		userId: string;
		title: string;
		caption: string;
		platform: ContentPost['platform'];
		channelIds?: string[];
		mediaUrls?: string[];
		status: ContentPost['status'];
		scheduledAt?: string | null;
		timezone?: string;
		externalPostId?: string | null;
		publishError?: string | null;
	},
	ctx?: RepoContext
): Promise<ContentPost> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateContentPost(db, params);
	}
	return requireMem().createContentPost(params);
}

export async function updateContentPost(
	params: {
		organizationId: string;
		postId: string;
		title?: string;
		caption?: string;
		platform?: ContentPost['platform'];
		channelIds?: string[];
		mediaUrls?: string[];
		status?: ContentPost['status'];
		scheduledAt?: string | null;
		timezone?: string;
		externalPostId?: string | null;
		publishError?: string | null;
	},
	ctx?: RepoContext
): Promise<ContentPost> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateContentPost(db, params);
	}
	return requireMem().updateContentPost(params);
}

export async function deleteContentPost(
	params: { organizationId: string; postId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteContentPost(db, params);
	}
	return requireMem().deleteContentPost(params);
}

export async function listMediaAssets(
	organizationId: string,
	ctx?: RepoContext
): Promise<MediaAsset[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListMediaAssets(db, organizationId);
	}
	return requireMem().listMediaAssets(organizationId);
}

export async function createMediaAsset(
	params: {
		id?: string;
		organizationId: string;
		userId: string;
		storagePath: string;
		fileName: string;
		mimeType: string;
		mediaKind: MediaAssetKind;
		sizeBytes: number;
		originalSizeBytes?: number | null;
		width?: number | null;
		height?: number | null;
	},
	ctx?: RepoContext
): Promise<MediaAsset> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateMediaAsset(db, params);
	}
	return requireMem().createMediaAsset(params);
}

export async function deleteMediaAsset(
	params: { organizationId: string; assetId: string },
	ctx?: RepoContext
): Promise<MediaAsset> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	const deleted = db
		? await pg.pgDeleteMediaAsset(db, params)
		: requireMem().deleteMediaAsset(params);
	await deletePrivateStorageFile(params.organizationId, deleted.storage_path, 'content-media');
	return deleted;
}

export async function createAdCampaign(
	params: {
		organizationId: string;
		userId: string;
		sourcePostId?: string | null;
		name: string;
		platform: AdCampaign['platform'];
		objective: AdCampaign['objective'];
		currency: 'MXN' | 'USD';
		dailyBudgetAmount: number;
		durationDays: number;
		audienceLabel?: string;
		status: AdCampaign['status'];
		externalCampaignId?: string | null;
		externalAdId?: string | null;
		externalAdAccountId?: string | null;
		externalAccountId?: string | null;
		extraMetrics?: Record<string, unknown>;
	},
	ctx?: RepoContext
): Promise<AdCampaign> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgCreateAdCampaign(db, params);
	}
	return requireMem().createAdCampaign(params);
}

export async function updateAdCampaignStatus(
	params: {
		organizationId: string;
		campaignId: string;
		status: Extract<AdCampaign['status'], 'draft' | 'active' | 'paused' | 'completed'>;
		extraMetrics?: Record<string, unknown>;
	},
	ctx?: RepoContext
): Promise<AdCampaign> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateAdCampaignStatus(db, params);
	}
	return requireMem().updateAdCampaignStatus(params);
}

export async function upsertSyncedContentPosts(
	organizationId: string,
	userId: string,
	posts: Array<{
		externalPostId: string;
		title: string;
		content: string;
		platform: ContentPlatform;
		externalAccountId: string | null;
		mediaUrls: string[];
		status: ContentPost['status'];
		scheduledAt: string | null;
		publishedAt: string | null;
		timezone: string;
	}>,
	ctx?: RepoContext
): Promise<number> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpsertSyncedContentPosts(db, organizationId, userId, posts);
	}
	return requireMem().upsertSyncedContentPosts(organizationId, userId, posts);
}

export async function upsertSyncedAdCampaigns(
	organizationId: string,
	userId: string,
	campaigns: Array<{
		externalCampaignId: string;
		externalAccountId: string;
		adAccountId: string | null;
		name: string;
		platform: AdCampaignPlatform;
		status: AdCampaign['status'];
		currency: string;
		dailyBudgetCents: number;
		metrics: Record<string, unknown>;
	}>,
	ctx?: RepoContext
): Promise<number> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpsertSyncedAdCampaigns(db, organizationId, userId, campaigns);
	}
	return requireMem().upsertSyncedAdCampaigns(organizationId, userId, campaigns);
}

export async function updateContentPostByExternalId(params: {
	externalPostId: string;
	externalAccountId?: string;
	status: ContentPost['status'];
	publishedAt?: string;
	publishError?: string | null;
}): Promise<boolean> {
	if (
		!isMockExternalEntityId(params.externalPostId) &&
		(!params.externalAccountId || !isMockExternalAccountId(params.externalAccountId)) &&
		isSupabaseAdminConfigured()
	) {
		return pg.pgUpdateContentPostByExternalId(params);
	}
	return requireMem().updateContentPostByExternalId(params);
}

export async function updateAdCampaignStatusByExternalId(params: {
	externalCampaignId: string;
	externalAccountId?: string;
	status: AdCampaign['status'];
}): Promise<boolean> {
	if (
		!isMockExternalEntityId(params.externalCampaignId) &&
		(!params.externalAccountId || !isMockExternalAccountId(params.externalAccountId)) &&
		isSupabaseAdminConfigured()
	) {
		return pg.pgUpdateAdCampaignStatusByExternalId(params);
	}
	return requireMem().updateAdCampaignStatusByExternalId(params);
}

export async function attributeConversationFromReferral(params: {
	externalAccountId: string;
	externalThreadId?: string;
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
	referralCtwaClid?: string;
	referralSourceUrl?: string;
}): Promise<boolean> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgAttributeConversationFromReferral(params);
	}
	return requireMem().attributeConversationFromReferral(params);
}

export async function ingestWebLeadFromWebhook(params: {
	profileId?: string;
	email?: string;
	phone?: string;
	name?: string;
	sourceUrl?: string;
	visitorId?: string;
	clickIds?: Record<string, string>;
	utm?: Record<string, string>;
}): Promise<{ organizationId: string; contactId: string } | null> {
	if (isSupabaseAdminConfigured()) {
		return pg.pgIngestWebLeadFromWebhook(params);
	}
	return null;
}

export async function getPublicCommentById(
	organizationId: string,
	commentId: string,
	ctx?: RepoContext
): Promise<PublicComment | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetPublicCommentById(db, organizationId, commentId);
	}
	return requireMem().getPublicCommentById(organizationId, commentId);
}

export async function getReviewById(
	organizationId: string,
	reviewId: string,
	ctx?: RepoContext
): Promise<Review | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetReviewById(db, organizationId, reviewId);
	}
	return requireMem().getReviewById(organizationId, reviewId);
}

export async function deleteAdCampaign(
	params: { organizationId: string; campaignId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteAdCampaign(db, params);
	}
	return requireMem().deleteAdCampaign(params);
}

export async function ingestInboundComment(params: {
	externalAccountId: string;
	externalCommentId: string;
	externalPostId?: string;
	platform: CommentPlatform;
	authorName: string;
	authorHandle: string;
	body: string;
}): Promise<{ id: string; organizationId: string; deduplicated: boolean } | null> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgIngestInboundComment(params);
	}
	return requireMem().ingestInboundComment(params);
}

export async function ingestInboundReview(params: {
	externalAccountId: string;
	externalReviewId: string;
	providerPlatform: 'google' | 'facebook';
	authorName: string;
	rating: number;
	body: string;
}): Promise<{ id: string; organizationId: string; deduplicated: boolean } | null> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgIngestInboundReview(params);
	}
	return requireMem().ingestInboundReview(params);
}

export async function upsertSyncedComments(
	organizationId: string,
	comments: Array<{
		externalCommentId: string;
		externalPostId: string;
		externalAccountId: string;
		platform: CommentPlatform;
		authorName: string;
		authorHandle: string;
		body: string;
		createdAt: string;
	}>,
	ctx?: RepoContext
): Promise<number> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpsertSyncedComments(db, organizationId, comments);
	}
	return requireMem().upsertSyncedComments(organizationId, comments);
}

export async function upsertSyncedReviews(
	organizationId: string,
	reviews: Array<{
		externalReviewId: string;
		externalAccountId: string;
		providerPlatform: 'google' | 'facebook';
		authorName: string;
		rating: number;
		body: string;
		publicReply: string | null;
		repliedAt: string | null;
		createdAt: string;
	}>,
	ctx?: RepoContext
): Promise<number> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpsertSyncedReviews(db, organizationId, reviews);
	}
	return requireMem().upsertSyncedReviews(organizationId, reviews);
}

export async function listAdCapiDestinations(
	organizationId: string,
	ctx?: RepoContext
): Promise<AdCapiDestination[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListAdCapiDestinations(db, organizationId);
	}
	return requireMem().listAdCapiDestinations(organizationId);
}

export async function upsertAdCapiDestination(
	params: {
		organizationId: string;
		channelId?: string | null;
		platform: AdsPlatform;
		externalAccountId: string;
		destinationId: string;
		label?: string;
		isActive?: boolean;
	},
	ctx?: RepoContext
): Promise<AdCapiDestination> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpsertAdCapiDestination(db, params);
	}
	return requireMem().upsertAdCapiDestination(params);
}

export async function deleteAdCapiDestination(
	params: { organizationId: string; destinationRowId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteAdCapiDestination(db, params);
	}
	return requireMem().deleteAdCapiDestination(params);
}

export async function listAdConversionEvents(
	organizationId: string,
	limit = 20,
	ctx?: RepoContext
): Promise<AdConversionEvent[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListAdConversionEvents(db, organizationId, limit);
	}
	return requireMem().listAdConversionEvents(organizationId, limit);
}

export async function updateStageCapiMappings(
	organizationId: string,
	mappings: Record<string, CapiEventName | ''>,
	ctx?: RepoContext
): Promise<PipelineStage[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgUpdateStageCapiMappings(db, organizationId, mappings);
	}
	return requireMem().updateStageCapiMappings(organizationId, mappings);
}

export async function listAdTrackingSites(
	organizationId: string,
	ctx?: RepoContext
): Promise<AdTrackingSite[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListAdTrackingSites(db, organizationId);
	}
	return requireMem().listAdTrackingSites(organizationId);
}

export async function upsertAdTrackingSite(
	params: {
		organizationId: string;
		mode?: TrackingSiteMode;
		domain: string;
		allowedDomains?: string[];
		publicKey: string;
		zernioSiteId?: string | null;
		zernioSiteKey?: string | null;
		customHostname?: string | null;
		customHostnameStatus?: 'pending' | 'active' | 'failed' | null;
		dnsCnameName?: string | null;
		dnsCnameTarget?: string | null;
		installSnippet?: string | null;
		setupStatus?: 'pending' | 'ready' | 'failed';
		checks?: AdTrackingSite['checks'];
		captureForms?: boolean;
		isActive?: boolean;
	},
	ctx?: RepoContext
): Promise<AdTrackingSite> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpsertAdTrackingSite(db, params);
	}
	return requireMem().upsertAdTrackingSite(params);
}

export async function deleteAdTrackingSite(
	params: { organizationId: string; siteRowId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteAdTrackingSite(db, params);
	}
	return requireMem().deleteAdTrackingSite(params);
}

export async function listAdSalesSources(
	organizationId: string,
	ctx?: RepoContext
): Promise<AdSalesSource[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgListAdSalesSources(db, organizationId);
	}
	return requireMem().listAdSalesSources(organizationId);
}

export async function upsertAdSalesSource(
	params: {
		organizationId: string;
		sourceType: SalesSourceType;
		label: string;
		externalAccountId?: string | null;
		webhookTokenHash?: string | null;
		webhookTokenPrefix?: string | null;
		isActive?: boolean;
		metadata?: Record<string, unknown>;
	},
	ctx?: RepoContext
): Promise<AdSalesSource> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpsertAdSalesSource(db, params);
	}
	return requireMem().upsertAdSalesSource(params);
}

export async function deleteAdSalesSource(
	params: { organizationId: string; sourceRowId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteAdSalesSource(db, params);
	}
	return requireMem().deleteAdSalesSource(params);
}
