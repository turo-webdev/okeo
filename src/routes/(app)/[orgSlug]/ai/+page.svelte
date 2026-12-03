<script lang="ts">
	import { enhance } from '$app/forms';
	import { postFormAction } from '$lib/client/form-action';
	import { markWorkspaceViewsStale, patchWorkspaceAiMode } from '$lib/client/workspace-cache';
	import AiAddKnowledgePanel from '$lib/components/ai/AiAddKnowledgePanel.svelte';
	import AiAdsStrategistPanel from '$lib/components/ai/AiAdsStrategistPanel.svelte';
	import AiCommentAutomationsPanel from '$lib/components/ai/AiCommentAutomationsPanel.svelte';
	import AiCommunityPanel from '$lib/components/ai/AiCommunityPanel.svelte';
	import AiCopywriterPanel from '$lib/components/ai/AiCopywriterPanel.svelte';
	import AiEditKnowledgePanel from '$lib/components/ai/AiEditKnowledgePanel.svelte';
	import AiEventsPanel from '$lib/components/ai/AiEventsPanel.svelte';
	import AiPipelineRulesPanel from '$lib/components/ai/AiPipelineRulesPanel.svelte';
	import AiPreferencesPanel from '$lib/components/ai/AiPreferencesPanel.svelte';
	import AiRoiLazyPanel from '$lib/components/ai/AiRoiLazyPanel.svelte';
	import AiTestAssistantPanel from '$lib/components/ai/AiTestAssistantPanel.svelte';
	import { formatEventWindow, getEventStatusBadge } from '$lib/components/ai/events-format';
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';
	import {
		hasMinRole,
		resolveAiMode,
		type AiMode,
		type KnowledgeDocument
	} from '$lib/types/domain';
	import {
		FileText,
		MessageSquare,
		Link2,
		ChevronRight,
		ChevronDown,
		AlertTriangle,
		Pencil,
		CalendarClock
	} from 'lucide-svelte';

	let { data, form } = $props();

	type PanelKind =
		| ''
		| 'prueba'
		| 'conocimiento'
		| 'editar_conocimiento'
		| 'eventos'
		| 'preferencias'
		| 'comunidad'
		| 'copywriter'
		| 'ads'
		| 'reglas';
	let activePanel = $state<PanelKind>('');
	let showAllSources = $state(false);
	let errorDocModal = $state<KnowledgeDocument | null>(null);
	let editingDoc = $state<KnowledgeDocument | null>(null);
	let kbType = $state<'faq' | 'file' | 'url' | 'text'>('faq');

	function openEditDoc(doc: KnowledgeDocument) {
		editingDoc = doc;
		activePanel = 'editar_conocimiento';
	}

	function closeEditDoc() {
		editingDoc = null;
		if (activePanel === 'editar_conocimiento') {
			activePanel = '';
		}
	}

	let lastAppliedInitialPanel = '';
	$effect(() => {
		const p = data.denied ? '' : data.initialPanel;
		if (p === lastAppliedInitialPanel) return;
		lastAppliedInitialPanel = p;
		if (
			p === 'prueba' ||
			p === 'conocimiento' ||
			p === 'eventos' ||
			p === 'preferencias' ||
			p === 'comunidad' ||
			p === 'copywriter' ||
			p === 'ads' ||
			p === 'reglas'
		) {
			activePanel = p;
		}
	});

	let canManage = $derived(!data.denied && hasMinRole(data.effectiveRole, 'admin'));

	// Modo Copiloto / Automático / Pausado optimista (0 ms)
	let optimisticMode = $state<AiMode | null>(null);
	let modeError = $state('');
	let modeSeq = 0;
	let activeOrgId = '';
	let savedMode = $derived<AiMode>(data.denied ? 'copilot' : resolveAiMode(data.aiSettings));
	let activeAiMode = $derived<AiMode>(optimisticMode ?? savedMode);

	$effect(() => {
		if (!data.denied && optimisticMode !== null && savedMode === optimisticMode) {
			optimisticMode = null;
		}
	});

	$effect(() => {
		const orgId = data.denied ? '' : data.org.id;
		if (orgId && orgId !== activeOrgId) {
			activeOrgId = orgId;
			optimisticMode = null;
			modeError = '';
			closeEditDoc();
		}
	});

	async function setAiMode(nextMode: AiMode) {
		if (data.denied || !canManage || activeAiMode === nextMode) return;
		const orgId = data.org.id;
		const orgSlug = data.org.slug;
		const fallback = savedMode;
		const seq = ++modeSeq;

		optimisticMode = nextMode;
		modeError = '';
		patchWorkspaceAiMode(orgSlug, nextMode);

		const fd = new FormData();
		fd.set('organizationId', orgId);
		fd.set('mode', nextMode);

		try {
			const result = await postFormAction(`/${orgSlug}/ai?/updateMode`, fd);
			if (seq !== modeSeq) return;
			if (!result.ok) {
				throw new Error('Mode update failed');
			}
		} catch {
			if (seq !== modeSeq) return;
			optimisticMode = null;
			patchWorkspaceAiMode(orgSlug, fallback);
			modeError = 'No se pudo cambiar el modo. Se revirtió el cambio.';
			markWorkspaceViewsStale(orgSlug, ['ai']);
		}
	}

	function togglePruebaPanel() {
		activePanel = activePanel === 'prueba' ? '' : 'prueba';
	}
