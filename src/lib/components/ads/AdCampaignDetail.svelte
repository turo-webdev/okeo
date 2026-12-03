<script lang="ts">
	import { enhance } from '$app/forms';
	import type {
		AdCampaign,
		Contact,
		ContentPost,
		Conversation,
		Deal,
		PipelineStage
	} from '$lib/types/domain';
	import {
		ArrowLeft,
		Check,
		Copy,
		Pause,
		Play,
		MessageSquare,
		Image as ImageIcon,
		Pencil,
		Sparkles,
		Trash2
	} from 'lucide-svelte';

	interface Props {
		orgId: string;
		orgSlug: string;
		campaign: AdCampaign;
		sourcePost: ContentPost | null;
		conversations: Conversation[];
		contacts: Contact[];
		deals: Deal[];
		stages: PipelineStage[];
		canAct: boolean;
		onBack: () => void;
		onStatusChanged: () => void;
		onEditDraft?: (campaign: AdCampaign) => void;
		onDeleted?: () => void;
	}

	let {
		orgId,
		orgSlug,
		campaign,
		sourcePost,
		conversations,
		contacts,
		deals,
		stages,
		canAct,
		onBack,
		onStatusChanged,
		onEditDraft,
		onDeleted
	}: Props = $props();

	let statusError = $state('');
	let updatingStatus = $state(false);
	let deleting = $state(false);
	let isLocalDraft = $derived(campaign.status === 'draft' && !campaign.external_campaign_id);

	let reachAnalyzing = $state(false);
	let reachError = $state('');
	let copiedNextAngle = $state(false);
	let reachAnalysis = $state<{
		verdict: 'scale' | 'optimize' | 'pause' | 'early_learning';
		headline: string;
		summary: string;
		strengths: string[];
		actions: string[];
		nextTestAngle: { headline: string; primaryText: string };
	} | null>(null);

	const verdictBadgeMap: Record<string, { label: string; cls: string }> = {
		scale: { label: 'Escalar presupuesto', cls: 'bg-mint-soft text-sage-ink' },
		optimize: { label: 'Optimizar creativo / funnel', cls: 'bg-warm-soft text-note-ink' },
		pause: { label: 'Pausar o rotar ángulo', cls: 'bg-peach-soft text-amber-ink' },
		early_learning: { label: 'En aprendizaje', cls: 'bg-surface text-ink-secondary' }
	};

	async function analyzeWithReach() {
		if (reachAnalyzing) return;
		reachAnalyzing = true;
		reachError = '';
		try {
			const res = await fetch('/api/ai/ads-analyze', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					campaignId: campaign.id
				})
			});
			const data = (await res.json()) as {
				error?: string;
				analysis?: typeof reachAnalysis;
			};
			if (!res.ok || !data.analysis) {
				reachError = data.error || 'No se pudo analizar la campaña con Reach.';
				return;
			}
			reachAnalysis = data.analysis;
		} catch {
			reachError = 'Error de conexión al analizar con Reach.';
		} finally {
			reachAnalyzing = false;
		}
	}

	async function copyNextTestAngle() {
		if (!reachAnalysis?.nextTestAngle) return;
		try {
			await navigator.clipboard.writeText(
				`${reachAnalysis.nextTestAngle.headline}\n\n${reachAnalysis.nextTestAngle.primaryText}`
			);
			copiedNextAngle = true;
			setTimeout(() => (copiedNextAngle = false), 2000);
		} catch {
			// Ignorar si clipboard no está disponible
		}
	}

	function formatCurrencyCents(cents: number): string {
		return new Intl.NumberFormat('es-MX', {
			style: 'currency',
			currency: campaign.currency || 'MXN',
			maximumFractionDigits: 0
		}).format(cents / 100);
	}

	function formatCurrencyAmount(amount: number): string {
		return new Intl.NumberFormat('es-MX', {
			style: 'currency',
			currency: campaign.currency || 'MXN',
			maximumFractionDigits: 2
		}).format(amount);
	}

	let attributedConversations = $derived(
		conversations.filter((c) => c.source_ad_id === campaign.id)
	);
	let attributedDeals = $derived(deals.filter((d) => d.source_ad_id === campaign.id));
	let maxEstimatedCents = $derived(campaign.daily_budget_cents * campaign.duration_days);

	let syncedMetrics = $derived.by(() => {
		const m = campaign.metrics ?? {};
		const spend = typeof m.spend === 'number' ? m.spend : null;
		const impressions = typeof m.impressions === 'number' ? m.impressions : null;
		const clicks = typeof m.clicks === 'number' ? m.clicks : null;
		const lastSyncedAt = typeof m.lastSyncedAt === 'string' ? m.lastSyncedAt : null;
		const hasAny = spend !== null || impressions !== null || clicks !== null;
		return { hasAny, spend, impressions, clicks, lastSyncedAt };
	});

	let statusDisplay = $derived.by(() => {
		if (campaign.status === 'active') return { label: 'Activa', cls: 'bg-mint-soft text-sage-ink' };
		if (campaign.status === 'paused') return { label: 'Pausada', cls: 'bg-warm-soft text-note-ink' };
		if (campaign.status === 'draft') return { label: 'Borrador', cls: 'bg-surface text-ink-secondary' };
		return { label: campaign.status, cls: 'bg-surface text-ink-secondary' };
	});
