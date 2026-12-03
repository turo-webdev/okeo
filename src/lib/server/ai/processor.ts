import type {
	NormalizedInboundAttachment,
	OutboundCtaUrl,
	OutboundMessageButton
} from '$lib/server/channels/provider';
import { getChannelProvider } from '$lib/server/channels/zernio';
import { isOrganizationSubscriptionBlocked } from '$lib/server/billing/plans';
import { UUID_REGEX } from '$lib/server/ids';
import {
	downloadPrivateMediaAsBase64,
	mirrorExternalMediaToPrivateStorage
} from '$lib/server/storage';
import { logEvent } from '$lib/server/observability';
import { timeProcessorDeps } from './processor-timing';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { Database, Json } from '$lib/types/database.types';
import type {
	AiConversationPhase,
	AiPauseSource,
	AiSettings,
	BotGoal,
	ConnectedChannel,
	Contact,
	Conversation,
	ConversationOriginType,
	KnowledgeDocument,
	MessageAttachment,
	OfferType,
	Organization,
	OrgUsagePeriod,
	PipelineStage,
	Platform
} from '$lib/types/domain';
import {
	buildOutboundInteractiveOptions,
	generateInboundAutoReplyTurn,
	generateMockAiTurn,
	type AiActiveEvent,
	type AiContactContext,
	type AiHistoryTurn,
	type AiUsageTokens,
	type InboundAiTurnResult,
	type InboundMediaPart
} from './client';
import {
	DEFAULT_HANDOFF_MESSAGE,
	deriveContactLifecycle,
	evaluateFrictionEscalation,
	extractSafeFirstName,
	isStageWonOutcome,
	isWithinMeta24hWindow,
	mergeTrailingInboundBurst,
	resolveQualificationPlan,
	shouldAutoResumeConversation,
	type QualificationPlan
} from './qualification';
import { searchWorkspaceKnowledge, selectRelevantKnowledge } from './rag';
import {
	consumeAiQuota,
	recordAiUsageLedger,
	type ConsumeAiQuotaResult
} from './usage';

export {
	DEFAULT_HANDOFF_MESSAGE,
	deriveContactLifecycle,
	evaluateFrictionEscalation,
	extractSafeFirstName,
	isStageWonOutcome,
	isWithinMeta24hWindow,
	mergeTrailingInboundBurst,
	resolveQualificationPlan,
	shouldAutoResumeConversation,
	type QualificationPlan
};

export interface AiDebounceJob {
	organizationId: string;
	conversationId: string;
	messageId: number;
	rawAttachments?: NormalizedInboundAttachment[];
}

export interface AiJobResult {
	status:
		| 'replied'
		| 'qualified_only'
		| 'handoff'
		| 'aborted_pre_send'
		| 'skipped';
	reason?: string;
	externalMessageId?: string;
	usagePeriodId?: number | null;
}

export interface AiProcessorContext {
	org: Pick<
		Organization,
		| 'id'
		| 'name'
		| 'currency'
		| 'subscription_status'
		| 'billing_mode'
		| 'trial_ends_at'
		| 'ai_overage_enabled'
	> & { timezone?: string };
	channel: Pick<ConnectedChannel, 'id' | 'external_account_id' | 'platform' | 'status'> | null;
	conv: Pick<
		Conversation,
		| 'id'
		| 'organization_id'
		| 'channel_id'
		| 'contact_id'
		| 'external_thread_id'
		| 'platform'
		| 'ai_paused'
		| 'ai_reply_count'
		| 'last_inbound_at'
	> & {
		ai_paused_at?: string | null;
		ai_pause_source?: AiPauseSource | null;
		last_human_reply_at?: string | null;
		last_message_at?: string | null;
		ai_conversation_phase?: AiConversationPhase;
		ai_consecutive_repair_count?: number;
		origin_type?: ConversationOriginType;
		origin_label?: string | null;
	};
	aiSettings: Pick<
		AiSettings,
		| 'enabled'
		| 'auto_reply_enabled'
		| 'auto_qualify_enabled'
		| 'handle_inbound_audio'
		| 'business_context'
		| 'tone'
		| 'handoff_rules'
		| 'max_ai_replies_per_thread'
	> & {
		bot_goal?: BotGoal;
		offer_type?: OfferType;
		primary_cta_url?: string;
		handoff_message?: string;
		auto_resume_after_hours?: number | null;
		auto_resume_after_human_hours?: number | null;
		assistant_name?: string;
		disclose_ai_identity?: boolean;
		interactive_buttons_enabled?: boolean;
	};
	contact: (Pick<Contact, 'id' | 'name' | 'email' | 'phone'> & {
		tags?: string[];
		lead_score?: number;
		lead_summary?: string | null;
	}) | null;
	recentMessages: Array<{
		id: number;
		direction: 'inbound' | 'outbound';
		sender_type?: string;
		body: string;
		attachments: MessageAttachment[];
		created_at?: string;
	}>;
	defaultPipelineId: string | null;
	stages: Array<
		Pick<
			PipelineStage,
			'id' | 'pipeline_id' | 'name' | 'slug' | 'position' | 'is_terminal' | 'terminal_outcome' | 'ai_qualification_hint'
		>
	>;
	latestDeal: {
		id: string;
		stage_id: string;
		value_cents: number;
		qualification_data?: Record<string, unknown> | null;
	} | null;
	hasWonDeal?: boolean;
	hasReadyKnowledge?: boolean;
	activeEvents?: AiActiveEvent[];
	usagePeriod: Pick<
		OrgUsagePeriod,
		'id' | 'used_ai_replies' | 'included_ai_replies' | 'bonus_ai_replies'
	> | null;
}

