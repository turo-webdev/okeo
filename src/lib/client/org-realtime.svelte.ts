import { untrack } from 'svelte';
import { subscribeOrgRealtime, type SubscribeOrgRealtimeOptions } from '$lib/supabase/realtime';

/** Keep the subscription while route data changes; only workspace identity replaces it. */
export function observeOrgRealtime(
	getOrganizationId: () => string,
	options: Omit<SubscribeOrgRealtimeOptions, 'organizationId'>
): void {
	const organizationId = $derived(getOrganizationId());
	$effect(() => {
		const id = organizationId;
		if (!id) return;
		return untrack(() => subscribeOrgRealtime({ ...options, organizationId: id }));
	});
}
