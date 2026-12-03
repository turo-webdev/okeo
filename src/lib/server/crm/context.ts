import { isUuid } from '$lib/server/ids';
import { getSupabaseAdminClient, isSupabaseAdminConfigured } from '$lib/server/supabase-admin';
import type { Database } from '$lib/types/database.types';
import type { Profile } from '$lib/types/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import type * as MemModule from './memory';

export interface RepoContext {
	sessionUser?: Profile | null;
	supabase?: SupabaseClient<Database> | null;
	authMode?: 'supabase' | 'none';
	requestCache?: Map<string, Promise<unknown>>;
	safeGetAuth?: () => Promise<{
		userId: string;
		email: string;
		authMode: 'supabase' | 'none';
	}>;
}

export function memoizeRequest<T>(
	ctx: RepoContext | undefined,
	key: string,
	loader: () => Promise<T>
): Promise<T> {
	const cache = ctx?.requestCache;
	if (!cache) return loader();
	const hit = cache.get(key) as Promise<T> | undefined;
	if (hit) return hit;
	const promise = loader().catch((err) => {
		cache.delete(key);
		throw err;
	});
	cache.set(key, promise);
	return promise;
}

export function usePgContext(
	ctx?: RepoContext
): ctx is { supabase: SupabaseClient<Database>; authMode: 'supabase' } {
	return ctx?.authMode === 'supabase' && Boolean(ctx.supabase);
}

export function resolveDbForOrg(
	organizationId: string,
	ctx?: RepoContext
): SupabaseClient<Database> | null {
	if (usePgContext(ctx)) return ctx.supabase;
	if (isUuid(organizationId) && isSupabaseAdminConfigured()) {
		return getSupabaseAdminClient();
	}
	return null;
}

let testMemoryBackend: typeof MemModule | null = null;

export function registerTestMemoryBackend(backend: typeof MemModule | null): void {
	testMemoryBackend = backend;
}

export function requireMem(): typeof MemModule {
	if (!testMemoryBackend) {
		throw new Error('Base de datos Supabase requerida en este entorno.');
	}
	return testMemoryBackend;
}
