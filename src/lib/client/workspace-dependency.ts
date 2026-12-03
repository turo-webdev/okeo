import type { WorkspaceViewName } from '$lib/types/workspace-views';

/** Avoid app:, which embedded browsers may register as a hierarchical protocol. */
export function workspaceViewDependency(
	orgSlug: string,
	view: WorkspaceViewName | 'contact',
	contactId?: string
): `okeo:workspace/${string}` {
	const segments = [orgSlug, view, ...(contactId === undefined ? [] : [contactId])];
	return `okeo:workspace/${segments.map(encodeURIComponent).join('/')}`;
}