export interface AiProcessorDeps {
	acquireLease: (
		orgId: string,
		conversationId: string,
		messageId: number,
		leaseSeconds: number
	) => Promise<{ acquired: boolean; reason: string }>;
	releaseLease: (
		orgId: string,
		conversationId: string,
		processedMessageId: number | null
	) => Promise<void>;
	verifyReadyForSend: (
		orgId: string,
		conversationId: string,
		expectedInboundMessageId: number
	) => Promise<{ ready: boolean; reason: string }>;
	loadContext: (
		orgId: string,
		conversationId: string,
		messageId: number
	) => Promise<AiProcessorContext | null>;
	mirrorAttachment: typeof mirrorExternalMediaToPrivateStorage;
	downloadPrivateMedia: typeof downloadPrivateMediaAsBase64;
	saveInboundAttachments: (
		orgId: string,
		messageId: number,
		attachments: MessageAttachment[]
	) => Promise<void>;
	pauseConversation: (
		orgId: string,
		conversationId: string,
		reason: string,
		pauseSource?: AiPauseSource
	) => Promise<void>;
	resumeConversation?: (orgId: string, conversationId: string) => Promise<void>;
	searchKnowledge: (params: {
		organizationId: string;
		query: string;
		limit: number;
	}) => Promise<Array<{ title: string; content: string }>>;
	generateReply: (params: {
		organizationName: string;
		businessContext: string;
		handoffRules: string;
		tone: AiSettings['tone'];
		userMessage: string;
		history: AiHistoryTurn[];
		knowledgeDocs: Array<{ title: string; content: string }>;
		stages: Array<{ name: string; slug: string; hint: string }>;
		mediaParts: InboundMediaPart[];
		contactContext?: AiContactContext;
		activeEvents?: AiActiveEvent[];
		timezone?: string;
		botGoal?: BotGoal;
		offerType?: OfferType;
		primaryCtaUrl?: string;
		contactFirstName?: string | null;
		hoursSinceLastTurn?: number | null;
		hadHumanIntervention?: boolean;
		conversationPhase?: AiConversationPhase;
		assistantName?: string;
		discloseAiIdentity?: boolean;
		conversationOrigin?: { type: ConversationOriginType; label: string | null };
		knownContactFacts?: {
			email?: string | null;
			phone?: string | null;
			estimatedValueCents?: number | null;
		};
		consecutiveRepairCount?: number;
		interactiveButtonsEnabled?: boolean;
	}) => Promise<{ result: InboundAiTurnResult; model: string; usage: AiUsageTokens }>;
	saveQualification: (orgId: string, plan: QualificationPlan) => Promise<void>;
	consumeQuota: (params: {
		organizationId: string;
		action: 'auto_reply';
	}) => Promise<ConsumeAiQuotaResult>;
	sendMessage: (params: {
		externalAccountId: string;
		externalThreadId: string;
		platform: Platform;
		body: string;
		buttons?: OutboundMessageButton[];
		interactiveCtaUrl?: OutboundCtaUrl;
		idempotencyKey: string;
	}) => Promise<{ externalMessageId: string; sentAt: string }>;
	persistOutboundAiMessage: (params: {
		orgId: string;
		conversationId: string;
		channelId: string;
		body: string;
		externalMessageId: string;
		sentAt: string;
		nextAiReplyCount: number;
		processedMessageId: number;
		conversationPhase?: AiConversationPhase;
		nextRepairCount?: number;
	}) => Promise<void>;
	recordLedger: typeof recordAiUsageLedger;
}

export interface AiProcessorGuardrailState {
	conversation: Conversation;
	settings: AiSettings;
	stages: PipelineStage[];
	docs: KnowledgeDocument[];
	usedAiReplies: number;
	includedAiReplies: number;
	aiOverageEnabled: boolean;
}

/** Compatibilidad con vistas/previews rápidos en memoria. */
export async function processInboundAiPreview(
	state: AiProcessorGuardrailState,
	inboundText: string
) {
	if (!state.settings.enabled || state.conversation.ai_paused) {
		return { skipped: true as const, reason: 'ai_paused' };
	}
	if (!isWithinMeta24hWindow(state.conversation.last_inbound_at)) {
		return { skipped: true as const, reason: 'meta_24h_closed' };
	}
	if (state.conversation.ai_reply_count >= state.settings.max_ai_replies_per_thread) {
		return { skipped: true as const, reason: 'thread_limit_reached' };
	}
	if (!state.aiOverageEnabled && state.usedAiReplies >= state.includedAiReplies) {
		return { skipped: true as const, reason: 'quota_exhausted' };
	}

	const topChunks = selectRelevantKnowledge(state.docs, inboundText, 5);
	const stageNames = state.stages.filter((s) => !s.is_terminal).map((s) => s.name);

	const turn = await generateMockAiTurn({
		organizationName: state.conversation.organization_id,
		userMessage: inboundText,
		tone: state.settings.tone,
		knowledgeTitles: topChunks.map((d) => d.title),
		stageNames
	});

	return { skipped: false as const, turn };
}

function parseMessageAttachments(raw: unknown): MessageAttachment[] {
	if (!Array.isArray(raw)) return [];
	return raw.filter(
		(item): item is MessageAttachment =>
			typeof item === 'object' &&
			item !== null &&
			typeof (item as { storage_path?: unknown }).storage_path === 'string' &&
			typeof (item as { mime_type?: unknown }).mime_type === 'string'
	);
}

