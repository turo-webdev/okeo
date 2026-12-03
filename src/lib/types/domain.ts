export type OrgRole = 'owner' | 'admin' | 'agent' | 'viewer';
export type OrganicPlatform =
	| 'whatsapp'
	| 'instagram'
	| 'facebook'
	| 'googlebusiness'
	| 'tiktok'
	| 'youtube'
	| 'linkedin';
export type AdsPlatform = 'metaads' | 'googleads' | 'tiktokads';
export type AdsPageTab = 'campaigns' | 'results';
export type Platform = OrganicPlatform | AdsPlatform;
export type ContentPlatform =
	| 'instagram'
	| 'facebook'
	| 'whatsapp'
	| 'tiktok'
	| 'youtube'
	| 'linkedin'
	| 'googlebusiness';
export type CommentPlatform = 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'linkedin';
export type AdCampaignPlatform = 'instagram' | 'facebook' | 'metaads' | 'googleads' | 'tiktokads';
export type ReviewPlatform = 'google' | 'facebook';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
export type BillingMode = 'trial' | 'per_channel';
export type ChannelStatus = 'active' | 'disconnected' | 'paused_billing' | 'error';
export type ConversationStatus = 'open' | 'pending' | 'closed';
export type ConversationOriginType = 'direct' | 'ad' | 'comment' | 'post';
export type ContentPostStatus = 'draft' | 'scheduled' | 'published' | 'failed';
export type AdCampaignObjective = 'messages' | 'traffic' | 'engagement';
export type AdCampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'error';
export type PublicCommentStatus = 'open' | 'resolved';
export type PublicReplyStatus = 'none' | 'queued' | 'published' | 'failed' | 'demo_local';
export type ReviewReplyStatus = 'unanswered' | 'published' | 'failed' | 'demo_local';
export type MessageDirection = 'inbound' | 'outbound';
export type MessageSenderType = 'contact' | 'agent' | 'ai' | 'external_human';
export type MessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
export type AiMode = 'copilot' | 'auto' | 'paused';
export type AiTone = 'friendly' | 'professional' | 'direct';
export type AiAgentRole = 'kindred' | 'pebble' | 'nook' | 'reach';
export type CommentAiMode = 'off' | 'copilot' | 'auto';
export type CommentPersonality = 'friendly' | 'playful' | 'professional';
export type CommentNegativePolicy = 'empathy_to_dm' | 'draft_only' | 'ignore';
export type CopywriterStyle = 'conversational' | 'educational' | 'bold' | 'minimal';
export type CommentAiIntent =
	| 'lead_info'
	| 'praise'
	| 'playful'
	| 'complaint'
	| 'question_public'
	| 'spam_or_troll';
export type AiSafetyRisk = 'low' | 'medium' | 'high';

export const DEFAULT_DM_REPLY_VARIATIONS: readonly string[] = [
	'¡Listo! Ya te enviamos la info por DM 🙌',
	'¡Te acabo de escribir por mensaje privado con todos los detalles!',
	'¡Revisado! Checa tus mensajes directos, ahí te compartimos todo ✨'
];
export type InboundAudioPolicy = 'transcribe_and_reply' | 'handoff_human';
export type ContactLifecycle = 'new_lead' | 'returning_lead' | 'existing_customer';
export type AiPauseSource =
	| 'manual_human'
	| 'external_human'
	| 'ai_handoff'
	| 'reply_limit'
	| 'audio_handoff';
export type AiConversationPhase =
	| 'greeting'
	| 'discovery'
	| 'recommendation'
	| 'closing'
	| 'support'
	| 'handoff';
export type AiUserSentiment = 'positive' | 'neutral' | 'frustrated';
export type StageTerminalOutcome = 'won' | 'lost';
export type CapiEventName = 'Lead' | 'QualifiedLead' | 'Purchase' | 'Disqualified';
export type CapiConversionStatus = 'queued' | 'sent' | 'failed' | 'skipped';
export type CapiActionSource =
	| 'web'
	| 'app'
	| 'offline'
	| 'crm'
	| 'phone_call'
	| 'system_generated'
	| 'business_messaging';
export type TrackingSiteMode = 'custom_domain' | 'okeo_pixel';
export type SalesSourceType = 'stripe' | 'webhook' | 'shopify';

