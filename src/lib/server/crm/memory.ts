import { INCLUDED_AI_REPLIES_PER_CHANNEL } from '$lib/constants/plans';
import { buildOnboardingAiSeed, type OnboardingPayload } from '$lib/constants/onboarding';
import type { KnowledgeUploadedFile } from '$lib/server/ai/knowledge-ingest';
import { getUsageSummary, TRIAL_DAYS, TRIAL_INCLUDED_AI_REPLIES, TRIAL_KB_DOCUMENT_LIMIT } from '$lib/server/billing/plans';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { buildCanonicalOrgSlug, extractOrgPublicId, generateOrgPublicId } from './org-slug';
import { validateSafeExternalUrl } from '$lib/server/ai/rag';
import { buildContentMediaUrl } from '$lib/server/storage';
import { createInitialSeedState, type SeedState } from './seed';
import {
	hasMinRole,
	DEFAULT_DM_REPLY_VARIATIONS,
	type AdCampaign,
	type AdCampaignObjective,
	type AdCampaignPlatform,
	type AdCapiDestination,
	type AdConversionEvent,
	type AdSalesSource,
	type AdTrackingSite,
	type AdsPlatform,
	type AiMode,
	type AiSettings,
	type AttributionData,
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
	type Pipeline,
	type PipelineStage,
	type Platform,
	type Profile,
	type PublicComment,
	type Review,
	type RoleChangeRequest,
	type SalesSourceType,
	type TimelineEvent,
	type TrackingSiteMode,
	type WorkspaceEvent
} from '$lib/types/domain';
import { mergeAttributionData } from '$lib/server/ads/attribution';

const globalKey = '__okeo_seed_state_v1__';
const globalStore = globalThis as unknown as Record<string, SeedState | undefined>;

function getState(): SeedState {
	if (!globalStore[globalKey]) {
		globalStore[globalKey] = createInitialSeedState();
	}
	return globalStore[globalKey]!;
}

export function getDemoUser(): Profile {
	return getState().profiles[0];
}

export function getOrganizationBySlug(slug: string): Organization | null {
	const orgs = getState().organizations;
	const exact = orgs.find((o) => o.slug === slug);
	if (exact) return exact;
	const pubId = extractOrgPublicId(slug);
	if (!pubId) return null;
	return orgs.find((o) => o.public_id === pubId) ?? null;
}

export function getOrganizationById(organizationId: string): Organization | null {
	return getState().organizations.find((o) => o.id === organizationId) ?? null;
}

export function listUserOrganizations(userId: string): Array<Organization & { role: OrgRole }> {
	const s = getState();
	return s.members
		.filter((m) => m.user_id === userId)
		.map((m) => {
			const org = s.organizations.find((o) => o.id === m.organization_id);
			return org ? { ...org, role: m.role } : null;
		})
		.filter((x): x is Organization & { role: OrgRole } => Boolean(x));
}

export function getMembership(organizationId: string, userId: string): OrganizationMember | null {
	return (
		getState().members.find(
			(m) => m.organization_id === organizationId && m.user_id === userId
		) ?? null
	);
}

export function requireOrgMembership(
	organizationId: string,
	userId: string,
	minRole: OrgRole = 'viewer',
	overrideRole?: OrgRole
): { org: Organization; member: OrganizationMember; effectiveRole: OrgRole } {
	const org = getOrganizationById(organizationId);
	if (!org) {
		throw new Error('Organización no encontrada');
	}
	const member = getMembership(organizationId, userId);
	if (!member) {
		throw new Error('No perteneces a este workspace');
	}
	const effectiveRole = overrideRole ?? member.role;
	if (!hasMinRole(effectiveRole, minRole)) {
		throw new Error(`Permisos insuficientes (requiere rol ${minRole})`);
	}
	return { org, member, effectiveRole };
}