function createDefaultProcessorDeps(platform?: App.Platform): AiProcessorDeps {
	return {
		async acquireLease(orgId, conversationId, messageId, leaseSeconds) {
			const admin = getSupabaseAdminClient();
			if (!admin || !UUID_REGEX.test(orgId) || !UUID_REGEX.test(conversationId)) {
				return { acquired: false, reason: 'supabase_unconfigured' };
			}
			const { data, error } = await admin.rpc('acquire_conversation_ai_lease_rpc', {
				p_org_id: orgId,
				p_conversation_id: conversationId,
				p_message_id: messageId,
				p_lease_seconds: leaseSeconds
			});
			if (error) {
				throw new Error(`No se pudo adquirir lease de conversación: ${error.message}`);
			}
			const row = Array.isArray(data) ? data[0] : data;
			return {
				acquired: Boolean(row?.acquired),
				reason: row?.reason ?? 'lease_failed'
			};
		},

		async releaseLease(orgId, conversationId, processedMessageId) {
			const admin = getSupabaseAdminClient();
			if (!admin || !UUID_REGEX.test(orgId) || !UUID_REGEX.test(conversationId)) return;
			const { error } = await admin.rpc('release_conversation_ai_lease_rpc', {
				p_org_id: orgId,
				p_conversation_id: conversationId,
				...(processedMessageId !== null ? { p_processed_message_id: processedMessageId } : {})
			});
			if (error) {
				logEvent('error', 'ai.processor.release_lease_failed', {
					organizationId: orgId,
					conversationId,
					error: error.message
				});
			}
		},

		async verifyReadyForSend(orgId, conversationId, expectedInboundMessageId) {
			const admin = getSupabaseAdminClient();
			if (!admin) return { ready: false, reason: 'supabase_unconfigured' };
			const { data, error } = await admin.rpc('verify_conversation_ready_for_ai_send_rpc', {
				p_org_id: orgId,
				p_conversation_id: conversationId,
				p_expected_inbound_message_id: expectedInboundMessageId
			});
			if (error) {
				throw new Error(`Error verificando estado pre-envío: ${error.message}`);
			}
			const row = Array.isArray(data) ? data[0] : data;
			return {
				ready: Boolean(row?.ready),
				reason: row?.reason ?? 'unknown'
			};
		},

		async loadContext(orgId, conversationId, messageId) {
			const admin = getSupabaseAdminClient();
			if (!admin) return null;

			const nowIso = new Date().toISOString();
			const [
				orgRes,
				convRes,
				aiRes,
				msgsRes,
				pipelinesRes,
				stagesRes,
				usageRes,
				eventsRes,
				kbCountRes
			] =
				await Promise.all([
					admin
						.from('organizations')
						.select(
							'id, name, currency, timezone, subscription_status, billing_mode, trial_ends_at, ai_overage_enabled'
						)
						.eq('id', orgId)
						.maybeSingle(),
					admin
						.from('conversations')
						.select(
							'id, organization_id, channel_id, contact_id, external_thread_id, platform, ai_paused, ai_paused_at, ai_pause_source, last_human_reply_at, last_message_at, ai_conversation_phase, ai_consecutive_repair_count, origin_type, origin_label, ai_reply_count, last_inbound_at'
						)
						.eq('id', conversationId)
						.eq('organization_id', orgId)
						.maybeSingle(),
					admin
						.from('ai_settings')
						.select(
							'enabled, auto_reply_enabled, auto_qualify_enabled, handle_inbound_audio, business_context, tone, handoff_rules, max_ai_replies_per_thread, bot_goal, offer_type, primary_cta_url, handoff_message, auto_resume_after_hours, auto_resume_after_human_hours, assistant_name, disclose_ai_identity, interactive_buttons_enabled'
						)
						.eq('organization_id', orgId)
						.maybeSingle(),
					admin
						.from('messages')
						.select('id, direction, sender_type, body, attachments, created_at')
						.eq('organization_id', orgId)
						.eq('conversation_id', conversationId)
						.order('id', { ascending: false })
						.limit(15),
					admin
						.from('pipelines')
						.select('id, is_default')
						.eq('organization_id', orgId)
						.order('is_default', { ascending: false })
						.limit(1),
					admin
						.from('pipeline_stages')
						.select('id, pipeline_id, name, slug, position, is_terminal, terminal_outcome, ai_qualification_hint')
						.eq('organization_id', orgId)
						.order('position', { ascending: true }),
					admin
						.from('org_usage_periods')
						.select('id, used_ai_replies, included_ai_replies, bonus_ai_replies')
						.eq('organization_id', orgId)
						.order('period_start', { ascending: false })
						.limit(1)
						.maybeSingle(),
					admin
						.from('workspace_events')
						.select('title, description, starts_at, ends_at, location_or_url, cta_instructions')
						.eq('organization_id', orgId)
						.eq('is_active', true)
						.gte('ends_at', nowIso)
						.order('starts_at', { ascending: true })
						.limit(5),
					admin
						.from('knowledge_documents')
						.select('id', { count: 'exact', head: true })
						.eq('organization_id', orgId)
						.eq('status', 'ready')
				]);

			if (!orgRes.data || !convRes.data || !aiRes.data) {
				return null;
			}

			const defaultPipelineId =
				pipelinesRes.data?.[0]?.id ?? stagesRes.data?.[0]?.pipeline_id ?? null;

			const wonStageIds = (stagesRes.data ?? [])
				.filter((s) =>
					isStageWonOutcome({
						is_terminal: s.is_terminal,
						terminal_outcome: s.terminal_outcome,
						slug: s.slug,
						name: s.name
					})
				)
				.map((s) => s.id);

			const [channelRes, contactRes, dealRes, wonDealRes] = await Promise.all([
				admin
					.from('connected_channels')
					.select('id, external_account_id, platform, status')
					.eq('id', convRes.data.channel_id)
					.eq('organization_id', orgId)
					.maybeSingle(),
				admin
					.from('contacts')
					.select('id, name, email, phone, tags, lead_score, lead_summary')
					.eq('id', convRes.data.contact_id)
					.eq('organization_id', orgId)
					.maybeSingle(),
				defaultPipelineId
					? admin
							.from('deals')
							.select('id, stage_id, value_cents, qualification_data')
							.eq('organization_id', orgId)
							.eq('pipeline_id', defaultPipelineId)
							.eq('contact_id', convRes.data.contact_id)
							.order('created_at', { ascending: false })
							.limit(1)
							.maybeSingle()
					: Promise.resolve({ data: null }),
				wonStageIds.length > 0
					? admin
							.from('deals')
							.select('id')
							.eq('organization_id', orgId)
							.eq('contact_id', convRes.data.contact_id)
							.in('stage_id', wonStageIds)
							.limit(1)
							.maybeSingle()
					: Promise.resolve({ data: null })
			]);

			const recentMessages = [...(msgsRes.data ?? [])]
				.reverse()
				.filter((m) => m.id <= messageId)
				.map((m) => ({
					id: m.id,
					direction: m.direction as 'inbound' | 'outbound',
					sender_type: m.sender_type,
					body: m.body,
					attachments: parseMessageAttachments(m.attachments),
					created_at: m.created_at
				}));

			const activeEvents: AiActiveEvent[] = (eventsRes.data ?? []).map((ev) => ({
				title: ev.title,
				description: ev.description,
				startsAt: ev.starts_at,
				endsAt: ev.ends_at,
				locationOrUrl: ev.location_or_url,
				ctaInstructions: ev.cta_instructions
			}));

			return {
				org: {
					...orgRes.data,
					subscription_status: orgRes.data.subscription_status as Organization['subscription_status'],
					billing_mode: orgRes.data.billing_mode as Organization['billing_mode']
				},
				channel: channelRes.data
					? {
							...channelRes.data,
							platform: channelRes.data.platform as Platform,
							status: channelRes.data.status as ConnectedChannel['status']
						}
					: null,
				conv: {
					...convRes.data,
					platform: convRes.data.platform as Platform,
					ai_pause_source: (convRes.data.ai_pause_source as AiPauseSource | null) ?? null,
					ai_conversation_phase:
						(convRes.data.ai_conversation_phase as AiConversationPhase) ?? 'greeting',
					origin_type: (convRes.data.origin_type as ConversationOriginType) ?? 'direct'
				},
				aiSettings: {
					...aiRes.data,
					handle_inbound_audio: aiRes.data.handle_inbound_audio as AiSettings['handle_inbound_audio'],
					tone: aiRes.data.tone as AiSettings['tone'],
					bot_goal: aiRes.data.bot_goal as BotGoal,
					offer_type: aiRes.data.offer_type as OfferType
				},
				contact: contactRes.data ?? null,
				recentMessages,
				defaultPipelineId,
				stages: (stagesRes.data ?? []).map((s) => ({
					...s,
					terminal_outcome: s.terminal_outcome as PipelineStage['terminal_outcome']
				})),
				latestDeal: dealRes.data
					? {
							id: dealRes.data.id,
							stage_id: dealRes.data.stage_id,
							value_cents: dealRes.data.value_cents,
							qualification_data:
								typeof dealRes.data.qualification_data === 'object' &&
								dealRes.data.qualification_data !== null &&
								!Array.isArray(dealRes.data.qualification_data)
									? (dealRes.data.qualification_data as Record<string, unknown>)
									: null
						}
					: null,
				hasWonDeal: Boolean(wonDealRes.data),
				hasReadyKnowledge: (kbCountRes.count ?? 0) > 0,
				activeEvents,
				usagePeriod: usageRes.data ?? null
			};
		},

		mirrorAttachment: mirrorExternalMediaToPrivateStorage,
		downloadPrivateMedia: downloadPrivateMediaAsBase64,

		async saveInboundAttachments(orgId, messageId, attachments) {
			const admin = getSupabaseAdminClient();
			if (!admin || attachments.length === 0) return;
			await admin
				.from('messages')
				.update({ attachments: attachments as unknown as NonNullable<Json> })
				.eq('id', messageId)
				.eq('organization_id', orgId);
		},

		async pauseConversation(orgId, conversationId, reason, pauseSource = 'ai_handoff') {
			const admin = getSupabaseAdminClient();
			if (!admin) return;
			await admin
				.from('conversations')
				.update({
					ai_paused: true,
					ai_paused_at: new Date().toISOString(),
					ai_pause_source: pauseSource,
					ai_handoff_reason: reason.slice(0, 240),
					needs_reply: true
				})
				.eq('id', conversationId)
				.eq('organization_id', orgId);
		},

		async resumeConversation(orgId, conversationId) {
			const admin = getSupabaseAdminClient();
			if (!admin) return;
			await admin
				.from('conversations')
				.update({
					ai_paused: false,
					ai_paused_at: null,
					ai_pause_source: null,
					ai_handoff_reason: null,
					ai_reply_count: 0,
					ai_consecutive_repair_count: 0
				})
				.eq('id', conversationId)
				.eq('organization_id', orgId);
		},

		async searchKnowledge(params) {
			const hits = await searchWorkspaceKnowledge({
				organizationId: params.organizationId,
				query: params.query,
				limit: params.limit
			});
			return hits.map((h) => ({ title: h.title, content: h.content }));
		},

		async generateReply(params) {
			const res = await generateInboundAutoReplyTurn(params);
			return { result: res.result, model: res.model, usage: res.usage };
		},

		async saveQualification(orgId, plan) {
			const admin = getSupabaseAdminClient();
			if (!admin) return;

			const contactUpdate: Database['public']['Tables']['contacts']['Update'] = {
				lead_score: plan.contactPatch.lead_score,
				lead_summary: plan.contactPatch.lead_summary,
				ai_intent_label: plan.contactPatch.ai_intent_label,
				...(plan.contactPatch.email ? { email: plan.contactPatch.email } : {}),
				...(plan.contactPatch.phone ? { phone: plan.contactPatch.phone } : {})
			};

			const contactUpdatePromise = admin
				.from('contacts')
				.update(contactUpdate)
				.eq('id', plan.contactId)
				.eq('organization_id', orgId);

			if (plan.dealUpdate) {
				const dealUpdate = plan.dealUpdate;
				const dealUpdatePromise = (async () => {
					let nextPosition: number | undefined;
					if (dealUpdate.stageChanged) {
						const { data: lastInCol } = await admin
							.from('deals')
							.select('position')
							.eq('organization_id', orgId)
							.eq('stage_id', dealUpdate.stageId)
							.order('position', { ascending: false })
							.limit(1)
							.maybeSingle();
						nextPosition = (lastInCol?.position ?? 0) + 1000;
					}

					await admin
						.from('deals')
						.update({
							stage_id: dealUpdate.stageId,
							...(nextPosition !== undefined ? { position: nextPosition } : {}),
							last_moved_by: dealUpdate.lastMovedBy,
							ai_last_reason: dealUpdate.aiLastReason,
							qualification_data: (dealUpdate.qualificationData ?? {}) as NonNullable<Json>,
							...(dealUpdate.valueCents !== undefined
								? { value_cents: dealUpdate.valueCents }
								: {})
						})
						.eq('id', dealUpdate.dealId)
						.eq('organization_id', orgId);

					if (dealUpdate.stageChanged) {
						const { queueDealStageConversionEvent } = await import('$lib/server/ads/capi');
						await queueDealStageConversionEvent({
							organizationId: orgId,
							dealId: dealUpdate.dealId,
							stageId: dealUpdate.stageId,
							platform
						}).catch((err) => {
							logEvent('error', 'ai.processor.capi_queue_error', {
								organizationId: orgId,
								dealId: dealUpdate.dealId,
								error: err
							});
						});
					}
				})();
				await Promise.all([contactUpdatePromise, dealUpdatePromise]);
				return;
			}

			if (plan.dealInsert) {
				const dealInsert = plan.dealInsert;
				const dealInsertPromise = (async () => {
					const { data: lastInCol } = await admin
						.from('deals')
						.select('position')
						.eq('organization_id', orgId)
						.eq('stage_id', dealInsert.stageId)
						.order('position', { ascending: false })
						.limit(1)
						.maybeSingle();

					const { data: insertedDeal } = await admin
						.from('deals')
						.insert({
							organization_id: orgId,
							pipeline_id: dealInsert.pipelineId,
							stage_id: dealInsert.stageId,
							contact_id: dealInsert.contactId,
							conversation_id: dealInsert.conversationId,
							title: dealInsert.title,
							deal_type: dealInsert.dealType,
							value_cents: dealInsert.valueCents,
							currency: dealInsert.currency,
							position: (lastInCol?.position ?? 0) + 1000,
							last_moved_by: dealInsert.lastMovedBy,
							ai_last_reason: dealInsert.aiLastReason,
							qualification_data: (dealInsert.qualificationData ?? {}) as NonNullable<Json>
						})
						.select('id')
						.maybeSingle();

					if (insertedDeal?.id) {
						const { queueDealStageConversionEvent } = await import('$lib/server/ads/capi');
						await queueDealStageConversionEvent({
							organizationId: orgId,
							dealId: insertedDeal.id,
							stageId: dealInsert.stageId,
							platform
						}).catch((err) => {
							logEvent('error', 'ai.processor.capi_queue_error', {
								organizationId: orgId,
								dealId: insertedDeal.id,
								error: err
							});
						});
					}
				})();
				await Promise.all([contactUpdatePromise, dealInsertPromise]);
				return;
			}

			await contactUpdatePromise;
		},

		consumeQuota: consumeAiQuota,

		async sendMessage(params) {
			return getChannelProvider().sendMessage(params);
		},

		async persistOutboundAiMessage(params) {
			const admin = getSupabaseAdminClient();
			if (!admin) return;

			const [{ error: msgError }, { error: convError }] = await Promise.all([
				admin.from('messages').insert({
					organization_id: params.orgId,
					conversation_id: params.conversationId,
					channel_id: params.channelId,
					external_message_id: params.externalMessageId,
					direction: 'outbound',
					sender_type: 'ai',
					sender_user_id: null,
					sender_label: 'Asistente IA',
					body: params.body,
					attachments: [],
					status: 'sent'
				}),
				admin
					.from('conversations')
					.update({
						ai_reply_count: params.nextAiReplyCount,
						last_message_preview: `IA: ${params.body}`,
						last_message_at: params.sentAt,
						needs_reply: false,
						last_processed_inbound_message_id: params.processedMessageId,
						...(params.conversationPhase
							? { ai_conversation_phase: params.conversationPhase }
							: {}),
						...(params.nextRepairCount !== undefined
							? { ai_consecutive_repair_count: params.nextRepairCount }
							: {})
					})
					.eq('id', params.conversationId)
					.eq('organization_id', params.orgId)
			]);
			if (msgError) {
				logEvent('error', 'ai.processor.persist_message_error', {
					organizationId: params.orgId,
					conversationId: params.conversationId,
					error: msgError.message
				});
			}
			if (convError) {
				logEvent('error', 'ai.processor.persist_conversation_error', {
					organizationId: params.orgId,
					conversationId: params.conversationId,
					error: convError.message
				});
			}
		},

		recordLedger: recordAiUsageLedger
	};
}

