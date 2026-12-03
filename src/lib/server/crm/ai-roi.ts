import { computeAiRoiMetrics } from '$lib/server/ai/roi';
import type { AiRoiMetrics } from '$lib/types/domain';
import { requireMem, resolveDbForOrg, type RepoContext } from './context';

export async function getAiRoiData(organizationId: string, currency: string, ctx?: RepoContext) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		return {
			metrics: computeAiRoiMetrics({
				conversations: snapshot?.conversations ?? [],
				deals: snapshot?.deals ?? [],
				stages: snapshot?.stages ?? [],
				currency,
				usageByAgent: { kindred: 0, pebble: 0, nook: 0, reach: 0 }
			}),
			periodStart: null,
			periodEnd: null
		};
	}
	const { data, error } = await db.rpc('get_ai_roi_metrics_rpc', { p_org_id: organizationId });
	if (error) throw new Error('No se pudo cargar el rendimiento de IA. Intenta nuevamente.');
	if (!data || typeof data !== 'object' || Array.isArray(data) || !('metrics' in data))
		throw new Error('Respuesta de rendimiento inválida.');
	return data as unknown as {
		metrics: AiRoiMetrics;
		periodStart: string | null;
		periodEnd: string | null;
	};
}
