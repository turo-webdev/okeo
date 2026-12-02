<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import ContentCalendar from '$lib/components/content/ContentCalendar.svelte';
	import ContentComposer from '$lib/components/content/ContentComposer.svelte';
	import { subscribeOrgRealtime } from '$lib/supabase/realtime';
	import {
		formatDayKeyInTimezone,
		formatScheduledSummary,
		resolvePostDisplayIso
	} from '$lib/utils/content-schedule';
	import { hasMinRole, type ContentPost } from '$lib/types/domain';
	import { Image as ImageIcon, FileText, Plus, Megaphone, Pencil, CalendarCheck, RefreshCw } from 'lucide-svelte';

	let { data } = $props();

	let composing = $state(false);
	let editingPost = $state<ContentPost | null>(null);
	let prefillMediaUrl = $state<string | null>(null);
	let prefillDay = $state<string | null>(null);
	let syncingPosts = $state(false);
	let contentFeedback = $state<{ ok: boolean; text: string } | null>(null);
	let lastSavedDayKey = $state<string | null>(null);
	let lastHandledKey = '';

	let canAct = $derived(!data.denied && hasMinRole(data.effectiveRole, 'agent'));

	$effect(() => {
		if (data.denied) return;
		const key = `${data.org.id}:${data.initialCompose}:${data.initialPostId}:${data.initialMedia}`;
		if (key === lastHandledKey) return;
		lastHandledKey = key;

		if (data.initialPostId) {
			const match = data.posts.find((p) => p.id === data.initialPostId) ?? null;
			if (match) {
				editingPost = match;
				composing = true;
				return;
			}
		}
		if (data.initialCompose) {
			editingPost = null;
			prefillMediaUrl = data.initialMedia;
			prefillDay = data.initialDay;
			composing = true;
		}
	});

	$effect(() => {
		if (data.denied) return;
		return subscribeOrgRealtime({
			organizationId: data.org.id,
			tables: ['content_posts'],
			onChange: () => void invalidateAll()
		});
	});

	let draftPosts = $derived(
		data.denied ? [] : data.posts.filter((p) => p.status === 'draft')
	);

	let mediaLibrary = $derived.by(() => {
		if (data.denied) return [];
		const items = new Map<string, { url: string; title: string }>();
		for (const post of data.posts) {
			for (const url of post.media_urls) {
				if (!items.has(url)) {
					items.set(url, { url, title: post.title });
				}
			}
		}
		return Array.from(items.values());
	});

	function openCreateComposer(dayIso?: string, mediaUrl?: string) {
		editingPost = null;
		prefillDay = dayIso ?? null;
		prefillMediaUrl = mediaUrl ?? null;
		composing = true;
	}

	function openEditComposer(post: ContentPost) {
		editingPost = post;
		prefillMediaUrl = null;
		prefillDay = null;
		composing = true;
	}

	async function handleComposerSaved(post: ContentPost) {
		composing = false;
		editingPost = null;
		prefillMediaUrl = null;
		prefillDay = null;
		if (!data.denied) {
			const tz = post.timezone || data.org.timezone || 'America/Mexico_City';
			const refIso = resolvePostDisplayIso(post) ?? post.created_at;
			lastSavedDayKey =
				post.status === 'draft' ? null : formatDayKeyInTimezone(refIso, tz) || null;
			const summary = formatScheduledSummary(refIso, tz);
			contentFeedback = {
				ok: true,
				text:
					post.status === 'draft'
						? 'Borrador guardado en «Sin programar».'
						: post.status === 'published'
							? `Publicación enviada (${summary || 'ahora'}).`
							: `Publicación programada para el ${summary} (${tz}).`
			};
		}
		await invalidateAll();
		if (!data.denied) {
			const nextTab = post.status === 'draft' ? 'drafts' : 'calendar';
			if (data.activeTab !== nextTab) {
				await goto(`/${data.org.slug}/content?tab=${nextTab}`, { replaceState: true });
			}
		}
	}

	async function handleComposerDeleted() {
		composing = false;
		editingPost = null;
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>Content · {data.denied ? 'Okeo' : data.org.name}</title>
</svelte:head>

{#if !data.denied}
	<div class="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 overflow-y-auto px-4 pt-2 pb-6 sm:px-6">
		<div class="w-full min-w-0">
			{#if composing}
				<ContentComposer
					orgId={data.org.id}
					orgSlug={data.org.slug}
					timezone={data.org.timezone}
					zernioLive={data.zernioLive}
					connectedSocialChannels={data.connectedSocialChannels}
					availableMedia={mediaLibrary.map((m) => m.url)}
					{editingPost}
					initialMediaUrl={prefillMediaUrl}
					initialDay={prefillDay}
					onCancel={() => {
						composing = false;
						editingPost = null;
					}}
					onSaved={handleComposerSaved}
					onDeleted={handleComposerDeleted}
				/>
			{:else if data.activeTab === 'drafts'}
				<!-- Borradores / Sin programar (Frame 24) -->
				<div class="space-y-5 rounded-[24px] border border-border bg-card p-6 sm:p-8">
					<div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
						<div>
							<h1 class="text-2xl font-semibold tracking-tight text-ink">Sin programar</h1>
							<p class="mt-1 text-sm text-ink-secondary">
								Tus ideas guardadas, listas para tomar forma cuando quieras.
							</p>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							{#if data.zernioLive && canAct}
								<form
									method="POST"
									action="?/syncPosts"
									use:enhance={() => {
										syncingPosts = true;
										contentFeedback = null;
										return async ({ result }) => {
											syncingPosts = false;
											if (result.type === 'success') {
												const count =
													(result.data as { syncedCount?: number } | undefined)
														?.syncedCount ?? 0;
												contentFeedback = {
													ok: true,
													text:
														count > 0
															? `${count} publicaciones sincronizadas desde Zernio.`
															: 'Calendario al día con Zernio.'
												};
												await invalidateAll();
											} else if (result.type === 'failure') {
												contentFeedback = {
													ok: false,
													text:
														(result.data as { error?: string } | undefined)?.error ??
														'No se pudo sincronizar con Zernio.'
												};
											}
										};
									}}
								>
									<button
										type="submit"
										disabled={syncingPosts}
										class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
									>
										<RefreshCw
											class="size-3.5 {syncingPosts ? 'animate-spin' : ''}"
											aria-hidden="true"
										/>
										<span>{syncingPosts ? 'Sincronizando...' : 'Sincronizar'}</span>
									</button>
								</form>
							{/if}
							<a
								href="/{data.org.slug}/content?tab=calendar"
								class="inline-flex h-9 items-center rounded-full border border-border bg-canvas px-3.5 text-xs font-medium text-ink hover:bg-surface"
							>
								Ver calendario
							</a>
							{#if canAct}
								<button
									type="button"
									onclick={() => openCreateComposer()}
									class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover"
								>
									<Plus class="size-3.5" aria-hidden="true" />
									<span>Crear publicación</span>
								</button>
							{/if}
						</div>
					</div>

					{#if contentFeedback}
						<p
							role={contentFeedback.ok ? 'status' : 'alert'}
							class="rounded-xl px-3.5 py-2 text-xs font-medium {contentFeedback.ok
								? 'bg-mint-soft text-sage-ink'
								: 'bg-peach-soft text-amber-ink'}"
						>
							{contentFeedback.text}
						</p>
					{/if}

					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						{#each draftPosts as post (post.id)}
							<article class="flex flex-col justify-between overflow-hidden rounded-[22px] border border-border bg-canvas p-4">
								<div>
									{#if post.media_urls[0]}
										<img
											src={post.media_urls[0]}
											alt={post.title}
											width="400"
											height="260"
											class="aspect-[4/3] w-full rounded-2xl object-cover"
										/>
									{:else}
										<div class="flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-surface text-ink-muted">
											<FileText class="size-6" aria-hidden="true" />
										</div>
									{/if}
									<div class="mt-3 flex flex-wrap items-center gap-1.5">
										<span class="rounded-full bg-warm-soft px-2.5 py-0.5 text-[11px] font-medium text-note-ink">
											Borrador
										</span>
										<span class="text-xs capitalize text-ink-secondary">{post.platform}</span>
									</div>
									<h2 class="mt-2 text-base font-semibold text-ink">{post.title}</h2>
									<p class="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
										{post.caption}
									</p>
									{#if post.publish_error}
										<p class="mt-2 rounded-lg bg-peach-soft/70 px-2.5 py-1 text-[11px] font-medium text-amber-ink">
											{post.publish_error}
										</p>
									{/if}
								</div>

								<div class="mt-4 flex flex-wrap items-center gap-2 pt-2">
									{#if canAct}
										<button
											type="button"
											onclick={() => openEditComposer(post)}
											class="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-card px-3 text-xs font-medium text-ink hover:bg-surface"
										>
											<Pencil class="size-3" aria-hidden="true" />
											<span>Editar / Programar</span>
										</button>
										<form
											method="POST"
											action="?/updatePost"
											use:enhance={() => {
												contentFeedback = null;
												return async ({ result }) => {
													if (result.type === 'success') {
														await invalidateAll();
													} else if (result.type === 'failure') {
														contentFeedback = {
															ok: false,
															text:
																(result.data as { error?: string } | undefined)
																	?.error ?? 'No se pudo publicar la entrada.'
														};
													}
												};
											}}
										>
											<input type="hidden" name="organizationId" value={data.org.id} />
											<input type="hidden" name="postId" value={post.id} />
											<input type="hidden" name="status" value="published" />
											<button
												type="submit"
												class="inline-flex h-8 items-center gap-1 rounded-full bg-accent-soft px-3 text-xs font-medium text-accent-ink hover:bg-accent-soft/80"
											>
												<CalendarCheck class="size-3" aria-hidden="true" />
												<span>Publicar ahora</span>
											</button>
										</form>
										<a
											href="/{data.org.slug}/ads?compose=1&postId={post.id}"
											class="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-card px-3 text-xs font-medium text-ink hover:bg-surface"
										>
											<Megaphone class="size-3" aria-hidden="true" />
											<span>Crear anuncio</span>
										</a>
									{/if}
								</div>
							</article>
						{:else}
							<div class="col-span-full rounded-2xl border border-dashed border-border p-10 text-center">
								<FileText class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
								<p class="mt-2 text-sm font-medium text-ink">No hay borradores pendientes</p>
								<p class="mt-1 text-xs text-ink-secondary">
									Crea una publicación nueva o guárdala como borrador desde el editor.
								</p>
							</div>
						{/each}
					</div>
				</div>
			{:else if data.activeTab === 'media'}
				<!-- Medios (Frame 26) -->
				<div class="space-y-5 rounded-[24px] border border-border bg-card p-6 sm:p-8">
					<div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
						<div>
							<h1 class="text-2xl font-semibold tracking-tight text-ink">Medios</h1>
							<p class="mt-1 text-sm text-ink-secondary">
								Tu contenido visual, listo para encontrar su momento ({mediaLibrary.length} archivos).
							</p>
						</div>
						{#if canAct}
							<button
								type="button"
								onclick={() => openCreateComposer()}
								class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover"
							>
								<Plus class="size-3.5" aria-hidden="true" />
								<span>Nueva publicación</span>
							</button>
						{/if}
					</div>

					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						{#each mediaLibrary as media (media.url)}
							<article class="flex flex-col justify-between overflow-hidden rounded-[22px] border border-border bg-canvas p-3.5">
								<div>
									<img
										src={media.url}
										alt={media.title}
										width="360"
										height="280"
										class="aspect-[4/3] w-full rounded-2xl object-cover"
									/>
									<div class="mt-3 flex items-center justify-between gap-2">
										<p class="truncate text-sm font-semibold text-ink">{media.title}</p>
									</div>
								</div>
								{#if canAct}
									<button
										type="button"
										onclick={() => openCreateComposer(undefined, media.url)}
										class="mt-3 inline-flex h-9 w-full items-center justify-center rounded-full border border-border bg-card text-xs font-medium text-ink transition-colors hover:bg-surface"
									>
										Crear publicación →
									</button>
								{/if}
							</article>
						{:else}
							<div class="col-span-full rounded-2xl border border-dashed border-border p-10 text-center">
								<ImageIcon class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
								<p class="mt-2 text-sm font-medium text-ink">Aún no hay medios en este workspace</p>
								<p class="mt-1 text-xs text-ink-secondary">
									Al agregar una imagen en «Crear publicación», aparecerá aquí lista para reutilizarse.
								</p>
							</div>
						{/each}
					</div>
				</div>
			{:else}
				<!-- Calendario (Frames 21, 22, 23) -->
				{#if contentFeedback}
					<p
						role={contentFeedback.ok ? 'status' : 'alert'}
						class="mb-3 rounded-xl px-3.5 py-2 text-xs font-medium {contentFeedback.ok
							? 'bg-mint-soft text-sage-ink'
							: 'bg-peach-soft text-amber-ink'}"
					>
						{contentFeedback.text}
					</p>
				{/if}
				<ContentCalendar
					orgSlug={data.org.slug}
					timezone={data.org.timezone}
					posts={data.posts}
					{canAct}
					initialDay={data.initialDay}
					focusDayKey={lastSavedDayKey}
					onCreatePost={(dayIso) => openCreateComposer(dayIso)}
					onEditPost={(post) => openEditComposer(post)}
					onOpenDrafts={() => goto(`/${data.org.slug}/content?tab=drafts`)}
				>
					{#snippet headerAction()}
						{#if data.zernioLive && canAct}
							<form
								method="POST"
								action="?/syncPosts"
								use:enhance={() => {
									syncingPosts = true;
									contentFeedback = null;
									return async ({ result }) => {
										syncingPosts = false;
										if (result.type === 'success') {
											const count =
												(result.data as { syncedCount?: number } | undefined)
													?.syncedCount ?? 0;
											contentFeedback = {
												ok: true,
												text:
													count > 0
														? `${count} publicaciones sincronizadas desde Zernio.`
														: 'Calendario al día con Zernio.'
											};
											await invalidateAll();
										} else if (result.type === 'failure') {
											contentFeedback = {
												ok: false,
												text:
													(result.data as { error?: string } | undefined)?.error ??
													'No se pudo sincronizar con Zernio.'
											};
										}
									};
								}}
							>
								<button
									type="submit"
									disabled={syncingPosts}
									class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
								>
									<RefreshCw
										class="size-3.5 {syncingPosts ? 'animate-spin' : ''}"
										aria-hidden="true"
									/>
									<span>{syncingPosts ? 'Sincronizando...' : 'Sincronizar'}</span>
								</button>
							</form>
						{/if}
					{/snippet}
				</ContentCalendar>
			{/if}
		</div>
	</div>
{/if}