/**
 * Worker de procesamiento automático tras la ventana de debounce (4s).
 * Implementa Flujo B completo de docs/design-document.md y guardrails AGENTS.md §5.
 */
export async function processAiDebounceJob(
	job: AiDebounceJob,
	overrides?: Partial<AiProcessorDeps>,
	options?: { platform?: App.Platform }
): Promise<AiJobResult> {
	const deps = timeProcessorDeps({ ...createDefaultProcessorDeps(options?.platform), ...overrides }, job);

	const lease = await deps.acquireLease(
		job.organizationId,
		job.conversationId,
		job.messageId,
		35
	);
	if (!lease.acquired) {
		return { status: 'skipped', reason: lease.reason };
	}

	let processedMessageId: number | null = null;

	try {
		const ctx = await deps.loadContext(job.organizationId, job.conversationId, job.messageId);
		if (!ctx) {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'context_missing' };
		}

		if (isOrganizationSubscriptionBlocked(ctx.org)) {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'subscription_inactive' };
		}

		if (!ctx.channel || ctx.channel.status !== 'active') {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'channel_inactive' };
		}

		if (
			!ctx.aiSettings.enabled ||
			(!ctx.aiSettings.auto_reply_enabled && !ctx.aiSettings.auto_qualify_enabled)
		) {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'ai_disabled' };
		}

		if (ctx.conv.ai_paused) {
			const autoResume = shouldAutoResumeConversation({
				conv: ctx.conv,
				aiSettings: ctx.aiSettings
			});
			if (!autoResume.shouldResume) {
				processedMessageId = job.messageId;
				return { status: 'skipped', reason: 'ai_paused' };
			}
			await deps.resumeConversation?.(ctx.org.id, ctx.conv.id);
			ctx.conv.ai_paused = false;
			ctx.conv.ai_reply_count = 0;
			ctx.conv.ai_pause_source = null;
			ctx.conv.ai_paused_at = null;
		}

		if (!isWithinMeta24hWindow(ctx.conv.last_inbound_at)) {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'meta_24h_closed' };
		}

		const inboundMsg =
			ctx.recentMessages.find((m) => m.id === job.messageId) ??
			ctx.recentMessages.at(-1) ??
			null;

		const rawAtts = (job.rawAttachments ?? []).slice(0, 3);
		const mirroredAttachments: MessageAttachment[] = [];
		const mediaParts: InboundMediaPart[] = [];
		let hasInboundAudio =
			rawAtts.some((a) => a.kind === 'audio') ||
			Boolean(inboundMsg?.attachments.some((a) => a.kind === 'audio'));

		const mirrorResults = await Promise.all(
			rawAtts.map((att) =>
				att.url
					? deps.mirrorAttachment({
							organizationId: ctx.org.id,
							conversationId: ctx.conv.id,
							messageId: job.messageId,
							sourceUrl: att.url,
							mimeType: att.mimeType,
							fileName: att.fileName,
							kind: att.kind
						})
					: Promise.resolve(null)
			)
		);

		for (const mirrored of mirrorResults) {
			if (!mirrored) continue;
			mirroredAttachments.push(mirrored.attachment);
			if (mirrored.attachment.kind === 'audio') {
				hasInboundAudio = true;
			}
			if (
				(mirrored.attachment.kind === 'image' ||
					(mirrored.attachment.kind === 'audio' &&
						ctx.aiSettings.handle_inbound_audio === 'transcribe_and_reply')) &&
				mirrored.attachment.size_bytes <= 5 * 1024 * 1024
			) {
				mediaParts.push({
					mimeType: mirrored.attachment.mime_type,
					base64Data: mirrored.base64Data
				});
			}
		}

		if (mirroredAttachments.length > 0) {
			await deps.saveInboundAttachments(ctx.org.id, job.messageId, mirroredAttachments);
		} else if (mediaParts.length === 0 && inboundMsg && inboundMsg.attachments.length > 0) {
			const existingToDownload = inboundMsg.attachments.slice(0, 3);
			for (const existingAtt of existingToDownload) {
				if (existingAtt.kind === 'audio') hasInboundAudio = true;
			}
			const downloaded = await Promise.all(
				existingToDownload
					.filter(
						(att) =>
							att.kind === 'image' ||
							(att.kind === 'audio' &&
								ctx.aiSettings.handle_inbound_audio === 'transcribe_and_reply')
					)
					.map(async (att) => ({
						mimeType: att.mime_type,
						base64Data: await deps.downloadPrivateMedia(ctx.org.id, att.storage_path, 'dm-media')
					}))
			);
			for (const part of downloaded) {
				if (part.base64Data) {
					mediaParts.push({ mimeType: part.mimeType, base64Data: part.base64Data });
				}
			}
		}

		if (hasInboundAudio && ctx.aiSettings.handle_inbound_audio === 'handoff_human') {
			await deps.pauseConversation(
				ctx.org.id,
				ctx.conv.id,
				'Nota de voz entrante (pase a humano configurado)',
				'audio_handoff'
			);
			processedMessageId = job.messageId;
			return { status: 'handoff', reason: 'inbound_audio_handoff' };
		}

		if (
			ctx.aiSettings.auto_reply_enabled &&
			ctx.conv.ai_reply_count >= ctx.aiSettings.max_ai_replies_per_thread
		) {
			const handoffBody =
				ctx.aiSettings.handoff_message?.trim() || DEFAULT_HANDOFF_MESSAGE;
			try {
				const preSend = await deps.verifyReadyForSend(ctx.org.id, ctx.conv.id, job.messageId);
				if (preSend.ready) {
					const sent = await deps.sendMessage({
						externalAccountId: ctx.channel.external_account_id,
						externalThreadId: ctx.conv.external_thread_id,
						platform: ctx.channel.platform,
						body: handoffBody,
						idempotencyKey: `ai-handoff-cap-${ctx.conv.id}-${job.messageId}`
					});
					await deps.persistOutboundAiMessage({
						orgId: ctx.org.id,
						conversationId: ctx.conv.id,
						channelId: ctx.channel.id,
						body: handoffBody,
						externalMessageId: sent.externalMessageId,
						sentAt: sent.sentAt,
						nextAiReplyCount: ctx.conv.ai_reply_count,
						processedMessageId: job.messageId,
						conversationPhase: 'handoff'
					});
				}
			} catch (err) {
				logEvent('warn', 'ai.processor.limit_handoff_send_failed', {
					organizationId: ctx.org.id,
					conversationId: ctx.conv.id,
					error: err instanceof Error ? err.message : String(err)
				});
			}

			await deps.pauseConversation(
				ctx.org.id,
				ctx.conv.id,
				'Límite de respuestas consecutivas de IA alcanzado',
				'reply_limit'
			);
			processedMessageId = job.messageId;
			return { status: 'handoff', reason: 'thread_limit_reached' };
		}

		if (
			ctx.aiSettings.auto_reply_enabled &&
			!ctx.org.ai_overage_enabled &&
			ctx.usagePeriod &&
			ctx.usagePeriod.used_ai_replies >=
				ctx.usagePeriod.included_ai_replies + (ctx.usagePeriod.bonus_ai_replies ?? 0)
		) {
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: 'quota_exhausted' };
		}

		const burstMerged = mergeTrailingInboundBurst(ctx.recentMessages, job.messageId);
		const userMessage = burstMerged.userMessage;
		const history = burstMerged.history;
		const hadHumanIntervention =
			burstMerged.hadHumanIntervention || Boolean(ctx.conv.last_human_reply_at);

		const nonTerminalStages = ctx.stages
			.filter((s) => !s.is_terminal)
			.sort((a, b) => a.position - b.position);

		const kbHits =
			ctx.hasReadyKnowledge === false
				? []
				: await deps.searchKnowledge({
						organizationId: ctx.org.id,
						query: userMessage,
						limit: 5
					});

		const currentDealStage = ctx.latestDeal
			? (ctx.stages.find((s) => s.id === ctx.latestDeal!.stage_id) ?? null)
			: null;
		const hasWonDeal = Boolean(
			ctx.hasWonDeal || (currentDealStage && isStageWonOutcome(currentDealStage))
		);
		const hasOpenDeal = Boolean(
			ctx.latestDeal && currentDealStage && !currentDealStage.is_terminal
		);
		const contactContext: AiContactContext | undefined = ctx.contact
			? {
					lifecycle: deriveContactLifecycle({
						hasWonDeal,
						hasOpenDeal,
						contactTags: ctx.contact.tags ?? [],
						leadScore: ctx.contact.lead_score ?? 0,
						hasPriorHistory: history.length > 0,
						hasLeadSummary: Boolean(ctx.contact.lead_summary?.trim())
					}),
					currentStageName: currentDealStage?.name ?? null,
					tags: ctx.contact.tags ?? [],
					leadSummary: ctx.contact.lead_summary ?? null,
					leadScore: ctx.contact.lead_score ?? 0
				}
			: undefined;

		const qData =
			ctx.latestDeal?.qualification_data &&
			typeof ctx.latestDeal.qualification_data === 'object' &&
			!Array.isArray(ctx.latestDeal.qualification_data)
				? (ctx.latestDeal.qualification_data as Record<string, unknown>)
				: null;
		const qExtracted =
			qData?.extracted_fields &&
			typeof qData.extracted_fields === 'object' &&
			!Array.isArray(qData.extracted_fields)
				? (qData.extracted_fields as Record<string, unknown>)
				: null;
		const knownEstimatedVal =
			typeof qExtracted?.estimated_value_cents === 'number' &&
			Number.isFinite(qExtracted.estimated_value_cents)
				? qExtracted.estimated_value_cents
				: null;
		const knownContactFacts =
			ctx.contact || knownEstimatedVal
				? {
						email:
							ctx.contact?.email ??
							(typeof qExtracted?.email === 'string' ? qExtracted.email : null),
						phone:
							ctx.contact?.phone ??
							(typeof qExtracted?.phone === 'string' ? qExtracted.phone : null),
						estimatedValueCents: knownEstimatedVal
					}
				: undefined;
		const conversationOrigin =
			ctx.conv.origin_type && ctx.conv.origin_type !== 'direct'
				? {
						type: ctx.conv.origin_type,
						label: ctx.conv.origin_label ?? null
					}
				: undefined;

		const { result: turn, model, usage } = await deps.generateReply({
			organizationName: ctx.org.name,
			businessContext: ctx.aiSettings.business_context,
			handoffRules: ctx.aiSettings.handoff_rules,
			tone: ctx.aiSettings.tone,
			userMessage,
			history,
			knowledgeDocs: kbHits,
			stages: nonTerminalStages.map((s) => ({
				name: s.name,
				slug: s.slug,
				hint: s.ai_qualification_hint
			})),
			mediaParts,
			contactContext,
			activeEvents: (ctx.activeEvents ?? []).slice(0, 5),
			timezone: ctx.org.timezone || 'America/Mexico_City',
			botGoal: ctx.aiSettings.bot_goal,
			offerType: ctx.aiSettings.offer_type,
			primaryCtaUrl: ctx.aiSettings.primary_cta_url,
			contactFirstName: extractSafeFirstName(ctx.contact?.name),
			hoursSinceLastTurn: burstMerged.hoursSinceLastTurn,
			hadHumanIntervention,
			conversationPhase: ctx.conv.ai_conversation_phase,
			assistantName: ctx.aiSettings.assistant_name,
			discloseAiIdentity: ctx.aiSettings.disclose_ai_identity,
			conversationOrigin,
			knownContactFacts,
			consecutiveRepairCount: ctx.conv.ai_consecutive_repair_count ?? 0,
			interactiveButtonsEnabled: ctx.aiSettings.interactive_buttons_enabled !== false
		});

		const hasAudioTokens = mediaParts.some((p) => p.mimeType.startsWith('audio/'));
		const recordQualifyOnlyLedger = (usagePeriodId: number | null) =>
			deps.recordLedger({
				organizationId: ctx.org.id,
				usagePeriodId,
				conversationId: ctx.conv.id,
				action: 'qualify_only',
				billableUnits: 0,
				model,
				inputTokens: usage.inputTokens,
				outputTokens: usage.outputTokens,
				hasAudio: hasAudioTokens
			});

		const qualificationPlan = ctx.aiSettings.auto_qualify_enabled
			? resolveQualificationPlan(ctx, turn, nonTerminalStages)
			: null;
		const runQualificationIfNeeded = () =>
			qualificationPlan ? deps.saveQualification(ctx.org.id, qualificationPlan) : Promise.resolve();

		if (!ctx.aiSettings.auto_reply_enabled) {
			await Promise.all([
				runQualificationIfNeeded(),
				recordQualifyOnlyLedger(ctx.usagePeriod?.id ?? null)
			]);
			processedMessageId = job.messageId;
			return { status: 'qualified_only', reason: 'copilot_mode' };
		}

		const friction = evaluateFrictionEscalation({
			currentRepairCount: ctx.conv.ai_consecutive_repair_count ?? 0,
			isRepairTurn: turn.is_repair_turn,
			userSentiment: turn.user_sentiment,
			modelRequestedHandoff: turn.needs_human_handoff,
			modelHandoffReason: turn.handoff_reason
		});

		if (friction.shouldHandoff) {
			const handoffReason =
				friction.reason || 'Escalación automática solicitada por el asistente IA';
			const preSend = await deps.verifyReadyForSend(ctx.org.id, ctx.conv.id, job.messageId);
			let sentHandoff: { externalMessageId: string; sentAt: string } | null = null;
			let usedPeriodId: number | null = ctx.usagePeriod?.id ?? null;
			let billableUnits = 0;

			if (preSend.ready) {
				const quota = turn.needs_human_handoff
					? await deps.consumeQuota({
							organizationId: ctx.org.id,
							action: 'auto_reply'
						})
					: { allowed: false as const, usagePeriodId: usedPeriodId };
				const handoffBody =
					turn.needs_human_handoff && quota.allowed
						? turn.reply_text.trim() ||
							ctx.aiSettings.handoff_message?.trim() ||
							DEFAULT_HANDOFF_MESSAGE
						: ctx.aiSettings.handoff_message?.trim() || DEFAULT_HANDOFF_MESSAGE;
				if (quota.allowed) {
					usedPeriodId = quota.usagePeriodId;
					billableUnits = 1;
				}
				try {
					sentHandoff = await deps.sendMessage({
						externalAccountId: ctx.channel.external_account_id,
						externalThreadId: ctx.conv.external_thread_id,
						platform: ctx.channel.platform,
						body: handoffBody,
						idempotencyKey: `ai-handoff-${ctx.conv.id}-${job.messageId}`
					});
					await deps.persistOutboundAiMessage({
						orgId: ctx.org.id,
						conversationId: ctx.conv.id,
						channelId: ctx.channel.id,
						body: handoffBody,
						externalMessageId: sentHandoff.externalMessageId,
						sentAt: sentHandoff.sentAt,
						nextAiReplyCount: ctx.conv.ai_reply_count + (quota.allowed ? 1 : 0),
						processedMessageId: job.messageId,
						conversationPhase: 'handoff',
						nextRepairCount: 0
					});
				} catch (err) {
					logEvent('warn', 'ai.processor.handoff_send_failed', {
						organizationId: ctx.org.id,
						conversationId: ctx.conv.id,
						error: err instanceof Error ? err.message : String(err)
					});
				}
			}

			await Promise.all([
				deps.pauseConversation(ctx.org.id, ctx.conv.id, handoffReason, 'ai_handoff'),
				runQualificationIfNeeded(),
				deps.recordLedger({
					organizationId: ctx.org.id,
					usagePeriodId: usedPeriodId,
					conversationId: ctx.conv.id,
					action: sentHandoff && billableUnits > 0 ? 'auto_reply' : 'qualify_only',
					billableUnits,
					model,
					inputTokens: usage.inputTokens,
					outputTokens: usage.outputTokens,
					hasAudio: hasAudioTokens
				})
			]);
			processedMessageId = job.messageId;
			return { status: 'handoff', reason: handoffReason };
		}

		// Re-check atómico antes de consumir cuota o enviar (AGENTS.md §5)
		const preSend = await deps.verifyReadyForSend(ctx.org.id, ctx.conv.id, job.messageId);
		if (!preSend.ready) {
			await Promise.all([
				runQualificationIfNeeded(),
				recordQualifyOnlyLedger(ctx.usagePeriod?.id ?? null)
			]);
			processedMessageId = job.messageId;
			return { status: 'aborted_pre_send', reason: preSend.reason };
		}

		const quota = await deps.consumeQuota({
			organizationId: ctx.org.id,
			action: 'auto_reply'
		});
		if (!quota.allowed) {
			await Promise.all([
				runQualificationIfNeeded(),
				recordQualifyOnlyLedger(quota.usagePeriodId)
			]);
			processedMessageId = job.messageId;
			return { status: 'skipped', reason: quota.reason };
		}

		const interactiveOpts = buildOutboundInteractiveOptions({
			platform: ctx.channel.platform,
			suggestedReplies: turn.suggested_replies,
			primaryCtaUrl: ctx.aiSettings.primary_cta_url,
			replyBody: turn.reply_text,
			enabled: ctx.aiSettings.interactive_buttons_enabled !== false
		});
		const hasInteractive = Boolean(
			interactiveOpts.buttons?.length || interactiveOpts.interactiveCtaUrl
		);
		const sendPayload = {
			externalAccountId: ctx.channel.external_account_id,
			externalThreadId: ctx.conv.external_thread_id,
			platform: ctx.channel.platform,
			body: turn.reply_text,
			...(interactiveOpts.buttons ? { buttons: interactiveOpts.buttons } : {}),
			...(interactiveOpts.interactiveCtaUrl
				? { interactiveCtaUrl: interactiveOpts.interactiveCtaUrl }
				: {}),
			idempotencyKey: `ai-${ctx.conv.id}-${job.messageId}`
		};

		let sent: { externalMessageId: string; sentAt: string };
		try {
			sent = await deps.sendMessage(sendPayload);
		} catch (err) {
			if (!hasInteractive) {
				throw err;
			}
			logEvent('warn', 'ai.processor.interactive_send_fallback', {
				organizationId: ctx.org.id,
				conversationId: ctx.conv.id,
				platform: ctx.channel.platform,
				error: err instanceof Error ? err.message : String(err)
			});
			sent = await deps.sendMessage({
				externalAccountId: ctx.channel.external_account_id,
				externalThreadId: ctx.conv.external_thread_id,
				platform: ctx.channel.platform,
				body: turn.reply_text,
				idempotencyKey: `ai-${ctx.conv.id}-${job.messageId}-plain`
			});
		}

		await Promise.all([
			deps.persistOutboundAiMessage({
				orgId: ctx.org.id,
				conversationId: ctx.conv.id,
				channelId: ctx.channel.id,
				body: turn.reply_text,
				externalMessageId: sent.externalMessageId,
				sentAt: sent.sentAt,
				nextAiReplyCount: ctx.conv.ai_reply_count + 1,
				processedMessageId: job.messageId,
				conversationPhase: turn.conversation_phase,
				nextRepairCount: friction.nextRepairCount
			}),
			deps.recordLedger({
				organizationId: ctx.org.id,
				usagePeriodId: quota.usagePeriodId,
				conversationId: ctx.conv.id,
				action: 'auto_reply',
				billableUnits: 1,
				model,
				inputTokens: usage.inputTokens,
				outputTokens: usage.outputTokens,
				hasAudio: hasAudioTokens
			}),
			runQualificationIfNeeded()
		]);

		processedMessageId = job.messageId;
		return {
			status: 'replied',
			externalMessageId: sent.externalMessageId,
			usagePeriodId: quota.usagePeriodId
		};
	} finally {
		await deps.releaseLease(job.organizationId, job.conversationId, processedMessageId);
	}
}
