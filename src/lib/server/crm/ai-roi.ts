import { computeAiRoiMetrics, type RoiConversationInput, type RoiStageInput } from '$lib/server/ai/roi';
import { resolveDbForOrg, requireMem, type RepoContext } from './context';
import { pgGetLatestUsagePeriod } from './pg/workspaces';

/** Paginate explicit projections so PostgREST's row cap cannot silently truncate totals. */
export async function readAllPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
	const rows: T[] = [];
	for (let from = 0; ; from += 500) {
		const result = await read(from, from + 499);
		if (result.error) throw new Error(result.error.message);
		rows.push(...(result.data ?? []));
		if ((result.data?.length ?? 0) < 500) return rows;
	}
}

export async function getAiRoiData(organizationId: string, currency: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		return { metrics: computeAiRoiMetrics({ conversations: snapshot?.conversations ?? [], deals: snapshot?.deals ?? [], stages: snapshot?.stages ?? [], currency }), periodStart: null, periodEnd: null };
	}
	const period = await pgGetLatestUsagePeriod(db, organizationId);
	const [conversations, deals, stages, usage] = await Promise.all([
		readAllPages((from, to) => db.from('conversations')
			.select('id, contact_id, ai_reply_count, ai_paused, ai_pause_source, ai_handoff_reason, followup_sent_at, followup_count, last_inbound_at, origin_type')
			.eq('organization_id', organizationId).gt('ai_reply_count', 0).order('id').range(from, to)),
		readAllPages((from, to) => db.from('deals').select('id, contact_id, conversation_id, stage_id, value_cents').eq('organization_id', organizationId).order('id').range(from, to)),
		db.from('pipeline_stages').select('id, name, slug, is_terminal, terminal_outcome').eq('organization_id', organizationId),
		period ? readAllPages((from, to) => db.from('ai_usage_ledger').select('agent_role, billable_units')
			.eq('organization_id', organizationId).gte('created_at', period.period_start).lt('created_at', period.period_end)
			.gt('billable_units', 0).order('id').range(from, to)) : []
	]);
	if (stages.error) throw new Error(stages.error.message);
	const usageByAgent = { kindred: 0, pebble: 0, nook: 0, reach: 0 };
	for (const row of usage) {
		const role = row.agent_role && row.agent_role in usageByAgent ? row.agent_role as keyof typeof usageByAgent : 'kindred';
		usageByAgent[role] += Math.max(0, Number(row.billable_units) || 0);
	}
	return {
		metrics: computeAiRoiMetrics({
			conversations: conversations as RoiConversationInput[], deals,
			stages: (stages.data ?? []) as RoiStageInput[], currency, usageByAgent
		}),
		periodStart: period?.period_start ?? null, periodEnd: period?.period_end ?? null
	};
}
