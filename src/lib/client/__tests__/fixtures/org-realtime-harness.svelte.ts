import { observeOrgRealtime } from '../../org-realtime.svelte';

export function createRealtimeHarness() {
	let page = $state({ organizationId: 'workspace-one', revision: 0 });
	const dispose = $effect.root(() => {
		observeOrgRealtime(() => page.organizationId, {
			tables: ['ad_campaigns'],
			onChange: () => { page = { ...page, revision: page.revision + 1 }; }
		});
	});
	return {
		replace(organizationId: string, revision: number) { page = { organizationId, revision }; },
		dispose
	};
}
