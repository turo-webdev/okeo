import type { SupabaseClient } from '@supabase/supabase-js';
import type { KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { getUsageSummary } from '$lib/server/billing/plans';
import { getSupabaseAdminClient, isSupabaseAdminConfigured } from '$lib/server/supabase-admin';
import type { Database } from '$lib/types/database.types';
import {
	DEMO_SIM_CONTACT_EMAIL,
	type AdCampaign,
	type AiMode,
	type AiSettings,
	type ConnectedChannel,
	type Contact,
	type ContactNote,
	type ContentPost,
	type Conversation,
	type Deal,
	type DemoLeadState,
	type KnowledgeDocument,
	type Message,
	type MessageAttachment,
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
	type TimelineEvent
} from '$lib/types/domain';
import * as mem from './memory';
import { extractOrgPublicId } from './org-slug';
import * as pg from './postgres';

export { hashTokenSha256, isUuid } from './postgres';

export interface RepoContext {
	supabase?: SupabaseClient<Database> | null;
	authMode?: 'supabase' | 'none' | 'demo';
	requestCache?: Map<string, Promise<unknown>>;
	safeGetAuth?: () => Promise<{
		userId: string;
		email: string;
		authMode: 'supabase' | 'none' | 'demo';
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

function isMockExternalAccountId(externalAccountId: string): boolean {
	return (
		!externalAccountId ||
		externalAccountId.startsWith('acc_mock_') ||
		externalAccountId.startsWith('acc_ws_') ||
		externalAccountId.startsWith('acc_ct_')
	);
}

function isDemoInviteToken(token: string): boolean {
	return (
		token === 'valid' ||
		token === 'expired' ||
		token === 'mismatch' ||
		token === 'revoked' ||
		token.startsWith('inv_')
	);
}

export const getDemoUser = mem.getDemoUser;
export const hasProcessedWebhookEvent = mem.hasProcessedWebhookEvent;
export const markWebhookEventProcessed = mem.markWebhookEventProcessed;

export async function getOrganizationBySlug(
	slug: string,
	ctx?: RepoContext
): Promise<Organization | null> {
	if (usePgContext(ctx)) {
		return pg.pgGetOrganizationBySlug(ctx.supabase, slug);
	}
	return mem.getOrganizationBySlug(slug);
}

export async function getOrganizationById(
	organizationId: string,
	ctx?: RepoContext
): Promise<Organization | null> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgGetOrganizationById(db, organizationId);
	}
	return mem.getOrganizationById(organizationId);
}

export async function listUserOrganizations(
	userId: string,
	ctx?: RepoContext
): Promise<Array<Organization & { role: OrgRole }>> {
	return memoizeRequest(ctx, `userOrgs:${userId}`, async () => {
		if (usePgContext(ctx)) {
			return pg.pgListUserOrganizations(ctx.supabase, userId);
		}
		return mem.listUserOrganizations(userId);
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

		const org = mem.getOrganizationBySlug(slug);
		const membership = org ? mem.getMembership(org.id, auth.userId) : null;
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

	const snapshot = mem.getWorkspaceSnapshot(org.id);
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
	const snapshot = mem.getWorkspaceSnapshot(organizationId);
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
	const snapshot = mem.getWorkspaceSnapshot(organizationId);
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
	const snapshot = mem.getWorkspaceSnapshot(organizationId);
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
	const snapshot = mem.getWorkspaceSnapshot(organizationId);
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
	const snapshot = mem.getWorkspaceSnapshot(organizationId);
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
		initialDemoLead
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
	const snapshot = mem.getWorkspaceSnapshot(org.id);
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
	return mem.getMembership(organizationId, userId);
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
	return mem.requireOrgMembership(organizationId, userId, minRole, overrideRole);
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
	return mem.getWorkspaceSnapshot(organizationId);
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
	return mem.getConversationAndChannel(organizationId, conversationId);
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
	return mem.getContactById(organizationId, contactId);
}

export async function listWorkspaceChannels(
	organizationId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel[]> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return getWorkspaceChannelsCached(db, organizationId, ctx);
	}
	return mem.getWorkspaceSnapshot(organizationId)?.channels ?? [];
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
	return mem.getChannelById(organizationId, channelId);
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
	return mem.getConversationMessagesPage(organizationId, conversationId, opts);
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
	return mem.getAiDraftContext(org, conversationId);
}

export async function createWorkspace(
	params: {
		userId: string;
		userEmail?: string;
		userName?: string;
		name: string;
		platform: Platform;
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
	return mem.createWorkspace(params);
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
	return mem.sendManualMessage(params);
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
	return mem.addInternalNote(params);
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
	return mem.updateConversationState(params);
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
	return mem.createDeal(params);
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
	return mem.updateDeal(params);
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
	return mem.createContact(params);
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
	return mem.updateContact(params);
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
	return mem.updateAiMode(organizationId, modeOrAutoReply);
}

export async function updateAiPreferences(
	params: {
		organizationId: string;
		tone: 'friendly' | 'professional' | 'direct';
		autoQualifyEnabled: boolean;
		maxAiRepliesPerThread: number;
		handoffRules: string;
		businessContext?: string;
	},
	ctx?: RepoContext
): Promise<AiSettings> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgUpdateAiPreferences(db, params);
	}
	return mem.updateAiPreferences(params);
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
	return mem.updatePipelineQualificationRules(organizationId, rules);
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
	return mem.addKnowledgeDocument(params);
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
	return mem.updateKnowledgeDocument(params);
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
	return mem.deleteKnowledgeDocument(organizationId, documentId);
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
	return mem.retryKnowledgeDocument(organizationId, documentId);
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
	return mem.createInvitation(params);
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
	return mem.revokeInvitation(organizationId, invitationId);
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
	return mem.refreshInvitationToken(params);
}

export async function getInvitationByToken(
	token: string
): Promise<OrganizationInvitation | null> {
	if (!isDemoInviteToken(token) && isSupabaseAdminConfigured()) {
		return pg.pgGetInvitationByToken(token);
	}
	return mem.getInvitationByToken(token);
}

export async function acceptInvitation(
	token: string,
	acceptingUser?: Pick<Profile, 'id' | 'email' | 'full_name'> | null
): Promise<OrganizationInvitation | null> {
	if (!isDemoInviteToken(token) && isSupabaseAdminConfigured()) {
		if (!acceptingUser) return null;
		const res = await pg.pgAcceptInvitation(token, acceptingUser);
		return res.ok ? res.invitation : null;
	}
	return mem.acceptInvitation(token);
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
	return mem.updateMemberRole(organizationId, userId, role);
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
	return mem.createRoleChangeRequest(params);
}

export async function resolveRoleChangeRequest(
	organizationId: string,
	requestId: string,
	approve: boolean,
	ctx?: RepoContext
): Promise<void> {
	if (usePgContext(ctx)) return;
	return mem.resolveRoleChangeRequest(organizationId, requestId, approve);
}

export async function reconnectChannel(
	organizationId: string,
	channelId: string,
	ctx?: RepoContext
): Promise<ConnectedChannel> {
	const db = resolveDbForOrg(organizationId, ctx);
	if (db) {
		return pg.pgReconnectChannel(db, organizationId, channelId);
	}
	return mem.reconnectChannel(organizationId, channelId);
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
	return mem.disconnectChannel(organizationId, channelId);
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
	return mem.updateWorkspaceInfo(params);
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
	return mem.updateOrganizationChannelSlots(organizationId, channelSlots);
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
	return mem.updateOrganizationZernioProfileId(organizationId, profileId);
}

export async function findChannelByExternalAccountId(
	externalAccountId: string
): Promise<ConnectedChannel | null> {
	if (!isMockExternalAccountId(externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgFindChannelByExternalAccountId(externalAccountId);
	}
	return mem.findChannelByExternalAccountId(externalAccountId);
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
	return mem.upsertConnectedChannel(params);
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
	if (mem.hasProcessedWebhookEvent(eventId)) return false;
	mem.markWebhookEventProcessed(eventId);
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
	mem.unmarkWebhookEventProcessed(eventId);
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
	return mem.ingestInboundWebhookMessage(params);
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
	return mem.ingestExternalEchoMessage(params);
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
	return mem.updateMessageDeliveryStatus(params);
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
	return mem.markChannelDisconnectedByExternalId(params);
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
	return mem.ensureAndResetDemoLead(organizationId, ownerUserId);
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
	return mem.syncDemoLeadStageFromAi(params);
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
	return mem.replyToPublicComment(params);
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
	return mem.resolvePublicComment(params);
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
	return mem.sendDmFromComment(params);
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
	return mem.replyToReview(params);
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
	return mem.getContentPostById(organizationId, postId);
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
	return mem.getAdCampaignById(organizationId, campaignId);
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
	return mem.createContentPost(params);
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
	return mem.updateContentPost(params);
}

export async function deleteContentPost(
	params: { organizationId: string; postId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteContentPost(db, params);
	}
	return mem.deleteContentPost(params);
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
	return mem.createAdCampaign(params);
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
	return mem.updateAdCampaignStatus(params);
}

export async function upsertSyncedContentPosts(
	organizationId: string,
	userId: string,
	posts: Array<{
		externalPostId: string;
		title: string;
		content: string;
		platform: 'instagram' | 'facebook';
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
	return mem.upsertSyncedContentPosts(organizationId, userId, posts);
}

export async function upsertSyncedAdCampaigns(
	organizationId: string,
	userId: string,
	campaigns: Array<{
		externalCampaignId: string;
		externalAccountId: string;
		adAccountId: string | null;
		name: string;
		platform: 'instagram' | 'facebook';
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
	return mem.upsertSyncedAdCampaigns(organizationId, userId, campaigns);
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
	return mem.updateContentPostByExternalId(params);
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
	return mem.updateAdCampaignStatusByExternalId(params);
}

export async function attributeConversationFromReferral(params: {
	externalAccountId: string;
	externalThreadId?: string;
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
}): Promise<boolean> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgAttributeConversationFromReferral(params);
	}
	return mem.attributeConversationFromReferral(params);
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
	return mem.getPublicCommentById(organizationId, commentId);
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
	return mem.getReviewById(organizationId, reviewId);
}

export async function deleteAdCampaign(
	params: { organizationId: string; campaignId: string },
	ctx?: RepoContext
): Promise<void> {
	const db = resolveDbForOrg(params.organizationId, ctx);
	if (db) {
		return pg.pgDeleteAdCampaign(db, params);
	}
	return mem.deleteAdCampaign(params);
}

export async function ingestInboundComment(params: {
	externalAccountId: string;
	externalCommentId: string;
	externalPostId?: string;
	platform: 'instagram' | 'facebook';
	authorName: string;
	authorHandle: string;
	body: string;
}): Promise<{ id: string; organizationId: string; deduplicated: boolean } | null> {
	if (!isMockExternalAccountId(params.externalAccountId) && isSupabaseAdminConfigured()) {
		return pg.pgIngestInboundComment(params);
	}
	return mem.ingestInboundComment(params);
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
	return mem.ingestInboundReview(params);
}

export async function upsertSyncedComments(
	organizationId: string,
	comments: Array<{
		externalCommentId: string;
		externalPostId: string;
		externalAccountId: string;
		platform: 'instagram' | 'facebook';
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
	return mem.upsertSyncedComments(organizationId, comments);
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
	return mem.upsertSyncedReviews(organizationId, reviews);
}
