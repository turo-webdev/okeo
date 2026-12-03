import type { SupabaseClient } from '@supabase/supabase-js';
import { buildContentMediaUrl } from '$lib/server/storage';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import { isUuid, UUID_REGEX } from '$lib/server/ids';
import type { Database } from '$lib/types/database.types';
import { formatPlatformLabel } from '$lib/utils/format';
import { DEFAULT_DM_REPLY_VARIATIONS } from '$lib/types/domain';
import type {
	AdCampaign,
	AdCampaignPlatform,
	AdCapiDestination,
	AdConversionEvent,
	AdSalesSource,
	AdTrackingSite,
	AdsPlatform,
	AiSettings,
	AttributionData,
	CapiActionSource,
	CapiConversionStatus,
	CapiEventName,
	CommentPlatform,
	ConnectedChannel,
	Contact,
	ContactIdentity,
	ContactNote,
	ContentPlatform,
	ContentPost,
	Conversation,
	Deal,
	KnowledgeDocument,
	MediaAsset,
	MediaAssetKind,
	Message,
	MessageAttachment,
	Organization,
	OrganizationInvitation,
	OrganizationMember,
	OrgRole,
	OrgUsagePeriod,
	PipelineStage,
	Platform,
	Profile,
	PublicComment,
	Review,
	SalesSourceType,
	TimelineEvent,
	TrackingSiteMode,
	WorkspaceEvent
} from '$lib/types/domain';

export type DbClient = SupabaseClient<Database>;

export type Tables = Database['public']['Tables'];

export function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
	if (Array.isArray(val)) return val[0] ?? null;
	return val ?? null;
}

const encoder = new TextEncoder();

export { isUuid, UUID_REGEX };

export async function hashTokenSha256(token: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export function computeInitials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
	return (parts[0]?.slice(0, 2) ?? 'OK').toUpperCase();
}

export const DEFAULT_WORKSPACE_TIMEZONE = 'America/Mexico_City';

function safeTimeZone(timeZone?: string | null): string {
	const tz = timeZone?.trim() || DEFAULT_WORKSPACE_TIMEZONE;
	try {
		Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
		return tz;
	} catch {
		return DEFAULT_WORKSPACE_TIMEZONE;
	}
}

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date);
	const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getUTCFullYear());
	const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getUTCMonth() + 1);
	const day = Number(parts.find((p) => p.type === 'day')?.value ?? date.getUTCDate());
	return { year, month, day };
}

function zonedLocalTimeToIso(
	year: number,
	month: number,
	day: number,
	hour: number,
	minute: number,
	timeZone: string
): string {
	const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(new Date(utcGuess));
	const y = Number(parts.find((p) => p.type === 'year')?.value ?? year);
	const m = Number(parts.find((p) => p.type === 'month')?.value ?? month);
	const d = Number(parts.find((p) => p.type === 'day')?.value ?? day);
	const h = Number(parts.find((p) => p.type === 'hour')?.value ?? hour) % 24;
	const min = Number(parts.find((p) => p.type === 'minute')?.value ?? minute);
	const sec = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
	const tzRenderedAsUtc = Date.UTC(y, m - 1, d, h, min, sec, 0);
	const offsetMs = tzRenderedAsUtc - utcGuess;
	return new Date(utcGuess - offsetMs).toISOString();
}

export function formatDisplayTime(iso: string, timeZone = DEFAULT_WORKSPACE_TIMEZONE): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return 'Ahora';
	return d.toLocaleTimeString('es-MX', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
		timeZone: safeTimeZone(timeZone)
	});
}

export function formatDayGroup(iso: string, timeZone = DEFAULT_WORKSPACE_TIMEZONE): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return 'Hoy';
	const tz = safeTimeZone(timeZone);
	const nowParts = getLocalDateParts(new Date(), tz);
	const targetParts = getLocalDateParts(d, tz);
	const startToday = Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day);
	const startTarget = Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day);
	const diffDays = Math.round((startToday - startTarget) / 86400_000);
	if (diffDays <= 0) return 'Hoy';
	if (diffDays === 1) return 'Ayer';
	return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: tz });
}

