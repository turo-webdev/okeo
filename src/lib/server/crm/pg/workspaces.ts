import { INCLUDED_AI_REPLIES_PER_CHANNEL } from '$lib/constants/plans';
import { buildOnboardingAiSeed, type OnboardingPayload } from '$lib/constants/onboarding';
import {
	syncUsagePeriodQuota,
	updateLatestUsagePeriodIncludedReplies
} from '$lib/server/ai/usage';
import {
	getUsageSummary,
	KB_DOCUMENTS_PER_CHANNEL,
	TRIAL_DAYS,
	TRIAL_INCLUDED_AI_REPLIES,
	TRIAL_KB_DOCUMENT_LIMIT
} from '$lib/server/billing/plans';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import { buildCanonicalOrgSlug, extractOrgPublicId, generateOrgPublicId } from '../org-slug';
import type { Database, Json } from '$lib/types/database.types';
import {
	hasMinRole,
	type AdCampaign,
	type AiSettings,
	type ConnectedChannel,
	type Contact,
	type ContactIdentity,
	type ContactNote,
	type ContentPost,
	type Conversation,
	type Deal,
	type KnowledgeDocument,
	type Message,
	type OnboardingProfile,
	type Organization,
	type OrganizationInvitation,
	type OrganizationMember,
	type OrgRole,
	type OrgUsagePeriod,
	type Pipeline,
	type PipelineStage,
	type Platform,
	type Profile,
	type PublicComment,
	type Review,
	type RoleChangeRequest,
	type TimelineEvent
} from '$lib/types/domain';
import {
	buildProfileNameMap,
	buildTimelineEvents,
	hashTokenSha256,
	isUuid,
	mapAdCampaign,
	mapAiSettings,
	mapChannel,
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapIdentity,
	mapInvitationRow,
	mapKnowledgeDoc,
	mapMemberRow,
	mapMessage,
	mapNoteRow,
	mapOrganization,
	mapProfile,
	mapPublicComment,
	mapReview,
	mapStage,
	mapUsagePeriod,
	requireAdminDb,
	unwrapSingle,
	type DbClient,
	type Tables
} from './shared';
import { pgAddKnowledgeDocument, pgBackfillKnowledgeDocumentEmbeddings } from './knowledge';
import { chunkKnowledgeText } from '$lib/server/ai/rag';

export async function pgGetOrganizationBySlug(
	supabase: DbClient,
	slug: string
): Promise<Organization | null> {
	const { data, error } = await supabase
		.from('organizations')
		.select('*')
		.eq('slug', slug)
		.maybeSingle();
	if (!error && data) return mapOrganization(data);

	const pubId = extractOrgPublicId(slug);
	if (!pubId) return null;
	const { data: byPublicId, error: pubErr } = await supabase
		.from('organizations')
		.select('*')
		.eq('public_id', pubId)
		.maybeSingle();
	if (pubErr || !byPublicId) return null;
	return mapOrganization(byPublicId);
}

export async function pgGetOrganizationById(
	supabase: DbClient,
	organizationId: string
): Promise<Organization | null> {
	if (!isUuid(organizationId)) return null;
	const { data, error } = await supabase
		.from('organizations')
		.select('*')
		.eq('id', organizationId)
		.maybeSingle();
	if (error || !data) return null;
	return mapOrganization(data);
}

