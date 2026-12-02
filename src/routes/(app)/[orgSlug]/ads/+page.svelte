<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import AdCampaignWizard from '$lib/components/ads/AdCampaignWizard.svelte';
	import AdCampaignDetail from '$lib/components/ads/AdCampaignDetail.svelte';
	import { subscribeOrgRealtime } from '$lib/supabase/realtime';
	import { hasMinRole, type AdCampaign, type AdsPlatform } from '$lib/types/domain';
	import {
		Plus,
		Megaphone,
		BarChart3,
		Image as ImageIcon,
		RefreshCw,
		Trash2,
		Send
	} from 'lucide-svelte';

	let { data } = $props();

	let composing = $state(false);
	let editingDraft = $state<AdCampaign | null>(null);
	let selectedCampaignId = $state<string | null>(null);
	let statusFilter = $state<'all' | 'active' | 'draft' | 'paused'>('all');
	let syncingAds = $state(false);
	let adsFeedback = $state<{ ok: boolean; text: string } | null>(null);
	let capiFeedback = $state<{ ok: boolean; text: string } | null>(null);
	let capiPlatform = $state<AdsPlatform>('metaads');
	let capiChannelId = $state('');
	let capiExternalAccountId = $state('');
	let capiDestinationId = $state('');
	let capiLabel = $state('');
	let capiBusy = $state(false);
	let lastHandledKey = '';

	let canAct = $derived(!data.denied && hasMinRole(data.effectiveRole, 'agent'));
	let canManage = $derived(!data.denied && hasMinRole(data.effectiveRole, 'admin'));
	let adsChannels = $derived(
		data.denied
			? []
			: data.channels.filter(
					(c) =>
						c.status === 'active' &&
						(c.platform === 'metaads' ||
							c.platform === 'googleads' ||
							c.platform === 'tiktokads' ||
							c.platform === 'instagram' ||
							c.platform === 'facebook')
				)
	);
	let sortedStages = $derived(
		data.denied ? [] : [...data.stages].sort((a, b) => a.position - b.position)
	);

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
			tables: ['ad_campaigns', 'ad_conversion_events'],
			onChange: () => void invalidate('app:ads')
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

	let postsById = $derived(new Map(data.denied ? [] : data.posts.map((p) => [p.id, p])));
	let statsByCampaignId = $derived.by(() => {
		const map = new Map<string, { conversations: number; deals: number }>();
		if (data.denied) return map;
		for (const c of data.conversations) {
			if (!c.source_ad_id) continue;
			const entry = map.get(c.source_ad_id);
			if (entry) entry.conversations += 1;
			else map.set(c.source_ad_id, { conversations: 1, deals: 0 });
		}
		for (const d of data.deals) {
			if (!d.source_ad_id) continue;
			const entry = map.get(d.source_ad_id);
			if (entry) entry.deals += 1;
			else map.set(d.source_ad_id, { conversations: 0, deals: 1 });
		}
		return map;
	});

	function postFor(postId: string | null) {
		if (data.denied || !postId) return null;
		return postsById.get(postId) ?? null;
	}

	function statsForCampaign(campaignId: string) {
		return statsByCampaignId.get(campaignId) ?? { conversations: 0, deals: 0 };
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
		await invalidate('app:ads');
		selectedCampaignId = campaign.id;
	}

	async function handleDraftDeleted() {
		selectedCampaignId = null;
		editingDraft = null;
		adsFeedback = { ok: true, text: 'Borrador de campaña eliminado.' };
		await invalidate('app:ads');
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
					onStatusChanged={() => void invalidate('app:ads')}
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

				<!-- Conversiones CAPI (Round-Trip, Deep Dive 3C) -->
				<section
					id="capi"
					class="mt-6 space-y-6 rounded-[24px] border border-border bg-card p-6 sm:p-8"
				>
					<div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
						<div>
							<h2 class="text-xl font-semibold tracking-tight text-ink">
								Conversiones CAPI (Round-Trip)
							</h2>
							<p class="mt-1 text-sm text-ink-secondary">
								Envía automáticamente eventos de calificación y venta a Meta, Google o TikTok cuando una oportunidad cambia de etapa.
							</p>
						</div>
						<span class="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink-secondary">
							{data.capiDestinations.filter((d) => d.is_active).length} destinos activos
						</span>
					</div>

					{#if capiFeedback}
						<p
							role={capiFeedback.ok ? 'status' : 'alert'}
							class="rounded-xl px-4 py-2.5 text-xs {capiFeedback.ok
								? 'bg-mint-soft text-sage-ink'
								: 'bg-peach-soft/70 text-amber-ink'}"
						>
							{capiFeedback.text}
						</p>
					{/if}

					<div class="grid gap-6 lg:grid-cols-2">
						<!-- Destinos CAPI -->
						<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
							<div>
								<h3 class="text-sm font-semibold text-ink">Destinos de conversión (Píxeles / Acciones)</h3>
								<p class="mt-0.5 text-xs text-ink-muted">
									Vincula el Pixel ID o Conversion Action ID de tu cuenta publicitaria conectada.
								</p>
							</div>

							{#if data.capiDestinations.length > 0}
								<ul class="divide-y divide-border rounded-xl border border-border bg-card">
									{#each data.capiDestinations as dest (dest.id)}
										<li class="flex items-center justify-between gap-3 px-4 py-3 text-xs">
											<div class="min-w-0">
												<p class="font-medium text-ink">
													{dest.label || dest.destination_id}
													<span class="ml-1.5 rounded-full bg-surface px-2 py-0.5 text-[10px] uppercase text-ink-secondary">
														{dest.platform}
													</span>
												</p>
												<p class="mt-0.5 truncate text-[11px] text-ink-muted">
													Cuenta: {dest.external_account_id} · Destino: {dest.destination_id}
												</p>
											</div>
											{#if canManage}
												<form
													method="POST"
													action="?/deleteCapiDestination"
													use:enhance={() => {
														capiBusy = true;
														return async ({ result }) => {
															capiBusy = false;
															if (result.type === 'success') {
																capiFeedback = { ok: true, text: 'Destino CAPI eliminado.' };
																await invalidate('app:ads');
															}
														};
													}}
												>
													<input type="hidden" name="organizationId" value={data.org.id} />
													<input type="hidden" name="destinationRowId" value={dest.id} />
													<button
														type="submit"
														disabled={capiBusy}
														aria-label="Eliminar destino {dest.destination_id}"
														class="inline-flex size-8 items-center justify-center rounded-lg border border-border text-ink-muted hover:text-amber-ink"
													>
														<Trash2 class="size-3.5" aria-hidden="true" />
													</button>
												</form>
											{/if}
										</li>
									{/each}
								</ul>
							{:else}
								<p class="rounded-xl border border-dashed border-border bg-card px-4 py-3 text-xs text-ink-muted">
									Aún no hay destinos CAPI configurados. Agrega tu Pixel ID abajo.
								</p>
							{/if}

							{#if canManage}
								<form
									method="POST"
									action="?/upsertCapiDestination"
									use:enhance={() => {
										capiBusy = true;
										capiFeedback = null;
										return async ({ result }) => {
											capiBusy = false;
											if (result.type === 'success') {
												capiDestinationId = '';
												capiLabel = '';
												capiFeedback = { ok: true, text: 'Destino CAPI guardado.' };
												await invalidate('app:ads');
											} else if (result.type === 'failure') {
												capiFeedback = {
													ok: false,
													text:
														(result.data as { error?: string } | undefined)?.error ??
														'No se pudo guardar el destino CAPI'
												};
											}
										};
									}}
									class="space-y-3 border-t border-border pt-4"
								>
									<input type="hidden" name="organizationId" value={data.org.id} />
									<div class="grid gap-3 sm:grid-cols-2">
										<div>
											<label for="capi-platform" class="block text-[11px] font-medium text-ink-secondary">
												Plataforma
											</label>
											<select
												id="capi-platform"
												name="platform"
												bind:value={capiPlatform}
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											>
												<option value="metaads">Meta Ads</option>
												<option value="googleads">Google Ads</option>
												<option value="tiktokads">TikTok Ads</option>
											</select>
										</div>
										<div>
											<label for="capi-channel" class="block text-[11px] font-medium text-ink-secondary">
												Canal vinculado (opcional)
											</label>
											<select
												id="capi-channel"
												name="channelId"
												bind:value={capiChannelId}
												onchange={() => {
													const match = adsChannels.find((ch) => ch.id === capiChannelId);
													if (match && !capiExternalAccountId) {
														capiExternalAccountId = match.external_account_id;
													}
												}}
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											>
												<option value="">Seleccionar canal</option>
												{#each adsChannels as ch (ch.id)}
													<option value={ch.id}>{ch.display_name} ({ch.platform})</option>
												{/each}
											</select>
										</div>
									</div>

									<div class="grid gap-3 sm:grid-cols-2">
										<div>
											<label for="capi-account" class="block text-[11px] font-medium text-ink-secondary">
												ID de cuenta en Zernio
											</label>
											<input
												id="capi-account"
												name="externalAccountId"
												type="text"
												required
												bind:value={capiExternalAccountId}
												placeholder="Ej. acc_meta_123"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
										<div>
											<label for="capi-dest-id" class="block text-[11px] font-medium text-ink-secondary">
												Pixel / Conversion ID
											</label>
											<input
												id="capi-dest-id"
												name="destinationId"
												type="text"
												required
												bind:value={capiDestinationId}
												placeholder="Ej. 123456789012345"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
									</div>

									<div class="flex flex-wrap items-end gap-3">
										<div class="min-w-[180px] flex-1">
											<label for="capi-label" class="block text-[11px] font-medium text-ink-secondary">
												Etiqueta (opcional)
											</label>
											<input
												id="capi-label"
												name="label"
												type="text"
												bind:value={capiLabel}
												placeholder="Ej. Pixel Principal MX"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
										<button
											type="submit"
											disabled={capiBusy}
											class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
										>
											<Send class="size-3.5" aria-hidden="true" />
											<span>Guardar destino</span>
										</button>
									</div>
								</form>
							{/if}
						</div>

						<!-- Mapeo de Etapas → Evento CAPI -->
						<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
							<div>
								<h3 class="text-sm font-semibold text-ink">Mapeo de etapas del pipeline</h3>
								<p class="mt-0.5 text-xs text-ink-muted">
									Elige qué evento recibe tu plataforma publicitaria al mover un prospecto. «Disqualified» bloquea el envío positivo.
								</p>
							</div>

							<form
								method="POST"
								action="?/updateStageCapiMappings"
								use:enhance={() => {
									capiBusy = true;
									capiFeedback = null;
									return async ({ result }) => {
										capiBusy = false;
										if (result.type === 'success') {
											capiFeedback = { ok: true, text: 'Mapeo de etapas CAPI guardado.' };
											await invalidate('app:ads');
										} else if (result.type === 'failure') {
											capiFeedback = {
												ok: false,
												text:
													(result.data as { error?: string } | undefined)?.error ??
													'No se pudo guardar el mapeo'
											};
										}
									};
								}}
								class="space-y-3"
							>
								<input type="hidden" name="organizationId" value={data.org.id} />
								<div class="divide-y divide-border rounded-xl border border-border bg-card px-4">
									{#each sortedStages as stage (stage.id)}
										<div class="flex items-center justify-between gap-3 py-2.5">
											<div class="min-w-0">
												<p class="truncate text-xs font-medium text-ink">{stage.name}</p>
												<p class="text-[11px] text-ink-muted">
													{stage.is_terminal ? 'Etapa terminal' : 'Etapa abierta'}
												</p>
											</div>
											<select
												name="capi_{stage.id}"
												disabled={!canManage}
												aria-label="Evento CAPI para {stage.name}"
												value={stage.capi_event_name ?? ''}
												class="h-8 rounded-lg border border-border bg-card px-2 text-xs text-ink disabled:opacity-60"
											>
												<option value="">Sin evento</option>
												<option value="Lead">Lead</option>
												<option value="QualifiedLead">QualifiedLead</option>
												<option value="Purchase">Purchase</option>
												<option value="Disqualified">Disqualified (no enviar)</option>
											</select>
										</div>
									{/each}
								</div>
								{#if canManage}
									<button
										type="submit"
										disabled={capiBusy}
										class="inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
									>
										Guardar mapeo de etapas
									</button>
								{/if}
							</form>
						</div>
					</div>

					<!-- Registro reciente de conversiones -->
					<div class="space-y-3">
						<h3 class="text-sm font-semibold text-ink">Registro reciente de conversiones</h3>
						{#if data.conversionEvents.length > 0}
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div tabindex="0" role="region" aria-label="Eventos de conversión CAPI" class="table-wrapper">
								<table>
									<thead>
										<tr class="border-b border-border text-left text-xs font-normal text-ink-muted">
											<th scope="col" class="py-2.5 pr-4 font-normal">Evento</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Valor</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Estado</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Detalle</th>
											<th scope="col" class="py-2.5 font-normal">Fecha</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-border text-xs">
										{#each data.conversionEvents as ev (ev.id)}
											<tr>
												<th scope="row" class="py-2.5 pr-4 font-medium text-ink">
													{ev.event_name}
												</th>
												<td data-label="Valor" class="py-2.5 pr-4 text-ink-secondary">
													{ev.value_cents > 0 ? formatCurrencyCents(ev.value_cents, ev.currency) : '—'}
												</td>
												<td data-label="Estado" class="py-2.5 pr-4">
													<span
														class="rounded-full px-2 py-0.5 text-[11px] font-medium {ev.status === 'sent'
															? 'bg-mint-soft text-sage-ink'
															: ev.status === 'failed'
																? 'bg-peach-soft/70 text-amber-ink'
																: 'bg-surface text-ink-secondary'}"
													>
														{ev.status === 'sent'
															? 'Enviado'
															: ev.status === 'queued'
																? 'En cola'
																: ev.status === 'skipped'
																	? 'Omitido'
																	: 'Error'}
													</span>
												</td>
												<td data-label="Detalle" class="max-w-xs truncate py-2.5 pr-4 text-ink-muted">
													{ev.error_detail ?? ev.event_id}
												</td>
												<td data-label="Fecha" class="py-2.5 text-ink-muted">
													{formatSyncTimestamp(ev.sent_at ?? ev.created_at)}
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{:else}
							<p class="rounded-xl border border-dashed border-border px-4 py-4 text-xs text-ink-muted">
								Todavía no se han disparado eventos CAPI en este workspace. Mueve una oportunidad mapeada en el Pipeline para registrar el primero.
							</p>
						{/if}
					</div>
				</section>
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
							<a
								href="/{data.org.slug}/ads?tab=results#capi"
								class="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink transition-colors hover:bg-surface"
							>
								<span>Conversiones CAPI</span>
								<span class="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-secondary">
									{data.capiDestinations.filter((d) => d.is_active).length}
								</span>
							</a>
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
												await invalidate('app:ads');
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