export function formatNextStepLabel(
	iso: string | null,
	timeZone = DEFAULT_WORKSPACE_TIMEZONE
): { label: string | null; overdue: boolean } {
	if (!iso) return { label: null, overdue: false };
	const ts = Date.parse(iso);
	if (Number.isNaN(ts)) return { label: null, overdue: false };
	const overdue = ts < Date.now();
	const d = new Date(ts);
	const tz = safeTimeZone(timeZone);
	const nowParts = getLocalDateParts(new Date(), tz);
	const targetParts = getLocalDateParts(d, tz);
	const sameDay =
		targetParts.year === nowParts.year &&
		targetParts.month === nowParts.month &&
		targetParts.day === nowParts.day;
	if (sameDay) {
		return {
			label: `Hoy, ${d.toLocaleTimeString('es-MX', {
				hour: '2-digit',
				minute: '2-digit',
				hour12: false,
				timeZone: tz
			})}`,
			overdue
		};
	}
	return {
		label: d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: tz }),
		overdue
	};
}

export function parseNextStepAt(
	label: string | undefined,
	timeZone = DEFAULT_WORKSPACE_TIMEZONE
): string | null {
	const trimmed = label?.trim() ?? '';
	if (!trimmed) return null;
	const lower = trimmed.toLowerCase();
	const now = new Date();
	const tz = safeTimeZone(timeZone);

	if (lower.startsWith('hoy')) {
		const timeMatch = lower.match(/(\d{1,2}):(\d{2})/);
		const todayParts = getLocalDateParts(now, tz);
		const hour = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 18;
		const minute = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;
		return zonedLocalTimeToIso(todayParts.year, todayParts.month, todayParts.day, hour, minute, tz);
	}

	if (lower.startsWith('mañana') || lower.startsWith('manana')) {
		return new Date(now.getTime() + 86400_000).toISOString();
	}

	const parsed = Date.parse(trimmed);
	if (!Number.isNaN(parsed)) {
		return new Date(parsed).toISOString();
	}

	return new Date(now.getTime() + 86400_000).toISOString();
}

export function formatAgeLabel(iso: string, prefix: string): string {
	const diffHrs = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 3600_000));
	if (diffHrs < 1) return `${prefix} hoy`;
	if (diffHrs < 24) return `${diffHrs}h`;
	const days = Math.round(diffHrs / 24);
	return `${days}d`;
}