export async function pgListUserOrganizations(
	supabase: DbClient,
	userId: string
): Promise<Array<Organization & { role: OrgRole }>> {
	if (!isUuid(userId)) return [];
	const { data: memberships, error } = await supabase
		.from('organization_members')
		.select('role, organizations(*)')
		.eq('user_id', userId);
	if (error || !memberships || memberships.length === 0) return [];

	const items: Array<Organization & { role: OrgRole }> = [];
	for (const row of memberships) {
		const orgRow = unwrapSingle(row.organizations);
		if (!orgRow) continue;
		items.push({
			...mapOrganization(orgRow),
			role: row.role as OrgRole
		});
	}
	return items.sort(
		(a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
	);
}

export async function pgGetMembership(
	supabase: DbClient,
	organizationId: string,
	userId: string
): Promise<OrganizationMember | null> {
	if (!isUuid(organizationId) || !isUuid(userId)) return null;
	const { data: memberRow, error } = await supabase
		.from('organization_members')
		.select('organization_id, user_id, role, created_at, profiles(*)')
		.eq('organization_id', organizationId)
		.eq('user_id', userId)
		.maybeSingle();
	if (error || !memberRow) return null;

	return mapMemberRow(memberRow);
}

export async function pgRequireOrgMembership(
	supabase: DbClient,
	organizationId: string,
	userId: string,
	minRole: OrgRole = 'viewer'
): Promise<{ org: Organization; member: OrganizationMember; effectiveRole: OrgRole }> {
	if (!isUuid(organizationId)) {
		throw new Error('Organización no encontrada');
	}
	if (!isUuid(userId)) {
		throw new Error('No perteneces a este workspace');
	}

	const { data: row, error } = await supabase
		.from('organization_members')
		.select('organization_id, user_id, role, created_at, organizations(*), profiles(*)')
		.eq('organization_id', organizationId)
		.eq('user_id', userId)
		.maybeSingle();

	const orgRow = !error && row ? unwrapSingle(row.organizations) : null;
	if (!row || !orgRow) {
		const orgCheck = await pgGetOrganizationById(supabase, organizationId);
		if (!orgCheck) {
			throw new Error('Organización no encontrada');
		}
		throw new Error('No perteneces a este workspace');
	}

	const org = mapOrganization(orgRow);
	const member = mapMemberRow(row);
	// En sesiones Supabase reales nunca se permite override con demoRole.
	const effectiveRole = member.role;
	if (!hasMinRole(effectiveRole, minRole)) {
		throw new Error(`Permisos insuficientes (requiere rol ${minRole})`);
	}
	return { org, member, effectiveRole };
}

export async function pgGetWorkspaceAccessBySlug(
	supabase: DbClient,
	slug: string,
	userId: string
): Promise<
	| { authorized: true; org: Organization; role: OrgRole }
	| { authorized: false; deniedOrgName: string }
> {
	if (!isUuid(userId)) {
		return { authorized: false, deniedOrgName: slug };
	}

	const { data, error } = await supabase
		.from('organization_members')
		.select('role, organizations!inner(*)')
		.eq('user_id', userId)
		.eq('organizations.slug', slug)
		.maybeSingle();

	let row = !error ? data : null;
	let orgRow = row ? unwrapSingle(row.organizations) : null;

	if (!row || !orgRow) {
		const pubId = extractOrgPublicId(slug);
		if (pubId) {
			const { data: pubData, error: pubErr } = await supabase
				.from('organization_members')
				.select('role, organizations!inner(*)')
				.eq('user_id', userId)
				.eq('organizations.public_id', pubId)
				.maybeSingle();
			if (!pubErr && pubData) {
				row = pubData;
				orgRow = unwrapSingle(pubData.organizations);
			}
		}
	}

	if (!row || !orgRow) {
		return { authorized: false, deniedOrgName: slug };
	}

	return {
		authorized: true,
		org: mapOrganization(orgRow),
		role: row.role as OrgRole
	};
}

export async function pgListWorkspaceMembers(
	supabase: DbClient,
	organizationId: string
): Promise<OrganizationMember[]> {
	if (!isUuid(organizationId)) return [];
	const { data } = await supabase
		.from('organization_members')
		.select('organization_id, user_id, role, created_at, profiles(*)')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: true });
	return (data ?? []).map(mapMemberRow);
}

export async function pgListWorkspaceChannels(
	supabase: DbClient,
	organizationId: string
): Promise<ConnectedChannel[]> {
	if (!isUuid(organizationId)) return [];
	const { data } = await supabase
		.from('connected_channels')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: true });
	return (data ?? []).map(mapChannel);
}

export async function pgGetLatestUsagePeriod(
	supabase: DbClient,
	organizationId: string
): Promise<OrgUsagePeriod | null> {
	if (!isUuid(organizationId)) return null;
	const { data } = await supabase
		.from('org_usage_periods')
		.select('*')
		.eq('organization_id', organizationId)
		.order('period_start', { ascending: false })
		.limit(1)
		.maybeSingle();
	return data ? mapUsagePeriod(data) : null;
}

export async function pgCountOpenConversations(
	supabase: DbClient,
	organizationId: string
): Promise<number> {
	if (!isUuid(organizationId)) return 0;
	const { count, error } = await supabase
		.from('conversations')
		.select('id', { count: 'exact', head: true })
		.eq('organization_id', organizationId)
		.neq('status', 'closed');
	if (error) return 0;
	return count ?? 0;
}

export async function pgGetSettingsPageData(
	supabase: DbClient,
	org: Organization,
	membersPromise: Promise<OrganizationMember[]>,
	channelsPromise: Promise<ConnectedChannel[]>,
	usagePeriodPromise: Promise<OrgUsagePeriod | null>
) {
	const [members, channels, usagePeriod, invitesRes] = await Promise.all([
		membersPromise,
		channelsPromise,
		usagePeriodPromise,
		supabase
			.from('organization_invitations')
			.select('*')
			.eq('organization_id', org.id)
			.order('created_at', { ascending: false })
	]);

	const profileNames = buildProfileNameMap(members);
	const invitations = (invitesRes.data ?? []).map((inv) =>
		mapInvitationRow(inv, org, profileNames)
	);
	const activeChannelsCount = channels.filter((c) => c.status === 'active').length;
	const usageSummary = usagePeriod ? getUsageSummary(org, usagePeriod, activeChannelsCount) : null;

	return {
		members,
		channels,
		invitations,
		roleChangeRequests: [] as RoleChangeRequest[],
		usageSummary
	};
}

