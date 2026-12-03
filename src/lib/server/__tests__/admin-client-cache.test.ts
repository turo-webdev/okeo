import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ publicEnv: { PUBLIC_SUPABASE_URL: 'https://one.example.test', PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-test' }, privateEnv: { SUPABASE_SERVICE_ROLE_KEY: 'server-test-one' }, create: vi.fn(() => ({})) }));
vi.mock('$env/dynamic/public', () => ({ env: state.publicEnv }));
vi.mock('$env/dynamic/private', () => ({ env: state.privateEnv }));
vi.mock('@supabase/supabase-js', () => ({ createClient: state.create }));
import { getSupabaseAdminClient } from '../supabase-admin';

it('allocates once for repeated calls and rotates with configuration without reusing SSR sessions', () => {
	const first = getSupabaseAdminClient();
		expect(getSupabaseAdminClient()).toBe(first);
		expect(getSupabaseAdminClient()).toBe(first);
		expect(state.create).toHaveBeenCalledTimes(1);
		expect(state.create).toHaveBeenCalledWith(state.publicEnv.PUBLIC_SUPABASE_URL, state.privateEnv.SUPABASE_SERVICE_ROLE_KEY,
		{ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
	state.privateEnv.SUPABASE_SERVICE_ROLE_KEY = 'server-test-two';
		expect(getSupabaseAdminClient()).not.toBe(first);
	state.publicEnv.PUBLIC_SUPABASE_URL = 'https://two.example.test';
	getSupabaseAdminClient();
		expect(state.create).toHaveBeenCalledTimes(3);
	state.privateEnv.SUPABASE_SERVICE_ROLE_KEY = '';
		expect(getSupabaseAdminClient()).toBeNull();
});