export interface AttributionData {
	ctwa_clid?: string;
	fbc?: string;
	fbp?: string;
	fbclid?: string;
	gclid?: string;
	gbraid?: string;
	wbraid?: string;
	ttclid?: string;
	visitor_id?: string;
	zrn?: string;
	utm_source?: string;
	utm_medium?: string;
	utm_campaign?: string;
	utm_content?: string;
	utm_term?: string;
	landing_url?: string;
	captured_at?: string;
}
export type KnowledgeSourceType = 'faq' | 'text' | 'file' | 'url';
export type KnowledgeStatus = 'processing' | 'ready' | 'error';
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export const ROLE_RANK: Record<OrgRole, number> = {
	viewer: 1,
	agent: 2,
	admin: 3,
	owner: 4
};

export function hasMinRole(role: OrgRole | null | undefined, minRole: OrgRole): boolean {
	if (!role) return false;
	return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export type BotGoal =
	| 'book_appointments'
	| 'quote_and_sell'
	| 'support_and_handoff'
	| 'qualify_leads'
	| 'grow_community';

export type OfferType = 'services' | 'products' | 'both' | 'other';

export interface OnboardingProfile {
	owner_name?: string;
	owner_email?: string;
	owner_whatsapp?: string;
	offer_type?: OfferType;
	offer_type_custom?: string;
	offer_summary?: string;
	price_range?: string;
	business_hours?: string;
	bot_goal?: BotGoal;
	tone?: AiSettings['tone'];
	auto_reply_enabled?: boolean;
	used_platforms?: Platform[];
	selected_platforms?: Platform[];
	first_platform?: Platform;
}

export interface Profile {
	id: string;
	full_name: string;
	initials: string;
	avatar_url: string | null;
	email: string;
	whatsapp_phone?: string | null;
	created_at: string;
	updated_at: string;
}

export interface Organization {
	id: string;
	public_id: string;
	name: string;
	slug: string;
	industry: string;
	language: string;
	currency: string;
	timezone: string;
	zernio_profile_id: string;
	subscription_status: SubscriptionStatus;
	billing_mode: BillingMode;
	stripe_customer_id: string | null;
	stripe_subscription_id: string | null;
	stripe_channel_item_id: string | null;
	stripe_ai_overage_item_id: string | null;
	channel_slots: number;
	included_ai_replies_per_channel: number;
	ai_overage_enabled: boolean;
	kb_document_limit: number;
	trial_ends_at: string | null;
	current_period_start: string;
	current_period_end: string;
	onboarding_completed_at: string | null;
	onboarding_profile?: OnboardingProfile | Record<string, unknown>;
	created_at: string;
}

export interface OrganizationMember {
	organization_id: string;
	user_id: string;
	role: OrgRole;
	profile: Profile;
	created_at: string;
}

export interface OrganizationInvitation {
	id: string;
	organization_id: string;
	organization_name: string;
	organization_slug: string;
	email: string;
	role: Exclude<OrgRole, 'owner'>;
	token_hash: string;
	demo_token: string;
	invited_by_name: string;
	status: InvitationStatus;
	expires_at: string;
	accepted_at: string | null;
	created_at: string;
}

export interface ConnectedChannel {
	id: string;
	organization_id: string;
	provider: 'zernio';
	platform: Platform;
	external_account_id: string;
	display_name: string;
	handle_or_phone: string;
	status: ChannelStatus;
	metadata: Record<string, unknown>;
	created_at: string;
	updated_at: string;
}

export interface Contact {
	id: string;
	organization_id: string;
	name: string;
	company: string | null;
	role_title: string | null;
	avatar_url: string | null;
	email: string | null;
	phone: string | null;
	owner_user_id: string | null;
	tags: string[];
	lead_score: number;
	lead_summary: string | null;
	ai_intent_label: string | null;
	next_step_title: string | null;
	next_step_at_label: string | null;
	next_step_overdue: boolean;
	attribution?: AttributionData;
	created_at: string;
	updated_at: string;
}

export interface ContactIdentity {
	id: string;
	organization_id: string;
	contact_id: string;
	platform: Platform;
	external_user_id: string;
	username_or_phone: string;
	created_at: string;
}

export interface ContactNote {
	id: number;
	organization_id: string;
	contact_id: string;
	conversation_id: string | null;
	author_user_id: string;
	author_name: string;
	body: string;
	created_at: string;
	display_time: string;
}

export interface MessageAttachment {
	storage_path: string;
	mime_type: string;
	file_name: string;
	size_bytes: number;
	kind: 'image' | 'audio' | 'file';
}

export interface Message {
	id: number;
	organization_id: string;
	conversation_id: string;
	channel_id: string;
	external_message_id: string | null;
	direction: MessageDirection;
	sender_type: MessageSenderType;
	sender_user_id: string | null;
	sender_label: string;
	body: string;
	attachments: MessageAttachment[];
	status: MessageStatus;
	error_code: string | null;
	error_detail: string | null;
	day_group: string;
	display_time: string;
	created_at: string;
}

export type MediaAssetKind = 'image' | 'video';

export interface MediaAsset {
	id: string;
	organization_id: string;
	storage_path: string;
	file_name: string;
	mime_type: string;
	media_kind: MediaAssetKind;
	size_bytes: number;
	original_size_bytes: number | null;
	width: number | null;
	height: number | null;
	created_by: string | null;
	created_at: string;
	url: string;
}

export interface ContentPost {
	id: string;
	organization_id: string;
	title: string;
	caption: string;
	channel_ids: string[];
	platform: ContentPlatform;
	media_urls: string[];
	status: ContentPostStatus;
	scheduled_at: string | null;
	published_at: string | null;
	timezone: string;
	external_post_id: string | null;
	publish_error: string | null;
	is_demo: boolean;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface AdCampaign {
	id: string;
	organization_id: string;
	source_post_id: string | null;
	name: string;
	platform: AdCampaignPlatform;
	objective: AdCampaignObjective;
	currency: string;
	daily_budget_cents: number;
	duration_days: number;
	status: AdCampaignStatus;
	external_campaign_id: string | null;
	external_ad_id: string | null;
	external_ad_account_id: string | null;
	external_account_id: string | null;
	metrics: Record<string, unknown>;
	starts_at: string | null;
	ends_at: string | null;
	is_demo: boolean;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface PublicComment {
	id: string;
	organization_id: string;
	channel_id: string | null;
	post_id: string | null;
	contact_id: string | null;
	dm_conversation_id: string | null;
	external_comment_id: string | null;
	external_post_id: string | null;
	platform: CommentPlatform;
	author_name: string;
	author_handle: string;
	body: string;
	public_reply: string | null;
	public_reply_status: PublicReplyStatus;
	public_replied_at: string | null;
	status: PublicCommentStatus;
	assigned_to: string | null;
	ai_intent?: CommentAiIntent | null;
	ai_sentiment?: AiUserSentiment | null;
	ai_safety_risk?: AiSafetyRisk | null;
	ai_suggested_reply?: string | null;
	ai_suggested_dm?: string | null;
	ai_replied?: boolean;
	is_demo: boolean;
	created_at: string;
	updated_at: string;
}

export interface Review {
	id: string;
	organization_id: string;
	channel_id: string | null;
	external_review_id: string | null;
	provider_platform: ReviewPlatform;
	author_name: string;
	rating: number;
	body: string;
	public_reply: string | null;
	reply_status: ReviewReplyStatus;
	replied_at: string | null;
	replied_by: string | null;
	ai_suggested_reply?: string | null;
	ai_replied?: boolean;
	is_demo: boolean;
	created_at: string;
	updated_at: string;
}

export interface Conversation {
	id: string;
	organization_id: string;
	channel_id: string;
	contact_id: string;
	external_thread_id: string;
	platform: Platform;
	status: ConversationStatus;
	assigned_to: string | null;
	needs_reply: boolean;
	ai_paused: boolean;
	ai_paused_at?: string | null;
	ai_pause_source?: AiPauseSource | null;
	last_human_reply_at?: string | null;
	ai_conversation_phase?: AiConversationPhase;
	ai_consecutive_repair_count?: number;
	ai_handoff_reason: string | null;
	ai_reply_count: number;
	ai_processing_locked_until: string | null;
	last_processed_inbound_message_id: number | null;
	last_inbound_at: string | null;
	followup_sent_at?: string | null;
	followup_count?: number;
	last_message_preview: string;
	last_message_at: string;
	display_time: string;
	unread_count: number;
	source_post_id?: string | null;
	source_ad_id?: string | null;
	source_comment_id?: string | null;
	origin_type?: ConversationOriginType;
	origin_label?: string | null;
	attribution?: AttributionData;
	created_at: string;
	updated_at: string;
}

export interface Pipeline {
	id: string;
	organization_id: string;
	name: string;
	is_default: boolean;
	created_at: string;
}

export interface PipelineStage {
	id: string;
	organization_id: string;
	pipeline_id: string;
	name: string;
	slug: string;
	color: string;
	position: number;
	is_terminal: boolean;
	terminal_outcome?: StageTerminalOutcome | null;
	capi_event_name?: CapiEventName | null;
	ai_qualification_hint: string;
	created_at: string;
}

export interface Deal {
	id: string;
	organization_id: string;
	pipeline_id: string;
	stage_id: string;
	contact_id: string;
	conversation_id: string | null;
	owner_user_id: string | null;
	title: string;
	deal_type: string;
	value_cents: number;
	currency: string;
	position: number;
	last_moved_by: 'human' | 'ai';
	ai_last_reason: string | null;
	ai_updated_label: string | null;
	next_step_title: string | null;
	next_step_label: string | null;
	next_step_overdue: boolean;
	stage_age_label: string;
	created_age_label: string;
	qualification_data: Record<string, unknown>;
	source_post_id?: string | null;
	source_ad_id?: string | null;
	source_comment_id?: string | null;
	created_at: string;
	updated_at: string;
}

export function resolveAiMode(settings: Pick<AiSettings, 'enabled' | 'auto_reply_enabled'>): AiMode {
	if (!settings.enabled) return 'paused';
	return settings.auto_reply_enabled ? 'auto' : 'copilot';
}

export interface AiSettings {
	organization_id: string;
	enabled: boolean;
	auto_reply_enabled: boolean;
	auto_qualify_enabled: boolean;
	handle_inbound_audio: InboundAudioPolicy;
	business_context: string;
	tone: AiTone;
	handoff_rules: string;
	max_ai_replies_per_thread: number;
	bot_goal?: BotGoal;
	offer_type?: OfferType;
	primary_cta_url?: string;
	handoff_message?: string;
	auto_resume_after_hours?: number | null;
	auto_resume_after_human_hours?: number | null;
	assistant_name?: string;
	disclose_ai_identity?: boolean;
	interactive_buttons_enabled?: boolean;
	followup_enabled?: boolean;
	followup_delay_hours?: number;
	followup_message?: string;
	comment_ai_mode?: CommentAiMode;
	comment_personality?: CommentPersonality;
	comment_dm_handoff_enabled?: boolean;
	comment_dm_reply_variations?: string[];
	comment_auto_reply_positive?: boolean;
	comment_auto_reply_playful?: boolean;
	comment_negative_policy?: CommentNegativePolicy;
	review_ai_mode?: CommentAiMode;
	copywriter_style?: CopywriterStyle;
	copywriter_instructions?: string;
	ads_focus_goal?: AdCampaignObjective;
	ads_instructions?: string;
	updated_at: string;
}

export interface KnowledgeDocument {
	id: string;
	organization_id: string;
	title: string;
	subtitle: string | null;
	source_type: KnowledgeSourceType;
	source_url: string | null;
	storage_path: string | null;
	content_preview: string | null;
	embedding_model: string;
	status: KnowledgeStatus;
	error_detail: string | null;
	created_at: string;
}

export interface OrgUsagePeriod {
	id: number;
	organization_id: string;
	period_start: string;
	period_end: string;
	included_ai_replies: number;
	bonus_ai_replies?: number;
	used_ai_replies: number;
	overage_ai_replies: number;
	draft_count: number;
	test_chat_count: number;
	updated_at: string;
}

export interface AiUsageLedger {
	id: number;
	organization_id: string;
	usage_period_id: number | null;
	conversation_id: string | null;
	action: 'auto_reply' | 'draft' | 'qualify_only' | 'embed' | 'test_chat';
	billable_units: number;
	model: string;
	input_tokens: number;
	output_tokens: number;
	estimated_cost_micros: number;
	stripe_meter_reported_at: string | null;
	created_at: string;
}

export interface RoleChangeRequest {
	id: string;
	organization_id: string;
	user_id: string;
	user_name: string;
	user_email: string;
	current_role: OrgRole;
	requested_role: Exclude<OrgRole, 'owner'>;
	status: 'pending' | 'approved' | 'rejected';
	created_at: string;
}

export interface TimelineEvent {
	id: string;
	organization_id: string;
	contact_id: string;
	deal_id: string | null;
	title: string;
	detail: string;
	timestamp_label: string;
	created_at: string;
}

export interface AiSuggestedReply {
	title: string;
	kind: 'reply' | 'cta_url';
}

export interface AiSimulationResult {
	reply_text: string;
	source_title: string | null;
	recommended_stage_name: string;
	follow_up_action: string;
	intent_summary: string;
	needs_human_handoff: boolean;
	conversation_phase?: AiConversationPhase;
	user_sentiment?: AiUserSentiment;
	is_repair_turn?: boolean;
	suggestedReplies?: AiSuggestedReply[];
}

export type CommentAutomationTriggerType =
	| 'comment'
	| 'story_reply'
	| 'story_mention'
	| 'live_comment';
export type CommentAutomationMatchMode = 'contains' | 'exact' | 'word';

export interface CommentAutomationButton {
	title: string;
	url: string;
}

export interface CommentAutomation {
	id: string;
	organization_id: string;
	channel_id: string;
	name: string;
	platform: 'instagram' | 'facebook';
	external_automation_id: string | null;
	trigger_type: CommentAutomationTriggerType;
	platform_post_id: string | null;
	keywords: string[];
	match_mode: CommentAutomationMatchMode;
	public_reply: string;
	dm_message: string;
	dm_buttons: CommentAutomationButton[];
	is_active: boolean;
	trigger_count: number;
	last_triggered_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface AiRoiOriginBreakdown {
	originType: ConversationOriginType;
	conversationsCount: number;
	wonDealsCount: number;
	wonRevenueCents: number;
}

export interface AiRoiMetrics {
	currency: string;
	totalAiConversations: number;
	aiResolvedCount: number;
	aiResolutionRatePct: number;
	handoffCount: number;
	handoffBySource: Record<string, number>;
	followupsSentCount: number;
	followupsRecoveredCount: number;
	aiTouchedOpenPipelineCents: number;
	aiTouchedWonDealsCount: number;
	aiTouchedWonRevenueCents: number;
	originBreakdown: AiRoiOriginBreakdown[];
	usageByAgent?: {
		kindred: number;
		pebble: number;
		nook: number;
		reach: number;
	};
}

export const DEMO_SIM_CONTACT_EMAIL = 'demo-ia@okeo.test';
export const DEMO_SIM_CONTACT_NAME = 'Prospecto Demo (IA)';
export const DEMO_SIM_DEAL_TITLE = 'Simulación de Asistente IA';

export interface WorkspaceEvent {
	id: string;
	organization_id: string;
	title: string;
	description: string;
	location_or_url: string | null;
	cta_instructions: string | null;
	starts_at: string;
	ends_at: string;
	is_active: boolean;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface DemoLeadState {
	contactId: string;
	dealId: string;
	stageId: string;
	stageName: string;
	stageSlug: string;
}

export interface AdCapiDestination {
	id: string;
	organization_id: string;
	channel_id: string | null;
	platform: AdsPlatform;
	external_account_id: string;
	destination_id: string;
	label: string;
	is_active: boolean;
	created_at: string;
	updated_at: string;
}

export interface AdConversionEvent {
	id: number;
	organization_id: string;
	deal_id: string | null;
	contact_id: string | null;
	ad_campaign_id: string | null;
	event_id: string;
	event_name: CapiEventName;
	action_source: CapiActionSource;
	match_signals: string[];
	value_cents: number;
	currency: string;
	status: CapiConversionStatus;
	destination_results: Array<{
		accountId?: string;
		destinationId?: string;
		platform?: string;
		eventsSent?: number;
		eventsFailed?: number;
		eventsDropped?: number;
		error?: string;
	}>;
	error_detail: string | null;
	sent_at: string | null;
	created_at: string;
}

export interface AdTrackingSite {
	id: string;
	organization_id: string;
	mode: TrackingSiteMode;
	domain: string;
	allowed_domains: string[];
	public_key: string;
	zernio_site_id: string | null;
	zernio_site_key: string | null;
	custom_hostname: string | null;
	custom_hostname_status: 'pending' | 'active' | 'failed' | null;
	dns_cname_name: string | null;
	dns_cname_target: string | null;
	install_snippet: string | null;
	setup_status: 'pending' | 'ready' | 'failed';
	checks: Array<{
		key?: string;
		status?: 'pending' | 'passed' | 'failed';
		detail?: string | null;
		checkedAt?: string;
	}>;
	capture_forms: boolean;
	is_active: boolean;
	created_at: string;
	updated_at: string;
}

export interface AdSalesSource {
	id: string;
	organization_id: string;
	source_type: SalesSourceType;
	label: string;
	external_account_id: string | null;
	webhook_token_prefix: string | null;
	is_active: boolean;
	metadata: Record<string, unknown>;
	created_at: string;
	updated_at: string;
}