</script>

<svelte:head>
	<title>Asistente · {data.denied ? 'okeo' : data.org.name}</title>
</svelte:head>

{#if !data.denied}
	{@const visibleDocs = showAllSources
		? data.knowledgeDocuments
		: data.knowledgeDocuments.slice(0, 3)}
	<div
		class="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 overflow-hidden px-4 pt-2 pb-4 sm:px-6"
	>
		<div
			class="flex-1 overflow-y-auto rounded-[24px] border border-border bg-card px-5 pt-7 pb-12 sm:px-9"
		>
			<div class="mx-auto max-w-2xl">
				<header class="flex flex-wrap items-start justify-between gap-4">
					<div>
						<h1 class="text-[26px] font-semibold tracking-tight text-ink">Asistente IA</h1>
						<p class="mt-1 text-sm text-ink-secondary">
							Usa tu base de conocimiento para proponer borradores o responder en automático.
						</p>
					</div>

					<button
						type="button"
						onclick={togglePruebaPanel}
						class="h-10 rounded-full bg-cta px-5 text-sm font-medium text-white transition-colors hover:bg-cta-hover"
					>
						Probar asistente
					</button>
				</header>

				<!-- Tu Equipo IA: Kindred, Pebble, Nook, Reach (pool unificado) -->
				<section class="mt-8">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h2 class="text-sm font-semibold text-ink">Tu Equipo IA</h2>
						<span class="rounded-full bg-surface px-2.5 py-0.5 text-[11px] text-ink-secondary">
							Pool mensual unificado de respuestas IA
						</span>
					</div>
					<div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<button
							type="button"
							onclick={() => (activePanel = 'preferencias')}
							class="flex flex-col justify-between rounded-2xl border border-border bg-canvas p-4 text-left transition-colors hover:bg-surface/70"
						>
							<div class="flex items-center gap-3">
								<img
									src="/landing/characters/kindred.webp"
									alt="Kindred"
									width="40"
									height="40"
									class="size-10 shrink-0 rounded-xl object-contain"
								/>
								<div class="min-w-0">
									<p class="text-sm font-semibold text-ink">Kindred</p>
									<p class="truncate text-[11px] text-ink-secondary">Ventas y DMs</p>
								</div>
							</div>
							<div class="mt-3 flex items-center justify-between text-[11px]">
								<span
									class="rounded-full px-2 py-0.5 font-medium {activeAiMode === 'auto'
										? 'bg-sage-soft text-sage-ink'
										: 'bg-surface text-ink-secondary'}"
								>
									{activeAiMode === 'auto'
										? 'Automático'
										: activeAiMode === 'copilot'
											? 'Copiloto'
											: 'Pausado'}
								</span>
								<span class="text-accent-ink">Configurar →</span>
							</div>
						</button>

						<button
							type="button"
							onclick={() => (activePanel = 'comunidad')}
							class="flex flex-col justify-between rounded-2xl border border-border bg-canvas p-4 text-left transition-colors hover:bg-surface/70"
						>
							<div class="flex items-center gap-3">
								<img
									src="/landing/characters/pebble.webp"
									alt="Pebble"
									width="40"
									height="40"
									class="size-10 shrink-0 rounded-xl object-contain"
								/>
								<div class="min-w-0">
									<p class="text-sm font-semibold text-ink">Pebble</p>
									<p class="truncate text-[11px] text-ink-secondary">Community &amp; Reviews</p>
								</div>
							</div>
							<div class="mt-3 flex items-center justify-between text-[11px]">
								<span
									class="rounded-full px-2 py-0.5 font-medium {(data.aiSettings.comment_ai_mode ??
										'copilot') === 'auto'
										? 'bg-sage-soft text-sage-ink'
										: 'bg-surface text-ink-secondary'}"
								>
									{(data.aiSettings.comment_ai_mode ?? 'copilot') === 'auto'
										? 'Automático'
										: (data.aiSettings.comment_ai_mode ?? 'copilot') === 'copilot'
											? 'Copiloto'
											: 'Apagado'}
								</span>
								<span class="text-accent-ink">Configurar →</span>
							</div>
						</button>

						<button
							type="button"
							onclick={() => (activePanel = 'copywriter')}
							class="flex flex-col justify-between rounded-2xl border border-border bg-canvas p-4 text-left transition-colors hover:bg-surface/70"
						>
							<div class="flex items-center gap-3">
								<img
									src="/landing/characters/nook.webp"
									alt="Nook"
									width="40"
									height="40"
									class="size-10 shrink-0 rounded-xl object-contain"
								/>
								<div class="min-w-0">
									<p class="text-sm font-semibold text-ink">Nook</p>
									<p class="truncate text-[11px] text-ink-secondary">Copywriter en Content</p>
								</div>
							</div>
							<div class="mt-3 flex items-center justify-between text-[11px]">
								<span class="rounded-full bg-surface px-2 py-0.5 font-medium text-ink-secondary">
									Listo en Content
								</span>
								<span class="text-accent-ink">Estilo →</span>
							</div>
						</button>

						<button
							type="button"
							onclick={() => (activePanel = 'ads')}
							class="flex flex-col justify-between rounded-2xl border border-border bg-canvas p-4 text-left transition-colors hover:bg-surface/70"
						>
							<div class="flex items-center gap-3">
								<img
									src="/landing/characters/reach.webp"
									alt="Reach"
									width="40"
									height="40"
									class="size-10 shrink-0 rounded-xl object-contain"
								/>
								<div class="min-w-0">
									<p class="text-sm font-semibold text-ink">Reach</p>
									<p class="truncate text-[11px] text-ink-secondary">Ads y ROAS</p>
								</div>
							</div>
							<div class="mt-3 flex items-center justify-between text-[11px]">
								<span class="rounded-full bg-surface px-2 py-0.5 font-medium text-ink-secondary">
									Listo en Ads
								</span>
								<span class="text-accent-ink">Estrategia →</span>
							</div>
						</button>
					</div>
				</section>

				<!-- 3 modos: Copiloto / Automático / Pausado (Frame 50) -->
				<section class="mt-8">
					<h2 class="text-sm font-semibold text-ink">Modo de operación</h2>
					<div
						role="radiogroup"
						aria-label="Modo del asistente IA"
						class="mt-3 grid gap-3 sm:grid-cols-3"
					>
						{#each [{ id: 'copilot', title: 'Copiloto', desc: 'Sugiere borradores en Inbox; tú revisas y envías.' }, { id: 'auto', title: 'Automático', desc: 'Responde mensajes entrantes con tu conocimiento.' }, { id: 'paused', title: 'Pausado', desc: 'No redacta ni envía respuestas automáticas.' }] as modeOpt (modeOpt.id)}
							{@const selected = activeAiMode === modeOpt.id}
							<button
								type="button"
								role="radio"
								aria-checked={selected}
								disabled={!canManage}
								onclick={() => void setAiMode(modeOpt.id as AiMode)}
								class="flex flex-col items-start rounded-2xl border p-4 text-left transition-all disabled:opacity-60 {selected
									? 'border-accent bg-accent-soft/45 ring-1 ring-accent/30'
									: 'border-border bg-canvas hover:bg-surface/65'}"
							>
								<div class="flex w-full items-center justify-between gap-2">
									<span class="text-sm font-semibold text-ink">{modeOpt.title}</span>
									<span
										class="size-4 rounded-full border-2 flex items-center justify-center {selected
											? 'border-accent'
											: 'border-border-strong'}"
									>
										{#if selected}
											<span class="size-2 rounded-full bg-accent"></span>
										{/if}
									</span>
								</div>
								<span class="mt-1.5 text-xs leading-relaxed text-ink-secondary">
									{modeOpt.desc}
								</span>
							</button>
						{/each}
					</div>
					{#if modeError}
						<p role="alert" class="mt-2 text-xs text-amber-ink">{modeError}</p>
					{/if}
				</section>

				<!-- Conocimiento -->
				<section class="mt-10">
					<div class="flex items-center justify-between">
						<h2 class="text-sm font-semibold text-ink">Conocimiento</h2>
						{#if canManage}
							<button
								type="button"
								onclick={() => {
									closeEditDoc();
									activePanel = 'conocimiento';
								}}
								class="text-xs font-medium text-ink-secondary hover:text-ink"
							>
								Añadir
							</button>
						{/if}
					</div>

					{#if data.knowledgeDocuments.length === 0}
						<div
							class="mt-3 rounded-xl border border-dashed border-border p-4 text-xs text-ink-muted"
						>
							Aún no hay fuentes cargadas. {canManage
								? 'Usa «Añadir» para cargar información de tu negocio.'
								: 'Un administrador puede agregar fuentes aquí.'}
						</div>
					{:else}
						<ul class="mt-3 divide-y divide-border border-b border-border">
							{#each visibleDocs as doc (doc.id)}
								{@const isSelected =
									activePanel === 'editar_conocimiento' && editingDoc?.id === doc.id}
								<li
									class="flex items-center justify-between gap-3 py-3 {isSelected
										? '-mx-2 rounded-lg bg-accent-soft/55 px-2'
										: ''}"
								>
									<button
										type="button"
										onclick={() => openEditDoc(doc)}
										class="group flex min-w-0 flex-1 items-start gap-3 py-1 text-left"
									>
										{#if doc.source_type === 'faq'}
											<MessageSquare
												class="mt-0.5 size-4 shrink-0 text-ink-muted group-hover:text-accent-ink"
												aria-hidden="true"
											/>
										{:else if doc.source_type === 'url'}
											<Link2
												class="mt-0.5 size-4 shrink-0 text-ink-muted group-hover:text-accent-ink"
												aria-hidden="true"
											/>
										{:else}
											<FileText
												class="mt-0.5 size-4 shrink-0 text-ink-muted group-hover:text-accent-ink"
												aria-hidden="true"
											/>
										{/if}
										<span class="min-w-0 flex-1">
											<span class="block truncate text-sm text-ink group-hover:text-accent-ink"
												>{doc.title}</span
											>
											{#if doc.content_preview}
												<span class="mt-0.5 block truncate text-xs text-ink-muted"
													>{doc.content_preview}</span
												>
											{/if}
										</span>
										{#if doc.status !== 'error'}
											<span class="mt-0.5 flex shrink-0 items-center gap-2 text-xs text-ink-muted">
												{#if doc.subtitle}
													<span>{doc.subtitle}</span>
												{/if}
												{#if canManage}
													<Pencil
														class="size-3.5 opacity-60 transition-opacity group-hover:text-ink group-hover:opacity-100"
														aria-hidden="true"
													/>
												{:else}
													<ChevronRight
														class="size-3.5 opacity-60 transition-opacity group-hover:opacity-100"
														aria-hidden="true"
													/>
												{/if}
											</span>
										{/if}
									</button>

									{#if doc.status === 'error'}
										<button
											type="button"
											onclick={() => (errorDocModal = doc)}
											class="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-ink hover:underline"
										>
											<AlertTriangle class="size-3.5" aria-hidden="true" />
											<span>Requiere atención</span>
										</button>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}

					{#if data.knowledgeDocuments.length > 3}
						<button
							type="button"
							onclick={() => (showAllSources = !showAllSources)}
							class="mt-3 text-xs text-ink-secondary hover:text-ink"
						>
							{showAllSources
								? 'Ver menos fuentes'
								: `Ver las ${data.knowledgeDocuments.length} fuentes`}
						</button>
					{/if}
				</section>

				<!-- Eventos temporales activos (QW-2 / Deep Dive 3A) -->
				<section class="mt-10 border-t border-border pt-8">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 class="text-sm font-semibold text-ink">Eventos activos y promociones</h2>
							<p class="mt-0.5 text-xs text-ink-secondary">
								La IA responde sobre estos eventos mientras estén vigentes y los omite
								automáticamente al vencer.
							</p>
						</div>
						{#if canManage}
							<button
								type="button"
								onclick={() => (activePanel = 'eventos')}
								class="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium text-ink hover:bg-surface"
							>
								<CalendarClock class="size-3.5" aria-hidden="true" />
								<span>Gestionar eventos</span>
							</button>
						{/if}
					</div>

					{#if (data.events ?? []).length === 0}
						<p class="mt-3 text-xs text-ink-muted">
							Sin eventos temporales configurados. Agrega lanzamientos, fechas o dinámicas vigentes.
						</p>
					{:else}
						<ul class="mt-4 divide-y divide-border rounded-2xl border border-border bg-canvas px-4">
							{#each (data.events ?? []).slice(0, 4) as ev (ev.id)}
								{@const badge = getEventStatusBadge(ev)}
								<li class="flex items-center justify-between gap-3 py-3 text-xs">
									<div class="min-w-0">
										<p class="truncate font-medium text-ink">{ev.title}</p>
										<p class="mt-0.5 truncate text-[11px] text-ink-muted">
											{formatEventWindow(ev, data.org.timezone)}
										</p>
									</div>
									<span
										class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium {badge.cls}"
									>
										{badge.label}
									</span>
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<!-- Rendimiento IA & ROI -->
				<AiRoiLazyPanel orgSlug={data.org.slug} revision={data.loadNonce} />

				<!-- Automatizaciones Comentario a DM -->
				<div class="mt-8">
					<AiCommentAutomationsPanel
						orgId={data.org.id}
						orgSlug={data.org.slug}
						{canManage}
						channels={data.channels ?? []}
						automations={data.commentAutomations ?? []}
						formError={form?.error &&
						(form?.action === 'createCommentAutomation' ||
							form?.action === 'toggleCommentAutomation' ||
							form?.action === 'deleteCommentAutomation')
							? form.error
							: undefined}
					/>
				</div>

				<!-- Opciones avanzadas colapsables -->
				<details class="group mt-8 rounded-2xl border border-border bg-canvas">
					<summary
						class="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 text-sm font-medium text-ink"
					>
						<span>Opciones avanzadas</span>
						<ChevronDown
							class="size-4 text-ink-muted transition-transform group-open:rotate-180"
							aria-hidden="true"
						/>
					</summary>
					<div class="divide-y divide-border border-t border-border px-4">
						<button
							type="button"
							onclick={() => (activePanel = 'preferencias')}
							class="flex w-full items-center justify-between py-3.5 text-left text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
						>
							<span>Preferencias de tono, calificación y contexto del negocio</span>
							<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
						</button>
						<button
							type="button"
							onclick={() => (activePanel = 'reglas')}
							class="flex w-full items-center justify-between py-3.5 text-left text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
						>
							<span>Reglas por etapa del pipeline</span>
							<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
						</button>
					</div>
				</details>

				<p class="mt-8 text-xs text-ink-muted">
					Cuando tú respondes, el asistente se pausa en ese chat.
				</p>
			</div>
		</div>

		<AiTestAssistantPanel
			open={activePanel === 'prueba'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			orgName={data.org.name}
			geminiConfigured={data.geminiConfigured}
			stages={data.stages}
			initialDemoLead={data.initialDemoLead}
			botGoal={data.aiSettings.bot_goal}
			offerType={data.aiSettings.offer_type}
			onClose={() => (activePanel = '')}
		/>

		<AiAddKnowledgePanel
			open={activePanel === 'conocimiento'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			bind:kbType
			formError={form?.error && form?.action === 'addKnowledge' ? form.error : undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiEditKnowledgePanel
			open={activePanel === 'editar_conocimiento'}
			doc={editingDoc}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			{canManage}
			formError={form?.error &&
			(form?.action === 'updateKnowledge' || form?.action === 'deleteKnowledge')
				? form.error
				: undefined}
			onClose={closeEditDoc}
		/>

		<AiPreferencesPanel
			open={activePanel === 'preferencias'}
			orgId={data.org.id}
			{canManage}
			aiSettings={data.aiSettings}
			formError={form?.error && form?.action === 'updatePreferences' ? form.error : undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiCommunityPanel
			open={activePanel === 'comunidad'}
			orgId={data.org.id}
			{canManage}
			aiSettings={data.aiSettings}
			formError={form?.error && form?.action === 'updateCommunitySettings' ? form.error : undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiCopywriterPanel
			open={activePanel === 'copywriter'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			{canManage}
			aiSettings={data.aiSettings}
			formError={form?.error && form?.action === 'updateCopywriterSettings'
				? form.error
				: undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiAdsStrategistPanel
			open={activePanel === 'ads'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			{canManage}
			aiSettings={data.aiSettings}
			formError={form?.error && form?.action === 'updateAdsStrategistSettings'
				? form.error
				: undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiPipelineRulesPanel
			open={activePanel === 'reglas'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			{canManage}
			stages={data.stages}
			formError={form?.error && form?.action === 'updateRules' ? form.error : undefined}
			onClose={() => (activePanel = '')}
		/>

		<AiEventsPanel
			open={activePanel === 'eventos'}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			timezone={data.org.timezone}
			{canManage}
			events={data.events ?? []}
			formError={form?.error && form?.action === 'createEvent' ? form.error : undefined}
			onClose={() => (activePanel = '')}
		/>
	</div>

	<!-- Modal: Fuente de conocimiento con error (18_Errores_y_recuperacion.png) -->
	<ModalDialog
		open={Boolean(errorDocModal)}
		title="Este archivo necesita atención."
		onClose={() => (errorDocModal = null)}
	>
		{#if errorDocModal}
			<p class="text-sm font-medium text-ink">{errorDocModal.title}</p>
			<p class="mt-1.5 text-sm text-ink-secondary">
				{errorDocModal.error_detail ?? 'No pudimos leerlo. Prueba cargarlo de nuevo.'}
			</p>
			<p class="mt-2 text-xs text-ink-muted">La IA sigue usando tus otras fuentes listas.</p>
			<div class="mt-6 flex flex-wrap gap-2">
				<form
					method="POST"
					action="?/retryKnowledge"
					use:enhance={() => {
						return async ({ result, update }) => {
							if (result.type === 'success') {
								errorDocModal = null;
								if (!data.denied) markWorkspaceViewsStale(data.org.slug, ['ai']);
							}
							await update();
						};
					}}
				>
					<input type="hidden" name="organizationId" value={data.org.id} />
					<input type="hidden" name="documentId" value={errorDocModal.id} />
					<button type="submit" class="h-10 rounded-lg bg-cta px-4 text-sm font-medium text-white">
						Reintentar
					</button>
				</form>
				{#if form?.error && form?.action === 'retryKnowledge'}
					<p role="alert" class="w-full text-xs text-amber-ink">{form.error}</p>
				{/if}
				<button
					type="button"
					onclick={() => {
						errorDocModal = null;
						kbType = 'file';
						activePanel = 'conocimiento';
					}}
					class="h-10 rounded-lg border border-border px-4 text-sm text-ink"
				>
					Reemplazar archivo
				</button>
			</div>
		{/if}
	</ModalDialog>
{/if}
