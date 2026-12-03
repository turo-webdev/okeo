<script lang="ts">
	import type { Snippet } from 'svelte';
	import { isVideoMediaUrl } from '$lib/client/image-optimizer';
	import type { ConnectedChannel, ContentPost } from '$lib/types/domain';
	import { getCalendarFilterPlatformOptions } from '$lib/utils/content-platforms';
	import {
		formatDayKeyInTimezone,
		formatScheduledSummary,
		formatTimeInTimezone,
		resolvePostDisplayIso
	} from '$lib/utils/content-schedule';
	import {
		ChevronLeft,
		ChevronRight,
		Plus,
		ArrowLeft,
		Pencil,
		Megaphone,
		Clock,
		Calendar
	} from 'lucide-svelte';

	interface Props {
		draftCount?: number;
		anchorDay?: string;
		initialMode?: 'month' | 'week';
		onNavigate?: (anchor: string, mode: 'month' | 'week') => void;
		orgSlug: string;
		timezone: string;
		posts: ContentPost[];
		connectedChannels?: ConnectedChannel[];
		canAct: boolean;
		initialDay?: string | null;
		focusDayKey?: string | null;
		headerAction?: Snippet;
		onCreatePost: (dayIso?: string) => void;
		onEditPost: (post: ContentPost) => void;
		onOpenDrafts: () => void;
	}

	let {
		draftCount: suppliedDraftCount,
		anchorDay,
		initialMode = 'month',
		onNavigate,
		orgSlug,
		timezone,
		posts,
		connectedChannels = [],
		canAct,
		initialDay = null,
		focusDayKey = null,
		headerAction,
		onCreatePost,
		onEditPost,
		onOpenDrafts
	}: Props = $props();

	let viewMode = $state<'month' | 'week'>('month');
	let loadedAnchor = '';
	$effect(() => {
		if (!anchorDay) return;
		const key = `${anchorDay}:${initialMode}`;
		if (loadedAnchor === key) return;
		loadedAnchor = key;
		const [y, m, d] = anchorDay.split('-').map(Number);
		anchorDate = new Date(y, m - 1, d);
		viewMode = initialMode;
	});
	$effect(() => {
		if (loadedAnchor && onNavigate) onNavigate(formatLocalDayKey(anchorDate), viewMode);
	});
	let platformFilter = $state<'all' | ContentPost['platform']>('all');
	let statusFilter = $state<'all' | 'scheduled' | 'published' | 'failed'>('all');
	let anchorDate = $state<Date>(new Date());
	let selectedDayKey = $state<string | null>(null);
	let lastInitialDay = '';
	let lastFocusDay = '';

	$effect(() => {
		const next = initialDay ?? '';
		if (next && next !== lastInitialDay) {
			lastInitialDay = next;
			selectedDayKey = next;
		}
	});

	$effect(() => {
		const nextFocus = focusDayKey ?? '';
		if (!nextFocus || nextFocus === lastFocusDay) return;
		lastFocusDay = nextFocus;
		const [y, m, d] = nextFocus.split('-').map(Number);
		if (y && m && d) {
			anchorDate = new Date(y, m - 1, d);
		}
	});

	const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

	function formatDayKeyInTz(isoOrDate: string | Date): string {
		return formatDayKeyInTimezone(isoOrDate, timezone);
	}

	function formatLocalDayKey(d: Date): string {
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	function postDateIso(post: ContentPost): string | null {
		return resolvePostDisplayIso(post);
	}

	function formatTimeInTz(iso: string | null): string {
		return formatTimeInTimezone(iso, timezone);
	}

	function formatLongDayHeading(dayKey: string): string {
		const [y, m, d] = dayKey.split('-').map(Number);
		if (!y || !m || !d) return dayKey;
		const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
		try {
			const formatted = new Intl.DateTimeFormat('es-MX', {
				timeZone: 'UTC',
				weekday: 'long',
				day: 'numeric',
				month: 'long'
			}).format(dt);
			return formatted.charAt(0).toUpperCase() + formatted.slice(1);
		} catch {
			return dayKey;
		}
	}

	let draftCount = $derived(suppliedDraftCount ?? posts.filter((p) => p.status === 'draft').length);
	let filterPlatformOptions = $derived(
		getCalendarFilterPlatformOptions({ connectedChannels, posts })
	);
	let todayKey = $derived(formatDayKeyInTz(new Date()));

	let calendarPosts = $derived.by(() => {
		return posts.filter((p) => {
			if (p.status === 'draft') return false;
			if (platformFilter !== 'all' && p.platform !== platformFilter) return false;
			if (statusFilter !== 'all' && p.status !== statusFilter) return false;
			return true;
		});
	});

	let postsByDay = $derived.by(() => {
		const map = new Map<string, ContentPost[]>();
		for (const post of calendarPosts) {
			const iso = postDateIso(post);
			if (!iso) continue;
			const key = formatDayKeyInTz(iso);
			if (!key) continue;
			const existing = map.get(key) ?? [];
			existing.push(post);
			map.set(key, existing);
		}
		return map;
	});

	// If initial posts sit in a specific month and anchorDate has 0 posts while another month has posts,
	// still keep Today's month by default (user navigates with < > or Hoy).
	let monthTitle = $derived.by(() => {
		try {
			const str = new Intl.DateTimeFormat('es-MX', {
				month: 'long',
				year: 'numeric'
			}).format(anchorDate);
			return str.charAt(0).toUpperCase() + str.slice(1);
		} catch {
			return anchorDate.toISOString().slice(0, 7);
		}
	});

	let monthCells = $derived.by(() => {
		const year = anchorDate.getFullYear();
		const month = anchorDate.getMonth();
		const firstOfMonth = new Date(year, month, 1);
		const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
		const start = new Date(year, month, 1 - startOffset);
		const cells: Array<{ key: string; dayNum: number; inMonth: boolean }> = [];
		for (let i = 0; i < 42; i++) {
			const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
			cells.push({
				key: formatLocalDayKey(d),
				dayNum: d.getDate(),
				inMonth: d.getMonth() === month
			});
		}
		return cells;
	});

	let weekCells = $derived.by(() => {
		const dayOfWeek = (anchorDate.getDay() + 6) % 7;
		const monday = new Date(
			anchorDate.getFullYear(),
			anchorDate.getMonth(),
			anchorDate.getDate() - dayOfWeek
		);
		const cells: Array<{ key: string; dayNum: number; weekday: string; monthShort: string }> = [];
		for (let i = 0; i < 7; i++) {
			const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
			cells.push({
				key: formatLocalDayKey(d),
				dayNum: d.getDate(),
				weekday: WEEKDAYS[i],
				monthShort: new Intl.DateTimeFormat('es-MX', { month: 'short' }).format(d)
			});
		}
		return cells;
	});

	let selectedDayPosts = $derived(selectedDayKey ? (postsByDay.get(selectedDayKey) ?? []) : []);

	let sortedTimelinePosts = $derived.by(() => {
		return [...calendarPosts].sort((a, b) => {
			if (a.status === 'scheduled' && b.status !== 'scheduled') return -1;
			if (a.status !== 'scheduled' && b.status === 'scheduled') return 1;
			const tsA = Date.parse(postDateIso(a) ?? a.created_at);
			const tsB = Date.parse(postDateIso(b) ?? b.created_at);
			if (a.status === 'scheduled' && b.status === 'scheduled') {
				return tsA - tsB;
			}
			return tsB - tsA;
		});
	});

	function stepPeriod(delta: number) {
		if (viewMode === 'week') {
			anchorDate = new Date(
				anchorDate.getFullYear(),
				anchorDate.getMonth(),
				anchorDate.getDate() + delta * 7
			);
		} else {
			anchorDate = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + delta, 1);
		}
	}

	function jumpToday() {
		const [y, m, d] = formatDayKeyInTz(new Date()).split('-').map(Number);
		anchorDate = new Date(y, m - 1, d);
	}

	function statusBadge(status: ContentPost['status']): { label: string; cls: string } {
		if (status === 'published') return { label: 'Publicada', cls: 'bg-mint-soft text-sage-ink' };
		if (status === 'scheduled')
			return { label: 'Programada', cls: 'bg-accent-soft text-accent-ink' };
		if (status === 'failed') return { label: 'Error', cls: 'bg-peach-soft text-amber-ink' };
		return { label: 'Borrador', cls: 'bg-surface text-ink-secondary' };
	}
