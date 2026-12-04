<script lang="ts">
	import InboxPager from './InboxPager.svelte';
	import type { Snippet } from 'svelte';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import EmptyState from '$lib/components/shared/EmptyState.svelte';
	import PopupMenu from '$lib/components/ui/PopupMenu.svelte';
	import type { AdCampaign, Contact, Platform } from '$lib/types/domain';
	import type { InboxConversationItem } from '$lib/types/workspace-views';
	import { formatPlatformLabel } from '$lib/utils/format';
	import { Check, X } from 'lucide-svelte';
	import type { InboxViewFilter } from './inbox-types';

	interface Props {
		offset?: number;
		hasMore?: boolean;
		onPageChange?: (offset: number) => void;
		orgSlug: string;
		canManage: boolean;
		mobileThreadOpen: boolean;
		hasActiveChannels: boolean;
		totalConversationsCount: number;
		filteredConversations: InboxConversationItem[];
		activeConvId: string | null;
		contactsById: Map<string, Contact>;
		campaignsById: Map<string, AdCampaign>;
		adFilterId: string | null;
		refreshingInbox: boolean;
		viewFilter?: InboxViewFilter;
		channelFilter?: 'all' | Platform;
		searchQuery?: string;
		headerSwitcher: Snippet;
		onSelectConversation: (id: string) => void;
		onPrefetchConversation?: (id: string) => void;
		onClearAdFilter: () => void;
		onRefreshInbox: () => void;
	}

	let {
		offset = 0,
		hasMore = false,
		onPageChange = () => {},
		orgSlug,
		canManage,
		mobileThreadOpen,
		hasActiveChannels,
		totalConversationsCount,
		filteredConversations,
		activeConvId,
		contactsById,
		campaignsById,
		adFilterId,
		refreshingInbox,
		viewFilter = $bindable<InboxViewFilter>('pending'),
		channelFilter = $bindable<'all' | Platform>('all'),
		searchQuery = $bindable(''),
		headerSwitcher,
		onSelectConversation,
		onPrefetchConversation,
		onClearAdFilter,
		onRefreshInbox
	}: Props = $props();

	let searchOpen = $state(false);
	let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
	function cancelPrefetch() { clearTimeout(prefetchTimer); }
	function schedulePrefetch(id: string) {
		cancelPrefetch();
		prefetchTimer = setTimeout(() => onPrefetchConversation?.(id), 120);
	}
	$effect(() => () => cancelPrefetch());

	let viewFilterLabel = $derived.by(() => {
		switch (viewFilter) {
			case 'pending':
				return 'Pendientes';
			case 'needs_reply':
				return 'Necesitan respuesta';
			case 'mine':
				return 'Míos';
			case 'all':
				return 'Todos';
		}
	});
</script>

<section
	aria-label="Lista de conversaciones"
	class="flex w-full min-w-0 shrink-0 flex-col overflow-hidden rounded-[24px] border border-border bg-card lg:w-[324px] {mobileThreadOpen
		? 'hidden lg:flex'
		: 'flex'}"