export function getWorkspaceSnapshot(organizationId: string) {
	const s = getState();
	const org = getOrganizationById(organizationId);
	if (!org) return null;

	const members = s.members.filter((m) => m.organization_id === organizationId);
	const channels = s.channels.filter((c) => c.organization_id === organizationId);
	const contacts = s.contacts.filter((c) => c.organization_id === organizationId);
	const identities = s.identities.filter((i) => i.organization_id === organizationId);
	const notes = s.notes.filter((n) => n.organization_id === organizationId);
	const conversations = s.conversations
		.filter((c) => c.organization_id === organizationId)
		.sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
	const messages = s.messages.filter((m) => m.organization_id === organizationId);
	const pipeline = s.pipelines.find((p) => p.organization_id === organizationId && p.is_default) ?? null;
	const stages = s.stages
		.filter((st) => st.organization_id === organizationId)
		.sort((a, b) => a.position - b.position);
	const deals = s.deals
		.filter((d) => d.organization_id === organizationId)
		.sort((a, b) => a.position - b.position);
	const aiSettings = s.aiSettings.find((a) => a.organization_id === organizationId) ?? null;
	const knowledgeDocuments = s.knowledgeDocuments.filter((k) => k.organization_id === organizationId);
	const workspaceEvents = s.workspaceEvents
		.filter((ev) => ev.organization_id === organizationId)
		.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
	const usagePeriod = s.usagePeriods.find((u) => u.organization_id === organizationId) ?? null;
	const invitations = s.invitations.filter((inv) => inv.organization_id === organizationId);
	const roleChangeRequests = s.roleChangeRequests.filter(
		(r) => r.organization_id === organizationId && r.status === 'pending'
	);
	const timelineEvents = s.timelineEvents.filter((e) => e.organization_id === organizationId);
	const contentPosts = s.contentPosts
		.filter((p) => p.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	const adCampaigns = s.adCampaigns
		.filter((c) => c.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	const publicComments = s.publicComments
		.filter((c) => c.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	const reviews = s.reviews
		.filter((r) => r.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	const commentAutomations = s.commentAutomations
		.filter((ca) => ca.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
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
		workspaceEvents,
		commentAutomations,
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

export async function createWorkspace(params: {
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
}): Promise<Organization> {
	const s = getState();
	const user = s.profiles.find((p) => p.id === params.userId) ?? s.profiles[0];
	let publicId = generateOrgPublicId();
	while (s.organizations.some((o) => o.public_id === publicId)) {
		publicId = generateOrgPublicId();
	}
	const slug = buildCanonicalOrgSlug(params.name, publicId);

	const { profileId } = await getChannelProvider().createProfile(params.name);
	const nowIso = new Date().toISOString();
	const trialEnd = new Date(Date.now() + TRIAL_DAYS * 86400_000).toISOString();
	const orgId = `org_${slug}_${Date.now()}`;
	const initialSlots = Math.max(1, Math.min(50, Math.round(params.desiredChannelSlots ?? 1)));

	const org: Organization = {
		id: orgId,
		public_id: publicId,
		name: params.name,
		slug,
		industry: params.industry || 'Servicios profesionales',
		language: params.language,
		currency: 'MXN',
		timezone: 'America/Mexico_City',
		zernio_profile_id: profileId,
		subscription_status: 'trialing',
		billing_mode: 'trial',
		stripe_customer_id: null,
		stripe_subscription_id: null,
		stripe_channel_item_id: null,
		stripe_ai_overage_item_id: null,
		channel_slots: initialSlots,
		included_ai_replies_per_channel: INCLUDED_AI_REPLIES_PER_CHANNEL,
		ai_overage_enabled: false,
		kb_document_limit: TRIAL_KB_DOCUMENT_LIMIT,
		trial_ends_at: trialEnd,
		current_period_start: nowIso,
		current_period_end: trialEnd,
		onboarding_completed_at: null,
		onboarding_profile: {},
		created_at: nowIso
	};

	s.organizations.push(org);
	s.members.push({
		organization_id: orgId,
		user_id: user.id,
		role: 'owner',
		profile: user,
		created_at: nowIso
	});

	const platformLabels: Record<Platform, { name: string; handle: string }> = {
		whatsapp: { name: 'WhatsApp', handle: '+52 55 0101 0202' },
		instagram: { name: 'Instagram', handle: `@${slug}` },
		facebook: { name: 'Messenger', handle: params.name },
		googlebusiness: { name: 'Google Business', handle: params.name },
		tiktok: { name: 'TikTok', handle: `@${slug}` },
		youtube: { name: 'YouTube', handle: params.name },
		linkedin: { name: 'LinkedIn', handle: params.name },
		metaads: { name: 'Meta Ads', handle: params.name },
		googleads: { name: 'Google Ads', handle: params.name },
		tiktokads: { name: 'TikTok Ads', handle: params.name }
	};

	s.channels.push({
		id: `ch_${slug}_${params.platform}`,
		organization_id: orgId,
		provider: 'zernio',
		platform: params.platform,
		external_account_id: `acc_mock_${slug}_${params.platform}`,
		display_name: platformLabels[params.platform].name,
		handle_or_phone: platformLabels[params.platform].handle,
		status: 'active',
		metadata: {},
		created_at: nowIso,
		updated_at: nowIso
	});

	const pipId = `pip_${slug}`;
	s.pipelines.push({
		id: pipId,
		organization_id: orgId,
		name: 'Pipeline principal',
		is_default: true,
		created_at: nowIso
	});

	s.stages.push(
		{
			id: `stg_${slug}_new`,
			organization_id: orgId,
			pipeline_id: pipId,
			name: 'Nuevos',
			slug: 'new',
			color: '#A4A59D',
			position: 1000,
			is_terminal: false,
			ai_qualification_hint: 'Al escribir por primera vez.',
			created_at: nowIso
		},
		{
			id: `stg_${slug}_conv`,
			organization_id: orgId,
			pipeline_id: pipId,
			name: 'En conversación',
			slug: 'in_conversation',
			color: '#0099FF',
			position: 2000,
			is_terminal: false,
			ai_qualification_hint: 'Al identificar una necesidad.',
			created_at: nowIso
		},
		{
			id: `stg_${slug}_prop`,
			organization_id: orgId,
			pipeline_id: pipId,
			name: 'Propuesta enviada',
			slug: 'proposal_sent',
			color: '#7954A8',
			position: 3000,
			is_terminal: false,
			ai_qualification_hint: 'Al recibir alcance y precio.',
			created_at: nowIso
		},
		{
			id: `stg_${slug}_won`,
			organization_id: orgId,
			pipeline_id: pipId,
			name: 'Ganado',
			slug: 'won',
			color: '#41863D',
			position: 4000,
			is_terminal: true,
			ai_qualification_hint: 'Solo tu equipo marca Ganado.',
			created_at: nowIso
		}
	);

	s.aiSettings.push({
		organization_id: orgId,
		enabled: true,
		auto_reply_enabled: params.autoReplyEnabled,
		auto_qualify_enabled: true,
		handle_inbound_audio: 'transcribe_and_reply',
		business_context: params.initialKnowledge || `${params.name} — ${params.industry}`,
		tone: 'professional',
		handoff_rules: 'Pida ayuda, solicite descuentos o falte información.',
		max_ai_replies_per_thread: 10,
		bot_goal: 'quote_and_sell',
		offer_type: 'services',
		primary_cta_url: '',
		handoff_message: '',
		auto_resume_after_hours: 24,
		auto_resume_after_human_hours: null,
		assistant_name: '',
		disclose_ai_identity: false,
		interactive_buttons_enabled: true,
		followup_enabled: false,
		followup_delay_hours: 6,
		followup_message: '',
		comment_ai_mode: 'copilot',
		comment_personality: 'friendly',
		comment_dm_handoff_enabled: true,
		comment_dm_reply_variations: [...DEFAULT_DM_REPLY_VARIATIONS],
		comment_auto_reply_positive: true,
		comment_auto_reply_playful: true,
		comment_negative_policy: 'empathy_to_dm',
		review_ai_mode: 'copilot',
		copywriter_style: 'conversational',
		copywriter_instructions: '',
		ads_focus_goal: 'messages',
		ads_instructions: '',
		updated_at: nowIso
	});

	if (params.initialKnowledge.trim()) {
		s.knowledgeDocuments.push({
			id: `kb_${slug}_1`,
			organization_id: orgId,
			title: 'Contexto inicial del negocio',
			subtitle: 'Texto',
			source_type: 'text',
			source_url: null,
			storage_path: null,
			content_preview: params.initialKnowledge.trim(),
			embedding_model: 'gemini-embedding-001',
			status: 'ready',
			error_detail: null,
			created_at: nowIso
		});
	}

	s.usagePeriods.push({
		id: s.usagePeriods.length + 1,
		organization_id: orgId,
		period_start: nowIso,
		period_end: trialEnd,
		included_ai_replies: TRIAL_INCLUDED_AI_REPLIES,
		used_ai_replies: 0,
		overage_ai_replies: 0,
		draft_count: 0,
		test_chat_count: 0,
		updated_at: nowIso
	});

	return org;
}

export async function upsertOnboardingWorkspace(params: {
	userId: string;
	payload: OnboardingPayload;
}): Promise<Organization> {
	const s = getState();
	const seed = buildOnboardingAiSeed(params.payload);
	const slots = Math.max(1, Math.min(50, params.payload.selectedPlatforms.length));

	if (params.payload.existingOrgId) {
		const existing = s.organizations.find((o) => o.id === params.payload.existingOrgId);
		if (existing && !existing.onboarding_completed_at) {
			existing.name = params.payload.businessName;
			existing.industry = params.payload.industry;
			existing.currency = params.payload.currency;
			existing.language = params.payload.language;
			existing.channel_slots = slots;
			existing.onboarding_profile = seed.onboardingProfile;
			return existing;
		}
	}

	const created = await createWorkspace({
		userId: params.userId,
		userEmail: params.payload.ownerEmail,
		userName: params.payload.ownerName,
		name: params.payload.businessName,
		platform: params.payload.firstPlatform,
		desiredChannelSlots: slots,
		industry: params.payload.industry,
		language: params.payload.language,
		autoReplyEnabled: params.payload.autoReplyEnabled,
		initialKnowledge: seed.kbContent
	});
	created.currency = params.payload.currency;
	created.onboarding_profile = seed.onboardingProfile;
	return created;
}

export function sendManualMessage(params: {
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
}): Message {
	const s = getState();
	const conv = s.conversations.find(
		(c) => c.id === params.conversationId && c.organization_id === params.organizationId
	);
	if (!conv) throw new Error('Conversación no encontrada en esta organización');

	const profile = s.profiles.find((p) => p.id === params.userId) ?? s.profiles[0];
	const nowIso = new Date().toISOString();
	const timeStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
	const finalStatus = params.status ?? 'delivered';
	const attachments = params.attachments ?? [];
	const firstAtt = attachments[0];
	const attLabel =
		firstAtt?.kind === 'image' ? 'Imagen' : firstAtt?.kind === 'audio' ? 'Audio' : 'Archivo';
	const previewText = params.body.trim()
		? `Tú: ${params.body.trim()}`
		: firstAtt
			? `Tú: [${attLabel}] ${firstAtt.file_name}`
			: 'Tú: [Mensaje]';

	if (params.retryMessageId) {
		const existing = s.messages.find(
			(m) =>
				m.id === params.retryMessageId &&
				m.conversation_id === conv.id &&
				m.organization_id === params.organizationId
		);
		if (existing) {
			existing.body = params.body;
			if (attachments.length > 0) existing.attachments = attachments;
			existing.external_message_id = params.externalMessageId ?? existing.external_message_id;
			existing.status = finalStatus;
			existing.error_code = finalStatus === 'failed' ? (params.errorCode ?? 'SEND_FAILED') : null;
			existing.error_detail = finalStatus === 'failed' ? (params.errorDetail ?? 'Error de envío') : null;
			existing.display_time = timeStr;
			conv.ai_paused = true;
			conv.ai_reply_count = 0;
			conv.needs_reply = false;
			conv.unread_count = 0;
			conv.last_message_preview = previewText;
			conv.last_message_at = nowIso;
			conv.display_time = timeStr;
			return existing;
		}
	}

	const msg: Message = {
		id: s.nextMessageId++,
		organization_id: params.organizationId,
		conversation_id: conv.id,
		channel_id: conv.channel_id,
		external_message_id: params.externalMessageId ?? `ext_local_${Date.now()}`,
		direction: 'outbound',
		sender_type: 'agent',
		sender_user_id: profile.id,
		sender_label: `Tú · ${profile.full_name}`,
		body: params.body,
		attachments,
		status: finalStatus,
		error_code: finalStatus === 'failed' ? (params.errorCode ?? 'SEND_FAILED') : null,
		error_detail: finalStatus === 'failed' ? (params.errorDetail ?? 'Error de envío') : null,
		day_group: 'Hoy',
		display_time: timeStr,
		created_at: nowIso
	};

	s.messages.push(msg);
	// Guardrail obligatorio: intervención humana pausa IA y reinicia contadores
	conv.ai_paused = true;
	conv.ai_paused_at = nowIso;
	conv.ai_pause_source = 'manual_human';
	conv.last_human_reply_at = nowIso;
	conv.ai_handoff_reason = 'Intervención humana en Inbox';
	conv.ai_reply_count = 0;
	conv.ai_consecutive_repair_count = 0;
	conv.needs_reply = false;
	conv.unread_count = 0;
	conv.last_message_preview = previewText;
	conv.last_message_at = nowIso;
	conv.display_time = timeStr;
	conv.updated_at = nowIso;

	return msg;
}

export function addInternalNote(params: {
	organizationId: string;
	contactId: string;
	conversationId: string | null;
	userId: string;
	body: string;
}): ContactNote {
	const s = getState();
	const contact = s.contacts.find(
		(c) => c.id === params.contactId && c.organization_id === params.organizationId
	);
	if (!contact) throw new Error('Contacto no encontrado');
	const profile = s.profiles.find((p) => p.id === params.userId) ?? s.profiles[0];
	const timeStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });

	const note: ContactNote = {
		id: s.nextNoteId++,
		organization_id: params.organizationId,
		contact_id: contact.id,
		conversation_id: params.conversationId,
		author_user_id: profile.id,
		author_name: profile.full_name,
		body: params.body,
		created_at: new Date().toISOString(),
		display_time: `Hoy, ${timeStr}`
	};

	s.notes.unshift(note);
	return note;
}

export function updateConversationState(params: {
	organizationId: string;
	conversationId: string;
	assignedTo?: string | null;
	status?: 'open' | 'pending' | 'closed';
	aiPaused?: boolean;
}): Conversation {
	const s = getState();
	const conv = s.conversations.find(
		(c) => c.id === params.conversationId && c.organization_id === params.organizationId
	);
	if (!conv) throw new Error('Conversación no encontrada');

	if (params.assignedTo !== undefined) {
		conv.assigned_to = params.assignedTo;
	}
	if (params.status !== undefined) {
		conv.status = params.status;
		if (params.status === 'closed') {
			conv.unread_count = 0;
			conv.needs_reply = false;
		}
	}
	if (params.aiPaused !== undefined) {
		conv.ai_paused = params.aiPaused;
		if (params.aiPaused) {
			conv.ai_paused_at = new Date().toISOString();
			conv.ai_pause_source = 'manual_human';
		} else {
			conv.ai_paused_at = null;
			conv.ai_pause_source = null;
			conv.ai_reply_count = 0;
			conv.ai_consecutive_repair_count = 0;
			conv.ai_handoff_reason = null;
		}
	}
	conv.updated_at = new Date().toISOString();
	return conv;
}

export function createDeal(params: {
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
}): Deal {
	const s = getState();
	const stage = s.stages.find((st) => st.id === params.stageId && st.organization_id === params.organizationId);
	const contact = s.contacts.find((c) => c.id === params.contactId && c.organization_id === params.organizationId);
	if (!stage || !contact) throw new Error('Etapa o contacto inválido');

	const maxPos = s.deals
		.filter((d) => d.organization_id === params.organizationId && d.stage_id === stage.id)
		.reduce((max, d) => Math.max(max, d.position), 0);

	const org = getOrganizationById(params.organizationId)!;
	const nowIso = new Date().toISOString();
	const linkedConv =
		(params.conversationId
			? s.conversations.find(
					(c) => c.id === params.conversationId && c.organization_id === params.organizationId
				)
			: null) ??
		s.conversations.find(
			(c) => c.contact_id === contact.id && c.organization_id === params.organizationId
		) ??
		null;

	const deal: Deal = {
		id: `deal_${Date.now()}`,
		organization_id: params.organizationId,
		pipeline_id: stage.pipeline_id,
		stage_id: stage.id,
		contact_id: contact.id,
		conversation_id: linkedConv?.id ?? null,
		owner_user_id: params.ownerUserId ?? contact.owner_user_id,
		title: params.title,
		deal_type: params.dealType,
		value_cents: Math.round(params.valueAmount * 100),
		currency: org.currency,
		position: maxPos + 1000,
		last_moved_by: 'human',
		ai_last_reason: null,
		ai_updated_label: null,
		next_step_title: 'Definir siguiente paso',
		next_step_label: 'Hoy',
		next_step_overdue: false,
		stage_age_label: 'Recién creada',
		created_age_label: 'Creada hoy',
		qualification_data: {},
		source_post_id: params.sourcePostId ?? linkedConv?.source_post_id ?? null,
		source_ad_id: params.sourceAdId ?? linkedConv?.source_ad_id ?? null,
		source_comment_id: params.sourceCommentId ?? linkedConv?.source_comment_id ?? null,
		created_at: nowIso,
		updated_at: nowIso
	};

	s.deals.push(deal);
	return deal;
}

export function updateDeal(params: {
	organizationId: string;
	dealId: string;
	stageId?: string;
	contactId?: string;
	dealType?: string;
	ownerUserId?: string | null;
	nextStepTitle?: string;
	nextStepLabel?: string;
}): Deal {
	const s = getState();
	const deal = s.deals.find((d) => d.id === params.dealId && d.organization_id === params.organizationId);
	if (!deal) throw new Error('Oportunidad no encontrada');

	if (params.stageId) {
		const stage = s.stages.find((st) => st.id === params.stageId && st.organization_id === params.organizationId);
		if (!stage) throw new Error('Etapa inválida');
		if (deal.stage_id !== stage.id) {
			deal.stage_id = stage.id;
			deal.last_moved_by = 'human';
			deal.stage_age_label = 'Hoy en esta etapa';
		}
	}
	if (params.contactId) deal.contact_id = params.contactId;
	if (params.dealType) deal.deal_type = params.dealType;
	if (params.ownerUserId !== undefined) deal.owner_user_id = params.ownerUserId;
	if (params.nextStepTitle !== undefined) deal.next_step_title = params.nextStepTitle;
	if (params.nextStepLabel !== undefined) {
		deal.next_step_label = params.nextStepLabel;
		deal.next_step_overdue = false;
	}
	deal.updated_at = new Date().toISOString();
	return deal;
}

export function createContact(params: {
	organizationId: string;
	name: string;
	company: string;
	email: string;
	phone: string;
	ownerUserId: string | null;
	nextStepTitle: string;
	nextStepAtLabel: string;
}): Contact {
	const s = getState();
	const nowIso = new Date().toISOString();
	const contact: Contact = {
		id: `cnt_${Date.now()}`,
		organization_id: params.organizationId,
		name: params.name,
		company: params.company || null,
		role_title: null,
		avatar_url: null,
		email: params.email || null,
		phone: params.phone || null,
		owner_user_id: params.ownerUserId,
		tags: [],
		lead_score: 50,
		lead_summary: null,
		ai_intent_label: 'Nuevo contacto',
		next_step_title: params.nextStepTitle || 'Primer contacto',
		next_step_at_label: params.nextStepAtLabel || 'Mañana',
		next_step_overdue: false,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.contacts.unshift(contact);
	return contact;
}

export function updateContact(params: {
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
}): Contact {
	const s = getState();
	const contact = s.contacts.find(
		(c) => c.id === params.contactId && c.organization_id === params.organizationId
	);
	if (!contact) throw new Error('Contacto no encontrado');

	contact.name = params.name;
	contact.company = params.company || null;
	contact.role_title = params.roleTitle || null;
	contact.email = params.email || null;
	contact.phone = params.phone || null;
	contact.owner_user_id = params.ownerUserId;
	contact.next_step_title = params.nextStepTitle || null;
	contact.next_step_at_label = params.nextStepAtLabel || null;
	contact.next_step_overdue = false;
	contact.updated_at = new Date().toISOString();
	return contact;
}

export function updateAiMode(organizationId: string, modeOrAutoReply: AiMode | boolean): AiSettings {
	const s = getState();
	const settings = s.aiSettings.find((a) => a.organization_id === organizationId);
	if (!settings) throw new Error('Ajustes de IA no encontrados');
	if (typeof modeOrAutoReply === 'boolean') {
		settings.enabled = true;
		settings.auto_reply_enabled = modeOrAutoReply;
	} else if (modeOrAutoReply === 'paused') {
		settings.enabled = false;
		settings.auto_reply_enabled = false;
	} else if (modeOrAutoReply === 'auto') {
		settings.enabled = true;
		settings.auto_reply_enabled = true;
	} else {
		settings.enabled = true;
		settings.auto_reply_enabled = false;
	}
	settings.updated_at = new Date().toISOString();
	return settings;
}

export function updateAiPreferences(params: {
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
}): AiSettings {
	const s = getState();
	const settings = s.aiSettings.find((a) => a.organization_id === params.organizationId);
	if (!settings) throw new Error('Ajustes de IA no encontrados');
	settings.tone = params.tone;
	settings.auto_qualify_enabled = params.autoQualifyEnabled;
	settings.max_ai_replies_per_thread = params.maxAiRepliesPerThread;
	settings.handoff_rules = params.handoffRules;
	if (params.businessContext !== undefined) {
		settings.business_context = params.businessContext;
	}
	if (params.botGoal !== undefined) {
		settings.bot_goal = params.botGoal;
	}
	if (params.offerType !== undefined) {
		settings.offer_type = params.offerType;
	}
	if (params.primaryCtaUrl !== undefined) {
		settings.primary_cta_url = params.primaryCtaUrl;
	}
	if (params.handoffMessage !== undefined) {
		settings.handoff_message = params.handoffMessage;
	}
	if (params.autoResumeAfterHours !== undefined) {
		settings.auto_resume_after_hours = params.autoResumeAfterHours;
	}
	if (params.autoResumeAfterHumanHours !== undefined) {
		settings.auto_resume_after_human_hours = params.autoResumeAfterHumanHours;
	}
	if (params.assistantName !== undefined) {
		settings.assistant_name = params.assistantName;
	}
	if (params.discloseAiIdentity !== undefined) {
		settings.disclose_ai_identity = params.discloseAiIdentity;
	}
	if (params.interactiveButtonsEnabled !== undefined) {
		settings.interactive_buttons_enabled = params.interactiveButtonsEnabled;
	}
	if (params.followupEnabled !== undefined) {
		settings.followup_enabled = params.followupEnabled;
	}
	if (params.followupDelayHours !== undefined) {
		settings.followup_delay_hours = params.followupDelayHours;
	}
	if (params.followupMessage !== undefined) {
		settings.followup_message = params.followupMessage;
	}
	settings.updated_at = new Date().toISOString();
	return settings;
}

export function updateCommunityAiSettings(params: {
	organizationId: string;
	commentAiMode: CommentAiMode;
	commentPersonality: CommentPersonality;
	commentDmHandoffEnabled: boolean;
	commentDmReplyVariations: string[];
	commentAutoReplyPositive: boolean;
	commentAutoReplyPlayful: boolean;
	commentNegativePolicy: CommentNegativePolicy;
	reviewAiMode: CommentAiMode;
}): AiSettings {
	const s = getState();
	const settings = s.aiSettings.find((a) => a.organization_id === params.organizationId);
	if (!settings) throw new Error('Ajustes de IA no encontrados');
	const cleaned = params.commentDmReplyVariations.map((v) => v.trim()).filter(Boolean).slice(0, 6);
	settings.comment_ai_mode = params.commentAiMode;
	settings.comment_personality = params.commentPersonality;
	settings.comment_dm_handoff_enabled = params.commentDmHandoffEnabled;
	settings.comment_dm_reply_variations =
		cleaned.length > 0 ? cleaned : [...DEFAULT_DM_REPLY_VARIATIONS];
	settings.comment_auto_reply_positive = params.commentAutoReplyPositive;
	settings.comment_auto_reply_playful = params.commentAutoReplyPlayful;
	settings.comment_negative_policy = params.commentNegativePolicy;
	settings.review_ai_mode = params.reviewAiMode;
	settings.updated_at = new Date().toISOString();
	return settings;
}

export function updateCopywriterAiSettings(params: {
	organizationId: string;
	copywriterStyle: CopywriterStyle;
	copywriterInstructions: string;
}): AiSettings {
	const s = getState();
	const settings = s.aiSettings.find((a) => a.organization_id === params.organizationId);
	if (!settings) throw new Error('Ajustes de IA no encontrados');
	settings.copywriter_style = params.copywriterStyle;
	settings.copywriter_instructions = params.copywriterInstructions.trim();
	settings.updated_at = new Date().toISOString();
	return settings;
}

export function updateAdsStrategistSettings(params: {
	organizationId: string;
	adsFocusGoal: AdCampaignObjective;
	adsInstructions: string;
}): AiSettings {
	const s = getState();
	const settings = s.aiSettings.find((a) => a.organization_id === params.organizationId);
	if (!settings) throw new Error('Ajustes de IA no encontrados');
	settings.ads_focus_goal = params.adsFocusGoal;
	settings.ads_instructions = params.adsInstructions.trim();
	settings.updated_at = new Date().toISOString();
	return settings;
}

export function updatePipelineQualificationRules(
	organizationId: string,
	rules: Record<string, string>
): PipelineStage[] {
	const s = getState();
	const stages = s.stages.filter((st) => st.organization_id === organizationId && !st.is_terminal);
	for (const stage of stages) {
		if (rules[stage.id] !== undefined) {
			stage.ai_qualification_hint = rules[stage.id];
		}
	}
	return stages;
}

export function addKnowledgeDocument(params: {
	organizationId: string;
	sourceType: 'faq' | 'text' | 'file' | 'url';
	title: string;
	question: string;
	answer: string;
	content: string;
	url: string;
	file?: KnowledgeUploadedFile | null;
}): KnowledgeDocument {
	const s = getState();
	const nowIso = new Date().toISOString();
	let docTitle = params.title.trim();
	let preview = params.content.trim();
	let subtitle = 'Texto';
	let sourceUrl: string | null = null;
	let storagePath: string | null = null;

	if (params.sourceType === 'url') {
		const check = validateSafeExternalUrl(params.url);
		if (!check.ok) throw new Error(check.reason);
		sourceUrl = check.url.toString();
		docTitle = docTitle || check.url.hostname + check.url.pathname;
		subtitle = 'URL indexada';
		preview = preview || `Contenido indexado desde ${sourceUrl}`;
	} else if (params.sourceType === 'faq') {
		docTitle = docTitle || params.question.trim() || 'Pregunta frecuente';
		subtitle = 'FAQ';
		preview = `${params.question.trim()} — ${params.answer.trim()}`;
	} else if (params.sourceType === 'file') {
		const uploadedName = params.file?.name?.trim() || '';
		const isPdf = (params.file?.mimeType || uploadedName).toLowerCase().includes('pdf');
		docTitle = docTitle || uploadedName || 'Documento.pdf';
		subtitle = isPdf ? 'PDF' : 'Archivo';
		storagePath = `${params.organizationId}/${Date.now()}/${docTitle}`;
		if (params.file && !isPdf && params.file.bytes.byteLength > 0) {
			preview = new TextDecoder('utf-8', { fatal: false }).decode(params.file.bytes).trim().slice(0, 6000);
		} else {
			preview = preview || `Archivo procesado: ${docTitle}`;
		}
	}

	const doc: KnowledgeDocument = {
		id: `kb_${Date.now()}`,
		organization_id: params.organizationId,
		title: docTitle || 'Fuente de conocimiento',
		subtitle,
		source_type: params.sourceType,
		source_url: sourceUrl,
		storage_path: storagePath,
		content_preview: preview,
		embedding_model: 'gemini-embedding-001',
		status: 'ready',
		error_detail: null,
		created_at: nowIso
	};

	s.knowledgeDocuments.unshift(doc);
	return doc;
}

export function updateKnowledgeDocument(params: {
	organizationId: string;
	documentId: string;
	title: string;
	content: string;
	url?: string;
}): KnowledgeDocument {
	const s = getState();
	const doc = s.knowledgeDocuments.find(
		(d) => d.id === params.documentId && d.organization_id === params.organizationId
	);
	if (!doc) throw new Error('Fuente no encontrada');

	if (doc.source_type === 'url' && params.url !== undefined) {
		const rawUrl = params.url.trim();
		if (!rawUrl) throw new Error('Ingresa una URL pública válida');
		const check = validateSafeExternalUrl(rawUrl);
		if (!check.ok) throw new Error(check.reason);
		doc.source_url = check.url.toString();
	}

	doc.title = params.title.trim();
	doc.content_preview = params.content.trim();
	doc.status = 'ready';
	doc.error_detail = null;
	return doc;
}

export function deleteKnowledgeDocument(
	organizationId: string,
	documentId: string
): { deletedId: string } {
	const s = getState();
	const idx = s.knowledgeDocuments.findIndex(
		(d) => d.id === documentId && d.organization_id === organizationId
	);
	if (idx === -1) throw new Error('Fuente no encontrada');
	s.knowledgeDocuments.splice(idx, 1);
	return { deletedId: documentId };
}

export function retryKnowledgeDocument(organizationId: string, documentId: string): KnowledgeDocument {
	const s = getState();
	const doc = s.knowledgeDocuments.find(
		(d) => d.id === documentId && d.organization_id === organizationId
	);
	if (!doc) throw new Error('Fuente no encontrada');
	doc.status = 'ready';
	doc.error_detail = null;
	doc.content_preview = doc.content_preview || `Texto extraído correctamente de ${doc.title}`;
	return doc;
}

export function listWorkspaceEvents(
	organizationId: string,
	onlyActiveFuture = false
): WorkspaceEvent[] {
	const nowMs = Date.now();
	const list = getState()
		.workspaceEvents.filter((ev) => {
			if (ev.organization_id !== organizationId) return false;
			if (!onlyActiveFuture) return true;
			return ev.is_active && Date.parse(ev.ends_at) >= nowMs;
		})
		.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
	return onlyActiveFuture ? list.slice(0, 5) : list;
}

export function createWorkspaceEvent(params: {
	organizationId: string;
	createdBy: string | null;
	title: string;
	description: string;
	locationOrUrl?: string;
	ctaInstructions?: string;
	startsAt: string;
	endsAt: string;
}): WorkspaceEvent {
	const nowIso = new Date().toISOString();
	const ev: WorkspaceEvent = {
		id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
		organization_id: params.organizationId,
		title: params.title,
		description: params.description,
		location_or_url: params.locationOrUrl?.trim() || null,
		cta_instructions: params.ctaInstructions?.trim() || null,
		starts_at: new Date(params.startsAt).toISOString(),
		ends_at: new Date(params.endsAt).toISOString(),
		is_active: true,
		created_by: params.createdBy,
		created_at: nowIso,
		updated_at: nowIso
	};
	getState().workspaceEvents.push(ev);
	return ev;
}

export function toggleWorkspaceEvent(params: {
	organizationId: string;
	eventId: string;
	isActive: boolean;
}): WorkspaceEvent {
	const ev = getState().workspaceEvents.find(
		(item) => item.id === params.eventId && item.organization_id === params.organizationId
	);
	if (!ev) throw new Error('Evento no encontrado');
	ev.is_active = params.isActive;
	ev.updated_at = new Date().toISOString();
	return ev;
}

export function deleteWorkspaceEvent(
	organizationId: string,
	eventId: string
): { deletedId: string } {
	const list = getState().workspaceEvents;
	const idx = list.findIndex(
		(item) => item.id === eventId && item.organization_id === organizationId
	);
	if (idx === -1) throw new Error('Evento no encontrado');
	list.splice(idx, 1);
	return { deletedId: eventId };
}

export function createInvitation(params: {
	organizationId: string;
	email: string;
	role: Exclude<OrgRole, 'owner'>;
	invitedByName: string;
}): OrganizationInvitation {
	const s = getState();
	const org = getOrganizationById(params.organizationId);
	if (!org) throw new Error('Organización no encontrada');
	const token = `inv_${Date.now()}`;
	const inv: OrganizationInvitation = {
		id: `inv_${Date.now()}`,
		organization_id: org.id,
		organization_name: org.name,
		organization_slug: org.slug,
		email: params.email,
		role: params.role,
		token_hash: `hash_${token}`,
		demo_token: token,
		invited_by_name: params.invitedByName,
		status: 'pending',
		expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
		accepted_at: null,
		created_at: new Date().toISOString()
	};
	s.invitations.unshift(inv);
	return inv;
}

export function revokeInvitation(organizationId: string, invitationId: string): void {
	const s = getState();
	const inv = s.invitations.find(
		(i) => i.id === invitationId && i.organization_id === organizationId
	);
	if (inv) inv.status = 'revoked';
}

export function refreshInvitationToken(params: {
	organizationId: string;
	invitationId: string;
	invitedByName: string;
}): OrganizationInvitation {
	const s = getState();
	const inv = s.invitations.find(
		(i) =>
			i.id === params.invitationId &&
			i.organization_id === params.organizationId &&
			i.status === 'pending'
	);
	if (!inv) {
		throw new Error('La invitación pendiente no existe o ya fue utilizada');
	}
	const token = `inv_${Date.now()}`;
	inv.token_hash = `hash_${token}`;
	inv.demo_token = token;
	inv.invited_by_name = params.invitedByName;
	inv.expires_at = new Date(Date.now() + 7 * 86400_000).toISOString();
	return inv;
}

export function getInvitationByToken(token: string): OrganizationInvitation | null {
	return getState().invitations.find((i) => i.demo_token === token) ?? null;
}

export function acceptInvitation(token: string): OrganizationInvitation | null {
	const inv = getInvitationByToken(token);
	if (!inv || inv.status !== 'pending') return null;
	inv.status = 'accepted';
	inv.accepted_at = new Date().toISOString();
	return inv;
}

export function updateMemberRole(organizationId: string, userId: string, role: OrgRole): void {
	const s = getState();
	const member = s.members.find(
		(m) => m.organization_id === organizationId && m.user_id === userId
	);
	if (!member) throw new Error('Miembro no encontrado');
	member.role = role;
}

export function createRoleChangeRequest(params: {
	organizationId: string;
	userId: string;
	requestedRole: Exclude<OrgRole, 'owner'>;
}): RoleChangeRequest {
	const s = getState();
	const existing = s.roleChangeRequests.find(
		(r) =>
			r.organization_id === params.organizationId &&
			r.user_id === params.userId &&
			r.status === 'pending'
	);
	if (existing) return existing;
	const profile = s.profiles.find((p) => p.id === params.userId) ?? s.profiles[0];
	const member = getMembership(params.organizationId, params.userId);
	const req: RoleChangeRequest = {
		id: `rcr_${Date.now()}`,
		organization_id: params.organizationId,
		user_id: profile.id,
		user_name: profile.full_name,
		user_email: profile.email,
		current_role: member?.role ?? 'viewer',
		requested_role: params.requestedRole,
		status: 'pending',
		created_at: new Date().toISOString()
	};
	s.roleChangeRequests.unshift(req);
	return req;
}

export function resolveRoleChangeRequest(
	organizationId: string,
	requestId: string,
	approve: boolean
): void {
	const s = getState();
	const req = s.roleChangeRequests.find(
		(r) => r.id === requestId && r.organization_id === organizationId
	);
	if (!req) return;
	req.status = approve ? 'approved' : 'rejected';
	if (approve) {
		updateMemberRole(organizationId, req.user_id, req.requested_role);
	}
}

export function disconnectChannel(organizationId: string, channelId: string): ConnectedChannel {
	const s = getState();
	const ch = s.channels.find((c) => c.id === channelId && c.organization_id === organizationId);
	if (!ch) throw new Error('Canal no encontrado');
	ch.status = 'disconnected';
	ch.updated_at = new Date().toISOString();
	return ch;
}

export function updateWorkspaceInfo(params: {
	organizationId: string;
	name: string;
	industry: string;
	currency: 'MXN' | 'USD';
	language: 'es' | 'en';
	timezone?: string;
}): Organization {
	const org = getOrganizationById(params.organizationId);
	if (!org) throw new Error('Organización no encontrada');
	org.name = params.name;
	org.slug = buildCanonicalOrgSlug(params.name, org.public_id);
	org.industry = params.industry;
	org.currency = params.currency;
	org.language = params.language;
	if (params.timezone) {
		org.timezone = params.timezone;
	}
	return org;
}

export function updateUserProfile(
	userId: string,
	patch: { fullName?: string; avatarUrl?: string | null }
): Profile {
	const s = getState();
	const profile = s.profiles.find((p) => p.id === userId) ?? s.profiles[0];
	if (!profile) throw new Error('Perfil no encontrado');
	if (patch.fullName !== undefined) {
		const trimmed = patch.fullName.trim();
		profile.full_name = trimmed;
		const parts = trimmed.split(/\s+/).filter(Boolean);
		profile.initials =
			parts.length >= 2
				? (parts[0][0] + parts[1][0]).toUpperCase()
				: (parts[0]?.slice(0, 2) ?? 'OK').toUpperCase();
	}
	if (patch.avatarUrl !== undefined) {
		profile.avatar_url = patch.avatarUrl;
	}
	profile.updated_at = new Date().toISOString();
	return profile;
}

export function updateOrganizationChannelSlots(organizationId: string, channelSlots: number): Organization {
	const s = getState();
	const org = getOrganizationById(organizationId);
	if (!org) throw new Error('Organización no encontrada');
	org.billing_mode = 'per_channel';
	org.subscription_status = 'active';
	org.channel_slots = channelSlots;
	org.kb_document_limit = channelSlots * 15;
	const period = s.usagePeriods.find((u) => u.organization_id === organizationId);
	if (period) {
		period.included_ai_replies = channelSlots * org.included_ai_replies_per_channel;
	}
	return org;
}

export function updateOrganizationZernioProfileId(organizationId: string, profileId: string): void {
	const org = getOrganizationById(organizationId);
	if (!org) throw new Error('Organización no encontrada');
	org.zernio_profile_id = profileId;
}

export function findChannelByExternalAccountId(externalAccountId: string): ConnectedChannel | null {
	if (!externalAccountId) return null;
	return (
		getState().channels.find(
			(c) => c.provider === 'zernio' && c.external_account_id === externalAccountId
		) ?? null
	);
}

export function upsertConnectedChannel(params: {
	organizationId: string;
	platform: Platform;
	externalAccountId: string;
	displayName: string;
	handleOrPhone: string;
	channelId?: string;
}):
	| { ok: true; channel: ConnectedChannel }
	| { ok: false; code: 'ACCOUNT_IN_OTHER_ORG' | 'CHANNEL_SLOTS_FULL'; error: string } {
	const s = getState();
	const org = getOrganizationById(params.organizationId);
	if (!org) throw new Error('Organización no encontrada');

	const collision = s.channels.find(
		(c) =>
			c.provider === 'zernio' &&
			c.external_account_id === params.externalAccountId &&
			c.organization_id !== params.organizationId
	);
	if (collision) {
		return {
			ok: false,
			code: 'ACCOUNT_IN_OTHER_ORG',
			error: 'Esta cuenta social ya está conectada en otro workspace de Okeo.'
		};
	}

	const nowIso = new Date().toISOString();
	const existing =
		(params.channelId
			? s.channels.find(
					(c) => c.id === params.channelId && c.organization_id === params.organizationId
				)
			: undefined) ??
		s.channels.find(
			(c) =>
				c.organization_id === params.organizationId &&
				c.provider === 'zernio' &&
				c.external_account_id === params.externalAccountId
		);

	const activeCount = s.channels.filter(
		(c) => c.organization_id === params.organizationId && c.status === 'active'
	).length;

	if (existing) {
		if (existing.status !== 'active' && activeCount >= org.channel_slots) {
			return {
				ok: false,
				code: 'CHANNEL_SLOTS_FULL',
				error: 'Alcanzaste el límite de canales contratados en este workspace.'
			};
		}
		existing.platform = params.platform;
		existing.external_account_id = params.externalAccountId;
		existing.display_name = params.displayName;
		existing.handle_or_phone = params.handleOrPhone;
		existing.status = 'active';
		existing.updated_at = nowIso;
		return { ok: true, channel: existing };
	}

	if (activeCount >= org.channel_slots) {
		return {
			ok: false,
			code: 'CHANNEL_SLOTS_FULL',
			error: 'Alcanzaste el límite de canales contratados en este workspace.'
		};
	}

	const channel: ConnectedChannel = {
		id: `ch_${params.platform}_${Date.now()}`,
		organization_id: params.organizationId,
		provider: 'zernio',
		platform: params.platform,
		external_account_id: params.externalAccountId,
		display_name: params.displayName,
		handle_or_phone: params.handleOrPhone,
		status: 'active',
		metadata: {},
		created_at: nowIso,
		updated_at: nowIso
	};
	s.channels.push(channel);
	return { ok: true, channel };
}

function getProcessedWebhookSet(s: SeedState): Set<string> {
	if (!s.processedWebhookEvents) {
		s.processedWebhookEvents = new Set<string>();
	}
	return s.processedWebhookEvents;
}

export function hasProcessedWebhookEvent(eventId: string): boolean {
	if (!eventId) return false;
	return getProcessedWebhookSet(getState()).has(eventId);
}

export function markWebhookEventProcessed(eventId: string): void {
	if (!eventId) return;
	const set = getProcessedWebhookSet(getState());
	if (set.size >= 5000) {
		const oldest = set.values().next().value;
		if (oldest) set.delete(oldest);
	}
	set.add(eventId);
}

export function unmarkWebhookEventProcessed(eventId: string): void {
	if (!eventId) return;
	getProcessedWebhookSet(getState()).delete(eventId);
}

function resolveOrCreateWebhookConversation(params: {
	s: SeedState;
	channel: ConnectedChannel;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
}): { conv: Conversation; contact: Contact } {
	const { s, channel } = params;
	const orgId = channel.organization_id;

	if (params.externalThreadId) {
		const byThread = s.conversations.find(
			(c) =>
				c.organization_id === orgId &&
				c.channel_id === channel.id &&
				c.external_thread_id === params.externalThreadId
		);
		if (byThread) {
			const contact =
				s.contacts.find((ct) => ct.id === byThread.contact_id && ct.organization_id === orgId) ??
				s.contacts[0];
			return { conv: byThread, contact };
		}
	}

	if (params.senderExternalId) {
		const identity = s.identities.find(
			(i) =>
				i.organization_id === orgId &&
				i.platform === channel.platform &&
				i.external_user_id === params.senderExternalId
		);
		if (identity) {
			const contact = s.contacts.find(
				(ct) => ct.id === identity.contact_id && ct.organization_id === orgId
			);
			if (contact) {
				const existingConv = s.conversations.find(
					(c) =>
						c.organization_id === orgId &&
						c.channel_id === channel.id &&
						c.contact_id === contact.id
				);
				if (existingConv) {
					if (params.externalThreadId) {
						existingConv.external_thread_id = params.externalThreadId;
					}
					return { conv: existingConv, contact };
				}
				const nowIso = new Date().toISOString();
				const newConv: Conversation = {
					id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
					organization_id: orgId,
					channel_id: channel.id,
					contact_id: contact.id,
					external_thread_id: params.externalThreadId ?? `thr_${channel.id}_${Date.now()}`,
					platform: channel.platform,
					status: 'open',
					assigned_to: null,
					needs_reply: true,
					ai_paused: false,
					ai_handoff_reason: null,
					ai_reply_count: 0,
					ai_processing_locked_until: null,
					last_processed_inbound_message_id: null,
					last_inbound_at: nowIso,
					last_message_preview: '',
					last_message_at: nowIso,
					display_time: 'Ahora',
					unread_count: 0,
					created_at: nowIso,
					updated_at: nowIso
				};
				s.conversations.unshift(newConv);
				return { conv: newConv, contact };
			}
		}
	}

	const nowIso = new Date().toISOString();
	const displayName =
		params.senderName?.trim() || params.senderHandle?.trim() || 'Contacto nuevo';
	const contactId = `cnt_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
	const contact: Contact = {
		id: contactId,
		organization_id: orgId,
		name: displayName,
		company: null,
		role_title: null,
		avatar_url: null,
		email: null,
		phone: channel.platform === 'whatsapp' && params.senderHandle ? params.senderHandle : null,
		owner_user_id: null,
		tags: [],
		lead_score: 0,
		lead_summary: null,
		ai_intent_label: 'Mensaje entrante',
		next_step_title: 'Responder conversación',
		next_step_at_label: 'Hoy',
		next_step_overdue: false,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.contacts.unshift(contact);

	if (params.senderExternalId || params.senderHandle) {
		s.identities.push({
			id: `id_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
			organization_id: orgId,
			contact_id: contact.id,
			platform: channel.platform,
			external_user_id: params.senderExternalId ?? params.senderHandle ?? contact.id,
			username_or_phone: params.senderHandle ?? params.senderName ?? contact.id,
			created_at: nowIso
		});
	}

	const conv: Conversation = {
		id: `conv_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
		organization_id: orgId,
		channel_id: channel.id,
		contact_id: contact.id,
		external_thread_id: params.externalThreadId ?? `thr_${channel.id}_${Date.now()}`,
		platform: channel.platform,
		status: 'open',
		assigned_to: null,
		needs_reply: true,
		ai_paused: false,
		ai_handoff_reason: null,
		ai_reply_count: 0,
		ai_processing_locked_until: null,
		last_processed_inbound_message_id: null,
		last_inbound_at: nowIso,
		last_message_preview: '',
		last_message_at: nowIso,
		display_time: 'Ahora',
		unread_count: 0,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.conversations.unshift(conv);
	return { conv, contact };
}

export function ingestInboundWebhookMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): {
	organizationId: string;
	conversationId: string;
	messageId: number;
	deduplicated: boolean;
} | null {
	const s = getState();
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	if (params.externalMessageId) {
		const duplicate = s.messages.find(
			(m) =>
				m.channel_id === channel.id &&
				m.external_message_id === params.externalMessageId
		);
		if (duplicate) {
			return {
				organizationId: duplicate.organization_id,
				conversationId: duplicate.conversation_id,
				messageId: duplicate.id,
				deduplicated: true
			};
		}
	}

	const { conv, contact } = resolveOrCreateWebhookConversation({
		s,
		channel,
		externalThreadId: params.externalThreadId,
		senderExternalId: params.senderExternalId,
		senderName: params.senderName,
		senderHandle: params.senderHandle
	});

	const nowIso = new Date().toISOString();
	const timeStr = new Date().toLocaleTimeString('es-MX', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});
	const bodyText = params.body.trim() || '[Mensaje]';

	const msg: Message = {
		id: s.nextMessageId++,
		organization_id: channel.organization_id,
		conversation_id: conv.id,
		channel_id: channel.id,
		external_message_id: params.externalMessageId ?? null,
		direction: 'inbound',
		sender_type: 'contact',
		sender_user_id: null,
		sender_label: params.senderName?.trim() || contact.name,
		body: bodyText,
		attachments: [],
		status: 'delivered',
		error_code: null,
		error_detail: null,
		day_group: 'Hoy',
		display_time: timeStr,
		created_at: nowIso
	};
	s.messages.push(msg);

	conv.last_inbound_at = nowIso;
	conv.last_message_at = nowIso;
	conv.last_message_preview = bodyText;
	conv.display_time = timeStr;
	conv.needs_reply = true;
	conv.unread_count += 1;
	if (conv.status === 'closed') conv.status = 'open';
	conv.updated_at = nowIso;

	return {
		organizationId: channel.organization_id,
		conversationId: conv.id,
		messageId: msg.id,
		deduplicated: false
	};
}

export function ingestExternalEchoMessage(params: {
	externalAccountId: string;
	externalMessageId?: string;
	externalThreadId?: string;
	senderExternalId?: string;
	senderName?: string;
	senderHandle?: string;
	body: string;
}): boolean {
	const s = getState();
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	if (params.externalMessageId) {
		const existing = s.messages.find(
			(m) =>
				m.channel_id === channel.id &&
				m.external_message_id === params.externalMessageId
		);
		// Si ya lo guardamos síncronamente al enviarlo desde Okeo (agente o IA), no duplicar ni alterar ai_paused.
		if (existing) {
			return true;
		}
	}

	const { conv } = resolveOrCreateWebhookConversation({
		s,
		channel,
		externalThreadId: params.externalThreadId,
		senderExternalId: params.senderExternalId,
		senderName: params.senderName,
		senderHandle: params.senderHandle
	});

	const nowIso = new Date().toISOString();
	const timeStr = new Date().toLocaleTimeString('es-MX', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});
	const bodyText = params.body.trim() || '[Mensaje saliente]';

	const msg: Message = {
		id: s.nextMessageId++,
		organization_id: channel.organization_id,
		conversation_id: conv.id,
		channel_id: channel.id,
		external_message_id: params.externalMessageId ?? null,
		direction: 'outbound',
		sender_type: 'external_human',
		sender_user_id: null,
		sender_label: 'App externa',
		body: bodyText,
		attachments: [],
		status: 'sent',
		error_code: null,
		error_detail: null,
		day_group: 'Hoy',
		display_time: timeStr,
		created_at: nowIso
	};
	s.messages.push(msg);

	// Guardrail obligatorio (AGENTS.md §5): eco saliente externo pausa IA de inmediato
	conv.ai_paused = true;
	conv.ai_paused_at = nowIso;
	conv.ai_pause_source = 'external_human';
	conv.last_human_reply_at = nowIso;
	conv.ai_handoff_reason = 'Respuesta manual desde app externa';
	conv.ai_reply_count = 0;
	conv.ai_consecutive_repair_count = 0;
	conv.needs_reply = false;
	conv.unread_count = 0;
	conv.last_message_preview = `Externo: ${bodyText}`;
	conv.last_message_at = nowIso;
	conv.display_time = timeStr;
	conv.updated_at = nowIso;
	return true;
}

export function updateMessageDeliveryStatus(params: {
	externalAccountId: string;
	externalMessageId: string;
	status: 'delivered' | 'read' | 'failed';
	errorCode?: string;
	errorDetail?: string;
}): boolean {
	if (!params.externalMessageId) return false;
	const s = getState();
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	const msg = s.messages.find(
		(m) =>
			m.channel_id === channel.id &&
			m.external_message_id === params.externalMessageId
	);
	if (!msg) return false;

	// Evita retroceder un estado 'read' a 'delivered' si un webhook llega desordenado.
	if (msg.status === 'read' && params.status === 'delivered') {
		return true;
	}

	msg.status = params.status;
	if (params.status === 'failed') {
		msg.error_code = params.errorCode ?? 'DELIVERY_FAILED';
		msg.error_detail = params.errorDetail ?? 'No se pudo entregar el mensaje en el canal.';
	} else {
		msg.error_code = null;
		msg.error_detail = null;
	}
	return true;
}

import {
	DEMO_SIM_CONTACT_EMAIL,
	DEMO_SIM_CONTACT_NAME,
	DEMO_SIM_DEAL_TITLE,
	type DemoLeadState
} from '$lib/types/domain';
import { matchOpenStage, scoreForDemoStage } from './demo-lead';

export function markChannelDisconnectedByExternalId(params: {
	externalAccountId: string;
	reason?: string;
	disconnectionType?: string;
	gracePeriodEndsAt?: string;
}): ConnectedChannel | null {
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	channel.status = 'disconnected';
	channel.updated_at = new Date().toISOString();
	channel.metadata = {
		...channel.metadata,
		...(params.disconnectionType ? { disconnection_type: params.disconnectionType } : {}),
		...(params.reason ? { disconnection_reason: params.reason } : {}),
		...(params.gracePeriodEndsAt ? { grace_period_ends_at: params.gracePeriodEndsAt } : {})
	};
	return channel;
}

function getOrCreateMemDemoLeadRecords(organizationId: string, ownerUserId: string | null) {
	const s = getState();
	const org = getOrganizationById(organizationId);
	if (!org) throw new Error('Workspace no encontrado');

	const openStages = s.stages
		.filter((st) => st.organization_id === organizationId && !st.is_terminal)
		.sort((a, b) => a.position - b.position);
	if (openStages.length === 0) {
		throw new Error('No hay etapas activas en el pipeline');
	}
	const firstStage = openStages[0];
	const nowIso = new Date().toISOString();

	let contact = s.contacts.find(
		(c) => c.organization_id === organizationId && c.email === DEMO_SIM_CONTACT_EMAIL
	);
	if (!contact) {
		contact = {
			id: `cnt_demo_${organizationId}`,
			organization_id: organizationId,
			name: DEMO_SIM_CONTACT_NAME,
			company: 'Simulador IA',
			role_title: 'Prospecto de prueba',
			avatar_url: null,
			email: DEMO_SIM_CONTACT_EMAIL,
			phone: null,
			owner_user_id: ownerUserId,
			tags: ['demo-ia'],
			lead_score: 50,
			lead_summary: 'Listo para iniciar prueba con el asistente IA.',
			ai_intent_label: 'Lead nuevo (simulación)',
			next_step_title: 'Esperando primer mensaje de prueba',
			next_step_at_label: 'Ahora',
			next_step_overdue: false,
			created_at: nowIso,
			updated_at: nowIso
		};
		s.contacts.unshift(contact);
	}

	let deal = s.deals.find(
		(d) => d.organization_id === organizationId && d.contact_id === contact.id
	);
	if (!deal) {
		const maxPos = s.deals
			.filter((d) => d.organization_id === organizationId && d.stage_id === firstStage.id)
			.reduce((max, d) => Math.max(max, d.position), 0);
		deal = {
			id: `deal_demo_${organizationId}`,
			organization_id: organizationId,
			pipeline_id: firstStage.pipeline_id,
			stage_id: firstStage.id,
			contact_id: contact.id,
			conversation_id: null,
			owner_user_id: ownerUserId,
			title: DEMO_SIM_DEAL_TITLE,
			deal_type: 'Prueba IA',
			value_cents: 0,
			currency: org.currency,
			position: maxPos + 1000,
			last_moved_by: 'ai',
			ai_last_reason: 'Lead nuevo listo para probar el asistente IA.',
			ai_updated_label: 'Ahora',
			next_step_title: 'Esperando primer mensaje de prueba',
			next_step_label: 'Ahora',
			next_step_overdue: false,
			stage_age_label: 'Recién creada',
			created_age_label: 'Creada hoy',
			qualification_data: {},
			created_at: nowIso,
			updated_at: nowIso
		};
		s.deals.push(deal);
	}

	return { openStages, firstStage, contact, deal };
}

export function ensureAndResetDemoLead(
	organizationId: string,
	ownerUserId: string | null
): DemoLeadState {
	const { firstStage, contact, deal } = getOrCreateMemDemoLeadRecords(organizationId, ownerUserId);
	const nowIso = new Date().toISOString();

	contact.name = DEMO_SIM_CONTACT_NAME;
	contact.company = 'Simulador IA';
	contact.tags = ['demo-ia'];
	contact.owner_user_id = ownerUserId ?? contact.owner_user_id;
	contact.lead_score = 50;
	contact.ai_intent_label = 'Lead nuevo (simulación)';
	contact.lead_summary = 'Listo para iniciar prueba con el asistente IA.';
	contact.next_step_title = 'Esperando primer mensaje de prueba';
	contact.next_step_at_label = 'Ahora';
	contact.updated_at = nowIso;

	deal.stage_id = firstStage.id;
	deal.owner_user_id = ownerUserId ?? deal.owner_user_id;
	deal.last_moved_by = 'ai';
	deal.ai_last_reason = 'Lead nuevo listo para probar el asistente IA.';
	deal.ai_updated_label = 'Ahora';
	deal.next_step_title = 'Esperando primer mensaje de prueba';
	deal.next_step_label = 'Ahora';
	deal.next_step_overdue = false;
	deal.qualification_data = {};
	deal.updated_at = nowIso;

	return {
		contactId: contact.id,
		dealId: deal.id,
		stageId: firstStage.id,
		stageName: firstStage.name,
		stageSlug: firstStage.slug
	};
}

export function syncDemoLeadStageFromAi(params: {
	organizationId: string;
	ownerUserId: string | null;
	recommendedStageName: string;
	intentSummary: string;
	followUpAction: string;
	needsHumanHandoff: boolean;
}): DemoLeadState {
	const { openStages, contact, deal } = getOrCreateMemDemoLeadRecords(
		params.organizationId,
		params.ownerUserId
	);
	const targetStage = matchOpenStage(openStages, params.recommendedStageName, deal.stage_id);
	const nowIso = new Date().toISOString();

	deal.stage_id = targetStage.id;
	deal.last_moved_by = 'ai';
	deal.ai_last_reason = params.intentSummary;
	deal.ai_updated_label = 'Ahora';
	deal.next_step_title = params.followUpAction;
	deal.next_step_label = params.followUpAction;
	deal.qualification_data = {
		demo_simulation: true,
		needs_human_handoff: params.needsHumanHandoff,
		recommended_stage_name: targetStage.name,
		updated_at: nowIso
	};
	deal.updated_at = nowIso;

	contact.ai_intent_label = params.intentSummary;
	contact.lead_summary = params.followUpAction;
	contact.next_step_title = params.followUpAction;
	contact.lead_score = scoreForDemoStage(targetStage.slug);
	contact.updated_at = nowIso;

	return {
		contactId: contact.id,
		dealId: deal.id,
		stageId: targetStage.id,
		stageName: targetStage.name,
		stageSlug: targetStage.slug
	};
}

export function getConversationAndChannel(organizationId: string, conversationId: string) {
	const s = getState();
	const conv =
		s.conversations.find(
			(c) => c.id === conversationId && c.organization_id === organizationId
		) ?? null;
	const channel = conv
		? (s.channels.find((ch) => ch.id === conv.channel_id && ch.organization_id === organizationId) ??
			null)
		: null;
	return { conv, channel };
}

export function getContactById(organizationId: string, contactId: string): Contact | null {
	const s = getState();
	return s.contacts.find((c) => c.id === contactId && c.organization_id === organizationId) ?? null;
}

export function getChannelById(organizationId: string, channelId: string): ConnectedChannel | null {
	const s = getState();
	return (
		s.channels.find((ch) => ch.id === channelId && ch.organization_id === organizationId) ?? null
	);
}

export function getConversationMessagesPage(
	organizationId: string,
	conversationId: string,
	opts: { beforeId?: number; afterId?: number; limit?: number } = {}
): { messages: Message[]; hasMore: boolean; nextBeforeId: number | null; nextAfterId?: number | null } {
	const limit = Math.min(100, Math.max(1, opts.limit ?? 40));
	const s = getState();
	const filtered = s.messages
		.filter(
			(m) =>
				m.organization_id === organizationId &&
				m.conversation_id === conversationId &&
				(opts.beforeId === undefined || m.id < opts.beforeId) && (opts.afterId === undefined || m.id > opts.afterId)
		)
		.sort((a, b) => opts.afterId !== undefined ? a.id - b.id : b.id - a.id);

	const hasMore = filtered.length > limit;
	const sliced = hasMore ? filtered.slice(0, limit) : filtered;
	const messages = opts.afterId !== undefined ? sliced : [...sliced].reverse();
	return {
		messages,
		hasMore,
		nextBeforeId: opts.afterId === undefined && hasMore ? (messages[0]?.id ?? null) : null,
		...(opts.afterId !== undefined ? { nextAfterId: hasMore ? (messages.at(-1)?.id ?? null) : null } : {})
	};
}

export function getAiDraftContext(org: Organization, conversationId: string) {
	const s = getState();
	const conv =
		s.conversations.find((c) => c.id === conversationId && c.organization_id === org.id) ?? null;
	const contact = conv
		? (s.contacts.find((c) => c.id === conv.contact_id && c.organization_id === org.id) ?? null)
		: null;
	const recentMessages = conv
		? s.messages
				.filter((m) => m.organization_id === org.id && m.conversation_id === conversationId)
				.slice(-15)
		: [];
	const aiSettings = s.aiSettings.find((a) => a.organization_id === org.id) ?? null;
	const readyDocs = s.knowledgeDocuments
		.filter((d) => d.organization_id === org.id && d.status === 'ready')
		.slice(0, 5);
	const openStages = s.stages
		.filter((st) => st.organization_id === org.id && !st.is_terminal)
		.sort((a, b) => a.position - b.position);
	const usagePeriod = s.usagePeriods.find((u) => u.organization_id === org.id) ?? null;
	const activeChannelsCount = s.channels.filter(
		(c) => c.organization_id === org.id && c.status === 'active'
	).length;
	const usageSummary = usagePeriod ? getUsageSummary(org, usagePeriod, activeChannelsCount) : null;

	return {
		conv,
		contact,
		recentMessages,
		aiSettings,
		readyDocs,
		openStages,
		usageSummary
	};
}

export function replyToPublicComment(params: {
	organizationId: string;
	commentId: string;
	replyText: string;
	replyStatus?: PublicComment['public_reply_status'];
}): PublicComment {
	const s = getState();
	const comment = s.publicComments.find(
		(c) => c.id === params.commentId && c.organization_id === params.organizationId
	);
	if (!comment) throw new Error('Comentario no encontrado');

	const nowIso = new Date().toISOString();
	comment.public_reply = params.replyText;
	comment.public_reply_status = params.replyStatus ?? (comment.is_demo ? 'demo_local' : 'published');
	comment.public_replied_at = nowIso;
	comment.updated_at = nowIso;
	return comment;
}

export function resolvePublicComment(params: {
	organizationId: string;
	commentId: string;
	status: PublicComment['status'];
}): PublicComment {
	const s = getState();
	const comment = s.publicComments.find(
		(c) => c.id === params.commentId && c.organization_id === params.organizationId
	);
	if (!comment) throw new Error('Comentario no encontrado');

	comment.status = params.status;
	comment.updated_at = new Date().toISOString();
	return comment;
}

export function sendDmFromComment(params: {
	organizationId: string;
	commentId: string;
	userId: string;
	userName: string;
	messageBody: string;
	externalMessageId?: string | null;
	messageStatus?: Message['status'];
}): {
	comment: PublicComment;
	conversation: Conversation;
	message: Message;
	contact: Contact;
} {
	const s = getState();
	const comment = s.publicComments.find(
		(c) => c.id === params.commentId && c.organization_id === params.organizationId
	);
	if (!comment) throw new Error('Comentario no encontrado');

	const nowIso = new Date().toISOString();
	let contact = comment.contact_id
		? (s.contacts.find(
				(c) => c.id === comment.contact_id && c.organization_id === params.organizationId
			) ?? null)
		: null;

	if (!contact) {
		contact = {
			id: `cnt_${Date.now()}`,
			organization_id: params.organizationId,
			name: comment.author_name,
			company: '',
			role_title: '',
			avatar_url: null,
			email: null,
			phone: null,
			owner_user_id: params.userId,
			tags: ['Comentario'],
			lead_score: 55,
			lead_summary: `Contacto creado desde comentario en ${comment.platform}.`,
			ai_intent_label: 'Explorando',
			next_step_title: 'Seguimiento DM',
			next_step_at_label: 'Hoy',
			next_step_overdue: false,
			created_at: nowIso,
			updated_at: nowIso
		};
		s.contacts.push(contact);
		if (comment.author_handle) {
			s.identities.push({
				id: `id_${Date.now()}`,
				organization_id: params.organizationId,
				contact_id: contact.id,
				platform: comment.platform,
				external_user_id: `${comment.platform}_${comment.author_handle.replace(/^@/, '')}`,
				username_or_phone: comment.author_handle,
				created_at: nowIso
			});
		}
		comment.contact_id = contact.id;
	}

	const channel =
		(comment.channel_id
			? s.channels.find(
					(ch) => ch.id === comment.channel_id && ch.organization_id === params.organizationId
				)
			: null) ??
		s.channels.find(
			(ch) => ch.organization_id === params.organizationId && ch.platform === comment.platform
		) ??
		s.channels.find((ch) => ch.organization_id === params.organizationId) ??
		null;

	if (!channel) throw new Error('No hay canal conectado para enviar DM');

	let conv = comment.dm_conversation_id
		? (s.conversations.find(
				(c) => c.id === comment.dm_conversation_id && c.organization_id === params.organizationId
			) ?? null)
		: null;

	const linkedPost = comment.post_id
		? (s.contentPosts.find(
				(p) => p.id === comment.post_id && p.organization_id === params.organizationId
			) ?? null)
		: null;

	if (!conv) {
		conv = {
			id: `conv_${Date.now()}`,
			organization_id: params.organizationId,
			channel_id: channel.id,
			contact_id: contact.id,
			external_thread_id: `thr_cmt_${comment.id}`,
			platform: comment.platform,
			status: 'open',
			assigned_to: params.userId,
			needs_reply: false,
			ai_paused: true,
			ai_handoff_reason: 'DM iniciado desde comentario',
			ai_reply_count: 0,
			ai_processing_locked_until: null,
			last_processed_inbound_message_id: null,
			last_inbound_at: nowIso,
			last_message_preview: params.messageBody.slice(0, 140),
			last_message_at: nowIso,
			display_time: 'Ahora',
			unread_count: 0,
			source_post_id: comment.post_id,
			source_ad_id: null,
			source_comment_id: comment.id,
			origin_type: 'comment',
			origin_label: linkedPost
				? `Comentario en «${linkedPost.title}»`
				: `Comentario de ${comment.author_handle || comment.author_name}`,
			created_at: nowIso,
			updated_at: nowIso
		};
		s.conversations.push(conv);
	} else {
		conv.ai_paused = true;
		conv.needs_reply = false;
		conv.last_message_preview = params.messageBody.slice(0, 140);
		conv.last_message_at = nowIso;
		conv.display_time = 'Ahora';
		conv.updated_at = nowIso;
	}

	comment.dm_conversation_id = conv.id;
	comment.updated_at = nowIso;

	const message: Message = {
		id: s.nextMessageId++,
		organization_id: params.organizationId,
		conversation_id: conv.id,
		channel_id: channel.id,
		external_message_id: params.externalMessageId ?? `dm_cmt_${Date.now()}`,
		direction: 'outbound',
		sender_type: 'agent',
		sender_user_id: params.userId,
		sender_label: params.userName,
		body: params.messageBody,
		attachments: [],
		status: params.messageStatus ?? 'sent',
		error_code: null,
		error_detail: null,
		day_group: 'Hoy',
		display_time: 'Ahora',
		created_at: nowIso
	};
	s.messages.push(message);

	s.timelineEvents.unshift({
		id: `evt_${Date.now()}`,
		organization_id: params.organizationId,
		contact_id: contact.id,
		deal_id: null,
		title: 'DM enviado desde comentario',
		detail: `${params.userName} · ${comment.platform}`,
		timestamp_label: 'Hoy',
		created_at: nowIso
	});

	return { comment, conversation: conv, message, contact };
}

export function replyToReview(params: {
	organizationId: string;
	reviewId: string;
	userId: string;
	replyText: string;
	replyStatus?: Review['reply_status'];
}): Review {
	const s = getState();
	const review = s.reviews.find(
		(r) => r.id === params.reviewId && r.organization_id === params.organizationId
	);
	if (!review) throw new Error('Reseña no encontrada');

	const nowIso = new Date().toISOString();
	review.public_reply = params.replyText;
	review.reply_status = params.replyStatus ?? (review.is_demo ? 'demo_local' : 'published');
	review.replied_at = nowIso;
	review.replied_by = params.userId;
	review.updated_at = nowIso;
	return review;
}

export function getContentPostById(
	organizationId: string,
	postId: string
): ContentPost | null {
	const s = getState();
	return (
		s.contentPosts.find((p) => p.id === postId && p.organization_id === organizationId) ?? null
	);
}

export function getAdCampaignById(
	organizationId: string,
	campaignId: string
): AdCampaign | null {
	const s = getState();
	return (
		s.adCampaigns.find((c) => c.id === campaignId && c.organization_id === organizationId) ??
		null
	);
}

export function createContentPost(params: {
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
}): ContentPost {
	const s = getState();
	const org = getOrganizationById(params.organizationId);
	if (!org) throw new Error('Workspace no encontrado');

	const nowIso = new Date().toISOString();
	const post: ContentPost = {
		id: `post_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		title: params.title,
		caption: params.caption,
		channel_ids: params.channelIds ?? [],
		platform: params.platform,
		media_urls: params.mediaUrls ?? [],
		status: params.status,
		scheduled_at: params.status === 'scheduled' ? (params.scheduledAt ?? null) : null,
		published_at: params.status === 'published' ? nowIso : null,
		timezone: params.timezone ?? org.timezone ?? 'America/Mexico_City',
		external_post_id: params.externalPostId ?? null,
		publish_error: params.publishError ?? null,
		is_demo: false,
		created_by: params.userId,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.contentPosts.unshift(post);
	return post;
}

export function updateContentPost(params: {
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
}): ContentPost {
	const s = getState();
	const post = s.contentPosts.find(
		(p) => p.id === params.postId && p.organization_id === params.organizationId
	);
	if (!post) throw new Error('Publicación no encontrada');

	const nowIso = new Date().toISOString();
	if (params.title !== undefined) post.title = params.title;
	if (params.caption !== undefined) post.caption = params.caption;
	if (params.platform !== undefined) post.platform = params.platform;
	if (params.channelIds !== undefined) post.channel_ids = params.channelIds;
	if (params.mediaUrls !== undefined) post.media_urls = params.mediaUrls;
	if (params.timezone !== undefined) post.timezone = params.timezone;
	if (params.externalPostId !== undefined) post.external_post_id = params.externalPostId;
	if (params.publishError !== undefined) post.publish_error = params.publishError;
	const effectiveStatus = params.status ?? post.status;
	if (params.scheduledAt !== undefined) {
		post.scheduled_at = params.scheduledAt;
	}
	if (params.status !== undefined) {
		post.status = params.status;
		if (params.status === 'published' && !post.published_at) {
			post.published_at = nowIso;
		}
	}
	if (effectiveStatus === 'draft' || effectiveStatus === 'published') {
		post.scheduled_at = null;
	}
	post.updated_at = nowIso;
	return post;
}

export function deleteContentPost(params: { organizationId: string; postId: string }): void {
	const s = getState();
	const idx = s.contentPosts.findIndex(
		(p) => p.id === params.postId && p.organization_id === params.organizationId
	);
	if (idx === -1) throw new Error('Publicación no encontrada');
	s.contentPosts.splice(idx, 1);
}

export function listMediaAssets(organizationId: string): MediaAsset[] {
	const s = getState();
	return s.mediaAssets
		.filter((a) => a.organization_id === organizationId)
		.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function createMediaAsset(params: {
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
}): MediaAsset {
	const s = getState();
	const asset: MediaAsset = {
		id: params.id ?? crypto.randomUUID(),
		organization_id: params.organizationId,
		storage_path: params.storagePath,
		file_name: params.fileName,
		mime_type: params.mimeType,
		media_kind: params.mediaKind,
		size_bytes: params.sizeBytes,
		original_size_bytes: params.originalSizeBytes ?? null,
		width: params.width ?? null,
		height: params.height ?? null,
		created_by: params.userId,
		created_at: new Date().toISOString(),
		url: buildContentMediaUrl(params.organizationId, params.storagePath)
	};
	s.mediaAssets.unshift(asset);
	return asset;
}

export function deleteMediaAsset(params: { organizationId: string; assetId: string }): MediaAsset {
	const s = getState();
	const idx = s.mediaAssets.findIndex(
		(a) => a.id === params.assetId && a.organization_id === params.organizationId
	);
	if (idx === -1) throw new Error('Archivo no encontrado en Medios');
	const [removed] = s.mediaAssets.splice(idx, 1);
	return removed;
}

export function createAdCampaign(params: {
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
}): AdCampaign {
	const s = getState();
	const org = getOrganizationById(params.organizationId);
	if (!org) throw new Error('Workspace no encontrado');

	if (params.sourcePostId) {
		const validPost = s.contentPosts.find(
			(p) => p.id === params.sourcePostId && p.organization_id === params.organizationId
		);
		if (!validPost) throw new Error('La publicación de origen no pertenece a este workspace');
	}

	const nowMs = Date.now();
	const nowIso = new Date(nowMs).toISOString();
	const dailyBudgetCents = Math.round(params.dailyBudgetAmount * 100);
	const campaign: AdCampaign = {
		id: `ad_${nowMs}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		source_post_id: params.sourcePostId ?? null,
		name: params.name,
		platform: params.platform,
		objective: params.objective,
		currency: params.currency,
		daily_budget_cents: dailyBudgetCents,
		duration_days: params.durationDays,
		status: params.status,
		external_campaign_id: params.externalCampaignId ?? null,
		external_ad_id: params.externalAdId ?? null,
		external_ad_account_id: params.externalAdAccountId ?? null,
		external_account_id: params.externalAccountId ?? null,
		metrics: {
			audience: params.audienceLabel || 'Ciudad de México · +10 km',
			max_spend_cents: dailyBudgetCents * params.durationDays,
			conversations_started: 0,
			spend_cents: 0,
			...(params.extraMetrics ?? {})
		},
		starts_at: params.status === 'active' ? nowIso : null,
		ends_at:
			params.status === 'active'
				? new Date(nowMs + params.durationDays * 86400_000).toISOString()
				: null,
		is_demo: false,
		created_by: params.userId,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.adCampaigns.unshift(campaign);
	return campaign;
}

export function updateAdCampaignStatus(params: {
	organizationId: string;
	campaignId: string;
	status: Extract<AdCampaign['status'], 'draft' | 'active' | 'paused' | 'completed'>;
	extraMetrics?: Record<string, unknown>;
}): AdCampaign {
	const s = getState();
	const campaign = s.adCampaigns.find(
		(c) => c.id === params.campaignId && c.organization_id === params.organizationId
	);
	if (!campaign) throw new Error('Campaña no encontrada');

	const nowMs = Date.now();
	const nowIso = new Date(nowMs).toISOString();
	campaign.status = params.status;
	if (params.status === 'active' && !campaign.starts_at) {
		campaign.starts_at = nowIso;
		campaign.ends_at = new Date(nowMs + campaign.duration_days * 86400_000).toISOString();
	}
	if (params.extraMetrics) {
		campaign.metrics = { ...campaign.metrics, ...params.extraMetrics };
	}
	campaign.updated_at = nowIso;
	return campaign;
}

export function upsertSyncedContentPosts(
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
	}>
): number {
	const s = getState();
	const nowIso = new Date().toISOString();
	let synced = 0;

	for (const item of posts) {
		const existing = s.contentPosts.find(
			(p) => p.organization_id === organizationId && p.external_post_id === item.externalPostId
		);
		const ch = item.externalAccountId
			? s.channels.find(
					(c) => c.organization_id === organizationId && c.external_account_id === item.externalAccountId
				)
			: undefined;

		if (existing) {
			existing.title = item.title;
			existing.caption = item.content;
			existing.platform = item.platform;
			existing.media_urls = item.mediaUrls;
			existing.status = item.status;
			existing.scheduled_at = item.scheduledAt;
			existing.published_at = item.publishedAt ?? existing.published_at;
			existing.timezone = item.timezone;
			existing.publish_error = item.status === 'failed' ? 'Error al publicar en plataforma' : null;
			if (ch && existing.channel_ids.length === 0) existing.channel_ids = [ch.id];
			existing.updated_at = nowIso;
			synced++;
		} else {
			s.contentPosts.unshift({
				id: `post_sync_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
				organization_id: organizationId,
				title: item.title,
				caption: item.content,
				channel_ids: ch ? [ch.id] : [],
				platform: item.platform,
				media_urls: item.mediaUrls,
				status: item.status,
				scheduled_at: item.scheduledAt,
				published_at: item.publishedAt,
				timezone: item.timezone,
				external_post_id: item.externalPostId,
				publish_error: null,
				is_demo: false,
				created_by: userId,
				created_at: nowIso,
				updated_at: nowIso
			});
			synced++;
		}
	}
	return synced;
}

export function upsertSyncedAdCampaigns(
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
	}>
): number {
	const s = getState();
	const nowIso = new Date().toISOString();
	let synced = 0;

	for (const item of campaigns) {
		const existing = s.adCampaigns.find(
			(c) =>
				c.organization_id === organizationId &&
				c.external_campaign_id === item.externalCampaignId
		);
		if (existing) {
			existing.name = item.name;
			existing.status = item.status;
			if (item.dailyBudgetCents > 0) existing.daily_budget_cents = item.dailyBudgetCents;
			if (item.adAccountId) existing.external_ad_account_id = item.adAccountId;
			existing.external_account_id = item.externalAccountId;
			existing.metrics = { ...existing.metrics, ...item.metrics };
			existing.updated_at = nowIso;
			synced++;
		} else {
			s.adCampaigns.unshift({
				id: `ad_sync_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
				organization_id: organizationId,
				source_post_id: null,
				name: item.name,
				platform: item.platform,
				objective: 'messages',
				currency: item.currency === 'USD' ? 'USD' : 'MXN',
				daily_budget_cents: item.dailyBudgetCents,
				duration_days: 7,
				status: item.status,
				external_campaign_id: item.externalCampaignId,
				external_ad_id: null,
				external_ad_account_id: item.adAccountId,
				external_account_id: item.externalAccountId,
				metrics: item.metrics,
				starts_at: item.status === 'active' ? nowIso : null,
				ends_at: null,
				is_demo: false,
				created_by: userId,
				created_at: nowIso,
				updated_at: nowIso
			});
			synced++;
		}
	}
	return synced;
}

export function updateContentPostByExternalId(params: {
	externalPostId: string;
	status: ContentPost['status'];
	publishedAt?: string;
	publishError?: string | null;
}): boolean {
	const s = getState();
	const post = s.contentPosts.find((p) => p.external_post_id === params.externalPostId);
	if (!post) return false;
	post.status = params.status;
	if (params.status === 'published') {
		post.scheduled_at = null;
	}
	if (params.publishedAt) {
		post.published_at = params.publishedAt;
	} else if (params.status === 'published' && !post.published_at) {
		post.published_at = new Date().toISOString();
	}
	post.publish_error =
		params.status === 'failed'
			? (params.publishError ?? 'Error al publicar en plataforma')
			: null;
	post.updated_at = new Date().toISOString();
	return true;
}

export function updateAdCampaignStatusByExternalId(params: {
	externalCampaignId: string;
	status: AdCampaign['status'];
}): boolean {
	const s = getState();
	const camp = s.adCampaigns.find((c) => c.external_campaign_id === params.externalCampaignId);
	if (!camp) return false;
	camp.status = params.status;
	camp.updated_at = new Date().toISOString();
	return true;
}

export function attributeConversationFromReferral(params: {
	externalAccountId: string;
	externalThreadId?: string;
	referralAdId?: string;
	referralPostId?: string;
	referralTitle?: string;
	referralCtwaClid?: string;
	referralSourceUrl?: string;
}): boolean {
	if (!params.externalThreadId || (!params.referralAdId && !params.referralCtwaClid)) return false;
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return false;

	const s = getState();
	const conv = s.conversations.find(
		(c) =>
			c.organization_id === channel.organization_id &&
			c.channel_id === channel.id &&
			c.external_thread_id === params.externalThreadId
	);
	if (!conv) return false;

	const incomingAttr: AttributionData | null =
		params.referralCtwaClid || params.referralSourceUrl
			? {
					...(params.referralCtwaClid ? { ctwa_clid: params.referralCtwaClid } : {}),
					...(params.referralSourceUrl ? { landing_url: params.referralSourceUrl } : {}),
					captured_at: new Date().toISOString()
				}
			: null;

	if (incomingAttr) {
		conv.attribution = mergeAttributionData(conv.attribution, incomingAttr);
		const contact = s.contacts.find(
			(ct) => ct.id === conv.contact_id && ct.organization_id === channel.organization_id
		);
		if (contact) {
			contact.attribution = mergeAttributionData(contact.attribution, incomingAttr);
		}
	}

	if (conv.source_ad_id || !params.referralAdId) {
		conv.updated_at = new Date().toISOString();
		return false;
	}

	const campaign = s.adCampaigns.find(
		(c) =>
			c.organization_id === channel.organization_id &&
			(c.external_ad_id === params.referralAdId ||
				c.external_campaign_id === params.referralAdId)
	);
	if (!campaign) return false;

	conv.source_ad_id = campaign.id;
	conv.source_post_id = campaign.source_post_id;
	conv.origin_type = 'ad';
	conv.origin_label = campaign.name || params.referralTitle || 'Anuncio';
	conv.updated_at = new Date().toISOString();
	return true;
}

export function getPublicCommentById(
	organizationId: string,
	commentId: string
): PublicComment | null {
	const s = getState();
	return (
		s.publicComments.find(
			(c) => c.id === commentId && c.organization_id === organizationId
		) ?? null
	);
}

export function getReviewById(organizationId: string, reviewId: string): Review | null {
	const s = getState();
	return (
		s.reviews.find((r) => r.id === reviewId && r.organization_id === organizationId) ?? null
	);
}

export function deleteAdCampaign(params: { organizationId: string; campaignId: string }): void {
	const s = getState();
	const idx = s.adCampaigns.findIndex(
		(c) => c.id === params.campaignId && c.organization_id === params.organizationId
	);
	if (idx === -1) throw new Error('Campaña no encontrada');
	const existing = s.adCampaigns[idx];
	if (existing.status !== 'draft' || existing.external_campaign_id) {
		throw new Error('Solo puedes eliminar borradores locales que aún no se han lanzado.');
	}
	s.adCampaigns.splice(idx, 1);
}

export function ingestInboundComment(params: {
	externalAccountId: string;
	externalCommentId: string;
	externalPostId?: string;
	platform: CommentPlatform;
	authorName: string;
	authorHandle: string;
	body: string;
}): { id: string; organizationId: string; deduplicated: boolean } | null {
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	const s = getState();
	const existing = s.publicComments.find(
		(c) =>
			c.organization_id === channel.organization_id &&
			c.external_comment_id === params.externalCommentId
	);
	if (existing) {
		return { id: existing.id, organizationId: channel.organization_id, deduplicated: true };
	}

	const linkedPost = params.externalPostId
		? s.contentPosts.find(
				(p) =>
					p.organization_id === channel.organization_id &&
					p.external_post_id === params.externalPostId
			)
		: undefined;

	const nowIso = new Date().toISOString();
	const created: PublicComment = {
		id: `cmt_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: channel.organization_id,
		channel_id: channel.id,
		post_id: linkedPost?.id ?? null,
		contact_id: null,
		dm_conversation_id: null,
		external_comment_id: params.externalCommentId,
		external_post_id: params.externalPostId ?? null,
		platform: params.platform,
		author_name: params.authorName || 'Cliente',
		author_handle: params.authorHandle || '',
		body: params.body,
		public_reply: null,
		public_reply_status: 'none',
		public_replied_at: null,
		status: 'open',
		assigned_to: null,
		is_demo: false,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.publicComments.unshift(created);
	return { id: created.id, organizationId: channel.organization_id, deduplicated: false };
}

export function ingestInboundReview(params: {
	externalAccountId: string;
	externalReviewId: string;
	providerPlatform: 'google' | 'facebook';
	authorName: string;
	rating: number;
	body: string;
}): { id: string; organizationId: string; deduplicated: boolean } | null {
	const channel = findChannelByExternalAccountId(params.externalAccountId);
	if (!channel) return null;

	const s = getState();
	const existing = s.reviews.find(
		(r) =>
			r.organization_id === channel.organization_id &&
			r.external_review_id === params.externalReviewId
	);
	if (existing) {
		return { id: existing.id, organizationId: channel.organization_id, deduplicated: true };
	}

	const nowIso = new Date().toISOString();
	const created: Review = {
		id: `rev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: channel.organization_id,
		channel_id: channel.id,
		external_review_id: params.externalReviewId,
		provider_platform: params.providerPlatform,
		author_name: params.authorName || 'Cliente',
		rating: Math.min(5, Math.max(1, Math.round(params.rating))),
		body: params.body,
		public_reply: null,
		reply_status: 'unanswered',
		replied_at: null,
		replied_by: null,
		is_demo: false,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.reviews.unshift(created);
	return { id: created.id, organizationId: channel.organization_id, deduplicated: false };
}

export function upsertSyncedComments(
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
	}>
): number {
	const s = getState();
	let synced = 0;
	for (const item of comments) {
		const existing = s.publicComments.find(
			(c) =>
				c.organization_id === organizationId &&
				c.external_comment_id === item.externalCommentId
		);
		const linkedPost = s.contentPosts.find(
			(p) =>
				p.organization_id === organizationId &&
				p.external_post_id === item.externalPostId
		);
		const ch = s.channels.find(
			(c) =>
				c.organization_id === organizationId &&
				c.external_account_id === item.externalAccountId
		);

		if (existing) {
			existing.body = item.body;
			if (linkedPost) existing.post_id = linkedPost.id;
			if (item.externalPostId) existing.external_post_id = item.externalPostId;
			existing.updated_at = new Date().toISOString();
			synced++;
		} else {
			s.publicComments.unshift({
				id: `cmt_sync_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
				organization_id: organizationId,
				channel_id: ch?.id ?? null,
				post_id: linkedPost?.id ?? null,
				contact_id: null,
				dm_conversation_id: null,
				external_comment_id: item.externalCommentId,
				external_post_id: item.externalPostId || null,
				platform: item.platform,
				author_name: item.authorName || 'Cliente',
				author_handle: item.authorHandle || '',
				body: item.body,
				public_reply: null,
				public_reply_status: 'none',
				public_replied_at: null,
				status: 'open',
				assigned_to: null,
				is_demo: false,
				created_at: item.createdAt,
				updated_at: item.createdAt
			});
			synced++;
		}
	}
	return synced;
}

export function upsertSyncedReviews(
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
	}>
): number {
	const s = getState();
	let synced = 0;
	for (const item of reviews) {
		const existing = s.reviews.find(
			(r) =>
				r.organization_id === organizationId &&
				r.external_review_id === item.externalReviewId
		);
		const ch = s.channels.find(
			(c) =>
				c.organization_id === organizationId &&
				c.external_account_id === item.externalAccountId
		);

		if (existing) {
			existing.body = item.body;
			existing.rating = item.rating;
			if (item.publicReply && !existing.public_reply) {
				existing.public_reply = item.publicReply;
				existing.reply_status = 'published';
				existing.replied_at = item.repliedAt ?? new Date().toISOString();
			}
			existing.updated_at = new Date().toISOString();
			synced++;
		} else {
			s.reviews.unshift({
				id: `rev_sync_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
				organization_id: organizationId,
				channel_id: ch?.id ?? null,
				external_review_id: item.externalReviewId,
				provider_platform: item.providerPlatform,
				author_name: item.authorName || 'Cliente',
				rating: Math.min(5, Math.max(1, Math.round(item.rating))),
				body: item.body,
				public_reply: item.publicReply,
				reply_status: item.publicReply ? 'published' : 'unanswered',
				replied_at: item.repliedAt,
				replied_by: null,
				is_demo: false,
				created_at: item.createdAt,
				updated_at: item.createdAt
			});
			synced++;
		}
	}
	return synced;
}

export function listAdCapiDestinations(organizationId: string): AdCapiDestination[] {
	const s = getState();
	return s.adCapiDestinations.filter((d) => d.organization_id === organizationId);
}

export function upsertAdCapiDestination(params: {
	organizationId: string;
	channelId?: string | null;
	platform: AdsPlatform;
	externalAccountId: string;
	destinationId: string;
	label?: string;
	isActive?: boolean;
}): AdCapiDestination {
	const s = getState();
	const nowIso = new Date().toISOString();
	const existing = s.adCapiDestinations.find(
		(d) =>
			d.organization_id === params.organizationId &&
			d.platform === params.platform &&
			d.destination_id === params.destinationId
	);
	if (existing) {
		existing.channel_id = params.channelId ?? existing.channel_id;
		existing.external_account_id = params.externalAccountId;
		existing.label = params.label ?? existing.label;
		existing.is_active = params.isActive ?? true;
		existing.updated_at = nowIso;
		return existing;
	}
	const created: AdCapiDestination = {
		id: `capi_dest_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		channel_id: params.channelId ?? null,
		platform: params.platform,
		external_account_id: params.externalAccountId,
		destination_id: params.destinationId,
		label: params.label ?? '',
		is_active: params.isActive ?? true,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.adCapiDestinations.unshift(created);
	return created;
}

export function deleteAdCapiDestination(params: {
	organizationId: string;
	destinationRowId: string;
}): void {
	const s = getState();
	const idx = s.adCapiDestinations.findIndex(
		(d) => d.id === params.destinationRowId && d.organization_id === params.organizationId
	);
	if (idx !== -1) s.adCapiDestinations.splice(idx, 1);
}

export function listAdConversionEvents(organizationId: string, limit = 20): AdConversionEvent[] {
	const s = getState();
	return s.adConversionEvents
		.filter((ev) => ev.organization_id === organizationId)
		.slice(0, limit);
}

export function listAdTrackingSites(organizationId: string): AdTrackingSite[] {
	const s = getState();
	return s.adTrackingSites.filter((site) => site.organization_id === organizationId);
}

export function upsertAdTrackingSite(params: {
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
}): AdTrackingSite {
	const s = getState();
	const nowIso = new Date().toISOString();
	const normDomain = params.domain.trim().toLowerCase();
	const existing = s.adTrackingSites.find(
		(site) => site.organization_id === params.organizationId && site.domain === normDomain
	);
	if (existing) {
		existing.mode = params.mode ?? existing.mode;
		existing.allowed_domains = params.allowedDomains ?? existing.allowed_domains;
		existing.zernio_site_id = params.zernioSiteId ?? existing.zernio_site_id;
		existing.zernio_site_key = params.zernioSiteKey ?? existing.zernio_site_key;
		existing.custom_hostname =
			params.customHostname !== undefined ? params.customHostname : existing.custom_hostname;
		existing.custom_hostname_status =
			params.customHostnameStatus !== undefined
				? params.customHostnameStatus
				: existing.custom_hostname_status;
		existing.dns_cname_name =
			params.dnsCnameName !== undefined ? params.dnsCnameName : existing.dns_cname_name;
		existing.dns_cname_target =
			params.dnsCnameTarget !== undefined ? params.dnsCnameTarget : existing.dns_cname_target;
		existing.install_snippet =
			params.installSnippet !== undefined ? params.installSnippet : existing.install_snippet;
		existing.setup_status = params.setupStatus ?? existing.setup_status;
		existing.checks = params.checks ?? existing.checks;
		existing.capture_forms = params.captureForms ?? existing.capture_forms;
		existing.is_active = params.isActive ?? existing.is_active;
		existing.updated_at = nowIso;
		return existing;
	}
	const created: AdTrackingSite = {
		id: `tsite_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		mode: params.mode ?? 'okeo_pixel',
		domain: normDomain,
		allowed_domains: params.allowedDomains ?? [normDomain],
		public_key: params.publicKey,
		zernio_site_id: params.zernioSiteId ?? null,
		zernio_site_key: params.zernioSiteKey ?? null,
		custom_hostname: params.customHostname ?? null,
		custom_hostname_status: params.customHostnameStatus ?? null,
		dns_cname_name: params.dnsCnameName ?? null,
		dns_cname_target: params.dnsCnameTarget ?? null,
		install_snippet: params.installSnippet ?? null,
		setup_status: params.setupStatus ?? 'pending',
		checks: params.checks ?? [],
		capture_forms: params.captureForms ?? true,
		is_active: params.isActive ?? true,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.adTrackingSites.unshift(created);
	return created;
}

export function deleteAdTrackingSite(params: { organizationId: string; siteRowId: string }): void {
	const s = getState();
	const idx = s.adTrackingSites.findIndex(
		(site) => site.id === params.siteRowId && site.organization_id === params.organizationId
	);
	if (idx !== -1) s.adTrackingSites.splice(idx, 1);
}

export function listAdSalesSources(organizationId: string): AdSalesSource[] {
	const s = getState();
	return s.adSalesSources.filter((src) => src.organization_id === organizationId);
}

export function upsertAdSalesSource(params: {
	organizationId: string;
	sourceType: SalesSourceType;
	label: string;
	externalAccountId?: string | null;
	webhookTokenHash?: string | null;
	webhookTokenPrefix?: string | null;
	isActive?: boolean;
	metadata?: Record<string, unknown>;
}): AdSalesSource {
	const s = getState();
	const nowIso = new Date().toISOString();
	const existing = s.adSalesSources.find(
		(src) => src.organization_id === params.organizationId && src.source_type === params.sourceType
	);
	if (existing) {
		existing.label = params.label.trim();
		existing.external_account_id = params.externalAccountId ?? existing.external_account_id;
		existing.webhook_token_prefix = params.webhookTokenPrefix ?? existing.webhook_token_prefix;
		existing.is_active = params.isActive ?? true;
		existing.metadata = params.metadata ?? existing.metadata;
		existing.updated_at = nowIso;
		return existing;
	}
	const created: AdSalesSource = {
		id: `ssrc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		source_type: params.sourceType,
		label: params.label.trim(),
		external_account_id: params.externalAccountId ?? null,
		webhook_token_prefix: params.webhookTokenPrefix ?? null,
		is_active: params.isActive ?? true,
		metadata: params.metadata ?? {},
		created_at: nowIso,
		updated_at: nowIso
	};
	s.adSalesSources.unshift(created);
	return created;
}

export function deleteAdSalesSource(params: { organizationId: string; sourceRowId: string }): void {
	const s = getState();
	const idx = s.adSalesSources.findIndex(
		(src) => src.id === params.sourceRowId && src.organization_id === params.organizationId
	);
	if (idx !== -1) s.adSalesSources.splice(idx, 1);
}

export function updateStageCapiMappings(
	organizationId: string,
	mappings: Record<string, CapiEventName | ''>
): PipelineStage[] {
	const s = getState();
	const stages = s.stages.filter((st) => st.organization_id === organizationId);
	for (const stage of stages) {
		if (mappings[stage.id] !== undefined) {
			stage.capi_event_name = mappings[stage.id] === '' ? null : (mappings[stage.id] as CapiEventName);
		}
	}
	return stages.sort((a, b) => a.position - b.position);
}

export function listCommentAutomations(organizationId: string): CommentAutomation[] {
	const s = getState();
	return s.commentAutomations
		.filter((ca) => ca.organization_id === organizationId)
		.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function createCommentAutomation(params: {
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
}): CommentAutomation {
	const s = getState();
	const nowIso = new Date().toISOString();
	const created: CommentAutomation = {
		id: `cmt_auto_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
		organization_id: params.organizationId,
		channel_id: params.channelId,
		platform: params.platform,
		name: params.name.trim(),
		external_automation_id: params.externalAutomationId ?? null,
		trigger_type: params.triggerType,
		platform_post_id: params.platformPostId?.trim() || null,
		keywords: params.keywords,
		match_mode: params.matchMode,
		public_reply: params.publicReply.trim(),
		dm_message: params.dmMessage.trim(),
		dm_buttons: params.dmButtons ?? [],
		is_active: params.isActive ?? true,
		trigger_count: 0,
		last_triggered_at: null,
		created_at: nowIso,
		updated_at: nowIso
	};
	s.commentAutomations.unshift(created);
	return created;
}

export function updateCommentAutomation(params: {
	organizationId: string;
	automationId: string;
	isActive: boolean;
}): CommentAutomation {
	const s = getState();
	const target = s.commentAutomations.find(
		(ca) => ca.id === params.automationId && ca.organization_id === params.organizationId
	);
	if (!target) throw new Error('Automatización no encontrada');
	target.is_active = params.isActive;
	target.updated_at = new Date().toISOString();
	return target;
}

export function deleteCommentAutomation(
	organizationId: string,
	automationId: string
): CommentAutomation | null {
	const s = getState();
	const idx = s.commentAutomations.findIndex(
		(ca) => ca.id === automationId && ca.organization_id === organizationId
	);
	if (idx === -1) return null;
	const [removed] = s.commentAutomations.splice(idx, 1);
	return removed ?? null;
}
