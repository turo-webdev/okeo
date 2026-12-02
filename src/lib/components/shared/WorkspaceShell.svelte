<script lang="ts">
	import type { Snippet } from 'svelte';
	import { navigating, page } from '$app/state';
	import { clearWorkspaceCache } from '$lib/client/workspace-cache';
	import BrandLogo from './BrandLogo.svelte';
	import PopupMenu from '$lib/components/ui/PopupMenu.svelte';
	import type { Organization, OrgRole, Profile } from '$lib/types/domain';
	import { formatRoleLabel } from '$lib/utils/format';
	import { Check, Plus, Bot, Settings, LogOut, ArrowLeft } from 'lucide-svelte';

	interface Props {
		currentOrg: Organization;
		organizations: Array<Organization & { role: OrgRole }>;
		user: Profile;
		effectiveRole: OrgRole;
		unreadBadge?: number;
		children: Snippet;
	}

	let {
		currentOrg,
		organizations,
		user,
		effectiveRole,
		unreadBadge = 0,
		children
	}: Props = $props();

	let pendingPathname = $derived(navigating.to?.url.pathname ?? null);
	let pathname = $derived(pendingPathname ?? page.url.pathname);
	let currentSearch = $derived(page.url.searchParams);
	let isNavigating = $derived(Boolean(navigating.to));
	let base = $derived(`/${currentOrg.slug}`);
	let firstName = $derived(user.full_name?.trim().split(/\s+/)[0] || 'equipo');

	let section = $derived.by<'crm' | 'content' | 'ads' | 'ai' | 'settings'>(() => {
		if (pathname.startsWith(`${base}/content`)) return 'content';
		if (pathname.startsWith(`${base}/ads`)) return 'ads';
		if (pathname.startsWith(`${base}/ai`) || pathname.startsWith(`${base}/assistant`)) return 'ai';
		if (pathname.startsWith(`${base}/settings`)) return 'settings';
		return 'crm';
	});

	function isPath(prefix: string): boolean {
		return pathname === `${base}${prefix}` || pathname.startsWith(`${base}${prefix}/`);
	}
</script>