>
	<div class="px-5 pt-5 pb-3">
		{@render headerSwitcher()}

		<div class="mt-3 flex items-center justify-between gap-2">
			<div class="flex items-baseline gap-2">
				<h1 class="text-lg font-semibold tracking-tight text-ink">Conversaciones</h1>
				<span class="text-xs text-ink-muted">{filteredConversations.length}</span>
			</div>
			<button
				type="button"
				onclick={() => (searchOpen = !searchOpen)}
				aria-label="Buscar conversaciones"
				aria-expanded={searchOpen}
				class="rounded-full p-1.5 text-ink-secondary hover:bg-surface hover:text-ink"
			>
				<img
					src="/product/icons/search-20-muted.svg"
					alt=""
					width="18"
					height="18"
					aria-hidden="true"
				/>
			</button>
		</div>

		{#if searchOpen}
			<search class="mt-2.5">
				<label for="inbox-search" class="visually-hidden">Buscar conversación</label>
				<input
					id="inbox-search"
					maxlength="120"
					type="search"
					bind:value={searchQuery}
					placeholder="Buscar por nombre o mensaje..."
					class="h-9 w-full rounded-full border border-border bg-surface px-3.5 text-xs placeholder:text-ink-muted focus:outline-none"
				/>
			</search>
		{/if}

		<div class="mt-2 flex flex-wrap items-center gap-1.5">
			<PopupMenu
				label={viewFilterLabel}
				menuLabel="Filtrar conversaciones"
				triggerClass="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink hover:bg-surface/80"
			>
				{#snippet children({ close })}
					{#each [{ id: 'pending', title: 'Pendientes', desc: 'Abiertas por atender' }, { id: 'needs_reply', title: 'Necesitan respuesta', desc: 'Esperan una respuesta del equipo' }, { id: 'mine', title: 'Míos', desc: 'Asignadas a ti' }, { id: 'all', title: 'Todos', desc: 'Abiertas y resueltas' }] as opt (opt.id)}
						<button
							type="button"
							onclick={() => {
								viewFilter = opt.id as InboxViewFilter;
								close();
							}}
							class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-surface {viewFilter ===
							opt.id
								? 'bg-accent-soft/65'
								: ''}"
						>
							<span>
								<span class="block text-sm font-medium text-ink">{opt.title}</span>
								<span class="block text-[11px] text-ink-muted">{opt.desc}</span>
							</span>
							{#if viewFilter === opt.id}
								<Check class="size-3.5 text-accent" aria-hidden="true" />
							{/if}
						</button>
					{/each}
				{/snippet}
			</PopupMenu>

			<PopupMenu
				label={channelFilter === 'all' ? 'Todos los canales' : formatPlatformLabel(channelFilter)}
				menuLabel="Filtrar por canal"
				triggerClass="rounded-full px-2.5 py-1 text-xs text-ink-secondary hover:bg-surface"
			>
				{#snippet children({ close })}
					{#each [{ id: 'all', label: 'Todos los canales' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'instagram', label: 'Instagram' }, { id: 'facebook', label: 'Messenger' }] as ch (ch.id)}
						<button
							type="button"
							onclick={() => {
								channelFilter = ch.id as 'all' | Platform;
								close();
							}}
							class="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-sm hover:bg-surface"
						>
							<span>{ch.label}</span>
							{#if channelFilter === ch.id}
								<Check class="size-3.5 text-accent" aria-hidden="true" />
							{/if}
						</button>
					{/each}
				{/snippet}
			</PopupMenu>
		</div>

		{#if adFilterId}
			{@const filteredAd = campaignsById.get(adFilterId)}
			<div
				class="mt-2.5 flex items-center justify-between gap-2 rounded-full bg-accent-soft px-3 py-1.5 text-xs"
			>
				<span class="min-w-0 truncate font-medium text-accent-ink">
					Anuncio: {filteredAd?.name ?? adFilterId}
				</span>
				<button
					type="button"
					onclick={onClearAdFilter}
					aria-label="Quitar filtro de anuncio"
					class="shrink-0 rounded-full p-0.5 text-accent-ink hover:bg-card"
				>
					<X class="size-3.5" aria-hidden="true" />
				</button>
			</div>
		{/if}
	</div>

	<div class="flex-1 overflow-y-auto px-3 pb-4">
		{#if !hasActiveChannels}
			<div class="p-3">
				<EmptyState
					title="Conecta tu primer canal."
					description="Tus conversaciones aparecerán aquí. Empieza con la red que más uses."
					actionLabel={canManage ? 'Conectar un canal' : undefined}
					actionHref="/{orgSlug}/settings?panel=canales"
				/>
			</div>
		{:else if totalConversationsCount === 0}
			<div class="p-3">
				<EmptyState
					title="Tu bandeja está lista."
					description="Envía un mensaje de prueba a tu cuenta. Lo verás aquí cuando llegue."
					actionLabel={refreshingInbox ? 'Actualizando...' : 'Actualizar Inbox'}
					onAction={onRefreshInbox}
					secondaryLabel="Revisar canales"
					secondaryHref="/{orgSlug}/settings?panel=canales"
				/>
			</div>
		{:else if filteredConversations.length === 0}
			<div class="p-3">
				<EmptyState
					title={searchQuery ? 'No encontramos coincidencias.' : 'Todo al día.'}
					description={searchQuery
						? 'Prueba otro nombre, empresa o quita los filtros activos.'
						: 'No hay conversaciones pendientes. Te avisaremos cuando llegue una nueva.'}
					actionLabel={searchQuery || adFilterId
						? 'Limpiar filtros'
						: 'Ver todas las conversaciones'}
					onAction={() => {
						searchQuery = '';
						channelFilter = 'all';
						viewFilter = 'all';
						if (adFilterId) onClearAdFilter();
					}}
				/>
			</div>
		{:else}
			<ul class="min-w-0 space-y-1">
				{#each filteredConversations as conv (conv.id)}
					{@const contact = contactsById.get(conv.contact_id)}
					{@const selected = activeConvId === conv.id}
					<li class="min-w-0">
						<button
							type="button"
							onclick={() => { cancelPrefetch(); onSelectConversation(conv.id); }}
							onpointerenter={(event) => { if (event.pointerType === 'mouse') schedulePrefetch(conv.id); }}
							onpointerleave={cancelPrefetch}
							onfocus={() => schedulePrefetch(conv.id)}
							onblur={cancelPrefetch}
							class="flex w-full min-w-0 flex-col rounded-2xl px-3.5 py-3 text-left transition-colors {selected
								? 'bg-accent-soft/75'
								: 'hover:bg-surface'}"
						>
							<div class="flex w-full min-w-0 items-center justify-between gap-2">
								<span class="min-w-0 flex-1 truncate text-sm font-medium text-ink">
									{contact?.name ?? 'Contacto'}
								</span>
								<span class="shrink-0 text-[11px] text-ink-muted">{conv.display_time}</span>
							</div>
							<p class="mt-0.5 w-full truncate text-xs text-ink-secondary">
								{conv.last_message_preview}
							</p>
							<div class="mt-1.5 flex w-full min-w-0 items-center justify-between gap-2">
								<span
									class="inline-flex items-center gap-1.5 text-[11px] {conv.needs_reply
										? 'font-medium text-amber-ink'
										: 'text-ink-muted'}"
								>
									<ChannelIcon platform={conv.platform} class="size-3" />
									<span>
										{conv.needs_reply ? 'Necesita respuesta' : formatPlatformLabel(conv.platform)}
									</span>
								</span>
								{#if conv.unread_count > 0}
									<span class="size-2 rounded-full bg-accent" aria-label="Sin leer"></span>
								{/if}
							</div>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
	<InboxPager {offset} {hasMore} onChange={onPageChange} />
</section>
