
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type {
AiConversationPhase,
AiPauseSource,
AiSettings,
BotGoal,
ConnectedChannel,
ConversationOriginType,
MessageAttachment,
OfferType,
Organization,
PipelineStage,
Platform
} from '$lib/types/domain';
import {
type AiActiveEvent
} from './client';
import {
isStageWonOutcome
} from './qualification';

import type { AiProcessorDeps } from './processor';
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

		export const loadAiProcessorContext: AiProcessorDeps['loadContext'] = async (orgId, conversationId, messageId) => {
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
		};
