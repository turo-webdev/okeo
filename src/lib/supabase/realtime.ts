const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OrgRealtimeRow {
	table: string;
	id?: string | number;
	conversationId?: string;
	contactId?: string;
}
export interface OrgRealtimeChange {
	tables: string[];
	rows: OrgRealtimeRow[];
}
export interface SubscribeOrgRealtimeOptions {
	organizationId: string;
	tables: string[];
	onChange: (change: OrgRealtimeChange) => void;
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
	let pendingRows: OrgRealtimeRow[] = [];
	let catchup = false;
	let batchStartedAt = 0;

	const trigger = (row?: OrgRealtimeRow) => {
		if (disposed) return;
		if (!timer) batchStartedAt = Date.now();
		if (row && pendingRows.length < 200) pendingRows.push(row);
		else catchup = true;
		if (timer) clearTimeout(timer);
		timer = setTimeout(
			() => {
				timer = null;
				const change = {
					tables: catchup ? [] : [...new Set(pendingRows.map((row) => row.table))],
					rows: pendingRows
				};
				pendingRows = [];
				catchup = false;
				if (!disposed) onChange(change);
			},
			Math.min(debounceMs, Math.max(0, 1000 - (Date.now() - batchStartedAt)))
		);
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

	void import('./client')
		.then(async ({ createSupabaseBrowserClient }) => {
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
					(payload) => {
						const row = { ...payload.old, ...payload.new } as Record<string, unknown>;
						trigger({
							table,
							id: typeof row.id === 'string' || typeof row.id === 'number' ? row.id : undefined,
							conversationId:
								typeof row.conversation_id === 'string' ? row.conversation_id : undefined,
							contactId: typeof row.contact_id === 'string' ? row.contact_id : undefined
						});
					}
				);
			}

			let hadSubscribed = false;
			let needsCatchup = false;
			channel.subscribe((status) => {
				if (disposed) return;
				if (status === 'SUBSCRIBED') {
					onStatusChange?.(true);
					if (!hadSubscribed || needsCatchup) {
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
		})
		.catch(() => {
			if (!disposed) onStatusChange?.(false);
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
