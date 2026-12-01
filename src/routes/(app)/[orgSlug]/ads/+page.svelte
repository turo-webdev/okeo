<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import AdCampaignWizard from '$lib/components/ads/AdCampaignWizard.svelte';
	import AdCampaignDetail from '$lib/components/ads/AdCampaignDetail.svelte';
	import { subscribeOrgRealtime } from '$lib/supabase/realtime';
	import { hasMinRole, type AdCampaign } from '$lib/types/domain';
	import { Plus, Megaphone, BarChart3, Image as ImageIcon, RefreshCw } from 'lucide-svelte';

	let { data } = $props();

	let composing = $state(false);
	let editingDraft = $state<AdCampaign | null>(null);
	let selectedCampaignId = $state<string | null>(null);
	let statusFilter = $state<'all' | 'active' | 'draft' | 'paused'>('all');
	let syncingAds = $state(false);
	let adsFeedback = $state<{ ok: boolean; text: string } | null>(null);
	let lastHandledKey = '';

	let canAct = $derived(!data.denied && hasMinRole(data.effectiveRole, 'agent'));

	$effect(() => {
		if (data.denied) return;
		const key = `${data.org.id}:${data.initialCompose}:${data.initialPostId}:${data.initialCampaignId}`;
		if (key === lastHandledKey) return;
		lastHandledKey = key;

		if (data.initialCampaignId) {
			selectedCampaignId = data.initialCampaignId;
			composing = false;
			return;
		}
		if (data.initialCompose) {
			editingDraft = null;
			composing = true;
			selectedCampaignId = null;
		}
	});

	$effect(() => {
		if (data.denied) return;
		return subscribeOrgRealtime({
			organizationId: data.org.id,
			tables: ['ad_campaigns'],
			onChange: () => void invalidateAll()
		});
	});

	let selectedCampaign = $derived.by(() => {
		if (data.denied || !selectedCampaignId) return null;
		return data.campaigns.find((c) => c.id === selectedCampaignId) ?? null;
	});

	let filteredCampaigns = $derived.by(() => {
		if (data.denied) return [];
		return data.campaigns.filter((c) => {
			if (statusFilter !== 'all' && c.status !== statusFilter) return false;
			return true;
		});
	});

	let totalEstimatedBudgetCents = $derived(
		data.denied
			? 0
			: data.campaigns
					.filter((c) => c.status === 'active')
					.reduce((sum, c) => sum + c.daily_budget_cents * c.duration_days, 0)
	);
	let totalAttributedConversations = $derived(
		data.denied ? 0 : data.conversations.filter((c) => Boolean(c.source_ad_id)).length
	);
	let totalAttributedDeals = $derived(
		data.denied ? 0 : data.deals.filter((d) => Boolean(d.source_ad_id)).length
	);
	let latestAdsSyncAt = $derived.by(() => {
		if (data.denied) return null;
		let bestTs = 0;
		let bestIso: string | null = null;
		for (const camp of data.campaigns) {
			const candidate =
				typeof camp.metrics?.lastSyncedAt === 'string'
					? camp.metrics.lastSyncedAt
					: camp.external_campaign_id
						? camp.updated_at
						: null;
			if (!candidate) continue;
			const ts = Date.parse(candidate);
			if (Number.isFinite(ts) && ts > bestTs) {
				bestTs = ts;
				bestIso = candidate;
			}
		}
		return bestIso;
	});

	function formatSyncTimestamp(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return new Intl.DateTimeFormat('es-MX', {
			dateStyle: 'short',
			timeStyle: 'short'
		}).format(date);
	}

	function formatCurrencyCents(cents: number, currency: string): string {
		return new Intl.NumberFormat('es-MX', {
			style: 'currency',
			currency: currency || 'MXN',
			maximumFractionDigits: 0
		}).format(cents / 100);
	}

	function postFor(postId: string | null) {
		if (data.denied || !postId) return null;
		return data.posts.find((p) => p.id === postId) ?? null;
	}

	function statsForCampaign(campaignId: string) {
		if (data.denied) return { conversations: 0, deals: 0 };
		return {
			conversations: data.conversations.filter((c) => c.source_ad_id === campaignId).length,
			deals: data.deals.filter((d) => d.source_ad_id === campaignId).length
		};
	}

	function statusBadge(status: AdCampaign['status']): { label: string; cls: string } {
		if (status === 'active') return { label: 'Activa', cls: 'bg-mint-soft text-sage-ink' };
		if (status === 'paused') return { label: 'Pausada', cls: 'bg-warm-soft text-note-ink' };
		if (status === 'draft') return { label: 'Borrador', cls: 'bg-peach-soft/70 text-amber-ink' };
		return { label: status, cls: 'bg-surface text-ink-secondary' };
	}

	async function handleCampaignCreated(campaign: AdCampaign) {
		composing = false;
		editingDraft = null;
		await invalidateAll();
		selectedCampaignId = campaign.id;
	}

	async function handleDraftDeleted() {
		selectedCampaignId = null;
		editingDraft = null;
		adsFeedback = { ok: true, text: 'Borrador de campaña eliminado.' };
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>Ads · {data.denied ? 'Okeo' : data.org.name}</title>
</svelte:head>

{#if !data.denied}
	<div class="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 overflow-y-auto px-4 pt-2 pb-6 sm:px-6">
		<div class="w-full min-w-0">
			{#if composing}
				<AdCampaignWizard
					orgId={data.org.id}
					orgSlug={data.org.slug}
					currency={data.org.currency}
					posts={data.posts}
					initialPostId={data.initialPostId}
					{editingDraft}
					zernioLive={data.zernioLive}
					adAccounts={data.adAccounts}
					adAccountsError={data.adAccountsError}
					onCancel={() => {
						composing = false;
						editingDraft = null;
					}}
					onCreated={handleCampaignCreated}
				/>
			{:else if selectedCampaign}
				<AdCampaignDetail
					orgId={data.org.id}
					orgSlug={data.org.slug}
					campaign={selectedCampaign}
					sourcePost={postFor(selectedCampaign.source_post_id)}
					conversations={data.conversations}
					contacts={data.contacts}
					deals={data.deals}
					stages={data.stages}
					{canAct}
					onBack={() => (selectedCampaignId = null)}
					onStatusChanged={() => void invalidateAll()}
					onEditDraft={(draft) => {
						editingDraft = draft;
						composing = true;
					}}
					onDeleted={() => void handleDraftDeleted()}
				/>
			{:else if data.activeTab === 'results'}
				<!-- Resultados (Frame 32) -->
				<div class="space-y-5 rounded-[24px] border border-border bg-card p-6 sm:p-8">
					<div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
						<div>
							<h1 class="text-2xl font-semibold tracking-tight text-ink">Resultados</h1>
							<p class="mt-1 text-sm text-ink-secondary">
								Atribución real desde cada campaña hasta tus conversaciones y oportunidades en CRM.
							</p>
						</div>
						<a
							href="/{data.org.slug}/crm/pipeline"
							class="inline-flex h-9 items-center rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover"
						>
							Ver Pipeline →
						</a>
					</div>

					<div class="grid gap-4 sm:grid-cols-3">
						<div class="rounded-2xl bg-surface p-4">
							<p class="text-xs text-ink-muted">Presupuesto comprometido (activas)</p>
							<p class="mt-1 text-2xl font-semibold text-ink">
								{formatCurrencyCents(totalEstimatedBudgetCents, data.org.currency)}
							</p>
						</div>
						<div class="rounded-2xl bg-surface p-4">
							<p class="text-xs text-ink-muted">Conversaciones atribuidas</p>
							<p class="mt-1 text-2xl font-semibold text-ink">{totalAttributedConversations}</p>
						</div>
						<div class="rounded-2xl bg-surface p-4">
							<p class="text-xs text-ink-muted">Oportunidades creadas</p>
							<p class="mt-1 text-2xl font-semibold text-ink">{totalAttributedDeals}</p>
						</div>
					</div>

					{#if data.campaigns.length > 0}
						<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
						<div tabindex="0" role="region" aria-label="Resultados por campaña" class="table-wrapper">
							<table>
								<thead>
									<tr class="border-b border-border text-left text-xs font-normal text-ink-muted">
										<th scope="col" class="py-3 pr-4 font-normal">Campaña</th>
										<th scope="col" class="py-3 pr-4 font-normal">Estado</th>
										<th scope="col" class="py-3 pr-4 font-normal">Presupuesto diario</th>
										<th scope="col" class="py-3 pr-4 font-normal">Conversaciones</th>
										<th scope="col" class="py-3 font-normal">Oportunidades</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-border text-sm">
									{#each data.campaigns as camp (camp.id)}
										{@const st = statusBadge(camp.status)}
										{@const stats = statsForCampaign(camp.id)}
										<tr>
											<th scope="row" class="py-3.5 pr-4 font-medium text-ink">
												<button
													type="button"
													onclick={() => (selectedCampaignId = camp.id)}
													class="text-left hover:underline"
												>
													{camp.name}
												</button>
											</th>
											<td data-label="Estado" class="py-3.5 pr-4">
												<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium {st.cls}">
													{st.label}
												</span>
											</td>
											<td data-label="Presupuesto" class="py-3.5 pr-4 text-ink-secondary">
												{formatCurrencyCents(camp.daily_budget_cents, camp.currency)}/día
											</td>
											<td data-label="Conversaciones" class="py-3.5 pr-4 font-medium text-ink">
												{stats.conversations}
											</td>
											<td data-label="Oportunidades" class="py-3.5 font-medium text-ink">
												{stats.deals}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<div class="rounded-2xl border border-dashed border-border p-10 text-center">
							<BarChart3 class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
							<p class="mt-2 text-sm font-medium text-ink">Sin campañas registradas todavía</p>
						</div>
					{/if}
				</div>
			{:else}
				<!-- Campañas (Frame 31) -->
				<div class="space-y-5">
					<div class="flex flex-wrap items-start justify-between gap-4">
						<div>
							<h1 class="text-2xl font-semibold tracking-tight text-ink">Ads</h1>
							<p class="mt-1 text-sm text-ink-secondary">
								Haz que tu contenido abra conversaciones y conserve su origen en el CRM.
							</p>
							{#if data.zernioLive}
								<p class="mt-1 text-xs text-ink-muted">
									Sincronización automática cada 6 h{#if latestAdsSyncAt}
										{' '}· Última actualización: {formatSyncTimestamp(latestAdsSyncAt)}
									{/if}
								</p>
							{/if}
						</div>
						<div class="flex flex-wrap items-center gap-2">
							{#if data.zernioLive && canAct}
								<form
									method="POST"
									action="?/syncAds"
									use:enhance={() => {
										syncingAds = true;
										adsFeedback = null;
										return async ({ result }) => {
											syncingAds = false;
											if (result.type === 'success') {
												const count =
													(result.data as { syncedCount?: number } | undefined)
														?.syncedCount ?? 0;
												adsFeedback = {
													ok: true,
													text:
														count > 0
															? `${count} campañas sincronizadas desde Zernio.`
															: 'Campañas al día con Zernio.'
												};
												await invalidateAll();
											} else if (result.type === 'failure') {
												adsFeedback = {
													ok: false,
													text:
														(result.data as { error?: string } | undefined)?.error ??
														'No se pudo sincronizar las campañas.'
												};
											}
										};
									}}
								>
									<button
										type="submit"
										disabled={syncingAds}
										class="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
									>
										<RefreshCw
											class="size-3.5 {syncingAds ? 'animate-spin' : ''}"
											aria-hidden="true"
										/>
										<span>{syncingAds ? 'Sincronizando...' : 'Sincronizar'}</span>
									</button>
								</form>
							{/if}
							{#if canAct}
								<button
									type="button"
									onclick={() => {
										editingDraft = null;
										composing = true;
									}}
									class="inline-flex h-10 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover"
								>
									<Plus class="size-3.5" aria-hidden="true" />
									<span>Crear campaña</span>
								</button>
							{/if}
						</div>
					</div>

					{#if adsFeedback}
						<p
							role={adsFeedback.ok ? 'status' : 'alert'}
							class="rounded-xl px-4 py-2.5 text-xs font-medium {adsFeedback.ok
								? 'bg-mint-soft text-sage-ink'
								: 'bg-peach-soft text-amber-ink'}"
						>
							{adsFeedback.text}
						</p>
					{/if}

					<!-- KPI Strip -->
					<div class="grid gap-4 rounded-[24px] border border-border bg-card p-5 sm:grid-cols-4">
						<div>
							<p class="text-xs text-ink-muted">Campañas</p>
							<p class="mt-1 text-2xl font-semibold text-ink">{data.campaigns.length}</p>
							<p class="text-[11px] text-ink-secondary">
								{data.campaigns.filter((c) => c.status === 'active').length} activas
							</p>
						</div>
						<div>
							<p class="text-xs text-ink-muted">Límite en activas</p>
							<p class="mt-1 text-2xl font-semibold text-ink">
								{formatCurrencyCents(totalEstimatedBudgetCents, data.org.currency)}
							</p>
							<p class="text-[11px] text-ink-secondary">{data.org.currency} estimado</p>
						</div>
						<div>
							<p class="text-xs text-ink-muted">Conversaciones</p>
							<p class="mt-1 text-2xl font-semibold text-ink">{totalAttributedConversations}</p>
							<p class="text-[11px] text-ink-secondary">Iniciadas desde anuncios</p>
						</div>
						<div>
							<p class="text-xs text-ink-muted">Oportunidades</p>
							<p class="mt-1 text-2xl font-semibold text-ink">{totalAttributedDeals}</p>
							<p class="text-[11px] text-ink-secondary">En tu Pipeline</p>
						</div>
					</div>

					<!-- Filter chips -->
					<div class="flex flex-wrap items-center gap-2 text-xs">
						{#each [
							{ id: 'all', label: 'Todas las campañas' },
							{ id: 'active', label: 'Activas' },
							{ id: 'draft', label: 'Borradores' },
							{ id: 'paused', label: 'Pausadas' }
						] as opt (opt.id)}
							<button
								type="button"
								onclick={() => (statusFilter = opt.id as 'all' | 'active' | 'draft' | 'paused')}
								class="rounded-full px-3.5 py-1.5 transition-colors {statusFilter === opt.id
									? 'bg-accent-soft font-semibold text-ink'
									: 'border border-border bg-card text-ink-secondary hover:text-ink'}"
							>
								{opt.label}
							</button>
						{/each}
					</div>

					<!-- Campaigns 3-col Grid -->
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						{#each filteredCampaigns as campaign (campaign.id)}
							{@const post = postFor(campaign.source_post_id)}
							{@const st = statusBadge(campaign.status)}
							{@const stats = statsForCampaign(campaign.id)}
							<article class="flex flex-col justify-between rounded-[24px] border border-border bg-card p-5">
								<div>
									<div class="flex items-start gap-3.5">
										{#if post?.media_urls[0]}
											<img
												src={post.media_urls[0]}
												alt={post.title}
												width="84"
												height="84"
												class="size-20 shrink-0 rounded-2xl object-cover"
											/>
										{:else}
											<div class="flex size-20 shrink-0 items-center justify-center rounded-2xl bg-surface text-ink-muted">
												<ImageIcon class="size-5" aria-hidden="true" />
											</div>
										{/if}
										<div class="min-w-0 flex-1">
											<div class="flex flex-wrap items-center gap-1.5">
												<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium {st.cls}">
													{st.label}
												</span>
												{#if campaign.is_demo}
													<span class="rounded-full bg-warm-soft px-2 py-0.5 text-[10px] font-medium text-note-ink">
														Ejemplo
													</span>
												{/if}
											</div>
											<h2 class="mt-1.5 text-base font-semibold leading-snug text-ink">
												{campaign.name}
											</h2>
											<p class="mt-0.5 text-xs capitalize text-ink-secondary">
												{campaign.objective === 'messages' ? 'Mensajes' : campaign.objective} · {campaign.platform}
											</p>
										</div>
									</div>

									<div class="mt-5 grid grid-cols-3 gap-2 border-t border-border pt-4 text-xs">
										<div>
											<p class="text-[11px] text-ink-muted">Diario</p>
											<p class="mt-0.5 font-semibold text-ink">
												{formatCurrencyCents(campaign.daily_budget_cents, campaign.currency)}
											</p>
										</div>
										<div>
											<p class="text-[11px] text-ink-muted">Chats</p>
											<p class="mt-0.5 font-semibold text-ink">{stats.conversations}</p>
										</div>
										<div>
											<p class="text-[11px] text-ink-muted">Pipeline</p>
											<p class="mt-0.5 font-semibold text-ink">{stats.deals}</p>
										</div>
									</div>
								</div>

								<div class="mt-4 flex items-center justify-between gap-2 pt-2">
									<button
										type="button"
										onclick={() => (selectedCampaignId = campaign.id)}
										class="inline-flex h-9 flex-1 items-center justify-center rounded-full border border-border bg-canvas px-4 text-xs font-medium text-ink transition-colors hover:bg-surface"
									>
										Ver campaña →
									</button>
								</div>
							</article>
						{:else}
							<div class="col-span-full rounded-[24px] border border-dashed border-border bg-card p-10 text-center">
								<Megaphone class="mx-auto size-6 text-ink-muted" aria-hidden="true" />
								<p class="mt-2 text-sm font-medium text-ink">Sin campañas con este filtro</p>
								<p class="mt-1 text-xs text-ink-secondary">
									Crea una campaña desde cualquier publicación para medir conversaciones reales en CRM.
								</p>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}
