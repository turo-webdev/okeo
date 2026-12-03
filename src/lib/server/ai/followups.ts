import { getChannelProvider } from '$lib/server/channels/zernio';
import { isOrganizationSubscriptionBlocked } from '$lib/server/billing/plans';
import { logEvent } from '$lib/server/observability';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import type { BotGoal, ConversationStatus, Organization } from '$lib/types/domain';
import { extractSafeFirstName } from './qualification';
import { consumeAiQuota, recordAiUsageLedger } from './usage';

export interface FollowupEligibilityInput {
	status: ConversationStatus | string;
	aiPaused: boolean;
	needsReply: boolean;
	followupSentAt: string | null;
	lastInboundAt: string | null;
	followupDelayHours: number;
	hasTerminalDeal: boolean;
}

/**
 * Determina si una conversación abierta sigue dentro de la ventana de 24h de Meta
 * (límite estricto < 23h) y superó `followupDelayHours` sin que el cliente responda.
 */
export function isConversationEligibleForFollowup(
	input: FollowupEligibilityInput,
	nowMs = Date.now()
): boolean {
	if (input.status !== 'open') return false;
	if (input.aiPaused) return false;
	if (input.needsReply) return false;
	if (input.followupSentAt !== null) return false;
	if (input.hasTerminalDeal) return false;
	if (!input.lastInboundAt) return false;

	const inboundMs = Date.parse(input.lastInboundAt);
	if (!Number.isFinite(inboundMs)) return false;

	const delayHours = Math.min(22, Math.max(1, Math.round(input.followupDelayHours || 6)));
	const elapsedHours = (nowMs - inboundMs) / 3_600_000;
	return elapsedHours >= delayHours && elapsedHours < 23;
}

/**
 * Construye un recordatorio breve, cálido y sin presión usando `customTemplate` (con {{nombre}})
 * o un mensaje adaptado al objetivo comercial del workspace.
 */
export function renderFollowupMessage(params: {
	customTemplate?: string | null;
	contactFirstName?: string | null;
	organizationName: string;
	botGoal?: BotGoal;
}): string {
	const name = params.contactFirstName?.trim() || '';
	const custom = params.customTemplate?.trim();
	if (custom) {
		if (name) {
			return custom.replace(/\{\{\s*nombre\s*\}\}/gi, name).trim();
		}
		return custom
			.replace(/,?\s*\{\{\s*nombre\s*\}\}/gi, '')
			.replace(/\s{2,}/g, ' ')
			.trim();
	}

	const greeting = name ? `Hola ${name}, ` : 'Hola, ';
	switch (params.botGoal) {
		case 'book_appointments':
			return `${greeting}solo pasaba a confirmar si te gustaría que apartemos un horario o si te quedó alguna duda sobre ${params.organizationName}.`;
		case 'support_and_handoff':
			return `${greeting}¿pudiste resolver tu consulta o necesitas que revisemos algo más con nuestro equipo?`;
		case 'grow_community':
			return `${greeting}te dejo este mensajito por si te quedó alguna duda o quieres que te comparta el enlace de ${params.organizationName}.`;
		default:
			return `${greeting}¿pudiste revisar la información o tienes alguna duda con la que te pueda ayudar antes de cerrar tu consulta?`;
	}
}

export interface ProactiveFollowupSweepSummary {
	scanned: number;
	sent: number;
	skipped: number;
	errors: number;
}

/**
 * Ejecutado por cron horario en Cloudflare Workers.
 * Envía máximo 1 follow-up proactivo por ventana de silencio de 24h cuando `followup_enabled = true`.
 */