export async function pgGetWorkspaceSnapshot(
	supabase: DbClient,
	organizationId: string,
	knownOrg?: Organization
) {
	if (!isUuid(organizationId)) return null;

	const org = knownOrg ?? (await pgGetOrganizationById(supabase, organizationId));
	if (!org) return null;

	const [
		members,
		channels,
		contactsRes,
		identitiesRes,
		notesRes,
		convsRes,
		msgsRes,
		pipelinesRes,
		stagesRes,
		dealsRes,
		aiRes,
		kbRes,
		usageRes,
		invitesRes,
		postsRes,
		campaignsRes,
		commentsRes,
		reviewsRes
	] = await Promise.all([
		pgListWorkspaceMembers(supabase, organizationId),
		pgListWorkspaceChannels(supabase, organizationId),
		supabase
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase.from('contact_identities').select('*').eq('organization_id', organizationId),
		supabase
			.from('contact_notes')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase
			.from('conversations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('last_message_at', { ascending: false })
			.limit(50),
		supabase
			.from('messages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.order('id', { ascending: false })
			.limit(100),
		supabase
			.from('pipelines')
			.select('*')
			.eq('organization_id', organizationId)
			.eq('is_default', true)
			.maybeSingle(),
		supabase
			.from('pipeline_stages')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		supabase
			.from('deals')
			.select('*')
			.eq('organization_id', organizationId)
			.order('position', { ascending: true }),
		supabase
			.from('ai_settings')
			.select('*')
			.eq('organization_id', organizationId)
			.maybeSingle(),
		supabase
			.from('knowledge_documents')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		pgGetLatestUsagePeriod(supabase, organizationId),
		supabase
			.from('organization_invitations')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase
			.from('content_posts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('ad_campaigns')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('public_comments')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50),
		supabase
			.from('reviews')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false })
			.limit(50)
	]);

	const profileNames = buildProfileNameMap(members);
	const contacts: Contact[] = (contactsRes.data ?? []).map(mapContact);
	const identities: ContactIdentity[] = (identitiesRes.data ?? []).map(mapIdentity);
	const notes: ContactNote[] = (notesRes.data ?? []).map((n) => mapNoteRow(n, profileNames));
	const conversations: Conversation[] = (convsRes.data ?? []).map(mapConversation);
	const messages: Message[] = [...(msgsRes.data ?? [])].reverse().map(mapMessage);
	const pipeline: Pipeline | null = pipelinesRes.data
		? {
				id: pipelinesRes.data.id,
				organization_id: pipelinesRes.data.organization_id,
				name: pipelinesRes.data.name,
				is_default: pipelinesRes.data.is_default,
				created_at: pipelinesRes.data.created_at
			}
		: null;
	const stages: PipelineStage[] = (stagesRes.data ?? []).map(mapStage);
	const deals: Deal[] = (dealsRes.data ?? []).map(mapDeal);
	const aiSettings: AiSettings | null = aiRes.data ? mapAiSettings(aiRes.data) : null;
	const knowledgeDocuments: KnowledgeDocument[] = (kbRes.data ?? []).map(mapKnowledgeDoc);
	const usagePeriod: OrgUsagePeriod | null = usageRes;
	const invitations: OrganizationInvitation[] = (invitesRes.data ?? []).map((inv) =>
		mapInvitationRow(inv, org, profileNames)
	);
	const contentPosts: ContentPost[] = (postsRes.data ?? []).map(mapContentPost);
	const adCampaigns: AdCampaign[] = (campaignsRes.data ?? []).map(mapAdCampaign);
	const publicComments: PublicComment[] = (commentsRes.data ?? []).map(mapPublicComment);
	const reviews: Review[] = (reviewsRes.data ?? []).map(mapReview);
	const roleChangeRequests: RoleChangeRequest[] = [];
	const timelineEvents: TimelineEvent[] = buildTimelineEvents(organizationId, conversations, deals);
	const activeChannelsCount = channels.filter((c) => c.status === 'active').length;
	const usageSummary = usagePeriod ? getUsageSummary(org, usagePeriod, activeChannelsCount) : null;

	return {
		org,
		members,
		channels,
		contacts,
		identities,
		notes,
		conversations,
		messages,
		pipeline,
		stages,
		deals,
		aiSettings,
		knowledgeDocuments,
		usagePeriod,
		usageSummary,
		invitations,
		roleChangeRequests,
		timelineEvents,
		contentPosts,
		adCampaigns,
		publicComments,
		reviews
	};
}

export async function pgCreateWorkspace(params: {
	userId: string;
	userEmail?: string;
	userName?: string;
	ownerWhatsapp?: string;
	name: string;
	platform: Platform;
	desiredChannelSlots?: number;
	industry: string;
	currency?: 'MXN' | 'USD';
	language: 'es' | 'en';
	autoReplyEnabled: boolean;
	tone?: AiSettings['tone'];
	handoffRules?: string;
	businessContext?: string;
	initialKnowledge: string;
	initialKnowledgeTitle?: string;
	onboardingProfile?: OnboardingProfile;
	deferExternalCalls?: boolean;
	onBackgroundTask?: (task: Promise<unknown>) => void;
}): Promise<Organization> {
	const admin = requireAdminDb();
	if (!isUuid(params.userId)) {
		throw new Error('Se requiere una sesión autenticada válida para crear el workspace.');
	}

	const profileUpsertPromise = admin.from('profiles').upsert(
		{
			id: params.userId,
			email: params.userEmail ?? '',
			full_name: params.userName || params.userEmail?.split('@')[0] || 'Usuario',
			...(params.ownerWhatsapp ? { whatsapp_phone: params.ownerWhatsapp } : {})
		},
		{ onConflict: 'id', ignoreDuplicates: !params.ownerWhatsapp }
	);

	const profileId = params.deferExternalCalls
		? null
		: (await getChannelProvider().createProfile(params.name)).profileId;
	const nowIso = new Date().toISOString();
	const trialEnd = new Date(Date.now() + TRIAL_DAYS * 86400_000).toISOString();
	const initialSlots = Math.max(1, Math.min(50, Math.round(params.desiredChannelSlots ?? 1)));

	let orgRow: Tables['organizations']['Row'] | null = null;
	let lastError: string | undefined;
	for (let attempt = 0; attempt < 5; attempt++) {
		const publicId = generateOrgPublicId();
		const slug = buildCanonicalOrgSlug(params.name, publicId);
		const { data, error: orgError } = await admin
			.from('organizations')
			.insert({
				public_id: publicId,
				name: params.name,
				slug,
				industry: params.industry || 'Servicios profesionales',
				language: params.language,
				currency: params.currency ?? 'MXN',
				zernio_profile_id: profileId,
				subscription_status: 'trialing',
				billing_mode: 'trial',
				channel_slots: initialSlots,
				included_ai_replies_per_channel: INCLUDED_AI_REPLIES_PER_CHANNEL,
				ai_overage_enabled: false,
				kb_document_limit: TRIAL_KB_DOCUMENT_LIMIT,
				trial_ends_at: trialEnd,
				current_period_start: nowIso,
				current_period_end: trialEnd,
				...(params.onboardingProfile
					? {
							onboarding_profile:
								params.onboardingProfile as unknown as NonNullable<Json>
						}
					: {})
			})
			.select('*')
			.single();

		if (!orgError && data) {
			orgRow = data;
			break;
		}
		lastError = orgError?.message;
		if (orgError?.code !== '23505') {
			break;
		}
	}

	if (!orgRow) {
		throw new Error(lastError ?? 'No se pudo crear el workspace en Supabase');
	}

	await profileUpsertPromise;

	const initialContent = params.initialKnowledge.trim();
	const kbTitle = params.initialKnowledgeTitle?.trim() || 'Contexto inicial del negocio';
	const shouldDeferKb = Boolean(params.deferExternalCalls && initialContent);

	const [, pipRes, , , deferredDocRes] = await Promise.all([
		admin.from('organization_members').insert({
			organization_id: orgRow.id,
			user_id: params.userId,
			role: 'owner'
		}),
		admin
			.from('pipelines')
			.insert({
				organization_id: orgRow.id,
				name: 'Pipeline principal',
				is_default: true
			})
			.select('*')
			.single(),
		admin.from('ai_settings').insert({
			organization_id: orgRow.id,
			enabled: true,
			auto_reply_enabled: params.autoReplyEnabled,
			auto_qualify_enabled: true,
			handle_inbound_audio: 'transcribe_and_reply',
			business_context:
				params.businessContext ||
				params.initialKnowledge ||
				`${params.name} — ${params.industry}`,
			tone: params.tone ?? 'professional',
			handoff_rules:
				params.handoffRules || 'Pida ayuda, solicite descuentos o falte información.',
			max_ai_replies_per_thread: 10,
			bot_goal: params.onboardingProfile?.bot_goal ?? 'quote_and_sell',
			offer_type: params.onboardingProfile?.offer_type ?? 'services',
			auto_resume_after_hours: 24,
			auto_resume_after_human_hours: null
		}),
		syncUsagePeriodQuota({
			organizationId: orgRow.id,
			periodStart: nowIso,
			periodEnd: trialEnd,
			includedAiReplies: TRIAL_INCLUDED_AI_REPLIES
		}),
		shouldDeferKb
			? admin
					.from('knowledge_documents')
					.insert({
						organization_id: orgRow.id,
						title: kbTitle,
						subtitle: 'Texto',
						source_type: 'text',
						content_preview: initialContent,
						embedding_model: 'gemini-embedding-001',
						status: 'ready'
					})
					.select('id')
					.single()
			: Promise.resolve({ data: null, error: null })
	]);

	if (pipRes.error || !pipRes.data) {
		throw new Error(pipRes.error?.message ?? 'No se pudo inicializar el pipeline');
	}
	const pipRow = pipRes.data;

	const chunkRows =
		shouldDeferKb && deferredDocRes.data
			? chunkKnowledgeText(initialContent, 1200, 150).map((chunk) => ({
					organization_id: orgRow.id,
					document_id: deferredDocRes.data.id,
					content: chunk
				}))
			: [];

	await Promise.all([
		admin.from('pipeline_stages').insert([
			{
				organization_id: orgRow.id,
				pipeline_id: pipRow.id,
				name: 'Nuevos',
				slug: 'new',
				color: '#A4A59D',
				position: 1000,
				is_terminal: false,
				ai_qualification_hint: 'Al escribir por primera vez.'
			},
			{
				organization_id: orgRow.id,
				pipeline_id: pipRow.id,
				name: 'En conversación',
				slug: 'in_conversation',
				color: '#0099FF',
				position: 2000,
				is_terminal: false,
				ai_qualification_hint: 'Al identificar una necesidad.'
			},
			{
				organization_id: orgRow.id,
				pipeline_id: pipRow.id,
				name: 'Propuesta enviada',
				slug: 'proposal_sent',
				color: '#7954A8',
				position: 3000,
				is_terminal: false,
				ai_qualification_hint: 'Al recibir alcance y precio.'
			},
			{
				organization_id: orgRow.id,
				pipeline_id: pipRow.id,
				name: 'Ganado',
				slug: 'won',
				color: '#41863D',
				position: 4000,
				is_terminal: true,
				ai_qualification_hint: 'Solo tu equipo marca Ganado.'
			}
		]),
		chunkRows.length > 0 ? admin.from('knowledge_chunks').insert(chunkRows) : Promise.resolve()
	]);

	if (shouldDeferKb && deferredDocRes.data && params.onBackgroundTask) {
		params.onBackgroundTask(
			pgBackfillKnowledgeDocumentEmbeddings(
				admin,
				orgRow.id,
				deferredDocRes.data.id,
				initialContent
			)
		);
	}

	if (!shouldDeferKb && initialContent) {
		try {
			await pgAddKnowledgeDocument(admin, {
				organizationId: orgRow.id,
				sourceType: 'text',
				title: kbTitle,
				question: '',
				answer: '',
				content: initialContent,
				url: ''
			});
		} catch {
			const { data: docRow } = await admin
				.from('knowledge_documents')
				.insert({
					organization_id: orgRow.id,
					title: kbTitle,
					subtitle: 'Texto',
					source_type: 'text',
					content_preview: initialContent,
					embedding_model: 'gemini-embedding-001',
					status: 'ready'
				})
				.select('id')
				.single();
			if (docRow) {
				await admin.from('knowledge_chunks').insert({
					organization_id: orgRow.id,
					document_id: docRow.id,
					content: initialContent
				});
			}
		}
	}

	return mapOrganization(orgRow);
}

export async function pgUpsertOnboardingWorkspace(params: {
	userId: string;
	payload: OnboardingPayload;
	onBackgroundTask?: (task: Promise<unknown>) => void;
}): Promise<Organization> {
	const admin = requireAdminDb();
	if (!isUuid(params.userId)) {
		throw new Error('Se requiere una sesión autenticada válida.');
	}

	const seed = buildOnboardingAiSeed(params.payload);
	const slots = Math.max(1, Math.min(50, params.payload.selectedPlatforms.length));

	if (params.payload.existingOrgId && isUuid(params.payload.existingOrgId)) {
		const { data: membership } = await admin
			.from('organization_members')
			.select('role')
			.eq('organization_id', params.payload.existingOrgId)
			.eq('user_id', params.userId)
			.maybeSingle();

		if (membership && hasMinRole(membership.role as OrgRole, 'admin')) {
			const { data: existingOrg } = await admin
				.from('organizations')
				.select('id, onboarding_completed_at')
				.eq('id', params.payload.existingOrgId)
				.maybeSingle();

			if (existingOrg && !existingOrg.onboarding_completed_at) {
				const [, orgUpdateRes, , existingDocsRes] = await Promise.all([
					admin.from('profiles').upsert(
						{
							id: params.userId,
							email: params.payload.ownerEmail,
							full_name: params.payload.ownerName,
							whatsapp_phone: params.payload.ownerWhatsapp
						},
						{ onConflict: 'id' }
					),
					admin
						.from('organizations')
						.update({
							name: params.payload.businessName,
							industry: params.payload.industry,
							currency: params.payload.currency,
							language: params.payload.language,
							channel_slots: slots,
							onboarding_profile:
								seed.onboardingProfile as unknown as NonNullable<Json>
						})
						.eq('id', existingOrg.id)
						.select('*')
						.single(),
					admin
						.from('ai_settings')
						.update({
							auto_reply_enabled: params.payload.autoReplyEnabled,
							business_context: seed.businessContext,
							tone: params.payload.tone,
							handoff_rules: seed.handoffRules,
							bot_goal: params.payload.botGoal,
							offer_type: params.payload.offerType
						})
						.eq('organization_id', existingOrg.id),
					admin
						.from('knowledge_documents')
						.select('id')
						.eq('organization_id', existingOrg.id)
						.order('created_at', { ascending: true })
						.limit(1)
				]);

				const { data: updatedOrg, error: updErr } = orgUpdateRes;
				if (updErr || !updatedOrg) {
					throw new Error(updErr?.message ?? 'No se pudo actualizar tu workspace.');
				}

				const kbContent = seed.kbContent.trim();
				if (kbContent) {
					const existingDocId = existingDocsRes.data?.[0]?.id ?? null;
					const chunks = chunkKnowledgeText(kbContent, 1200, 150);
					let targetDocId = existingDocId;

					if (existingDocId) {
						await Promise.all([
							admin
								.from('knowledge_documents')
								.update({
									title: seed.kbTitle,
									content_preview: kbContent,
									status: 'ready',
									error_detail: null
								})
								.eq('id', existingDocId)
								.eq('organization_id', existingOrg.id),
							admin
								.from('knowledge_chunks')
								.delete()
								.eq('organization_id', existingOrg.id)
								.eq('document_id', existingDocId)
						]);
					} else {
						const { data: docRow } = await admin
							.from('knowledge_documents')
							.insert({
								organization_id: existingOrg.id,
								title: seed.kbTitle,
								subtitle: 'Texto',
								source_type: 'text',
								content_preview: kbContent,
								embedding_model: 'gemini-embedding-001',
								status: 'ready'
							})
							.select('id')
							.single();
						targetDocId = docRow?.id ?? null;
					}

					if (targetDocId && chunks.length > 0) {
						await admin.from('knowledge_chunks').insert(
							chunks.map((chunk) => ({
								organization_id: existingOrg.id,
								document_id: targetDocId,
								content: chunk
							}))
						);
						if (params.onBackgroundTask) {
							params.onBackgroundTask(
								pgBackfillKnowledgeDocumentEmbeddings(
									admin,
									existingOrg.id,
									targetDocId,
									kbContent
								)
							);
						}
					}
				}

				return mapOrganization(updatedOrg);
			}
		}
	}

	return pgCreateWorkspace({
		userId: params.userId,
		userEmail: params.payload.ownerEmail,
		userName: params.payload.ownerName,
		ownerWhatsapp: params.payload.ownerWhatsapp,
		name: params.payload.businessName,
		platform: params.payload.firstPlatform,
		desiredChannelSlots: slots,
		industry: params.payload.industry,
		currency: params.payload.currency,
		language: params.payload.language,
		autoReplyEnabled: params.payload.autoReplyEnabled,
		tone: params.payload.tone,
		handoffRules: seed.handoffRules,
		businessContext: seed.businessContext,
		initialKnowledge: seed.kbContent,
		initialKnowledgeTitle: seed.kbTitle,
		onboardingProfile: seed.onboardingProfile,
		deferExternalCalls: true,
		onBackgroundTask: params.onBackgroundTask
	});
}

export async function pgCreateInvitation(
	supabase: DbClient,
	params: {
		organizationId: string;
		email: string;
		role: Exclude<OrgRole, 'owner'>;
		invitedByUserId: string;
		invitedByName: string;
	}
): Promise<OrganizationInvitation> {
	const rawToken =
		crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
	const tokenHash = await hashTokenSha256(rawToken);
	const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();

	const [{ data: orgRow }, { data: invRow, error }] = await Promise.all([
		supabase.from('organizations').select('name, slug').eq('id', params.organizationId).single(),
		supabase
			.from('organization_invitations')
			.insert({
				organization_id: params.organizationId,
				email: params.email.toLowerCase(),
				role: params.role,
				token_hash: tokenHash,
				invited_by: params.invitedByUserId,
				status: 'pending',
				expires_at: expiresAt
			})
			.select('*')
			.single()
	]);

	if (error || !invRow) {
		throw new Error(error?.message ?? 'No se pudo crear la invitación');
	}

	return {
		id: invRow.id,
		organization_id: invRow.organization_id,
		organization_name: orgRow?.name ?? 'Workspace',
		organization_slug: orgRow?.slug ?? '',
		email: invRow.email,
		role: invRow.role as Exclude<OrgRole, 'owner'>,
		token_hash: invRow.token_hash,
		demo_token: rawToken,
		invited_by_name: params.invitedByName,
		status: invRow.status as OrganizationInvitation['status'],
		expires_at: invRow.expires_at,
		accepted_at: invRow.accepted_at,
		created_at: invRow.created_at
	};
}

export async function pgRevokeInvitation(
	supabase: DbClient,
	organizationId: string,
	invitationId: string
): Promise<void> {
	await supabase
		.from('organization_invitations')
		.update({ status: 'revoked' })
		.eq('id', invitationId)
		.eq('organization_id', organizationId);
}

export async function pgRefreshInvitationToken(
	supabase: DbClient,
	params: {
		organizationId: string;
		invitationId: string;
		invitedByName: string;
	}
): Promise<OrganizationInvitation> {
	if (!isUuid(params.invitationId)) {
		throw new Error('Invitación no encontrada');
	}

	const rawToken =
		crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
	const tokenHash = await hashTokenSha256(rawToken);
	const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();

	const [{ data: orgRow }, { data: invRow, error }] = await Promise.all([
		supabase.from('organizations').select('name, slug').eq('id', params.organizationId).single(),
		supabase
			.from('organization_invitations')
			.update({
				token_hash: tokenHash,
				expires_at: expiresAt
			})
			.eq('id', params.invitationId)
			.eq('organization_id', params.organizationId)
			.eq('status', 'pending')
			.select('*')
			.maybeSingle()
	]);

	if (error || !invRow) {
		throw new Error(error?.message ?? 'La invitación pendiente no existe o ya fue utilizada');
	}

	return {
		id: invRow.id,
		organization_id: invRow.organization_id,
		organization_name: orgRow?.name ?? 'Workspace',
		organization_slug: orgRow?.slug ?? '',
		email: invRow.email,
		role: invRow.role as Exclude<OrgRole, 'owner'>,
		token_hash: invRow.token_hash,
		demo_token: rawToken,
		invited_by_name: params.invitedByName,
		status: invRow.status as OrganizationInvitation['status'],
		expires_at: invRow.expires_at,
		accepted_at: invRow.accepted_at,
		created_at: invRow.created_at
	};
}

export async function pgGetInvitationByToken(
	rawToken: string
): Promise<OrganizationInvitation | null> {
	const admin = getSupabaseAdminClient();
	if (!admin || !rawToken) return null;

	const tokenHash = await hashTokenSha256(rawToken);
	const { data: inv, error } = await admin
		.from('organization_invitations')
		.select('*')
		.eq('token_hash', tokenHash)
		.maybeSingle();
	if (error || !inv) return null;

	const [{ data: orgRow }, { data: inviterRow }] = await Promise.all([
		admin.from('organizations').select('name, slug').eq('id', inv.organization_id).maybeSingle(),
		inv.invited_by
			? admin.from('profiles').select('full_name').eq('id', inv.invited_by).maybeSingle()
			: Promise.resolve({ data: null })
	]);

	const expired =
		inv.status === 'pending' && new Date(inv.expires_at).getTime() <= Date.now();

	return {
		id: inv.id,
		organization_id: inv.organization_id,
		organization_name: orgRow?.name ?? 'Workspace',
		organization_slug: orgRow?.slug ?? '',
		email: inv.email,
		role: inv.role as Exclude<OrgRole, 'owner'>,
		token_hash: inv.token_hash,
		demo_token: rawToken,
		invited_by_name: inviterRow?.full_name ?? 'Administrador',
		status: expired ? 'expired' : (inv.status as OrganizationInvitation['status']),
		expires_at: inv.expires_at,
		accepted_at: inv.accepted_at,
		created_at: inv.created_at
	};
}

export async function pgAcceptInvitation(
	rawToken: string,
	acceptingUser: { id: string; email: string; full_name?: string }
): Promise<{ ok: true; invitation: OrganizationInvitation } | { ok: false; error: string }> {
	const admin = getSupabaseAdminClient();
	if (!admin) return { ok: false, error: 'Supabase admin no configurado' };

	const inv = await pgGetInvitationByToken(rawToken);
	if (!inv || inv.status !== 'pending') {
		return { ok: false, error: 'La invitación ya no está disponible o expiró.' };
	}

	if (inv.email.trim().toLowerCase() !== acceptingUser.email.trim().toLowerCase()) {
		return {
			ok: false,
			error: `Esta invitación es para ${inv.email}, pero tu sesión es ${acceptingUser.email}.`
		};
	}

	await admin.from('profiles').upsert(
		{
			id: acceptingUser.id,
			email: acceptingUser.email,
			full_name: acceptingUser.full_name || acceptingUser.email.split('@')[0] || 'Usuario'
		},
		{ onConflict: 'id', ignoreDuplicates: true }
	);

	const { data: existingMember } = await admin
		.from('organization_members')
		.select('role')
		.eq('organization_id', inv.organization_id)
		.eq('user_id', acceptingUser.id)
		.maybeSingle();

	if (!existingMember) {
		const { error: memError } = await admin.from('organization_members').insert({
			organization_id: inv.organization_id,
			user_id: acceptingUser.id,
			role: inv.role
		});
		if (memError) {
			return { ok: false, error: memError.message };
		}
	}

	const nowIso = new Date().toISOString();
	await admin
		.from('organization_invitations')
		.update({ status: 'accepted', accepted_at: nowIso })
		.eq('id', inv.id);

	return {
		ok: true,
		invitation: {
			...inv,
			status: 'accepted',
			accepted_at: nowIso
		}
	};
}

export async function pgUpdateMemberRole(
	supabase: DbClient,
	organizationId: string,
	userId: string,
	role: OrgRole
): Promise<void> {
	const { data, error } = await supabase
		.from('organization_members')
		.update({ role })
		.eq('organization_id', organizationId)
		.eq('user_id', userId)
		.select('user_id')
		.maybeSingle();

	if (error) {
		throw new Error(error.message);
	}
	if (!data) {
		throw new Error('No tienes permiso para cambiar el rol de este miembro.');
	}
}

export async function pgUpdateWorkspaceInfo(
	supabase: DbClient,
	params: {
		organizationId: string;
		name: string;
		industry: string;
		currency: 'MXN' | 'USD';
		language: 'es' | 'en';
		timezone?: string;
	}
): Promise<Organization> {
	const { data: currentOrg, error: findErr } = await supabase
		.from('organizations')
		.select('public_id, slug')
		.eq('id', params.organizationId)
		.maybeSingle();
	if (findErr || !currentOrg) {
		throw new Error(findErr?.message ?? 'Organización no encontrada');
	}

	const nextSlug = buildCanonicalOrgSlug(params.name, currentOrg.public_id);
	const patch: {
		name: string;
		slug: string;
		industry: string;
		currency: 'MXN' | 'USD';
		language: 'es' | 'en';
		timezone?: string;
	} = {
		name: params.name,
		slug: nextSlug,
		industry: params.industry,
		currency: params.currency,
		language: params.language
	};
	if (params.timezone) {
		patch.timezone = params.timezone;
	}
	const { data, error } = await supabase
		.from('organizations')
		.update(patch)
		.eq('id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Organización no encontrada');
	return mapOrganization(data);
}

export async function pgUpdateOrganizationChannelSlots(
	organizationId: string,
	channelSlots: number
): Promise<Organization> {
	const admin = requireAdminDb();
	const { data: orgRow, error } = await admin
		.from('organizations')
		.update({
			billing_mode: 'per_channel',
			subscription_status: 'active',
			channel_slots: channelSlots,
			kb_document_limit: channelSlots * KB_DOCUMENTS_PER_CHANNEL
		})
		.eq('id', organizationId)
		.select('*')
		.single();
	if (error || !orgRow) throw new Error(error?.message ?? 'Organización no encontrada');

	await updateLatestUsagePeriodIncludedReplies({
		organizationId,
		includedAiReplies: channelSlots * orgRow.included_ai_replies_per_channel
	});

	return mapOrganization(orgRow);
}

export async function pgUpdateOrganizationZernioProfileId(
	organizationId: string,
	profileId: string
): Promise<void> {
	const admin = requireAdminDb();
	await admin
		.from('organizations')
		.update({ zernio_profile_id: profileId })
		.eq('id', organizationId);
}

export async function pgUpdateUserProfile(
	supabase: DbClient,
	userId: string,
	patch: { fullName?: string; avatarUrl?: string | null }
): Promise<Profile> {
	const updateFields: { full_name?: string; avatar_url?: string | null } = {};
	if (patch.fullName !== undefined) updateFields.full_name = patch.fullName.trim();
	if (patch.avatarUrl !== undefined) updateFields.avatar_url = patch.avatarUrl;

	const { data, error } = await supabase
		.from('profiles')
		.update(updateFields)
		.eq('id', userId)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo actualizar el perfil');
	}
	return mapProfile(data);
}