</script>

<div class="space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-3">
			<button
				type="button"
				onclick={onBack}
				class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface"
			>
				<ArrowLeft class="size-3.5" aria-hidden="true" />
				<span>Campañas</span>
			</button>
			<h1 class="text-2xl font-semibold tracking-tight text-ink">{campaign.name}</h1>
			<span class="rounded-full px-3 py-1 text-xs font-medium {statusDisplay.cls}">
				{statusDisplay.label}
			</span>
		</div>

		{#if canAct}
			{#if isLocalDraft}
				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={() => onEditDraft?.(campaign)}
						class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover"
					>
						<Pencil class="size-3.5" aria-hidden="true" />
						<span>Editar / Lanzar</span>
					</button>
					<form
						method="POST"
						action="?/deleteCampaign"
						use:enhance={() => {
							deleting = true;
							statusError = '';
							return async ({ result }) => {
								deleting = false;
								if (result.type === 'success') {
									onDeleted?.();
								} else if (result.type === 'failure') {
									statusError =
										(result.data as { error?: string } | undefined)?.error ??
										'No se pudo eliminar el borrador.';
								}
							};
						}}
					>
						<input type="hidden" name="organizationId" value={orgId} />
						<input type="hidden" name="campaignId" value={campaign.id} />
						<button
							type="submit"
							disabled={deleting}
							class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-amber-ink transition-colors hover:bg-peach-soft/60 disabled:opacity-50"
						>
							<Trash2 class="size-3.5" aria-hidden="true" />
							<span>{deleting ? 'Eliminando...' : 'Eliminar borrador'}</span>
						</button>
					</form>
				</div>
			{:else}
				<form
					method="POST"
					action="?/updateCampaignStatus"
					use:enhance={() => {
						updatingStatus = true;
						statusError = '';
						return async ({ result }) => {
							updatingStatus = false;
							if (result.type === 'success') {
								onStatusChanged();
							} else if (result.type === 'failure') {
								statusError =
									(result.data as { error?: string } | undefined)?.error ??
									'No se pudo actualizar el estado de la campaña.';
							}
						};
					}}
				>
					<input type="hidden" name="organizationId" value={orgId} />
					<input type="hidden" name="campaignId" value={campaign.id} />
					<input
						type="hidden"
						name="status"
						value={campaign.status === 'active' ? 'paused' : 'active'}
					/>
					<button
						type="submit"
						disabled={updatingStatus}
						class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
					>
						{#if campaign.status === 'active'}
							<Pause class="size-3.5" aria-hidden="true" />
							<span>{updatingStatus ? 'Actualizando...' : 'Pausar campaña'}</span>
						{:else}
							<Play class="size-3.5" aria-hidden="true" />
							<span>{updatingStatus ? 'Actualizando...' : 'Activar campaña'}</span>
						{/if}
					</button>
				</form>
			{/if}
		{/if}
	</div>

	{#if statusError}
		<p role="alert" class="rounded-xl bg-peach-soft px-4 py-2.5 text-xs font-medium text-amber-ink">
			{statusError}
		</p>
	{/if}

	<div class="grid gap-6 lg:grid-cols-[0.9fr_1.35fr]">
		<!-- Left: Linked Post Card (Frame 43) -->
		<div class="self-start rounded-[24px] border border-border bg-card p-6">
			<p class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
				Publicación existente
			</p>
			{#if sourcePost}
				<div class="mt-3 flex items-center gap-2.5">
					<span class="inline-flex size-7 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">
						{orgSlug.slice(0, 1).toUpperCase()}
					</span>
					<span class="text-xs font-semibold text-ink">{orgSlug}</span>
				</div>
				{#if sourcePost.media_urls[0]}
					<img
						src={sourcePost.media_urls[0]}
						alt={sourcePost.title}
						width="400"
						height="320"
						class="mt-4 aspect-[4/3] w-full rounded-2xl object-cover"
					/>
				{:else}
					<div class="mt-4 flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-surface text-ink-muted">
						<ImageIcon class="size-7" aria-hidden="true" />
					</div>
				{/if}
				<p class="mt-4 text-base font-semibold text-ink">{sourcePost.title}</p>
				<p class="mt-1 text-xs leading-relaxed text-ink-secondary">{sourcePost.caption}</p>
				<a
					href="/{orgSlug}/content?postId={sourcePost.id}"
					class="mt-4 inline-flex h-9 w-full items-center justify-center rounded-full border border-border bg-canvas text-xs font-medium text-ink transition-colors hover:bg-surface"
				>
					Ver publicación original →
				</a>
			{:else}
				<p class="mt-3 text-xs text-ink-secondary">
					Esta campaña no está vinculada a una publicación de Content.
				</p>
			{/if}
		</div>

		<!-- Right: KPIs + Attributed Conversations (Frame 43) -->
		<div class="space-y-5">
			<div class="grid gap-4 rounded-[24px] border border-border bg-card p-6 sm:grid-cols-3">
				<div>
					<p class="text-xs text-ink-muted">Presupuesto</p>
					<p class="mt-1 text-2xl font-semibold text-ink">
						{formatCurrencyCents(campaign.daily_budget_cents)}/día
					</p>
					<p class="mt-0.5 text-[11px] text-ink-secondary">
						Límite {formatCurrencyCents(maxEstimatedCents)} ({campaign.duration_days} días)
					</p>
				</div>
				<div>
					<p class="text-xs text-ink-muted">Conversaciones</p>
					<p class="mt-1 text-2xl font-semibold text-ink">{attributedConversations.length}</p>
					<p class="mt-0.5 text-[11px] text-ink-secondary">Atribuidas en CRM</p>
				</div>
				<div>
					<p class="text-xs text-ink-muted">Oportunidades</p>
					<p class="mt-1 text-2xl font-semibold text-ink">{attributedDeals.length}</p>
					<p class="mt-0.5 text-[11px] text-ink-secondary">En tu Pipeline</p>
				</div>
			</div>

			{#if syncedMetrics.hasAny}
				<div class="grid gap-4 rounded-[24px] border border-border bg-card p-5 sm:grid-cols-3">
					<div>
						<p class="text-xs text-ink-muted">Inversión real</p>
						<p class="mt-1 text-xl font-semibold text-ink">
							{syncedMetrics.spend !== null ? formatCurrencyAmount(syncedMetrics.spend) : '—'}
						</p>
					</div>
					<div>
						<p class="text-xs text-ink-muted">Impresiones</p>
						<p class="mt-1 text-xl font-semibold text-ink">
							{syncedMetrics.impressions !== null
								? syncedMetrics.impressions.toLocaleString('es-MX')
								: '—'}
						</p>
					</div>
					<div>
						<p class="text-xs text-ink-muted">Clics</p>
						<p class="mt-1 text-xl font-semibold text-ink">
							{syncedMetrics.clicks !== null
								? syncedMetrics.clicks.toLocaleString('es-MX')
								: '—'}
						</p>
					</div>
				</div>
			{/if}

			<!-- Reach: Campaign Performance & ROAS Analysis -->
			<div class="rounded-[24px] border border-border bg-card p-6">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-3">
						<img
							src="/landing/characters/reach.webp"
							alt="Reach"
							width="36"
							height="36"
							class="size-9 shrink-0 rounded-xl object-contain"
						/>
						<div>
							<h2 class="text-sm font-semibold text-ink">Análisis de campaña con Reach</h2>
							<p class="text-[11px] text-ink-secondary">
								Cruza métricas de pauta con conversaciones y ventas reales de tu CRM.
							</p>
						</div>
					</div>

					{#if canAct}
						<button
							type="button"
							disabled={reachAnalyzing}
							onclick={() => void analyzeWithReach()}
							class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-50"
						>
							<Sparkles class="size-3.5" aria-hidden="true" />
							<span>{reachAnalyzing ? 'Analizando...' : reachAnalysis ? 'Reanalizar con Reach' : 'Analizar con Reach'}</span>
						</button>
					{/if}
				</div>

				{#if reachError}
					<p role="alert" class="mt-3 rounded-xl bg-peach-soft px-3 py-2 text-xs text-amber-ink">
						{reachError}
					</p>
				{/if}

				{#if reachAnalysis}
					{@const badge = verdictBadgeMap[reachAnalysis.verdict] ?? verdictBadgeMap.optimize}
					<div class="mt-4 space-y-4 border-t border-border pt-4 text-xs">
						<div class="flex flex-wrap items-center gap-2">
							<span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {badge.cls}">
								{badge.label}
							</span>
							<p class="text-sm font-semibold text-ink">{reachAnalysis.headline}</p>
						</div>

						<p class="leading-relaxed text-ink-secondary">{reachAnalysis.summary}</p>

						<div class="grid gap-3 sm:grid-cols-2">
							<div class="rounded-xl bg-canvas p-3">
								<p class="text-[11px] font-semibold text-ink">Qué está funcionando</p>
								<ul class="mt-2 space-y-1.5 text-ink-secondary">
									{#each reachAnalysis.strengths as item, idx (idx)}
										<li>• {item}</li>
									{/each}
								</ul>
							</div>
							<div class="rounded-xl bg-canvas p-3">
								<p class="text-[11px] font-semibold text-ink">Próximas acciones recomendadas</p>
								<ul class="mt-2 space-y-1.5 text-ink-secondary">
									{#each reachAnalysis.actions as stepItem, idx (idx)}
										<li>{idx + 1}. {stepItem}</li>
									{/each}
								</ul>
							</div>
						</div>

						<div class="rounded-xl border border-border bg-surface/50 p-3">
							<div class="flex items-center justify-between gap-2">
								<p class="text-[11px] font-semibold text-ink">Siguiente ángulo A/B sugerido</p>
								<button
									type="button"
									onclick={() => void copyNextTestAngle()}
									class="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-ink hover:bg-surface"
								>
									{#if copiedNextAngle}
										<Check class="size-3 text-sage-ink" aria-hidden="true" />
										<span>Copiado</span>
									{:else}
										<Copy class="size-3" aria-hidden="true" />
										<span>Copiar ángulo</span>
									{/if}
								</button>
							</div>
							<p class="mt-1.5 font-semibold text-ink">{reachAnalysis.nextTestAngle.headline}</p>
							<p class="mt-1 whitespace-pre-line leading-relaxed text-ink-secondary">
								{reachAnalysis.nextTestAngle.primaryText}
							</p>
						</div>
					</div>
				{/if}
			</div>

			<div class="rounded-[24px] border border-border bg-card p-6">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 class="text-base font-semibold text-ink">Conversaciones desde este anuncio</h2>
						<p class="mt-0.5 text-xs text-ink-secondary">
							El anuncio sigue visible como contexto al continuar en Inbox.
						</p>
					</div>
				</div>

				<div class="mt-4 divide-y divide-border">
					{#each attributedConversations as conv (conv.id)}
						{@const contact = contacts.find((c) => c.id === conv.contact_id)}
						{@const deal = deals.find((d) => d.conversation_id === conv.id)}
						{@const stage = deal ? stages.find((s) => s.id === deal.stage_id) : null}
						<a
							href="/{orgSlug}/crm/inbox?view=messages&ad={campaign.id}&chat={conv.id}"
							class="flex items-center justify-between gap-3 py-3.5 transition-colors hover:bg-surface/50"
						>
							<div class="flex min-w-0 items-center gap-3">
								<span class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">
									{(contact?.name ?? 'C').slice(0, 2).toUpperCase()}
								</span>
								<div class="min-w-0">
									<p class="truncate text-sm font-medium text-ink">
										{contact?.name ?? 'Contacto'}
									</p>
									<p class="truncate text-xs text-ink-secondary">
										{conv.last_message_preview}
									</p>
								</div>
							</div>
							{#if stage}
								<span class="shrink-0 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
									{stage.name}
								</span>
							{/if}
						</a>
					{:else}
						<div class="py-8 text-center">
							<MessageSquare class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
							<p class="mt-2 text-sm font-medium text-ink">Sin conversaciones atribuidas todavía</p>
							<p class="mt-1 text-xs text-ink-secondary">
								Cuando un cliente escriba desde este anuncio aparecerá aquí y en tu Inbox con su origen completo.
							</p>
						</div>
					{/each}
				</div>

				<a
					href="/{orgSlug}/crm/inbox?view=messages&ad={campaign.id}"
					class="mt-4 inline-flex h-10 w-full items-center justify-center rounded-full border border-border bg-canvas text-xs font-medium text-ink transition-colors hover:bg-surface"
				>
					Abrir en Inbox →
				</a>
			</div>
		</div>
	</div>
</div>
