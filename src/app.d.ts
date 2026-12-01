import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '$lib/types/database.types';
import type { Profile } from '$lib/types/domain';

declare global {
	namespace App {
		interface Error {
			message: string;
			errorId?: string;
		}
		interface Locals {
			requestId?: string;
			supabase: SupabaseClient<Database> | null;
			authMode: 'supabase' | 'none';
			sessionUser: Profile | null;
			requestCache: Map<string, Promise<unknown>>;
			safeGetAuth: () => Promise<{ userId: string; email: string; authMode: 'supabase' | 'none' }>;
			safeGetSession: () => Promise<{ user: Profile | null }>;
		}
		interface Platform {
			env?: {
				AI_JOBS?: {
					send(body: unknown, options?: { delaySeconds?: number }): Promise<void>;
				};
				QUEUE_INTERNAL_SECRET?: string;
				OAUTH_STATE_SECRET?: string;
			};
			context?: {
				waitUntil(promise: Promise<unknown>): void;
			};
		}
	}
}

export {};
