import type { RequestEvent } from '@sveltejs/kit';

export const WORKSPACE_REVISION_COOKIE = 'okeo_data_revision';

/** Data freshness only; permissions are checked independently on every server request. */
export function rotateWorkspaceRevision(
	event: Pick<RequestEvent, 'request' | 'url' | 'cookies'>
): void {
	if (['GET', 'HEAD', 'OPTIONS'].includes(event.request.method)) return;
	if (!event.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-'))) return;
	// This named action only discovers accounts; it does not mutate workspace data.
	if (event.url.pathname.endsWith('/ads') && event.url.searchParams.has('/loadAdAccounts')) return;
	event.cookies.set(WORKSPACE_REVISION_COOKIE, crypto.randomUUID(), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: event.url.protocol === 'https:'
	});
}
