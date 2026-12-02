const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SubscribeOrgRealtimeOptions {
	organizationId: string;
	tables: string[];
	onChange: () => void;
	onStatusChange?: (connected: boolean) => void;
	debounceMs?: number;
}

/**
 * Suscribe a cambios en Supabase Realtime filtrados explícitamente por organization_id (AGENTS.md §3.7).
 * Carga `@supabase/supabase-js` de forma diferida para no bloquear el bundle inicial.
 */
export function subscribeOrgRealtime({
	organizationId,
	tables,
	onChange,
	onStatusChange,
	debounceMs = 300
}: SubscribeOrgRealtimeOptions): () => void {
	if (!UUID_REGEX.test(organizationId) || tables.length === 0) {
		onStatusChange?.(false);
		return () => {};
	}

	let timer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;
	let cleanupChannel: (() => void) | null = null;
	let cleanupListeners: (() => void) | null = null;
	let cleanupAuth: (() => void) | null = null;

	const trigger = () => {
		if (disposed) return;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			if (!disposed) onChange();
		}, debounceMs);
	};

	if (typeof document !== 'undefined' && typeof window !== 'undefined') {
		const handleVisible = () => {
			if (document.visibilityState === 'visible') {
				trigger();
			}
		};
		const handleOnline = () => trigger();
		document.addEventListener('visibilitychange', handleVisible);
		window.addEventListener('online', handleOnline);
		cleanupListeners = () => {
			document.removeEventListener('visibilitychange', handleVisible);
			window.removeEventListener('online', handleOnline);
		};
	}

	void import('./client').then(async ({ createSupabaseBrowserClient }) => {
		if (disposed) return;
		const supabase = createSupabaseBrowserClient();
		if (!supabase) {
			onStatusChange?.(false);
			return;
		}

		const {
			data: { session }
		} = await supabase.auth.getSession();
		if (disposed) return;
		if (session?.access_token) {
			await supabase.realtime.setAuth(session.access_token);
		}
		if (disposed) return;

		const {
			data: { subscription: authSubscription }
		} = supabase.auth.onAuthStateChange((_event, nextSession) => {
			if (nextSession?.access_token) {
				void supabase.realtime.setAuth(nextSession.access_token);
			}
		});
		cleanupAuth = () => {
			authSubscription.unsubscribe();
		};

		const channel = supabase.channel(`okeo-org-${organizationId}-${tables.join('-')}`);
		for (const table of tables) {
			channel.on(
				'postgres_changes',
				{
					event: '*',
					schema: 'public',
					table,
					filter: `organization_id=eq.${organizationId}`
				},
				trigger
			);
		}

		let hadSubscribed = false;
		let needsCatchup = false;
		channel.subscribe((status) => {
			if (disposed) return;
			if (status === 'SUBSCRIBED') {
				onStatusChange?.(true);
				if (hadSubscribed && needsCatchup) {
					needsCatchup = false;
					trigger();
				}
				hadSubscribed = true;
			} else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
				onStatusChange?.(false);
				if (hadSubscribed) {
					needsCatchup = true;
				}
			}
		});

		cleanupChannel = () => {
			void supabase.removeChannel(channel);
		};
	});

	return () => {
		disposed = true;
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
		cleanupListeners?.();
		cleanupAuth?.();
		cleanupChannel?.();
	};
}
