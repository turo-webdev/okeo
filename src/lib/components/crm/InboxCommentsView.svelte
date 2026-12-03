<script lang="ts">
	import InboxPager from './InboxPager.svelte';
	import { enhance } from '$app/forms';
	import { revalidateInboxPage as revalidateWorkspaceViewNow } from '$lib/client/inbox-data';
	import type { Snippet } from 'svelte';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import EmptyState from '$lib/components/shared/EmptyState.svelte';
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import type { ContentPost, PublicComment } from '$lib/types/domain';
	import { ArrowLeft, Check, MessageSquare, RefreshCw, Send } from 'lucide-svelte';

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
		comments: PublicComment[];
		posts: ContentPost[];
		headerSwitcher: Snippet;
		onOpenDmConversation: (conversationId: string) => void;
	}

	let {
		initialStatus = 'open',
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
		comments,
		posts,
		headerSwitcher,
		onOpenDmConversation
	}: Props = $props();

	let statusFilter = $state<'open' | 'resolved' | 'all'>('open');
	let searchQuery = $state('');
	let appliedFilters = '';
	$effect(() => {
		const key = `${initialStatus}:${initialSearch}`;
		if (key === appliedFilters) return;
		appliedFilters = key;
		statusFilter = (
			['open', 'resolved', 'all'].includes(initialStatus) ? initialStatus : 'open'
		) as typeof statusFilter;
		searchQuery = initialSearch;
	});
	$effect(() => {
		const status = statusFilter;
		const query = searchQuery;
		if (!onFilterChange || (status === initialStatus && query === initialSearch)) return;
		const timer = setTimeout(() => onFilterChange?.(status, query), 300);
		return () => clearTimeout(timer);
	});

	let selectedCommentId = $state<string | null>(null);
	let mobileDetailOpen = $state(false);
	let publicReplyInput = $state('');
	let dmModalOpen = $state(false);
	let dmMessageBody = $state('');
	let actionNotice = $state('');
	let actionError = $state('');
	let syncing = $state(false);
	let syncNotice = $state('');
	let syncError = $state('');
	let localDmConvByComment = $state<Record<string, string>>({});
	let suggestingWithPebble = $state(false);
	let pebbleSuggestedDm = $state('');

	const commentIntentLabels: Record<string, string> = {
		lead_info: 'Pide info / precio / link',
		praise: 'Comentario positivo',
		playful: 'Divertido / comunidad',
		complaint: 'Queja / requiere atención',
		question_public: 'Duda general',
		spam_or_troll: 'Spam / ignorar'
	};

	let filteredComments = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return comments.filter((c) => {
			if (statusFilter !== 'all' && c.status !== statusFilter) return false;
			if (q) {
				const hay = `${c.author_name} ${c.author_handle} ${c.body}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let activeComment = $derived.by(() => {
		if (comments.length === 0) return null;
		return (
			comments.find((c) => c.id === selectedCommentId) ?? filteredComments[0] ?? comments[0] ?? null
		);
	});

	let activePost = $derived.by(() => {
		if (!activeComment?.post_id) return null;
		return posts.find((p) => p.id === activeComment.post_id) ?? null;
	});

	let linkedDmConvId = $derived.by(() => {
		if (!activeComment) return null;
		return localDmConvByComment[activeComment.id] ?? activeComment.dm_conversation_id ?? null;
	});

	let lastCommentId: string | null = null;
	$effect(() => {
		const id = activeComment?.id ?? null;
		if (id === lastCommentId) return;
		lastCommentId = id;
		if (!id || !activeComment) return;
		publicReplyInput = !activeComment.public_reply ? (activeComment.ai_suggested_reply ?? '') : '';
		pebbleSuggestedDm = activeComment.ai_suggested_dm ?? '';
		actionNotice = '';
		actionError = '';
	});

	function openPrepareDmModal(overrideText?: string) {
		if (!activeComment) return;
		dmMessageBody =
			overrideText?.trim() ||
			pebbleSuggestedDm.trim() ||
			`Hola ${activeComment.author_name.split(' ')[0]}, vimos tu comentario sobre "${activePost?.title ?? 'nuestra publicación'}" y con gusto te compartimos los detalles por aquí.`;
		dmModalOpen = true;
	}

	async function suggestCommentWithPebble() {
		if (!canAct || !activeComment || suggestingWithPebble) return;
		suggestingWithPebble = true;
		actionError = '';
		try {
			const res = await fetch('/api/ai/suggest-comment', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					commentId: activeComment.id
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
				suggestion?: {
					intent: string;
					sentiment: string;
					safetyRisk: string;
					publicReply: string;
					privateDm: string;
				};
			};
			if (!res.ok || !payload.ok || !payload.suggestion) {
				throw new Error(payload.error ?? 'No se pudo sugerir con Pebble');
			}
			if (payload.suggestion.publicReply) {
				publicReplyInput = payload.suggestion.publicReply;
			}
			pebbleSuggestedDm = payload.suggestion.privateDm || '';
			actionNotice =
				payload.suggestion.intent === 'spam_or_troll'
					? 'Pebble detectó posible spam o troll: recomienda ignorarlo.'
					: 'Pebble redactó una propuesta lista para revisar.';
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Error al consultar a Pebble.';
		} finally {
			suggestingWithPebble = false;
		}
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 gap-4 lg:gap-6">
	<!-- Columna 1: Lista de comentarios -->
	<section
		aria-label="Lista de comentarios"
		class="flex w-full min-w-0 shrink-0 flex-col overflow-hidden rounded-[24px] border border-border bg-card lg:w-[324px] {mobileDetailOpen
			? 'hidden lg:flex'
			: 'flex'}"
	>
		<div class="px-5 pt-5 pb-3">
			{@render headerSwitcher()}
			<div class="mt-3 flex items-center gap-2 rounded-full bg-surface px-3.5 py-2">
				<img
					src="/product/icons/search-19-muted.svg"
					alt=""
					width="16"
					height="16"
					aria-hidden="true"
				/>
				<label for="comments-search" class="visually-hidden">Buscar comentario</label>
				<input
					id="comments-search"
					maxlength="120"
					type="search"
					bind:value={searchQuery}
					placeholder="Buscar comentario..."
					class="w-full min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
				/>
			</div>
			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
				<div class="flex items-center gap-1.5">
					{#each [{ id: 'open', label: 'Abiertos' }, { id: 'resolved', label: 'Resueltos' }, { id: 'all', label: 'Todos' }] as opt (opt.id)}
						<button
							type="button"
							onclick={() => (statusFilter = opt.id as 'open' | 'resolved' | 'all')}
							class="rounded-full px-3 py-1 transition-colors {statusFilter === opt.id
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
						action="?/syncComments"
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
											? '1 comentario sincronizado.'
											: count > 1
												? `${count} comentarios sincronizados.`
												: 'Comentarios al día.';
									markWorkspaceViewsStale(orgSlug, ['inbox']);
									await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
								} else if (result.type === 'failure') {
									syncError =
										(result.data as { error?: string } | undefined)?.error ??
										'No se pudieron sincronizar los comentarios.';
								}
							};
						}}
					>
						<button
							type="submit"
							disabled={syncing}
							title="Sincronizar comentarios desde tus redes"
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
			{#if comments.length === 0}
				<div class="p-3">
					<EmptyState
						title="Sin comentarios aún"
						description="Cuando lleguen comentarios en tus publicaciones de Instagram o Facebook aparecerán aquí."
					/>
				</div>
			{:else if filteredComments.length === 0}
				<div class="p-3">
					<EmptyState
						title="Sin resultados"
						description="Prueba otro filtro o limpia tu búsqueda."
						actionLabel="Ver todos"
						onAction={() => {
							statusFilter = 'all';
							searchQuery = '';
						}}
					/>
				</div>
			{:else}
				<ul class="min-w-0 space-y-1.5">
					{#each filteredComments as comment (comment.id)}
						{@const isSelected = activeComment?.id === comment.id}
						{@const hasDm = Boolean(localDmConvByComment[comment.id] ?? comment.dm_conversation_id)}
						<li class="min-w-0">
							<button
								type="button"
								onclick={() => {
									selectedCommentId = comment.id;
									mobileDetailOpen = true;
								}}
								class="flex w-full min-w-0 flex-col rounded-2xl px-3.5 py-3 text-left transition-colors {isSelected
									? 'bg-accent-soft/75'
									: 'hover:bg-surface'}"
							>
								<div class="flex w-full min-w-0 items-center justify-between gap-2">
									<span class="min-w-0 flex-1 truncate text-sm font-medium text-ink"
										>{comment.author_name}</span
									>
									<span class="shrink-0 text-[11px] text-ink-muted">{comment.author_handle}</span>
								</div>
								<p class="mt-1 line-clamp-2 text-xs text-ink-secondary">{comment.body}</p>
								<div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
									<span
										class="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-ink-secondary capitalize"
									>
										<ChannelIcon platform={comment.platform} class="size-2.5" />
										<span>{comment.platform}</span>
									</span>
									{#if hasDm}
										<span class="rounded-full bg-mint-soft px-2 py-0.5 font-medium text-sage-ink">
											DM vinculado
										</span>
									{/if}
									{#if comment.status === 'resolved'}
										<span class="rounded-full bg-surface px-2 py-0.5 text-ink-muted">
											Resuelto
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
				onFilterChange ? onFilterChange(statusFilter, searchQuery, offset) : onPageChange(offset)}
		/>
	</section>

	<!-- Columna 2: Detalle del comentario -->
	<section
		aria-label="Detalle del comentario"
		class="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-border bg-card {mobileDetailOpen
			? 'flex'
			: 'hidden lg:flex'}"
	>
		{#if activeComment}
			<header
				class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-7"
			>
				<div class="flex items-center gap-3">
					<button
						type="button"
						onclick={() => (mobileDetailOpen = false)}
						aria-label="Volver a comentarios"
						class="rounded-full p-1.5 text-ink-secondary hover:bg-surface lg:hidden"
					>
						<ArrowLeft class="size-4" aria-hidden="true" />
					</button>
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<h2 class="text-base font-semibold text-ink">{activeComment.author_name}</h2>
							{#if activeComment.author_handle}
								<span class="text-xs text-ink-muted">{activeComment.author_handle}</span>
							{/if}
						</div>
						<p class="text-xs capitalize text-ink-secondary">
							Comentario público en {activeComment.platform}
						</p>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#if linkedDmConvId}
						<button
							type="button"
							onclick={() => linkedDmConvId && onOpenDmConversation(linkedDmConvId)}
							class="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent-soft px-3.5 text-xs font-medium text-accent-ink transition-colors hover:bg-accent-soft/80"
						>
							<MessageSquare class="size-3.5" aria-hidden="true" />
							<span>Ver conversación</span>
						</button>
					{:else if canAct}
						<button
							type="button"
							onclick={() => openPrepareDmModal()}
							class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover"
						>
							<Send class="size-3.5" aria-hidden="true" />
							<span>Preparar DM</span>
						</button>
					{/if}

					{#if canAct}
						<form
							method="POST"
							action="?/resolveComment"
							use:enhance={() => {
								return async ({ result }) => {
									if (result.type === 'success') {
										markWorkspaceViewsStale(orgSlug, ['inbox']);
										await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
									}
								};
							}}
						>
							<input type="hidden" name="organizationId" value={orgId} />
							<input type="hidden" name="commentId" value={activeComment.id} />
							<input
								type="hidden"
								name="status"
								value={activeComment.status === 'resolved' ? 'open' : 'resolved'}
							/>
							<button
								type="submit"
								class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
							>
								<Check class="size-3.5" aria-hidden="true" />
								<span>{activeComment.status === 'resolved' ? 'Reabrir' : 'Marcar resuelto'}</span>
							</button>
						</form>
					{/if}
				</div>
			</header>

			<div class="flex-1 overflow-y-auto px-5 py-6 sm:px-7">
				<div class="mx-auto max-w-2xl space-y-5">
					{#if activePost}
						<div class="flex items-center gap-3.5 rounded-2xl border border-border bg-canvas p-3.5">
							{#if activePost.media_urls[0]}
								<img
									src={activePost.media_urls[0]}
									alt={activePost.title}
									width="60"
									height="60"
									class="size-14 shrink-0 rounded-xl object-cover"
								/>
							{/if}
							<div class="min-w-0">
								<p class="text-[11px] font-medium text-ink-muted">Publicación de origen</p>
								<p class="truncate text-sm font-medium text-ink">{activePost.title}</p>
								<p class="mt-0.5 line-clamp-1 text-xs text-ink-secondary">{activePost.caption}</p>
							</div>
						</div>
					{/if}

					<div class="rounded-2xl bg-surface p-4">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<p class="text-xs font-medium text-ink-secondary">
								{activeComment.author_name} comentó:
							</p>
							{#if activeComment.ai_intent}
								<span
									class="rounded-full bg-card px-2.5 py-0.5 text-[10px] font-medium text-ink-secondary ring-1 ring-border"
								>
									Pebble · {commentIntentLabels[activeComment.ai_intent] ?? activeComment.ai_intent}
								</span>
							{/if}
						</div>
						<p class="mt-1.5 text-sm leading-relaxed text-ink">{activeComment.body}</p>
					</div>

					{#if activeComment.public_reply}
						<div class="rounded-2xl border border-border bg-accent-soft/45 p-4">
							<div class="flex items-center justify-between gap-2 text-xs">
								<span class="font-medium text-ink">Respuesta pública</span>
								<span class="text-ink-secondary">Publicada</span>
							</div>
							<p class="mt-1.5 text-sm leading-relaxed text-ink">
								{activeComment.public_reply}
							</p>
						</div>
					{/if}

					{#if actionNotice}
						<div
							role="status"
							class="rounded-2xl bg-mint-soft px-4 py-2.5 text-xs font-medium text-sage-ink"
						>
							{actionNotice}
						</div>
					{/if}
					{#if actionError}
						<div
							role="alert"
							class="rounded-2xl bg-peach-soft px-4 py-2.5 text-xs font-medium text-amber-ink"
						>
							{actionError}
						</div>
					{/if}

					{#if canAct}
						<form
							method="POST"
							action="?/replyComment"
							use:enhance={() => {
								actionError = '';
								return async ({ result }) => {
									if (result.type === 'success') {
										publicReplyInput = '';
										actionNotice = 'Respuesta guardada.';
										markWorkspaceViewsStale(orgSlug, ['inbox']);
										await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
									} else if (result.type === 'failure') {
										actionError =
											(result.data as { error?: string } | undefined)?.error ??
											'No se pudo responder.';
									}
								};
							}}
							class="rounded-2xl border border-border bg-canvas p-4"
						>
							<input type="hidden" name="organizationId" value={orgId} />
							<input type="hidden" name="commentId" value={activeComment.id} />
							<div class="flex flex-wrap items-center justify-between gap-2">
								<label
									for="comment-public-reply"
									class="block text-xs font-medium text-ink-secondary"
								>
									Responder públicamente en el hilo
								</label>
								<div class="flex items-center gap-2">
									{#if pebbleSuggestedDm && (activeComment.platform === 'instagram' || activeComment.platform === 'facebook') && !linkedDmConvId}
										<button
											type="button"
											onclick={() => openPrepareDmModal(pebbleSuggestedDm)}
											class="rounded-full border border-accent/35 bg-accent-soft/60 px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent-soft"
										>
											Usar DM de Pebble
										</button>
									{/if}
									<button
										type="button"
										disabled={suggestingWithPebble}
										onclick={suggestCommentWithPebble}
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
							</div>
							<textarea
								id="comment-public-reply"
								name="replyText"
								rows="2"
								required
								bind:value={publicReplyInput}
								placeholder="Escribe una respuesta pública breve..."
								class="mt-2 w-full resize-none rounded-xl border border-border bg-card p-3 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
							></textarea>
							<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
								<span class="text-[11px] text-ink-muted">
									{#if activeComment.platform === 'instagram' || activeComment.platform === 'facebook'}
										Si requiere cotización o seguimiento, prepara un DM privado.
									{:else}
										Responde públicamente en este comentario.
									{/if}
								</span>
								<button
									type="submit"
									disabled={!publicReplyInput.trim()}
									class="h-9 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-45"
								>
									Responder en público
								</button>
							</div>
						</form>
					{/if}
				</div>
			</div>
		{:else}
			<div class="flex flex-1 items-center justify-center p-6">
				<EmptyState
					title="Selecciona un comentario"
					description="Responde en público o inicia una conversación privada por DM."
				/>
			</div>
		{/if}
	</section>

	<!-- Columna 3: Contexto publicación (desktop >= 1280px) -->
	{#if activeComment}
		<aside
			aria-label="Contexto de publicación"
			class="hidden w-[312px] shrink-0 flex-col overflow-y-auto rounded-[24px] border border-border bg-card p-6 xl:flex"
		>
			<h3 class="text-sm font-semibold text-ink">Contexto de publicación</h3>
			{#if activePost}
				<div class="mt-4 space-y-3 text-xs">
					{#if activePost.media_urls[0]}
						<img
							src={activePost.media_urls[0]}
							alt={activePost.title}
							width="264"
							height="176"
							class="aspect-[3/2] w-full rounded-2xl object-cover"
						/>
					{/if}
					<p class="text-sm font-medium text-ink">{activePost.title}</p>
					<p class="leading-relaxed text-ink-secondary">{activePost.caption}</p>
					<a
						href="/{orgSlug}/content"
						class="inline-flex h-8 items-center rounded-full border border-border px-3 text-xs font-medium text-ink hover:bg-surface"
					>
						Ver en Content
					</a>
				</div>
			{:else}
				<p class="mt-3 text-xs text-ink-secondary">
					Comentario recibido directamente en {activeComment.platform}.
				</p>
			{/if}

			<div class="mt-6 border-t border-border pt-4 text-xs">
				<p class="font-medium text-ink">Conversación privada</p>
				{#if linkedDmConvId}
					<p class="mt-1 text-ink-secondary">
						Ya existe un hilo privado vinculado a este comentario.
					</p>
					<button
						type="button"
						onclick={() => linkedDmConvId && onOpenDmConversation(linkedDmConvId)}
						class="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-accent-soft px-3 font-medium text-accent-ink"
					>
						<MessageSquare class="size-3.5" aria-hidden="true" />
						<span>Ver conversación</span>
					</button>
				{:else if activeComment.platform === 'instagram' || activeComment.platform === 'facebook'}
					<p class="mt-1 text-ink-secondary">
						Lleva esta consulta a un DM para continuar el seguimiento y crear oportunidad.
					</p>
					{#if canAct}
						<button
							type="button"
							onclick={() => openPrepareDmModal()}
							class="mt-3 inline-flex h-9 w-full items-center justify-center rounded-full bg-cta px-3 font-medium text-white hover:bg-cta-hover"
						>
							Preparar DM
						</button>
					{/if}
				{:else}
					<p class="mt-1 text-ink-secondary">
						Los mensajes directos desde comentarios están disponibles solo para Instagram y
						Facebook.
					</p>
				{/if}
			</div>
		</aside>
	{/if}
</div>

<ModalDialog bind:open={dmModalOpen} title="Preparar DM desde comentario">
	{#if activeComment}
		<form
			method="POST"
			action="?/sendCommentDm"
			use:enhance={() => {
				actionError = '';
				const targetCommentId = activeComment.id;
				return async ({ result }) => {
					if (result.type === 'success') {
						const resData = result.data as { conversationId?: string } | undefined;
						if (resData?.conversationId) {
							localDmConvByComment = {
								...localDmConvByComment,
								[targetCommentId]: resData.conversationId
							};
						}
						dmModalOpen = false;
						actionNotice = 'DM enviado y vinculado al hilo de Mensajes.';
						markWorkspaceViewsStale(orgSlug, ['inbox', 'contacts']);
						await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
					} else if (result.type === 'failure') {
						actionError =
							(result.data as { error?: string } | undefined)?.error ?? 'No se pudo enviar el DM.';
					}
				};
			}}
			class="space-y-4"
		>
			<input type="hidden" name="organizationId" value={orgId} />
			<input type="hidden" name="commentId" value={activeComment.id} />
			<div class="rounded-2xl bg-surface p-3.5 text-xs">
				<p class="font-medium text-ink">
					Para: {activeComment.author_name} ({activeComment.author_handle ||
						activeComment.platform})
				</p>
				<p class="mt-1 text-ink-secondary">“{activeComment.body}”</p>
			</div>
			<div>
				<label for="prepare-dm-body" class="block text-xs font-medium text-ink-secondary">
					Mensaje directo
				</label>
				<textarea
					id="prepare-dm-body"
					name="messageBody"
					rows="4"
					required
					bind:value={dmMessageBody}
					class="mt-1.5 w-full rounded-xl border border-border bg-canvas p-3 text-sm text-ink focus:outline-none"
				></textarea>
			</div>
			<p class="text-[11px] text-ink-muted">
				Al enviarlo se crea la conversación privada en Mensajes con el origen de esta publicación y
				la IA pausada para atención humana.
			</p>
			<div class="flex justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (dmModalOpen = false)}
					class="h-10 rounded-full border border-border px-4 text-sm text-ink-secondary"
				>
					Cancelar
				</button>
				<button
					type="submit"
					disabled={!dmMessageBody.trim()}
					class="h-10 rounded-full bg-cta px-4 text-sm font-medium text-white hover:bg-cta-hover disabled:opacity-45"
				>
					Enviar DM
				</button>
			</div>
		</form>
	{/if}
</ModalDialog>