</script>

{#if selectedDayKey}
	<!-- Day Detail View (Frame 23) -->
	<div class="space-y-5">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<button
					type="button"
					onclick={() => (selectedDayKey = null)}
					class="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
				>
					<ArrowLeft class="size-3.5" aria-hidden="true" />
					<span>Volver al {viewMode === 'week' ? 'resumen semanal' : 'mes'}</span>
				</button>
				<h2 class="mt-3 text-2xl font-semibold tracking-tight text-ink">
					{formatLongDayHeading(selectedDayKey)}
				</h2>
				<p class="mt-1 text-xs text-ink-secondary">
					{selectedDayPosts.length}
					{selectedDayPosts.length === 1 ? 'publicación' : 'publicaciones'} · {timezone}
				</p>
			</div>

			{#if canAct}
				<button
					type="button"
					onclick={() => onCreatePost(selectedDayKey ?? undefined)}
					class="inline-flex h-10 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover"
				>
					<Plus class="size-4" aria-hidden="true" />
					<span>Crear publicación</span>
				</button>
			{/if}
		</div>

		<div class="grid gap-5 lg:grid-cols-[1.6fr_0.9fr]">
			<div class="grid gap-4 sm:grid-cols-2">
				{#each selectedDayPosts as post (post.id)}
					{@const badge = statusBadge(post.status)}
					<article
						class="flex flex-col justify-between overflow-hidden rounded-[22px] border border-border bg-card p-4"
					>
						<div>
							{#if post.media_urls[0]}
								{#if isVideoMediaUrl(post.media_urls[0])}
									<video
										src={post.media_urls[0]}
										muted
										playsinline
										preload="metadata"
										class="aspect-[4/3] w-full rounded-2xl bg-black object-cover"
									></video>
								{:else}
									<img
										src={post.media_urls[0]}
										alt={post.title}
										width="420"
										height="280"
										class="aspect-[4/3] w-full rounded-2xl object-cover"
									/>
								{/if}
							{/if}
							<div class="mt-3 flex flex-wrap items-center gap-1.5">
								<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium {badge.cls}">
									{badge.label}
								</span>
								<span class="text-xs capitalize text-ink-secondary">
									{formatTimeInTz(postDateIso(post))} · {post.platform}
								</span>
							</div>
							<h3 class="mt-2 text-base font-semibold text-ink">{post.title}</h3>
							<p class="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
								{post.caption}
							</p>
							{#if post.publish_error}
								<p
									class="mt-2 rounded-lg bg-peach-soft/70 px-2.5 py-1 text-[11px] font-medium text-amber-ink"
								>
									{post.publish_error}
								</p>
							{/if}
						</div>

						<div class="mt-4 flex flex-wrap items-center gap-2 pt-2">
							{#if canAct}
								<button
									type="button"
									onclick={() => onEditPost(post)}
									class="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3 text-xs font-medium text-ink hover:bg-surface"
								>
									<Pencil class="size-3" aria-hidden="true" />
									<span>Editar</span>
								</button>
								<a
									href="/{orgSlug}/ads?compose=1&postId={post.id}"
									class="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs font-medium text-accent-ink hover:bg-accent-soft/80"
								>
									<Megaphone class="size-3" aria-hidden="true" />
									<span>Crear anuncio →</span>
								</a>
							{/if}
						</div>
					</article>
				{:else}
					<div
						class="col-span-full rounded-[22px] border border-dashed border-border bg-card p-8 text-center"
					>
						<Clock class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
						<p class="mt-2 text-sm font-medium text-ink">No hay publicaciones en este día</p>
						<p class="mt-1 text-xs text-ink-secondary">
							Programa una publicación para esta fecha respetando la zona horaria {timezone}.
						</p>
					</div>
				{/each}
			</div>

			<aside class="self-start rounded-[22px] border border-border bg-card p-5">
				<h3 class="text-sm font-semibold text-ink">
					{selectedDayPosts.length > 0 ? 'Todo listo para este día.' : 'Espacio disponible'}
				</h3>
				<p class="mt-1.5 text-xs leading-relaxed text-ink-secondary">
					{selectedDayPosts.length > 0
						? 'Puedes editar el contenido, cambiar la fecha o impulsar cualquier publicación como anuncio hacia tu Inbox.'
						: 'Aprovecha este día para mantener un ritmo constante hacia tu audiencia.'}
				</p>
			</aside>
		</div>
	</div>
{:else}
	<!-- Calendar Main View (Frames 21 & 22) -->
	<div class="space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2.5">
				<h1 class="text-2xl font-semibold tracking-tight text-ink">Calendario</h1>
				<span class="text-base font-medium text-ink-secondary">{monthTitle}</span>
				<div class="inline-flex items-center gap-1">
					<button
						type="button"
						onclick={() => stepPeriod(-1)}
						aria-label="Periodo anterior"
						class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card text-ink-secondary hover:bg-surface hover:text-ink"
					>
						<ChevronLeft class="size-4" aria-hidden="true" />
					</button>
					<button
						type="button"
						onclick={() => stepPeriod(1)}
						aria-label="Periodo siguiente"
						class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card text-ink-secondary hover:bg-surface hover:text-ink"
					>
						<ChevronRight class="size-4" aria-hidden="true" />
					</button>
					<button
						type="button"
						onclick={jumpToday}
						class="h-8 rounded-full border border-border bg-card px-3 text-xs font-medium text-ink hover:bg-surface"
					>
						Hoy
					</button>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				{#if headerAction}
					{@render headerAction()}
				{/if}
				<button
					type="button"
					onclick={onOpenDrafts}
					class="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
				>
					<span>Sin programar</span>
					<span
						class="rounded-full bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-ink-secondary"
					>
						{draftCount}
					</span>
				</button>

				{#if canAct}
					<button
						type="button"
						onclick={() => onCreatePost()}
						class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover"
					>
						<Plus class="size-3.5" aria-hidden="true" />
						<span>Crear publicación</span>
					</button>
				{/if}
			</div>
		</div>

		<!-- Filters + Mes/Semana switch -->
		<div class="flex flex-wrap items-center justify-between gap-2.5">
			<div class="flex flex-wrap items-center gap-2">
				<label for="cal-plat-filter" class="visually-hidden">Filtrar por canal</label>
				<select
					id="cal-plat-filter"
					bind:value={platformFilter}
					class="h-8 rounded-full border border-border bg-card px-3 text-xs font-medium text-ink"
				>
					<option value="all">Todos los canales</option>
					{#each filterPlatformOptions as opt (opt.id)}
						<option value={opt.id}>{opt.label}</option>
					{/each}
				</select>

				<a
					href="/{orgSlug}/settings?panel=canales"
					class="inline-flex h-8 items-center rounded-full border border-dashed border-border px-3 text-[11px] font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
				>
					+ Conectar más redes
				</a>

				<label for="cal-status-filter" class="visually-hidden">Filtrar por estado</label>
				<select
					id="cal-status-filter"
					bind:value={statusFilter}
					class="h-8 rounded-full border border-border bg-card px-3 text-xs font-medium text-ink"
				>
					<option value="all">Todos los estados</option>
					<option value="scheduled">Programadas</option>
					<option value="published">Publicadas</option>
					<option value="failed">Con error</option>
				</select>
			</div>

			<div
				role="tablist"
				aria-label="Vista del calendario"
				class="inline-flex items-center gap-1 rounded-full border border-border bg-card p-1 text-xs"
			>
				<button
					type="button"
					role="tab"
					aria-selected={viewMode === 'month'}
					onclick={() => (viewMode = 'month')}
					class="rounded-full px-3.5 py-1 transition-colors {viewMode === 'month'
						? 'bg-accent-soft font-semibold text-ink'
						: 'text-ink-secondary hover:text-ink'}"
				>
					Mes
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={viewMode === 'week'}
					onclick={() => (viewMode = 'week')}
					class="rounded-full px-3.5 py-1 transition-colors {viewMode === 'week'
						? 'bg-accent-soft font-semibold text-ink'
						: 'text-ink-secondary hover:text-ink'}"
				>
					Semana
				</button>
			</div>
		</div>

		{#if viewMode === 'month'}
			<!-- Month Grid (responsive: compact dots on <md, thumbnail cards on md+) -->
			<div class="overflow-hidden rounded-[22px] border border-border bg-card">
				<div class="grid grid-cols-7 border-b border-border bg-surface/50">
					{#each WEEKDAYS as dayName (dayName)}
						<div
							class="px-2 py-2 text-center text-[11px] font-medium text-ink-secondary md:text-left md:px-3"
						>
							{dayName}
						</div>
					{/each}
				</div>
				<div class="grid grid-cols-7 divide-x divide-y divide-border">
					{#each monthCells as cell (cell.key)}
						{@const cellPosts = postsByDay.get(cell.key) ?? []}
						{@const isToday = cell.key === todayKey}
						<div
							class="flex min-h-[64px] flex-col p-1.5 transition-colors md:min-h-[112px] md:p-2 {cell.inMonth
								? 'bg-card'
								: 'bg-surface/40 text-ink-muted'}"
						>
							<div class="flex items-center justify-between gap-1">
								<button
									type="button"
									onclick={() => (selectedDayKey = cell.key)}
									class="inline-flex size-6 items-center justify-center rounded-full text-xs font-medium transition-colors {isToday
										? 'bg-accent text-white font-semibold'
										: cell.inMonth
											? 'text-ink hover:bg-surface'
											: 'text-ink-muted hover:bg-surface'}"
								>
									{cell.dayNum}
								</button>
								{#if cellPosts.length > 0}
									<span class="hidden text-[10px] text-ink-muted md:inline">
										{cellPosts.length}
										{cellPosts.length === 1 ? 'post' : 'posts'}
									</span>
								{:else if canAct && cell.inMonth}
									<button
										type="button"
										onclick={() => onCreatePost(cell.key)}
										aria-label="Crear publicación el día {cell.dayNum}"
										class="hidden size-5 items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-ink md:inline-flex"
									>
										<Plus class="size-3" aria-hidden="true" />
									</button>
								{/if}
							</div>

							{#if cellPosts.length > 0}
								<!-- Mobile indicator -->
								<button
									type="button"
									onclick={() => (selectedDayKey = cell.key)}
									aria-label="Ver {cellPosts.length} publicaciones del {cell.key}"
									class="mt-1.5 flex items-center justify-center gap-0.5 md:hidden"
								>
									{#each cellPosts.slice(0, 3) as p (p.id)}
										<span
											class="size-1.5 rounded-full {p.status === 'published'
												? 'bg-sage-ink'
												: 'bg-accent'}"
										></span>
									{/each}
								</button>

								<!-- Desktop thumbnail previews -->
								<div class="mt-1.5 hidden space-y-1 md:block">
									{#each cellPosts.slice(0, 2) as p (p.id)}
										<button
											type="button"
											onclick={() => (selectedDayKey = cell.key)}
											class="flex w-full items-center gap-1.5 rounded-lg border border-border bg-canvas p-1 text-left transition-colors hover:border-border-strong"
										>
											{#if p.media_urls[0]}
												{#if isVideoMediaUrl(p.media_urls[0])}
													<video
														src={p.media_urls[0]}
														muted
														playsinline
														preload="metadata"
														class="size-6 shrink-0 rounded bg-black object-cover"
													></video>
												{:else}
													<img
														src={p.media_urls[0]}
														alt=""
														width="24"
														height="24"
														class="size-6 shrink-0 rounded object-cover"
													/>
												{/if}
											{/if}
											<span class="min-w-0 flex-1 truncate text-[10px] font-medium text-ink">
												{p.title}
											</span>
										</button>
									{/each}
									{#if cellPosts.length > 2}
										<button
											type="button"
											onclick={() => (selectedDayKey = cell.key)}
											class="w-full text-left text-[10px] font-medium text-accent-ink hover:underline"
										>
											+{cellPosts.length - 2} más
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{:else}
			<!-- Week View (Frame 22) -->
			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
				{#each weekCells as cell (cell.key)}
					{@const cellPosts = postsByDay.get(cell.key) ?? []}
					{@const isToday = cell.key === todayKey}
					<div class="flex flex-col rounded-[20px] border border-border bg-card p-3.5">
						<div class="flex items-center justify-between gap-2 border-b border-border pb-2.5">
							<button
								type="button"
								onclick={() => (selectedDayKey = cell.key)}
								class="flex items-center gap-1.5 text-left"
							>
								<span class="text-xs font-medium text-ink-secondary">{cell.weekday}</span>
								<span
									class="inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold {isToday
										? 'bg-accent text-white'
										: 'text-ink'}"
								>
									{cell.dayNum}
								</span>
							</button>
							{#if canAct}
								<button
									type="button"
									onclick={() => onCreatePost(cell.key)}
									aria-label="Programar en {cell.weekday} {cell.dayNum}"
									class="rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink"
								>
									<Plus class="size-3.5" aria-hidden="true" />
								</button>
							{/if}
						</div>

						<div class="mt-3 flex-1 space-y-2">
							{#each cellPosts as post (post.id)}
								{@const badge = statusBadge(post.status)}
								<button
									type="button"
									onclick={() => (selectedDayKey = cell.key)}
									class="flex w-full flex-col rounded-xl border border-border bg-canvas p-2.5 text-left transition-colors hover:border-border-strong"
								>
									{#if post.media_urls[0]}
										{#if isVideoMediaUrl(post.media_urls[0])}
											<video
												src={post.media_urls[0]}
												muted
												playsinline
												preload="metadata"
												class="mb-2 aspect-[16/10] w-full rounded-lg bg-black object-cover"
											></video>
										{:else}
											<img
												src={post.media_urls[0]}
												alt={post.title}
												width="160"
												height="100"
												class="mb-2 aspect-[16/10] w-full rounded-lg object-cover"
											/>
										{/if}
									{/if}
									<span
										class="inline-block self-start rounded-full px-2 py-0.5 text-[10px] font-medium {badge.cls}"
									>
										{badge.label}
									</span>
									<span class="mt-1.5 line-clamp-2 text-xs font-medium text-ink">{post.title}</span>
									<span class="mt-1 text-[10px] text-ink-muted">
										{formatTimeInTz(postDateIso(post))} · {post.platform}
									</span>
								</button>
							{:else}
								<p class="py-4 text-center text-[11px] text-ink-muted">Sin publicaciones</p>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-ink-muted">
			<span>Abre cualquier día para ver o editar sus publicaciones.</span>
			<span>Zona horaria: {timezone}</span>
		</div>

		<!-- Visible agenda list (mobile & desktop) -->
		<section
			aria-label="Publicaciones programadas y recientes"
			class="rounded-[22px] border border-border bg-card p-5"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<Calendar class="size-4 text-accent-ink" aria-hidden="true" />
					<h2 class="text-sm font-semibold text-ink">
						Publicaciones programadas y recientes ({sortedTimelinePosts.length})
					</h2>
				</div>
				<span class="text-xs text-ink-muted">{timezone}</span>
			</div>

			{#if sortedTimelinePosts.length > 0}
				<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each sortedTimelinePosts as post (post.id)}
						{@const badge = statusBadge(post.status)}
						{@const iso = postDateIso(post)}
						{@const dayKey = formatDayKeyInTz(iso ?? post.created_at)}
						<article
							class="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-canvas p-3.5"
						>
							<div class="flex items-start gap-3">
								{#if post.media_urls[0]}
									{#if isVideoMediaUrl(post.media_urls[0])}
										<video
											src={post.media_urls[0]}
											muted
											playsinline
											preload="metadata"
											class="size-14 shrink-0 rounded-xl bg-black object-cover"
										></video>
									{:else}
										<img
											src={post.media_urls[0]}
											alt={post.title}
											width="56"
											height="56"
											class="size-14 shrink-0 rounded-xl object-cover"
										/>
									{/if}
								{/if}
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-1.5">
										<span class="rounded-full px-2 py-0.5 text-[10px] font-medium {badge.cls}">
											{badge.label}
										</span>
										<span class="text-[11px] capitalize text-ink-secondary">
											{post.platform}
										</span>
									</div>
									<h3 class="mt-1 truncate text-sm font-semibold text-ink">{post.title}</h3>
									<p class="mt-0.5 text-xs text-ink-secondary">
										{formatScheduledSummary(iso, timezone)}
									</p>
								</div>
							</div>

							<div class="flex flex-wrap items-center gap-2">
								{#if dayKey}
									<button
										type="button"
										onclick={() => {
											selectedDayKey = dayKey;
											const [y, m, d] = dayKey.split('-').map(Number);
											if (y && m && d) anchorDate = new Date(y, m - 1, d);
										}}
										class="inline-flex h-7 items-center rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-ink hover:bg-surface"
									>
										Ver día
									</button>
								{/if}
								{#if canAct}
									<button
										type="button"
										onclick={() => onEditPost(post)}
										class="inline-flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-border/40"
									>
										<Pencil class="size-3" aria-hidden="true" />
										<span>Editar</span>
									</button>
								{/if}
							</div>
						</article>
					{/each}
				</div>
			{:else}
				<p class="mt-3 text-xs text-ink-secondary">
					No hay publicaciones programadas o publicadas con los filtros actuales.
				</p>
			{/if}
		</section>
	</div>
{/if}
