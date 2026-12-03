import { getSupabaseAdminClient } from '$lib/server/supabase-admin';

export interface AdsSyncLease {
	claim: (
		organizationId: string,
		force: boolean
	) => Promise<{ acquired: boolean; leaseId?: string; reason?: 'busy' | 'fresh' }>;
	renew: (organizationId: string, leaseId: string) => Promise<boolean>;
	finish: (organizationId: string, leaseId: string, success: boolean) => Promise<void>;
}

function admin() {
	const client = getSupabaseAdminClient();
	if (!client) throw new Error('No se pudo preparar la sincronización.');
	return client;
}

export const adsSyncLease: AdsSyncLease = {
	async claim(organizationId, force) {
		const { data, error } = await admin().rpc('claim_ads_sync_lease_rpc', {
			p_org_id: organizationId,
			p_force: force
		});
		if (error || !data) throw new Error('No se pudo iniciar la sincronización.');
		return data as unknown as Awaited<ReturnType<AdsSyncLease['claim']>>;
	},
	async renew(organizationId, leaseId) {
		const { data, error } = await admin().rpc('renew_ads_sync_lease_rpc', {
			p_org_id: organizationId,
			p_lease_id: leaseId
		});
		if (error) throw new Error('No se pudo confirmar la sincronización.');
		return data === true;
	},
	async finish(organizationId, leaseId, success) {
		const { error } = await admin().rpc('finish_ads_sync_lease_rpc', {
			p_org_id: organizationId,
			p_lease_id: leaseId,
			p_success: success
		});
		if (error) throw new Error('No se pudo finalizar el estado de sincronización.');
	}
};
