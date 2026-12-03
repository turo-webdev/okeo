import { createServerClient } from '@supabase/ssr';
import { env as publicEnv } from '$env/dynamic/public';
import type { Handle, HandleServerError } from '@sveltejs/kit';
import { resolveDomainContext, resolveDomainRedirect } from '$lib/server/domains';
import { getRequestId, logEvent } from '$lib/server/observability';
import { rotateWorkspaceRevision } from '$lib/server/workspace-revision';
import type { Database } from '$lib/types/database.types';
import type { Profile } from '$lib/types/domain';

function computeInitials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length >= 2) {
		return (parts[0][0] + parts[1][0]).toUpperCase();
	}
	return (parts[0]?.slice(0, 2) ?? 'OK').toUpperCase();
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.requestId = getRequestId(event.request);
	rotateWorkspaceRevision(event);

	const domainRedirect = resolveDomainRedirect(event.url, event.request.method, publicEnv);
	if (domainRedirect) {
		return new Response(null, {
			status: domainRedirect.status,
			headers: { Location: domainRedirect.location }
		});
	}
	const domainCtx = resolveDomainContext(event.url, publicEnv);

	const supabaseUrl = publicEnv.PUBLIC_SUPABASE_URL?.trim();
	const publishableKey = publicEnv.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

	const isHttps = event.url.protocol === 'https:';

	event.locals.supabase =
		supabaseUrl && publishableKey
			? createServerClient<Database>(supabaseUrl, publishableKey, {
					cookies: {
						getAll: () => event.cookies.getAll(),
						setAll: (cookiesToSet, headers) => {
							try {
								for (const { name, value, options } of cookiesToSet) {
									event.cookies.set(name, value, { ...options, path: '/', secure: isHttps });
								}
							} catch {
								// Ignorar cuando @supabase/ssr dispara refresh después de generada la respuesta
							}
							if (headers && Object.keys(headers).length > 0) {
								try {
									event.setHeaders(headers);
								} catch {
									// Headers may already be set in the same request lifecycle
								}
							}
						}
					}
				})
			: null;

	event.locals.authMode = 'none';
	event.locals.sessionUser = null;
	event.locals.requestCache = new Map();

	let authPromise: Promise<{ userId: string; email: string; authMode: 'supabase' | 'none' }> | null = null;
	let sessionPromise: Promise<{ user: Profile | null }> | null = null;

	event.locals.safeGetAuth = async () => {
		if (authPromise) return authPromise;

		authPromise = (async () => {
			const hasAuthCookie = event.cookies.getAll().some((c) => c.name.startsWith('sb-'));
			if (event.locals.supabase && hasAuthCookie) {
				// Validación criptográfica local del JWT (ES256 JWKS cacheado); nunca usar user_metadata para authz (AGENTS.md §2).
				const { data: claimsData, error } = await event.locals.supabase.auth.getClaims();
				const sub = claimsData?.claims?.sub;
				if (!error && typeof sub === 'string' && sub.length > 0) {
					const email =
						typeof claimsData?.claims?.email === 'string' ? claimsData.claims.email : '';
					event.locals.authMode = 'supabase';
					return { userId: sub, email, authMode: 'supabase' as const };
				}
			}

			event.locals.authMode = 'none';
			return { userId: '', email: '', authMode: 'none' as const };
		})();

		return authPromise;
	};

	event.locals.safeGetSession = async () => {
		if (sessionPromise) return sessionPromise;

		sessionPromise = (async () => {
			const auth = await event.locals.safeGetAuth();

			if (auth.authMode === 'supabase' && event.locals.supabase) {
				const { data: profileRow } = await event.locals.supabase
					.from('profiles')
					.select('id, full_name, avatar_url, email, whatsapp_phone, created_at, updated_at')
					.eq('id', auth.userId)
					.maybeSingle();

				const fallbackEmail = auth.email;
				const fullName =
					profileRow?.full_name?.trim() || fallbackEmail.split('@')[0] || 'Usuario';
				const nowIso = new Date().toISOString();

				const profile: Profile = {
					id: auth.userId,
					full_name: fullName,
					initials: computeInitials(fullName),
					avatar_url: profileRow?.avatar_url ?? null,
					email: profileRow?.email ?? fallbackEmail,
					whatsapp_phone: profileRow?.whatsapp_phone ?? null,
					created_at: profileRow?.created_at ?? nowIso,
					updated_at: profileRow?.updated_at ?? nowIso
				};

				event.locals.sessionUser = profile;
				return { user: profile };
			}

			event.locals.authMode = 'none';
			event.locals.sessionUser = null;
			return { user: null };
		})();

		return sessionPromise;
	};

	const response = await resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});

	const securityHeaders: Array<[string, string]> = [
		['X-Request-Id', event.locals.requestId],
		['X-Content-Type-Options', 'nosniff'],
		['Referrer-Policy', 'strict-origin-when-cross-origin'],
		['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
		['X-Frame-Options', 'DENY']
	];
	if (isHttps) {
		securityHeaders.push(['Strict-Transport-Security', 'max-age=31536000; includeSubDomains']);
	}
	if (domainCtx.isAppHost) {
		securityHeaders.push(['X-Robots-Tag', 'noindex, nofollow']);
	}

	try {
		for (const [key, val] of securityHeaders) {
			response.headers.set(key, val);
		}
		return response;
	} catch {
		const headers = new Headers(response.headers);
		for (const [key, val] of securityHeaders) {
			headers.set(key, val);
		}
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	}
};

export const handleError: HandleServerError = ({ error, event, status, message }) => {
	const requestId = event.locals?.requestId || getRequestId(event.request);
	logEvent('error', 'http.unhandled_error', {
		requestId,
		method: event.request.method,
		path: event.url.pathname,
		status,
		message,
		error
	});

	return {
		message:
			status >= 500
				? 'Ocurrió un error inesperado. Intenta nuevamente en unos momentos.'
				: message,
		errorId: requestId
	};
};