export function mapProfile(row: Tables['profiles']['Row']): Profile {
	const name = row.full_name || row.email.split('@')[0] || 'Usuario';
	return {
		id: row.id,
		full_name: name,
		initials: computeInitials(name),
		avatar_url: row.avatar_url,
		email: row.email,
		whatsapp_phone: row.whatsapp_phone ?? null,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapOrganization(row: Tables['organizations']['Row']): Organization {
	const onboardingProfile =
		typeof row.onboarding_profile === 'object' &&
		row.onboarding_profile !== null &&
		!Array.isArray(row.onboarding_profile)
			? (row.onboarding_profile as Organization['onboarding_profile'])
			: {};
	return {
		id: row.id,
		public_id: row.public_id,
		name: row.name,
		slug: row.slug,
		industry: row.industry,
		language: row.language,
		currency: row.currency,
		timezone: row.timezone ?? 'America/Mexico_City',
		zernio_profile_id: row.zernio_profile_id ?? '',
		subscription_status: row.subscription_status as Organization['subscription_status'],
		billing_mode: row.billing_mode as Organization['billing_mode'],
		stripe_customer_id: row.stripe_customer_id,
		stripe_subscription_id: row.stripe_subscription_id,
		stripe_channel_item_id: row.stripe_channel_item_id,
		stripe_ai_overage_item_id: row.stripe_ai_overage_item_id,
		channel_slots: row.channel_slots,
		included_ai_replies_per_channel: row.included_ai_replies_per_channel,
		ai_overage_enabled: row.ai_overage_enabled,
		kb_document_limit: row.kb_document_limit,
		trial_ends_at: row.trial_ends_at,
		current_period_start: row.current_period_start,
		current_period_end: row.current_period_end,
		onboarding_completed_at: row.onboarding_completed_at,
		onboarding_profile: onboardingProfile,
		created_at: row.created_at
	};
}

export function mapChannel(row: Tables['connected_channels']['Row']): ConnectedChannel {
	return {
		id: row.id,
		organization_id: row.organization_id,
		provider: 'zernio',
		platform: row.platform as Platform,
		external_account_id: row.external_account_id,
		display_name: row.display_name,
		handle_or_phone: row.handle_or_phone,
		status: row.status as ConnectedChannel['status'],
		metadata:
			typeof row.metadata === 'object' && row.metadata !== null && !Array.isArray(row.metadata)
				? (row.metadata as Record<string, unknown>)
				: {},
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

function parseAttributionJson(raw: unknown): AttributionData {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
	return raw as AttributionData;
}

export function mapContact(row: Tables['contacts']['Row']): Contact {
	const step = formatNextStepLabel(row.next_step_at);
	return {
		id: row.id,
		organization_id: row.organization_id,
		name: row.name,
		company: row.company,
		role_title: row.role_title,
		avatar_url: row.avatar_url,
		email: row.email,
		phone: row.phone,
		owner_user_id: row.owner_user_id,
		tags: row.tags ?? [],
		lead_score: row.lead_score,
		lead_summary: row.lead_summary,
		ai_intent_label: row.ai_intent_label,
		next_step_title: row.next_step_title,
		next_step_at_label: step.label,
		next_step_overdue: step.overdue,
		attribution: parseAttributionJson(row.attribution),
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapIdentity(row: Tables['contact_identities']['Row']): ContactIdentity {
	return {
		id: row.id,
		organization_id: row.organization_id,
		contact_id: row.contact_id,
		platform: row.platform as Platform,
		external_user_id: row.external_user_id,
		username_or_phone: row.username_or_phone,
		created_at: row.created_at
	};
}

export function mapConversation(row: Tables['conversations']['Row']): Conversation {
	return {
		id: row.id,
		organization_id: row.organization_id,
		channel_id: row.channel_id,
		contact_id: row.contact_id,
		external_thread_id: row.external_thread_id,
		platform: row.platform as Platform,
		status: row.status as Conversation['status'],
		assigned_to: row.assigned_to,
		needs_reply: row.needs_reply,
		ai_paused: row.ai_paused,
		ai_paused_at: row.ai_paused_at ?? null,
		ai_pause_source: (row.ai_pause_source as Conversation['ai_pause_source']) ?? null,
		last_human_reply_at: row.last_human_reply_at ?? null,
		ai_conversation_phase:
			(row.ai_conversation_phase as Conversation['ai_conversation_phase']) ?? 'greeting',
		ai_consecutive_repair_count: row.ai_consecutive_repair_count ?? 0,
		ai_handoff_reason: row.ai_handoff_reason,
		ai_reply_count: row.ai_reply_count,
		ai_processing_locked_until: row.ai_processing_locked_until,
		last_processed_inbound_message_id: row.last_processed_inbound_message_id,
		last_inbound_at: row.last_inbound_at,
		followup_sent_at: row.followup_sent_at ?? null,
		followup_count: row.followup_count ?? 0,
		last_message_preview: row.last_message_preview,
		last_message_at: row.last_message_at,
		display_time: formatDisplayTime(row.last_message_at),
		unread_count: row.unread_count,
		source_post_id: row.source_post_id ?? null,
		source_ad_id: row.source_ad_id ?? null,
		source_comment_id: row.source_comment_id ?? null,
		origin_type: (row.origin_type as Conversation['origin_type']) ?? 'direct',
		origin_label: row.origin_label ?? null,
		attribution: parseAttributionJson(row.attribution),
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapMessage(row: Tables['messages']['Row']): Message {
	return {
		id: row.id,
		organization_id: row.organization_id,
		conversation_id: row.conversation_id,
		channel_id: row.channel_id,
		external_message_id: row.external_message_id,
		direction: row.direction as Message['direction'],
		sender_type: row.sender_type as Message['sender_type'],
		sender_user_id: row.sender_user_id,
		sender_label: row.sender_label ?? (row.direction === 'inbound' ? 'Cliente' : 'Equipo'),
		body: row.body,
		attachments: (Array.isArray(row.attachments)
			? row.attachments
			: []) as unknown as MessageAttachment[],
		status: row.status as Message['status'],
		error_code: row.error_code,
		error_detail: row.error_detail,
		day_group: formatDayGroup(row.created_at),
		display_time: formatDisplayTime(row.created_at),
		created_at: row.created_at
	};
}

export function mapDeal(row: Tables['deals']['Row']): Deal {
	const step = formatNextStepLabel(row.next_step_at);
	return {
		id: row.id,
		organization_id: row.organization_id,
		pipeline_id: row.pipeline_id,
		stage_id: row.stage_id,
		contact_id: row.contact_id,
		conversation_id: row.conversation_id,
		owner_user_id: row.owner_user_id,
		title: row.title,
		deal_type: row.deal_type,
		value_cents: row.value_cents,
		currency: row.currency,
		position: row.position,
		last_moved_by: row.last_moved_by as Deal['last_moved_by'],
		ai_last_reason: row.ai_last_reason,
		ai_updated_label:
			row.last_moved_by === 'ai' ? `IA ${formatAgeLabel(row.updated_at, 'hace')}` : null,
		next_step_title: row.next_step_title,
		next_step_label: step.label,
		next_step_overdue: step.overdue,
		stage_age_label: formatAgeLabel(row.updated_at, 'En etapa'),
		created_age_label: formatAgeLabel(row.created_at, 'Creada'),
		qualification_data:
			typeof row.qualification_data === 'object' &&
			row.qualification_data !== null &&
			!Array.isArray(row.qualification_data)
				? (row.qualification_data as Record<string, unknown>)
				: {},
		source_post_id: row.source_post_id ?? null,
		source_ad_id: row.source_ad_id ?? null,
		source_comment_id: row.source_comment_id ?? null,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapContentPost(row: Tables['content_posts']['Row']): ContentPost {
	return {
		id: row.id,
		organization_id: row.organization_id,
		title: row.title,
		caption: row.caption,
		channel_ids: row.channel_ids ?? [],
		platform: row.platform as ContentPost['platform'],
		media_urls: Array.isArray(row.media_urls)
			? row.media_urls.filter((u): u is string => typeof u === 'string')
			: [],
		status: row.status as ContentPost['status'],
		scheduled_at: row.scheduled_at,
		published_at: row.published_at,
		timezone: row.timezone,
		external_post_id: row.external_post_id,
		publish_error: row.publish_error,
		is_demo: row.is_demo,
		created_by: row.created_by,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapMediaAsset(row: Tables['media_assets']['Row']): MediaAsset {
	return {
		id: row.id,
		organization_id: row.organization_id,
		storage_path: row.storage_path,
		file_name: row.file_name,
		mime_type: row.mime_type,
		media_kind: row.media_kind as MediaAssetKind,
		size_bytes: row.size_bytes,
		original_size_bytes: row.original_size_bytes,
		width: row.width,
		height: row.height,
		created_by: row.created_by,
		created_at: row.created_at,
		url: buildContentMediaUrl(row.organization_id, row.storage_path)
	};
}

export function mapAdCampaign(row: Tables['ad_campaigns']['Row']): AdCampaign {
	return {
		id: row.id,
		organization_id: row.organization_id,
		source_post_id: row.source_post_id,
		name: row.name,
		platform: row.platform as AdCampaign['platform'],
		objective: row.objective as AdCampaign['objective'],
		currency: row.currency,
		daily_budget_cents: row.daily_budget_cents,
		duration_days: row.duration_days,
		status: row.status as AdCampaign['status'],
		external_campaign_id: row.external_campaign_id,
		external_ad_id: row.external_ad_id,
		external_ad_account_id: row.external_ad_account_id,
		external_account_id: row.external_account_id,
		metrics:
			typeof row.metrics === 'object' && row.metrics !== null && !Array.isArray(row.metrics)
				? (row.metrics as Record<string, unknown>)
				: {},
		starts_at: row.starts_at,
		ends_at: row.ends_at,
		is_demo: row.is_demo,
		created_by: row.created_by,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapPublicComment(row: Tables['public_comments']['Row']): PublicComment {
	return {
		id: row.id,
		organization_id: row.organization_id,
		channel_id: row.channel_id,
		post_id: row.post_id,
		contact_id: row.contact_id,
		dm_conversation_id: row.dm_conversation_id,
		external_comment_id: row.external_comment_id,
		external_post_id: row.external_post_id,
		platform: row.platform as PublicComment['platform'],
		author_name: row.author_name,
		author_handle: row.author_handle,
		body: row.body,
		public_reply: row.public_reply,
		public_reply_status: row.public_reply_status as PublicComment['public_reply_status'],
		public_replied_at: row.public_replied_at,
		status: row.status as PublicComment['status'],
		assigned_to: row.assigned_to,
		ai_intent: (row.ai_intent as PublicComment['ai_intent']) ?? null,
		ai_sentiment: (row.ai_sentiment as PublicComment['ai_sentiment']) ?? null,
		ai_safety_risk: (row.ai_safety_risk as PublicComment['ai_safety_risk']) ?? null,
		ai_suggested_reply: row.ai_suggested_reply ?? null,
		ai_suggested_dm: row.ai_suggested_dm ?? null,
		ai_replied: row.ai_replied ?? false,
		is_demo: row.is_demo,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapReview(row: Tables['reviews']['Row']): Review {
	return {
		id: row.id,
		organization_id: row.organization_id,
		channel_id: row.channel_id,
		external_review_id: row.external_review_id,
		provider_platform: row.provider_platform as Review['provider_platform'],
		author_name: row.author_name,
		rating: row.rating,
		body: row.body,
		public_reply: row.public_reply,
		reply_status: row.reply_status as Review['reply_status'],
		replied_at: row.replied_at,
		replied_by: row.replied_by,
		ai_suggested_reply: row.ai_suggested_reply ?? null,
		ai_replied: row.ai_replied ?? false,
		is_demo: row.is_demo,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapKnowledgeDoc(row: Tables['knowledge_documents']['Row']): KnowledgeDocument {
	return {
		id: row.id,
		organization_id: row.organization_id,
		title: row.title,
		subtitle: row.subtitle,
		source_type: row.source_type as KnowledgeDocument['source_type'],
		source_url: row.source_url,
		storage_path: row.storage_path,
		content_preview: row.content_preview,
		embedding_model: row.embedding_model,
		status: row.status as KnowledgeDocument['status'],
		error_detail: row.error_detail,
		created_at: row.created_at
	};
}

export function mapStage(row: Tables['pipeline_stages']['Row']): PipelineStage {
	return {
		id: row.id,
		organization_id: row.organization_id,
		pipeline_id: row.pipeline_id,
		name: row.name,
		slug: row.slug,
		color: row.color,
		position: row.position,
		is_terminal: row.is_terminal,
		terminal_outcome: (row.terminal_outcome as PipelineStage['terminal_outcome']) ?? null,
		capi_event_name: (row.capi_event_name as CapiEventName | null) ?? null,
		ai_qualification_hint: row.ai_qualification_hint,
		created_at: row.created_at
	};
}

export function mapAdCapiDestination(
	row: Tables['ad_capi_destinations']['Row']
): AdCapiDestination {
	return {
		id: row.id,
		organization_id: row.organization_id,
		channel_id: row.channel_id,
		platform: row.platform as AdsPlatform,
		external_account_id: row.external_account_id,
		destination_id: row.destination_id,
		label: row.label,
		is_active: row.is_active,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapAdConversionEvent(
	row: Tables['ad_conversion_events']['Row']
): AdConversionEvent {
	return {
		id: row.id,
		organization_id: row.organization_id,
		deal_id: row.deal_id,
		contact_id: row.contact_id,
		ad_campaign_id: row.ad_campaign_id,
		event_id: row.event_id,
		event_name: row.event_name as CapiEventName,
		action_source: ((row.action_source as CapiActionSource | undefined) ?? 'crm'),
		match_signals: Array.isArray(row.match_signals)
			? row.match_signals.filter((s): s is string => typeof s === 'string')
			: [],
		value_cents: row.value_cents,
		currency: row.currency,
		status: row.status as CapiConversionStatus,
		destination_results: Array.isArray(row.destination_results)
			? (row.destination_results as AdConversionEvent['destination_results'])
			: [],
		error_detail: row.error_detail,
		sent_at: row.sent_at,
		created_at: row.created_at
	};
}

export function mapAdTrackingSite(row: Tables['ad_tracking_sites']['Row']): AdTrackingSite {
	return {
		id: row.id,
		organization_id: row.organization_id,
		mode: row.mode as TrackingSiteMode,
		domain: row.domain,
		allowed_domains: row.allowed_domains ?? [],
		public_key: row.public_key,
		zernio_site_id: row.zernio_site_id,
		zernio_site_key: row.zernio_site_key,
		custom_hostname: row.custom_hostname,
		custom_hostname_status:
			(row.custom_hostname_status as AdTrackingSite['custom_hostname_status']) ?? null,
		dns_cname_name: row.dns_cname_name,
		dns_cname_target: row.dns_cname_target,
		install_snippet: row.install_snippet,
		setup_status: (row.setup_status as AdTrackingSite['setup_status']) ?? 'pending',
		checks: Array.isArray(row.checks) ? (row.checks as AdTrackingSite['checks']) : [],
		capture_forms: row.capture_forms,
		is_active: row.is_active,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapAdSalesSource(row: Tables['ad_sales_sources']['Row']): AdSalesSource {
	return {
		id: row.id,
		organization_id: row.organization_id,
		source_type: row.source_type as SalesSourceType,
		label: row.label,
		external_account_id: row.external_account_id,
		webhook_token_prefix: row.webhook_token_prefix,
		is_active: row.is_active,
		metadata:
			typeof row.metadata === 'object' && row.metadata !== null && !Array.isArray(row.metadata)
				? (row.metadata as Record<string, unknown>)
				: {},
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapWorkspaceEvent(row: Tables['workspace_events']['Row']): WorkspaceEvent {
	return {
		id: row.id,
		organization_id: row.organization_id,
		title: row.title,
		description: row.description,
		location_or_url: row.location_or_url,
		cta_instructions: row.cta_instructions,
		starts_at: row.starts_at,
		ends_at: row.ends_at,
		is_active: row.is_active,
		created_by: row.created_by,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export function mapAiSettings(row: Tables['ai_settings']['Row']): AiSettings {
	return {
		organization_id: row.organization_id,
		enabled: row.enabled,
		auto_reply_enabled: row.auto_reply_enabled,
		auto_qualify_enabled: row.auto_qualify_enabled,
		handle_inbound_audio: row.handle_inbound_audio as AiSettings['handle_inbound_audio'],
		business_context: row.business_context,
		tone: row.tone as AiSettings['tone'],
		handoff_rules: row.handoff_rules,
		max_ai_replies_per_thread: row.max_ai_replies_per_thread,
		bot_goal: row.bot_goal as AiSettings['bot_goal'],
		offer_type: row.offer_type as AiSettings['offer_type'],
		primary_cta_url: row.primary_cta_url,
		handoff_message: row.handoff_message,
		auto_resume_after_hours: row.auto_resume_after_hours,
		auto_resume_after_human_hours: row.auto_resume_after_human_hours,
		assistant_name: row.assistant_name ?? '',
		disclose_ai_identity: row.disclose_ai_identity ?? false,
		interactive_buttons_enabled: row.interactive_buttons_enabled ?? true,
		followup_enabled: row.followup_enabled ?? false,
		followup_delay_hours: row.followup_delay_hours ?? 6,
		followup_message: row.followup_message ?? '',
		comment_ai_mode: (row.comment_ai_mode as AiSettings['comment_ai_mode']) ?? 'copilot',
		comment_personality:
			(row.comment_personality as AiSettings['comment_personality']) ?? 'friendly',
		comment_dm_handoff_enabled: row.comment_dm_handoff_enabled ?? true,
		comment_dm_reply_variations:
			Array.isArray(row.comment_dm_reply_variations) &&
			row.comment_dm_reply_variations.length > 0
				? row.comment_dm_reply_variations
				: [...DEFAULT_DM_REPLY_VARIATIONS],
		comment_auto_reply_positive: row.comment_auto_reply_positive ?? true,
		comment_auto_reply_playful: row.comment_auto_reply_playful ?? true,
		comment_negative_policy:
			(row.comment_negative_policy as AiSettings['comment_negative_policy']) ?? 'empathy_to_dm',
		review_ai_mode: (row.review_ai_mode as AiSettings['review_ai_mode']) ?? 'copilot',
		copywriter_style:
			(row.copywriter_style as AiSettings['copywriter_style']) ?? 'conversational',
		copywriter_instructions: row.copywriter_instructions ?? '',
		ads_focus_goal:
			(row.ads_focus_goal as AiSettings['ads_focus_goal']) ?? 'messages',
		ads_instructions: row.ads_instructions ?? '',
		updated_at: row.updated_at
	};
}

export function mapUsagePeriod(row: Tables['org_usage_periods']['Row']): OrgUsagePeriod {
	return {
		id: row.id,
		organization_id: row.organization_id,
		period_start: row.period_start,
		period_end: row.period_end,
		included_ai_replies: row.included_ai_replies,
		bonus_ai_replies: row.bonus_ai_replies ?? 0,
		used_ai_replies: row.used_ai_replies,
		overage_ai_replies: row.overage_ai_replies,
		draft_count: row.draft_count,
		test_chat_count: row.test_chat_count,
		updated_at: row.updated_at
	};
}

export function mapMemberRow(row: {
	organization_id: string;
	user_id: string;
	role: string;
	created_at: string;
	profiles?: Tables['profiles']['Row'] | Tables['profiles']['Row'][] | null;
}): OrganizationMember {
	const profileRow = unwrapSingle(row.profiles);
	const profile: Profile = profileRow
		? mapProfile(profileRow)
		: {
				id: row.user_id,
				full_name: 'Miembro',
				initials: 'MI',
				avatar_url: null,
				email: '',
				created_at: row.created_at,
				updated_at: row.created_at
			};
	return {
		organization_id: row.organization_id,
		user_id: row.user_id,
		role: row.role as OrgRole,
		profile,
		created_at: row.created_at
	};
}

export function buildProfileNameMap(members: OrganizationMember[]): Map<string, string> {
	return new Map(members.map((m) => [m.user_id, m.profile.full_name]));
}

export function mapNoteRow(
	row: Tables['contact_notes']['Row'],
	profileNames: Map<string, string>
): ContactNote {
	return {
		id: row.id,
		organization_id: row.organization_id,
		contact_id: row.contact_id,
		conversation_id: row.conversation_id,
		author_user_id: row.author_user_id ?? '',
		author_name: row.author_user_id
			? (profileNames.get(row.author_user_id) ?? 'Equipo')
			: 'Equipo',
		body: row.body,
		created_at: row.created_at,
		display_time: `${formatDayGroup(row.created_at)}, ${formatDisplayTime(row.created_at)}`
	};
}

export function mapInvitationRow(
	row: Tables['organization_invitations']['Row'],
	org: Pick<Organization, 'name' | 'slug'>,
	profileNames: Map<string, string>
): OrganizationInvitation {
	return {
		id: row.id,
		organization_id: row.organization_id,
		organization_name: org.name,
		organization_slug: org.slug,
		email: row.email,
		role: row.role as Exclude<OrgRole, 'owner'>,
		token_hash: row.token_hash,
		demo_token: '',
		invited_by_name: row.invited_by
			? (profileNames.get(row.invited_by) ?? 'Admin')
			: 'Admin',
		status: row.status as OrganizationInvitation['status'],
		expires_at: row.expires_at,
		accepted_at: row.accepted_at,
		created_at: row.created_at
	};
}

export function buildTimelineEvents(
	organizationId: string,
	conversations: Conversation[],
	deals: Pick<Deal, 'id' | 'contact_id'>[]
): TimelineEvent[] {
	return conversations.slice(0, 20).map((c) => ({
		id: `evt_conv_${c.id}`,
		organization_id: organizationId,
		contact_id: c.contact_id,
		deal_id: deals.find((d) => d.contact_id === c.contact_id)?.id ?? null,
		title: `Conversación por ${formatPlatformLabel(c.platform)}`,
		detail: c.last_message_preview || 'Conversación activa',
		timestamp_label: `${formatDayGroup(c.last_message_at)}, ${c.display_time}`,
		created_at: c.created_at
	}));
}

export function requireAdminDb(): DbClient {
	const admin = getSupabaseAdminClient();
	if (!admin) {
		throw new Error('SUPABASE_SERVICE_ROLE_KEY no está configurado en el servidor.');
	}
	return admin;
}