export async function runProactiveFollowupSweep(options?: {
	limit?: number;
	nowMs?: number;
}): Promise<ProactiveFollowupSweepSummary> {
	const admin = getSupabaseAdminClient();
	const summary: ProactiveFollowupSweepSummary = {
		scanned: 0,
		sent: 0,
		skipped: 0,
		errors: 0
	};
	if (!admin) return summary;

	const nowMs = options?.nowMs ?? Date.now();
	const nowIso = new Date(nowMs).toISOString();
	const maxPerRun = Math.min(100, Math.max(1, options?.limit ?? 50));

	const { data: settingsRows } = await admin
		.from('ai_settings')
		.select('organization_id, bot_goal, followup_delay_hours, followup_message')
		.eq('enabled', true)
		.eq('auto_reply_enabled', true)
		.eq('followup_enabled', true);

	if (!settingsRows || settingsRows.length === 0) return summary;

	const provider = getChannelProvider();
	const minInboundCutoffIso = new Date(nowMs - 23 * 3_600_000).toISOString();

	for (const aiCfg of settingsRows) {
		if (summary.sent >= maxPerRun) break;

		const { data: org } = await admin
			.from('organizations')
			.select('id, name, subscription_status, billing_mode, trial_ends_at, ai_overage_enabled')
			.eq('id', aiCfg.organization_id)
			.maybeSingle();
		if (
			!org ||
			isOrganizationSubscriptionBlocked({
				subscription_status: org.subscription_status as Organization['subscription_status'],
				billing_mode: org.billing_mode as Organization['billing_mode'],
				trial_ends_at: org.trial_ends_at
			})
		) {
			continue;
		}

		const { data: candidates } = await admin
			.from('conversations')
			.select(
				'id, channel_id, contact_id, external_thread_id, platform, status, ai_paused, needs_reply, followup_sent_at, followup_count, last_inbound_at, ai_reply_count'
			)
			.eq('organization_id', org.id)
			.eq('status', 'open')
			.eq('ai_paused', false)
			.eq('needs_reply', false)
			.is('followup_sent_at', null)
			.gte('last_inbound_at', minInboundCutoffIso)
			.order('last_inbound_at', { ascending: true })
			.limit(25);

		if (!candidates || candidates.length === 0) continue;

		const channelIds = Array.from(new Set(candidates.map((c) => c.channel_id)));
		const contactIds = Array.from(new Set(candidates.map((c) => c.contact_id)));

		const [{ data: channels }, { data: contacts }, { data: terminalStages }, { data: deals }] =
			await Promise.all([
				admin
					.from('connected_channels')
					.select('id, external_account_id, status')
					.eq('organization_id', org.id)
					.in('id', channelIds),
				admin
					.from('contacts')
					.select('id, name')
					.eq('organization_id', org.id)
					.in('id', contactIds),
				admin
					.from('pipeline_stages')
					.select('id')
					.eq('organization_id', org.id)
					.eq('is_terminal', true),
				admin
					.from('deals')
					.select('contact_id, stage_id')
					.eq('organization_id', org.id)
					.in('contact_id', contactIds)
			]);

		const channelMap = new Map((channels ?? []).map((ch) => [ch.id, ch]));
		const contactMap = new Map((contacts ?? []).map((ct) => [ct.id, ct]));
		const terminalStageIds = new Set((terminalStages ?? []).map((st) => st.id));
		const terminalContactIds = new Set(
			(deals ?? []).filter((d) => terminalStageIds.has(d.stage_id)).map((d) => d.contact_id)
		);

		for (const conv of candidates) {
			if (summary.sent >= maxPerRun) break;
			summary.scanned++;

			const eligible = isConversationEligibleForFollowup(
				{
					status: conv.status,
					aiPaused: conv.ai_paused,
					needsReply: conv.needs_reply,
					followupSentAt: conv.followup_sent_at,
					lastInboundAt: conv.last_inbound_at,
					followupDelayHours: aiCfg.followup_delay_hours ?? 6,
					hasTerminalDeal: terminalContactIds.has(conv.contact_id)
				},
				nowMs
			);
			if (!eligible) {
				summary.skipped++;
				continue;
			}

			const channel = channelMap.get(conv.channel_id);
			if (!channel || channel.status !== 'active') {
				summary.skipped++;
				continue;
			}

			try {
				const quota = await consumeAiQuota({
					organizationId: org.id,
					action: 'auto_reply'
				});
				if (!quota.allowed) {
					summary.skipped++;
					break;
				}

				const contact = contactMap.get(conv.contact_id);
				const body = renderFollowupMessage({
					customTemplate: aiCfg.followup_message,
					contactFirstName: extractSafeFirstName(contact?.name),
					organizationName: org.name,
					botGoal: (aiCfg.bot_goal as BotGoal) ?? 'quote_and_sell'
				});

				const sent = await provider.sendMessage({
					externalAccountId: channel.external_account_id,
					externalThreadId: conv.external_thread_id,
					platform: conv.platform as Parameters<typeof provider.sendMessage>[0]['platform'],
					body,
					idempotencyKey: `followup-${conv.id}-${conv.last_inbound_at ?? nowIso}`
				});

				await Promise.all([
					admin.from('messages').insert({
						organization_id: org.id,
						conversation_id: conv.id,
						channel_id: channel.id,
						external_message_id: sent.externalMessageId,
						direction: 'outbound',
						sender_type: 'ai',
						sender_user_id: null,
						sender_label: 'Seguimiento IA',
						body,
						attachments: [],
						status: 'sent'
					}),
					admin
						.from('conversations')
						.update({
							followup_sent_at: nowIso,
							followup_count: (conv.followup_count ?? 0) + 1,
							last_message_preview: `IA: ${body}`,
							last_message_at: sent.sentAt || nowIso,
							ai_reply_count: (conv.ai_reply_count ?? 0) + 1
						})
						.eq('id', conv.id)
						.eq('organization_id', org.id),
					recordAiUsageLedger({
						organizationId: org.id,
						usagePeriodId: quota.usagePeriodId,
						conversationId: conv.id,
						action: 'auto_reply',
						billableUnits: 1,
						model: 'followup-template',
						inputTokens: 0,
						outputTokens: 0
					})
				]);
				summary.sent++;
			} catch (err) {
				summary.errors++;
				logEvent('warn', 'ai.followup.send_failed', {
					organizationId: org.id,
					conversationId: conv.id,
					error: err instanceof Error ? err.message : String(err)
				});
			}
		}
	}

	return summary;
}