<div class="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
	{#if isNavigating}
		<div
			aria-hidden="true"
			class="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-accent-soft"
		>
			<div class="nav-progress-bar h-full w-1/3 bg-accent"></div>
		</div>
	{/if}

	<!-- Top Floating Header (MiniPM) -->
	<header
		class="sticky top-0 z-30 shrink-0 bg-canvas/90 px-4 py-3 backdrop-blur-md sm:px-6 lg:py-4"
	>
		<div class="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
			<!-- Left: Brand mark + workspace hint -->
			<div class="flex min-w-0 items-center gap-3">
				<a
					href="{base}/crm/inbox"
					class="inline-flex shrink-0 items-center rounded-xl py-1 focus-visible:rounded-xl"
					aria-label="Ir al Inbox de {currentOrg.name}"
				>
					<BrandLogo size="md" />
				</a>
				<span
					class="hidden truncate rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-ink-secondary xl:inline-flex"
				>
					{currentOrg.name}
				</span>
			</div>

			<!-- Center: Contextual frosted pill -->
			<nav
				aria-label="Subnavegación de sección"
				class="hidden items-center gap-1 rounded-full p-1 okeo-glass-pill md:inline-flex"
			>
				{#if section === 'crm'}
					<a
						href="{base}/crm/inbox"
						class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] transition-colors {isPath('/crm/inbox')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						<span>Inbox</span>
						{#if unreadBadge > 0}
							<span
								class="inline-flex min-w-4.5 items-center justify-center rounded-full bg-accent px-1.5 py-0.2 text-[10px] font-semibold text-white"
							>
								{unreadBadge}
							</span>
						{/if}
					</a>
					<a
						href="{base}/crm/pipeline"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {isPath('/crm/pipeline')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Pipeline
					</a>
					<a
						href="{base}/crm/contacts"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {isPath('/crm/contacts')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Contactos
					</a>
				{:else if section === 'content'}
					{@const contentTab = currentSearch.get('tab') || 'calendar'}
					<a
						href="{base}/content?tab=calendar"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {contentTab === 'calendar'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Calendario
					</a>
					<a
						href="{base}/content?tab=drafts"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {contentTab === 'drafts'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Borradores
					</a>
					<a
						href="{base}/content?tab=media"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {contentTab === 'media'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Medios
					</a>
				{:else if section === 'ads'}
					{@const adsTab = currentSearch.get('tab') || 'campaigns'}
					<a
						href="{base}/ads?tab=campaigns"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {adsTab === 'campaigns'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Campañas
					</a>
					<a
						href="{base}/ads?tab=results"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {adsTab === 'results'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Resultados
					</a>
				{:else}
					<a
						href="{base}/crm/inbox"
						class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink-secondary transition-colors hover:text-ink"
					>
						<ArrowLeft class="size-3.5" aria-hidden="true" />
						<span>Inbox</span>
						{#if unreadBadge > 0}
							<span
								class="inline-flex min-w-4.5 items-center justify-center rounded-full bg-accent px-1.5 py-0.2 text-[10px] font-semibold text-white"
							>
								{unreadBadge}
							</span>
						{/if}
					</a>
					<a
						href="{base}/ai"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {section === 'ai'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Asistente IA
					</a>
					<a
						href="{base}/settings"
						class="rounded-full px-4 py-1.5 text-[13px] transition-colors {section === 'settings'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary hover:text-ink'}"
					>
						Ajustes
					</a>
				{/if}
			</nav>

			<!-- Right: Greeting + Gear menu (Asistente IA, Ajustes, Workspace switcher, Logout) -->
			<div class="flex shrink-0 items-center gap-2.5">
				<span class="hidden text-sm font-medium text-ink-secondary sm:inline">
					Hola, {firstName}
				</span>
				<PopupMenu
					label="Configuración y cuenta"
					menuLabel="Menú de configuración, asistente y espacios"
					align="end"
					hideChevron={true}
					srOnlyLabel={true}
					triggerClass="size-9 justify-center rounded-full border border-border bg-card shadow-xs hover:bg-surface"
					popoverClass="min-w-[260px] p-2"
				>
					{#snippet leading()}
						{#if user.avatar_url}
							<img
								src={user.avatar_url}
								alt={user.full_name}
								width="28"
								height="28"
								class="size-7 rounded-full object-cover"
							/>
						{:else}
							<img
								src="/product/icons/settings-22-muted.svg"
								alt=""
								width="20"
								height="20"
								aria-hidden="true"
							/>
						{/if}
					{/snippet}
					{#snippet children({ close })}
						<div class="flex items-center gap-2.5 px-2.5 py-2">
							{#if user.avatar_url}
								<img
									src={user.avatar_url}
									alt={user.full_name}
									width="32"
									height="32"
									class="size-8 shrink-0 rounded-full border border-border object-cover"
								/>
							{:else}
								<span
									class="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-ink"
								>
									{user.initials}
								</span>
							{/if}
							<div class="min-w-0">
								<p class="truncate text-sm font-semibold text-ink">{user.full_name}</p>
								<p class="truncate text-xs text-ink-secondary">
									{currentOrg.name} · {formatRoleLabel(effectiveRole)}
								</p>
							</div>
						</div>
						<hr class="my-1 border-border" />

						<a
							href="{base}/settings?panel=perfil"
							onclick={close}
							class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-ink transition-colors hover:bg-surface"
						>
							<span class="inline-flex size-4 items-center justify-center text-xs font-semibold text-ink-secondary">
								{user.initials.slice(0, 1)}
							</span>
							<span>Mi perfil</span>
						</a>

						<a
							href="{base}/ai"
							onclick={close}
							class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors {section === 'ai'
								? 'bg-accent-soft font-medium text-ink'
								: 'text-ink hover:bg-surface'}"
						>
							<Bot class="size-4 text-ink-secondary" aria-hidden="true" />
							<span>Asistente IA</span>
						</a>
						<a
							href="{base}/settings"
							onclick={close}
							class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors {section === 'settings'
								? 'bg-accent-soft font-medium text-ink'
								: 'text-ink hover:bg-surface'}"
						>
							<Settings class="size-4 text-ink-secondary" aria-hidden="true" />
							<span>Ajustes del workspace</span>
						</a>

						<hr class="my-1.5 border-border" />
						<div class="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-muted">
							Espacios de trabajo
						</div>
						{#each organizations as org (org.id)}
							<a
								href="/{org.slug}/crm/inbox"
								onclick={close}
								class="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-surface {org.id === currentOrg.id
									? 'bg-surface font-medium text-ink'
									: 'text-ink-secondary'}"
							>
								<span class="truncate">{org.name}</span>
								{#if org.id === currentOrg.id}
									<Check class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
								{/if}
							</a>
						{/each}
						<a
							href="/onboarding"
							onclick={close}
							class="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm text-ink hover:bg-surface"
						>
							<Plus class="size-3.5 text-ink-muted" aria-hidden="true" />
							<span>Nuevo workspace</span>
						</a>

						<hr class="my-1.5 border-border" />
						<form method="POST" action="/logout">
							<button
								type="submit"
								onclick={() => {
									clearWorkspaceCache();
									close();
								}}
								class="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm text-ink-secondary hover:bg-surface hover:text-ink"
							>
								<LogOut class="size-4" aria-hidden="true" />
								<span>Cerrar sesión</span>
							</button>
						</form>
					{/snippet}
				</PopupMenu>
			</div>
		</div>

		<!-- Mobile contextual pill (< md) -->
		<nav
			aria-label="Subnavegación móvil"
			class="mt-2.5 flex items-center justify-center md:hidden"
		>
			<div class="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 okeo-glass-pill">
				{#if section === 'crm'}
					<a
						href="{base}/crm/inbox"
						class="inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1 text-xs transition-colors {isPath('/crm/inbox')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						<span>Inbox</span>
						{#if unreadBadge > 0}
							<span class="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
								{unreadBadge}
							</span>
						{/if}
					</a>
					<a
						href="{base}/crm/pipeline"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs transition-colors {isPath('/crm/pipeline')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Pipeline
					</a>
					<a
						href="{base}/crm/contacts"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs transition-colors {isPath('/crm/contacts')
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Contactos
					</a>
				{:else if section === 'content'}
					{@const contentTab = currentSearch.get('tab') || 'calendar'}
					<a
						href="{base}/content?tab=calendar"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {contentTab === 'calendar'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Calendario
					</a>
					<a
						href="{base}/content?tab=drafts"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {contentTab === 'drafts'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Borradores
					</a>
					<a
						href="{base}/content?tab=media"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {contentTab === 'media'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Medios
					</a>
				{:else if section === 'ads'}
					{@const adsTab = currentSearch.get('tab') || 'campaigns'}
					<a
						href="{base}/ads?tab=campaigns"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {adsTab === 'campaigns'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Campañas
					</a>
					<a
						href="{base}/ads?tab=results"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {adsTab === 'results'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Resultados
					</a>
				{:else}
					<a
						href="{base}/crm/inbox"
						class="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs text-ink-secondary"
					>
						<span>← Inbox</span>
						{#if unreadBadge > 0}
							<span class="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
								{unreadBadge}
							</span>
						{/if}
					</a>
					<a
						href="{base}/ai"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {section === 'ai'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Asistente IA
					</a>
					<a
						href="{base}/settings"
						class="shrink-0 rounded-full px-3.5 py-1 text-xs {section === 'settings'
							? 'bg-accent-soft font-medium text-ink'
							: 'text-ink-secondary'}"
					>
						Ajustes
					</a>
				{/if}
			</div>
		</nav>
	</header>

	<!-- Main content with bottom safe area for floating dock -->
	<main class="okeo-dock-safe-area flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
		{@render children()}
	</main>

	<!-- Floating Bottom Dock (CRM | Content | Ads) -->
	<nav
		aria-label="Módulos de Okeo"
		class="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5 okeo-glass-pill"
	>
		<a
			href="{base}/crm/inbox"
			class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] transition-colors {section === 'crm'
				? 'bg-accent-soft font-semibold text-ink'
				: 'font-medium text-ink-secondary hover:text-ink'}"
		>
			<img
				src={section === 'crm'
					? '/product/icons/inbox-22-active.svg'
					: '/product/icons/inbox-22-white.svg'}
				alt=""
				width="20"
				height="20"
				aria-hidden="true"
			/>
			<span>CRM</span>
			{#if unreadBadge > 0}
				<span
					class="inline-flex min-w-4.5 items-center justify-center rounded-full bg-accent px-1.5 py-0.2 text-[10px] font-semibold text-white"
				>
					{unreadBadge}
				</span>
			{/if}
		</a>
		<a
			href="{base}/content"
			class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] transition-colors {section === 'content'
				? 'bg-accent-soft font-semibold text-ink'
				: 'font-medium text-ink-secondary hover:text-ink'}"
		>
			<img
				src={section === 'content'
					? '/product/icons/calendar-22-active.svg'
					: '/product/icons/calendar-22-white.svg'}
				alt=""
				width="20"
				height="20"
				aria-hidden="true"
			/>
			<span>Content</span>
		</a>
		<a
			href="{base}/ads"
			class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] transition-colors {section === 'ads'
				? 'bg-accent-soft font-semibold text-ink'
				: 'font-medium text-ink-secondary hover:text-ink'}"
		>
			<img
				src={section === 'ads'
					? '/product/icons/ads-22-active.svg'
					: '/product/icons/ads-22-other.svg'}
				alt=""
				width="20"
				height="20"
				aria-hidden="true"
			/>
			<span>Ads</span>
		</a>
	</nav>
</div>
