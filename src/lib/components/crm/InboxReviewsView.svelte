<script lang="ts">
	import InboxPager from './InboxPager.svelte';
	import { enhance } from '$app/forms';
	import { revalidateInboxPage as revalidateWorkspaceViewNow } from '$lib/client/inbox-data';
	import type { Snippet } from 'svelte';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import EmptyState from '$lib/components/shared/EmptyState.svelte';
	import type { Review } from '$lib/types/domain';
	import { ArrowLeft, RefreshCw, Star } from 'lucide-svelte';

	interface Props {
		initialStatus?: string;
		initialSearch?: string;
		onFilterChange?: (status: string, query: string, offset?: number) => void;
		offset?: number;
		hasMore?: boolean;
		onPageChange?: (offset: number) => void;
		orgId: string;
		orgSlug: string;
		userId: string;
		loadNonce: string;
		canAct: boolean;
		reviews: Review[];
		headerSwitcher: Snippet;
	}

	let {
		initialStatus = 'all',
		initialSearch = '',
		onFilterChange,
		offset = 0,
		hasMore = false,
		onPageChange = () => {},
		orgId,
		orgSlug,
		userId,
		loadNonce,
		canAct,
		reviews,
		headerSwitcher
	}: Props = $props();

	let filterMode = $state<'all' | 'unanswered' | 'replied'>('all');
	let appliedFilters = '';
	$effect(() => {
		const key = `${initialStatus}:${initialSearch}`;
		if (key === appliedFilters) return;
		appliedFilters = key;
		filterMode = (
			['all', 'unanswered', 'replied'].includes(initialStatus) ? initialStatus : 'all'
		) as typeof filterMode;
	});
	$effect(() => {
		const status = filterMode;
		const query = initialSearch;
		if (!onFilterChange || (status === initialStatus && query === initialSearch)) return;
		const timer = setTimeout(() => onFilterChange?.(status, query), 300);
		return () => clearTimeout(timer);
	});

	let selectedReviewId = $state<string | null>(null);
	let mobileDetailOpen = $state(false);
	let replyInput = $state('');
	let replyNotice = $state('');
	let replyError = $state('');
	let syncing = $state(false);
	let syncNotice = $state('');
	let syncError = $state('');
	let suggestingWithPebble = $state(false);

	let filteredReviews = $derived.by(() => {
		return reviews.filter((r) => {
			if (filterMode === 'unanswered') return r.reply_status === 'unanswered';
			if (filterMode === 'replied') return r.reply_status !== 'unanswered';
			return true;
		});
	});

	let activeReview = $derived.by(() => {
		if (reviews.length === 0) return null;
		return (
			reviews.find((r) => r.id === selectedReviewId) ?? filteredReviews[0] ?? reviews[0] ?? null
		);
	});

	let unansweredCount = $derived(reviews.filter((r) => r.reply_status === 'unanswered').length);
	let averageRating = $derived(
		reviews.length > 0
			? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
			: '—'
	);

	let lastReviewId: string | null = null;
	$effect(() => {
		const id = activeReview?.id ?? null;
		if (id === lastReviewId) return;
		lastReviewId = id;
		if (!activeReview) return;
		replyInput = activeReview.public_reply ?? activeReview.ai_suggested_reply ?? '';
		replyNotice = '';
		replyError = '';
	});

	async function suggestReviewWithPebble() {
		if (!canAct || !activeReview || suggestingWithPebble) return;
		suggestingWithPebble = true;
		replyError = '';
		try {
			const res = await fetch('/api/ai/suggest-review', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					reviewId: activeReview.id
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
				suggestion?: { replyText: string; safetyRisk: string };
			};
			if (!res.ok || !payload.ok || !payload.suggestion) {
				throw new Error(payload.error ?? 'No se pudo sugerir con Pebble');
			}
			replyInput = payload.suggestion.replyText;
			replyNotice = 'Pebble redactó un borrador de respuesta; revísalo antes de publicar.';
		} catch (err) {
			replyError = err instanceof Error ? err.message : 'Error al consultar a Pebble.';
		} finally {
			suggestingWithPebble = false;
		}
	}

	function platformLabel(platform: Review['provider_platform']): string {
		return platform === 'google' ? 'Google' : 'Facebook';
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 gap-4 lg:gap-6">
	<!-- Columna 1: Lista de reseñas -->
	<section
		aria-label="Lista de reviews"
		class="flex w-full min-w-0 shrink-0 flex-col overflow-hidden rounded-[24px] border border-border bg-card lg:w-[324px] {mobileDetailOpen
			? 'hidden lg:flex'
			: 'flex'}"
	>
		<div class="px-5 pt-5 pb-3">
			{@render headerSwitcher()}
			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
				<div class="flex items-center gap-1.5">
					{#each [{ id: 'all', label: 'Todas' }, { id: 'unanswered', label: 'Sin responder' }, { id: 'replied', label: 'Respondidas' }] as opt (opt.id)}
						<button
							type="button"
							onclick={() => (filterMode = opt.id as 'all' | 'unanswered' | 'replied')}
							class="rounded-full px-3 py-1 transition-colors {filterMode === opt.id
								? 'bg-accent-soft font-medium text-ink'
								: 'text-ink-secondary hover:bg-surface'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
				{#if canAct}
					<form
						method="POST"
						action="?/syncReviews"
						use:enhance={() => {
							syncing = true;
							syncNotice = '';
							syncError = '';
							return async ({ result }) => {
								syncing = false;
								if (result.type === 'success') {
									const count =
										(result.data as { syncedCount?: number } | undefined)?.syncedCount ?? 0;
									syncNotice =
										count === 1
											? '1 reseña sincronizada.'
											: count > 1
												? `${count} reseñas sincronizadas.`
												: 'Reseñas al día.';
									markWorkspaceViewsStale(orgSlug, ['inbox']);
									await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
								} else if (result.type === 'failure') {
									syncError =
										(result.data as { error?: string } | undefined)?.error ??
										'No se pudieron sincronizar las reseñas.';
								}
							};
						}}
					>
						<button
							type="submit"
							disabled={syncing}
							title="Sincronizar reseñas desde tus redes"
							class="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
						>
							<RefreshCw class="size-3 {syncing ? 'animate-spin' : ''}" aria-hidden="true" />
							<span>{syncing ? '...' : 'Sincronizar'}</span>
						</button>
					</form>
				{/if}
			</div>
			{#if syncNotice}
				<p
					role="status"
					class="mt-2 rounded-xl bg-mint-soft px-3 py-1.5 text-[11px] font-medium text-sage-ink"
				>
					{syncNotice}
				</p>
			{/if}
			{#if syncError}
				<p
					role="alert"
					class="mt-2 rounded-xl bg-peach-soft px-3 py-1.5 text-[11px] font-medium text-amber-ink"
				>
					{syncError}
				</p>
			{/if}
		</div>

		<div class="flex-1 overflow-y-auto px-3 pb-4">
			{#if reviews.length === 0}
				<div class="p-3">
					<EmptyState
						title="Sin reviews todavía"
						description="Las reseñas de Google y Facebook aparecerán aquí separadas del chat privado."
					/>
				</div>
			{:else if filteredReviews.length === 0}
				<div class="p-3">
					<EmptyState
						title="Todo al día"
						description="No hay reviews pendientes con este filtro."
						actionLabel="Ver todas"
						onAction={() => (filterMode = 'all')}
					/>
				</div>
			{:else}
				<ul class="min-w-0 space-y-1.5">
					{#each filteredReviews as review (review.id)}
						{@const isSelected = activeReview?.id === review.id}
						<li class="min-w-0">
							<button
								type="button"
								onclick={() => {
									selectedReviewId = review.id;
									mobileDetailOpen = true;
								}}
								class="flex w-full min-w-0 flex-col rounded-2xl px-3.5 py-3 text-left transition-colors {isSelected
									? 'bg-accent-soft/75'
									: 'hover:bg-surface'}"
							>
								<div class="flex w-full min-w-0 items-center justify-between gap-2">
									<span class="min-w-0 flex-1 truncate text-sm font-medium text-ink"
										>{review.author_name}</span
									>
									<span class="shrink-0 text-xs font-semibold text-ink">{review.rating} ★</span>
								</div>
								<p class="mt-1 line-clamp-2 text-xs text-ink-secondary">{review.body}</p>
								<div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
									<span class="rounded-full bg-surface px-2 py-0.5 text-ink-secondary">
										{platformLabel(review.provider_platform)}
									</span>
									{#if review.reply_status === 'unanswered'}
										<span class="rounded-full bg-peach-soft px-2 py-0.5 font-medium text-amber-ink">
											Sin responder
										</span>
									{:else}
										<span class="rounded-full bg-mint-soft px-2 py-0.5 font-medium text-sage-ink">
											Respondida
										</span>
									{/if}
								</div>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<InboxPager
			{offset}
			{hasMore}
			onChange={(offset) =>
				onFilterChange ? onFilterChange(filterMode, initialSearch, offset) : onPageChange(offset)}
		/>
	</section>

	<!-- Columna 2: Detalle de reseña -->
	<section
		aria-label="Detalle de review"
		class="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-border bg-card {mobileDetailOpen
			? 'flex'
			: 'hidden lg:flex'}"
	>
		{#if activeReview}
			<header
				class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-7"
			>
				<div class="flex items-center gap-3">
					<button
						type="button"
						onclick={() => (mobileDetailOpen = false)}
						aria-label="Volver a reviews"
						class="rounded-full p-1.5 text-ink-secondary hover:bg-surface lg:hidden"
					>
						<ArrowLeft class="size-4" aria-hidden="true" />
					</button>
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<h2 class="text-base font-semibold text-ink">{activeReview.author_name}</h2>
						</div>
						<p class="text-xs text-ink-secondary">
							Reseña pública en {platformLabel(activeReview.provider_platform)}
						</p>
					</div>
				</div>

				<div class="flex items-center gap-1" aria-label="Calificación: {activeReview.rating} de 5">
					{#each [1, 2, 3, 4, 5] as star (star)}
						<Star
							class="size-4 {star <= activeReview.rating
								? 'fill-amber-400 text-amber-500'
								: 'text-border-strong'}"
							aria-hidden="true"
						/>
					{/each}
				</div>
			</header>

			<div class="flex-1 overflow-y-auto px-5 py-6 sm:px-7">
				<div class="mx-auto max-w-2xl space-y-5">
					<div class="rounded-2xl bg-surface p-5">
						<p class="text-sm leading-relaxed text-ink">{activeReview.body}</p>
					</div>

					{#if activeReview.public_reply}
						<div class="rounded-2xl border border-border bg-accent-soft/45 p-4">
							<div class="flex items-center justify-between gap-2 text-xs">
								<span class="font-medium text-ink">Tu respuesta pública</span>
								<span class="text-ink-secondary">Publicada</span>
							</div>
							<p class="mt-1.5 text-sm leading-relaxed text-ink">{activeReview.public_reply}</p>
						</div>
					{/if}

					{#if replyNotice}
						<div
							role="status"
							class="rounded-2xl bg-mint-soft px-4 py-2.5 text-xs font-medium text-sage-ink"
						>
							{replyNotice}
						</div>
					{/if}
					{#if replyError}
						<div
							role="alert"
							class="rounded-2xl bg-peach-soft px-4 py-2.5 text-xs font-medium text-amber-ink"
						>
							{replyError}
						</div>
					{/if}

					{#if canAct}
						<form
							method="POST"
							action="?/replyReview"
							use:enhance={() => {
								replyError = '';
								return async ({ result }) => {
									if (result.type === 'success') {
										replyNotice = 'Respuesta guardada y publicada.';
										markWorkspaceViewsStale(orgSlug, ['inbox']);
										await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
									} else if (result.type === 'failure') {
										replyError =
											(result.data as { error?: string } | undefined)?.error ??
											'No se pudo publicar la respuesta.';
									}
								};
							}}
							class="rounded-2xl border border-border bg-canvas p-4"
						>
							<input type="hidden" name="organizationId" value={orgId} />
							<input type="hidden" name="reviewId" value={activeReview.id} />
							<div class="flex flex-wrap items-center justify-between gap-2">
								<label for="review-reply-body" class="block text-xs font-medium text-ink-secondary">
									{activeReview.public_reply ? 'Actualizar respuesta pública' : 'Responder reseña'}
								</label>
								<button
									type="button"
									disabled={suggestingWithPebble}
									onclick={suggestReviewWithPebble}
									class="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface disabled:opacity-55"
								>
									<img
										src="/landing/characters/pebble.webp"
										alt=""
										width="16"
										height="16"
										class="size-4 rounded-full object-contain"
										aria-hidden="true"
									/>
									<span>{suggestingWithPebble ? 'Pensando...' : 'Sugerir con Pebble'}</span>
								</button>
							</div>
							<textarea
								id="review-reply-body"
								name="replyText"
								rows="3"
								required
								bind:value={replyInput}
								placeholder="Agradece el comentario o responde con claridad..."
								class="mt-2 w-full resize-none rounded-xl border border-border bg-card p-3 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
							></textarea>
							<div class="mt-3 flex justify-end">
								<button
									type="submit"
									disabled={!replyInput.trim()}
									class="h-9 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-45"
								>
									Publicar respuesta
								</button>
							</div>
						</form>
					{/if}
				</div>
			</div>
		{:else}
			<div class="flex flex-1 items-center justify-center p-6">
				<EmptyState
					title="Selecciona una reseña"
					description="Revisa los comentarios públicos y responde desde aquí."
				/>
			</div>
		{/if}
	</section>

	<!-- Columna 3: Resumen de reseñas (desktop >= 1280px) -->
	<aside
		aria-label="Resumen de reviews"
		class="hidden w-[312px] shrink-0 flex-col overflow-y-auto rounded-[24px] border border-border bg-card p-6 xl:flex"
	>
		<h3 class="text-sm font-semibold text-ink">Reputación del workspace</h3>
		<div class="mt-4 grid grid-cols-2 gap-3">
			<div class="rounded-2xl bg-surface p-3.5">
				<p class="text-[11px] text-ink-muted">Promedio</p>
				<p class="mt-1 text-xl font-semibold text-ink">{averageRating} ★</p>
			</div>
			<div class="rounded-2xl bg-surface p-3.5">
				<p class="text-[11px] text-ink-muted">Pendientes</p>
				<p class="mt-1 text-xl font-semibold text-ink">{unansweredCount}</p>
			</div>
		</div>
		<p class="mt-4 text-xs leading-relaxed text-ink-secondary">
			Las reseñas viven en su propia vista para responder rápido sin mezclarse con tus
			conversaciones privadas.
		</p>
	</aside>
</div>
