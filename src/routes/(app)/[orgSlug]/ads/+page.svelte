<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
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
		Send,
		Copy,
		Check,
		Globe,
		CreditCard,
		Webhook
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
	let trackingFeedback = $state<{ ok: boolean; text: string } | null>(null);
	let trackingBusy = $state(false);
	let newSiteDomain = $state('');
	let newSiteCaptureForms = $state(true);
	let customHostnameDraft = $state<Record<string, string>>({});
	let modeTabBySite = $state<Record<string, 'custom_domain' | 'okeo_pixel'>>({});
	let generatedWebhookToken = $state<string | null>(null);
	let stripeBusy = $state(false);
	let copiedKey = $state<string | null>(null);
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

	async function copyText(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
			copiedKey = key;
			setTimeout(() => {
				if (copiedKey === key) copiedKey = null;
			}, 1800);
		} catch {
			// clipboard unavailable
		}
	}

	async function connectStripeSales() {
		if (data.denied || stripeBusy) return;
		stripeBusy = true;
		trackingFeedback = null;
		try {
			const res = await fetch('/api/ads/sales-sources/stripe', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ organizationId: data.org.id })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				authUrl?: string;
				error?: string;
			};
			if (!res.ok || !payload.authUrl) {
				trackingFeedback = {
					ok: false,
					text: payload.error ?? 'No se pudo iniciar la conexión con Stripe.'
				};
				return;
			}
			window.location.href = payload.authUrl;
		} catch {
			trackingFeedback = {
				ok: false,
				text: 'Error de red al conectar Stripe.'
			};
		} finally {
			stripeBusy = false;
		}
	}

	let stripeSalesSource = $derived(
		data.denied ? null : data.salesSources.find((s) => s.source_type === 'stripe' && s.is_active) ?? null
	);
	let webhookSalesSource = $derived(
		data.denied ? null : data.salesSources.find((s) => s.source_type === 'webhook' && s.is_active) ?? null
	);
	let appOrigin = $derived(page.url.origin);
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
												ID de cuenta conectada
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

					<!-- Tracking Web y Fuentes de Venta (Best of Both Worlds) -->
					<div class="space-y-4 border-t border-border pt-6">
						<div class="flex flex-wrap items-start justify-between gap-3">
							<div>
								<h3 class="text-base font-semibold text-ink">
									Tracking Web y Fuentes de Venta (Purchase)
								</h3>
								<p class="mt-0.5 text-xs text-ink-secondary">
									Captura clics de anuncios (`fbclid`, `gclid`, `ttclid`) en tu sitio web y reporta compras reales desde Stripe, tu tienda/POS o el pipeline.
								</p>
							</div>
							<span class="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink-secondary">
								{data.trackingSites.length} sitios · {data.salesSources.length + 1} fuentes
							</span>
						</div>

						{#if data.salesBanner}
							<p
								role={data.salesBanner.ok ? 'status' : 'alert'}
								class="rounded-xl px-4 py-2.5 text-xs {data.salesBanner.ok
									? 'bg-mint-soft text-sage-ink'
									: 'bg-peach-soft/70 text-amber-ink'}"
							>
								{data.salesBanner.text}
							</p>
						{/if}

						{#if trackingFeedback}
							<p
								role={trackingFeedback.ok ? 'status' : 'alert'}
								class="rounded-xl px-4 py-2.5 text-xs {trackingFeedback.ok
									? 'bg-mint-soft text-sage-ink'
									: 'bg-peach-soft/70 text-amber-ink'}"
							>
								{trackingFeedback.text}
							</p>
						{/if}

						<div class="grid gap-6 lg:grid-cols-2">
							<!-- Sitio Web / Pixel -->
							<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
								<div class="flex items-center gap-2">
									<Globe class="size-4 text-ink-secondary" aria-hidden="true" />
									<div>
										<h4 class="text-sm font-semibold text-ink">Sitio Web y Píxel de Atribución</h4>
										<p class="text-xs text-ink-muted">
											Usa tu propio subdominio 1st-party (`t.tudominio.com`) o instala el script sin DNS al instante.
										</p>
									</div>
								</div>

								{#if data.trackingSites.length > 0}
									<div class="space-y-3">
										{#each data.trackingSites as site (site.id)}
											{@const activeMode =
												modeTabBySite[site.id] ??
												(site.custom_hostname ? 'custom_domain' : 'okeo_pixel')}
											{@const okeoSnippet =
												`<script src="${appOrigin}/t/p.js?k=${site.public_key}" async><` +
												`/script>`}
											{@const trackExample = `window.okeoTrack('Purchase', { value: 99, currency: '${data.org.currency}', email: 'cliente@ejemplo.com' });`}
											<div class="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
												<div class="flex flex-wrap items-center justify-between gap-2">
													<div class="min-w-0">
														<p class="font-semibold text-ink">{site.domain}</p>
														<p class="text-[11px] text-ink-muted">
															Clave: {site.public_key}
															{#if site.custom_hostname}
																· 1st-party: {site.custom_hostname}
															{/if}
														</p>
													</div>
													<div class="flex items-center gap-1.5">
														<span
															class="rounded-full px-2 py-0.5 text-[11px] font-medium {site.custom_hostname_status === 'active' || site.setup_status === 'ready'
																? 'bg-mint-soft text-sage-ink'
																: 'bg-surface text-ink-secondary'}"
														>
															{site.custom_hostname_status === 'active'
																? 'DNS activo'
																: site.custom_hostname
																	? `DNS: ${site.custom_hostname_status ?? 'pendiente'}`
																	: 'Listo (sin DNS)'}
														</span>
														{#if canManage}
															<form
																method="POST"
																action="?/deleteTrackingSite"
																use:enhance={() => {
																	trackingBusy = true;
																	return async ({ result }) => {
																		trackingBusy = false;
																		if (result.type === 'success') {
																			trackingFeedback = { ok: true, text: 'Sitio eliminado.' };
																			await invalidate('app:ads');
																		}
																	};
																}}
															>
																<input type="hidden" name="organizationId" value={data.org.id} />
																<input type="hidden" name="siteRowId" value={site.id} />
																<button
																	type="submit"
																	disabled={trackingBusy}
																	aria-label="Eliminar sitio {site.domain}"
																	class="rounded-full p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-50"
																>
																	<Trash2 class="size-3.5" />
																</button>
															</form>
														{/if}
													</div>
												</div>

												<!-- Switcher de modo -->
												<div class="inline-flex rounded-full border border-border bg-surface/60 p-0.5 text-[11px]">
													<button
														type="button"
														onclick={() => (modeTabBySite[site.id] = 'custom_domain')}
														class="rounded-full px-3 py-1 font-medium transition-colors {activeMode === 'custom_domain'
															? 'bg-card text-ink shadow-xs'
															: 'text-ink-secondary hover:text-ink'}"
													>
														Dominio propio (Recomendado)
													</button>
													<button
														type="button"
														onclick={() => (modeTabBySite[site.id] = 'okeo_pixel')}
														class="rounded-full px-3 py-1 font-medium transition-colors {activeMode === 'okeo_pixel'
															? 'bg-card text-ink shadow-xs'
															: 'text-ink-secondary hover:text-ink'}"
													>
														Instalación rápida sin DNS
													</button>
												</div>

												{#if activeMode === 'custom_domain'}
													<div class="space-y-2.5 rounded-lg border border-border/80 bg-surface/30 p-3">
														{#if canManage}
															<form
																method="POST"
																action="?/setTrackingCustomHostname"
																class="flex flex-wrap items-end gap-2"
																use:enhance={() => {
																	trackingBusy = true;
																	trackingFeedback = null;
																	return async ({ result }) => {
																		trackingBusy = false;
																		if (result.type === 'success') {
																			trackingFeedback = {
																				ok: true,
																				text: 'Subdominio 1st-party guardado. Agrega el CNAME y verifica.'
																			};
																			await invalidate('app:ads');
																		} else if (result.type === 'failure') {
																			const d = result.data as { error?: string } | undefined;
																			trackingFeedback = {
																				ok: false,
																				text: d?.error ?? 'No se pudo configurar el subdominio.'
																			};
																		}
																	};
																}}
															>
																<input type="hidden" name="organizationId" value={data.org.id} />
																<input type="hidden" name="siteRowId" value={site.id} />
																<div class="min-w-[180px] flex-1">
																	<label
																		for="cname-{site.id}"
																		class="block text-[11px] font-medium text-ink-secondary"
																	>
																		Subdominio 1st-party
																	</label>
																	<input
																		id="cname-{site.id}"
																		type="text"
																		name="customHostname"
																		required
																		placeholder="t.{site.domain}"
																		value={customHostnameDraft[site.id] ?? site.custom_hostname ?? `t.${site.domain}`}
																		oninput={(e) => {
																			customHostnameDraft[site.id] = (e.currentTarget as HTMLInputElement).value;
																		}}
																		class="mt-1 h-8 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
																	/>
																</div>
																<button
																	type="submit"
																	disabled={trackingBusy}
																	class="inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-[11px] font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
																>
																	Guardar subdominio
																</button>
															</form>
														{/if}

														{#if site.custom_hostname && site.dns_cname_target}
															<div class="space-y-1.5 rounded-lg bg-card p-2.5 text-[11px]">
																<p class="font-medium text-ink">Registro DNS (CNAME)</p>
																<div class="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-ink-secondary">
																	<span class="text-ink-muted">Name:</span>
																	<code class="truncate font-mono text-ink">{site.dns_cname_name ?? 't'}</code>
																	<button
																		type="button"
																		onclick={() => copyText(site.dns_cname_name ?? 't', `name-${site.id}`)}
																		class="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
																	>
																		{#if copiedKey === `name-${site.id}`}
																			<Check class="size-3" />
																		{:else}
																			<Copy class="size-3" />
																		{/if}
																	</button>
																	<span class="text-ink-muted">Target:</span>
																	<code class="truncate font-mono text-ink">{site.dns_cname_target}</code>
																	<button
																		type="button"
																		onclick={() => copyText(site.dns_cname_target ?? '', `target-${site.id}`)}
																		class="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
																	>
																		{#if copiedKey === `target-${site.id}`}
																			<Check class="size-3" />
																		{:else}
																			<Copy class="size-3" />
																		{/if}
																	</button>
																</div>

																{#if canManage}
																	<form
																		method="POST"
																		action="?/refreshTrackingSite"
																		class="pt-1"
																		use:enhance={() => {
																			trackingBusy = true;
																			return async ({ result }) => {
																				trackingBusy = false;
																				if (result.type === 'success') {
																					trackingFeedback = { ok: true, text: 'Estado DNS actualizado.' };
																					await invalidate('app:ads');
																				}
																			};
																		}}
																	>
																		<input type="hidden" name="organizationId" value={data.org.id} />
																		<input type="hidden" name="siteRowId" value={site.id} />
																		<button
																			type="submit"
																			disabled={trackingBusy}
																			class="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-surface/80 disabled:opacity-50"
																		>
																			<RefreshCw class="size-3" />
																			<span>Verificar DNS</span>
																		</button>
																	</form>
																{/if}
															</div>
														{/if}

														{#if site.install_snippet}
															<div class="space-y-1">
																<div class="flex items-center justify-between">
																	<span class="text-[11px] font-medium text-ink-secondary">
																		Snippet 1st-party (`&lt;head&gt;`)
																	</span>
																	<button
																		type="button"
																		onclick={() => copyText(site.install_snippet ?? '', `snip1p-${site.id}`)}
																		class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
																	>
																		{#if copiedKey === `snip1p-${site.id}`}
																			<Check class="size-3" />
																			<span>Copiado</span>
																		{:else}
																			<Copy class="size-3" />
																			<span>Copiar</span>
																		{/if}
																	</button>
																</div>
																<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{site.install_snippet}</pre>
															</div>
														{/if}
													</div>
												{:else}
													<div class="space-y-2 rounded-lg border border-border/80 bg-surface/30 p-3">
														<div class="flex items-center justify-between">
															<span class="text-[11px] font-medium text-ink-secondary">
																1. Pega este script en tu `&lt;head&gt;` (sin DNS)
															</span>
															<button
																type="button"
																onclick={() => copyText(okeoSnippet, `oksnip-${site.id}`)}
																class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
															>
																{#if copiedKey === `oksnip-${site.id}`}
																	<Check class="size-3" />
																	<span>Copiado</span>
																{:else}
																	<Copy class="size-3" />
																	<span>Copiar</span>
																{/if}
															</button>
														</div>
														<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{okeoSnippet}</pre>

														<div class="flex items-center justify-between pt-1">
															<span class="text-[11px] font-medium text-ink-secondary">
																2. Dispara `Purchase` en tu página de gracias (opcional si usas Stripe o Webhook)
															</span>
															<button
																type="button"
																onclick={() => copyText(trackExample, `oktrk-${site.id}`)}
																class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
															>
																{#if copiedKey === `oktrk-${site.id}`}
																	<Check class="size-3" />
																	<span>Copiado</span>
																{:else}
																	<Copy class="size-3" />
																	<span>Copiar</span>
																{/if}
															</button>
														</div>
														<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{trackExample}</pre>
													</div>
												{/if}
											</div>
										{/each}
									</div>
								{/if}

								{#if canManage}
									<form
										method="POST"
										action="?/createTrackingSite"
										class="space-y-2.5 border-t border-border/70 pt-3"
										use:enhance={() => {
											trackingBusy = true;
											trackingFeedback = null;
											return async ({ result }) => {
												trackingBusy = false;
												if (result.type === 'success') {
													newSiteDomain = '';
													const d = result.data as { warning?: string } | undefined;
													trackingFeedback = {
														ok: true,
														text: d?.warning
															? `Sitio registrado (modo píxel Okeo). Aviso: ${d.warning}`
															: 'Sitio web registrado. Copia tu código de tracking.'
													};
													await invalidate('app:ads');
												} else if (result.type === 'failure') {
													const d = result.data as { error?: string } | undefined;
													trackingFeedback = {
														ok: false,
														text: d?.error ?? 'No se pudo registrar el sitio.'
													};
												}
											};
										}}
									>
										<input type="hidden" name="organizationId" value={data.org.id} />
										<div class="flex flex-wrap items-end gap-2">
											<div class="min-w-[180px] flex-1">
												<label for="tracking-domain" class="block text-[11px] font-medium text-ink-secondary">
													Dominio de tu sitio web
												</label>
												<input
													id="tracking-domain"
													type="text"
													name="domain"
													required
													placeholder="https://tudominio.com"
													bind:value={newSiteDomain}
													class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
												/>
											</div>
											<button
												type="submit"
												disabled={trackingBusy}
												class="inline-flex h-9 items-center rounded-full bg-ink px-4 text-xs font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
											>
												Registrar sitio
											</button>
										</div>
										<label class="inline-flex items-center gap-2 text-[11px] text-ink-secondary">
											<input
												type="checkbox"
												name="captureForms"
												bind:checked={newSiteCaptureForms}
												class="rounded border-border"
											/>
											<span>Capturar formularios web automáticamente como `Lead`</span>
										</label>
									</form>
								{/if}
							</div>

							<!-- Fuentes de Venta (Stripe + Webhook + CRM) -->
							<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
								<div>
									<h4 class="text-sm font-semibold text-ink">¿Cómo cobran tus ventas? (Disparadores de Purchase)</h4>
									<p class="mt-0.5 text-xs text-ink-muted">
										Conecta tu procesador de pagos o tienda para reportar compras automáticamente sin consumir cupos de canales.
									</p>
								</div>

								<!-- 1. Stripe Connect (SaaS / Digital) -->
								<div class="space-y-2 rounded-xl border border-border bg-card p-4 text-xs">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-2">
											<CreditCard class="size-4 text-ink-secondary" aria-hidden="true" />
											<div>
												<p class="font-semibold text-ink">Stripe (SaaS y productos digitales)</p>
												<p class="text-[11px] text-ink-muted">
													Conexión solo lectura: cada pago confirmado dispara `Purchase` y los reembolsos se ajustan solos.
												</p>
											</div>
										</div>
										{#if stripeSalesSource}
											<div class="flex items-center gap-1.5">
												<span class="rounded-full bg-mint-soft px-2.5 py-0.5 text-[11px] font-medium text-sage-ink">
													Conectado · {stripeSalesSource.label}
												</span>
												{#if canManage}
													<form
														method="POST"
														action="?/deleteSalesSource"
														use:enhance={() => {
															trackingBusy = true;
															return async ({ result }) => {
																trackingBusy = false;
																if (result.type === 'success') {
																	await invalidate('app:ads');
																}
															};
														}}
													>
														<input type="hidden" name="organizationId" value={data.org.id} />
														<input type="hidden" name="sourceRowId" value={stripeSalesSource.id} />
														<button
															type="submit"
															disabled={trackingBusy}
															aria-label="Desconectar Stripe"
															class="rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink"
														>
															<Trash2 class="size-3.5" />
														</button>
													</form>
												{/if}
											</div>
										{:else if canManage}
											<button
												type="button"
												onclick={connectStripeSales}
												disabled={stripeBusy}
												class="inline-flex h-8 shrink-0 items-center rounded-full bg-ink px-3.5 text-[11px] font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
											>
												{stripeBusy ? 'Conectando...' : 'Conectar Stripe'}
											</button>
										{/if}
									</div>
								</div>

								<!-- 2. Webhook de Ventas (Shopify / POS / Zapier / Make) -->
								<div class="space-y-2.5 rounded-xl border border-border bg-card p-4 text-xs">
									<div class="flex items-start justify-between gap-2">
										<div class="flex items-center gap-2">
											<Webhook class="size-4 text-ink-secondary" aria-hidden="true" />
											<div>
												<p class="font-semibold text-ink">Shopify, POS, Zapier o Webhook propio</p>
												<p class="text-[11px] text-ink-muted">
													Envía órdenes pagadas (`email`/`phone` + monto) para cerrar el deal en Okeo como Ganado y disparar `Purchase`.
												</p>
											</div>
										</div>
										{#if canManage}
											<form
												method="POST"
												action="?/generateConversionWebhook"
												use:enhance={() => {
													trackingBusy = true;
													trackingFeedback = null;
													return async ({ result }) => {
														trackingBusy = false;
														if (result.type === 'success') {
															const d = result.data as { webhookToken?: string } | undefined;
															if (d?.webhookToken) generatedWebhookToken = d.webhookToken;
															trackingFeedback = {
																ok: true,
																text: 'URL de webhook generada. Cópiala ahora (solo se muestra una vez).'
															};
															await invalidate('app:ads');
														}
													};
												}}
											>
												<input type="hidden" name="organizationId" value={data.org.id} />
												<input type="hidden" name="label" value="Webhook de Ventas" />
												<button
													type="submit"
													disabled={trackingBusy}
													class="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-surface/80 disabled:opacity-50"
												>
													{webhookSalesSource ? 'Rotar URL' : 'Generar URL'}
												</button>
											</form>
										{/if}
									</div>

									{#if generatedWebhookToken}
										{@const fullWebhookUrl = `${appOrigin}/api/webhooks/conversions/${generatedWebhookToken}`}
										<div class="space-y-1.5 rounded-lg border border-border bg-surface/50 p-2.5">
											<div class="flex items-center justify-between">
												<span class="text-[11px] font-medium text-sage-ink">Endpoint POST (guárdalo ahora)</span>
												<button
													type="button"
													onclick={() => copyText(fullWebhookUrl, 'wh-url')}
													class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
												>
													{#if copiedKey === 'wh-url'}
														<Check class="size-3" />
														<span>Copiado</span>
													{:else}
														<Copy class="size-3" />
														<span>Copiar URL</span>
													{/if}
												</button>
											</div>
											<code class="block break-all font-mono text-[11px] text-ink">{fullWebhookUrl}</code>
										</div>
									{:else if webhookSalesSource}
										<p class="text-[11px] text-ink-muted">
											Webhook activo (`.../conversions/{webhookSalesSource.webhook_token_prefix ?? 'ok_wh_'}***`). Haz clic en <strong>Rotar URL</strong> si necesitas generar un nuevo secreto.
										</p>
									{/if}

									<pre class="overflow-x-auto rounded-lg bg-surface/50 p-2 text-[11px] text-ink-secondary">{`POST /api/webhooks/conversions/<token>
{ "eventName": "Purchase", "orderId": "ord_101", "value": 499, "currency": "${data.org.currency}", "email": "cliente@dominio.com", "phone": "+5255..." }`}</pre>
								</div>

								<!-- 3. CRM / Negocio Físico / WhatsApp -->
								<div class="rounded-xl border border-border bg-card p-4 text-xs">
									<p class="font-semibold text-ink">Negocios físicos, citas y ventas por DM / WhatsApp</p>
									<p class="mt-0.5 text-[11px] text-ink-muted">
										Activo automáticamente: cuando mueves un deal a <strong>Ganado</strong> en el Pipeline, Okeo envía `Purchase` con teléfono/email y el `ctwa_clid` de Click-to-WhatsApp (`business_messaging`).
									</p>
								</div>
							</div>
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
											<th scope="col" class="py-2.5 pr-4 font-normal">Origen</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Valor</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Estado</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Señales / Detalle</th>
											<th scope="col" class="py-2.5 font-normal">Fecha</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-border text-xs">
										{#each data.conversionEvents as ev (ev.id)}
											<tr>
												<th scope="row" class="py-2.5 pr-4 font-medium text-ink">
													{ev.event_name}
												</th>
												<td data-label="Origen" class="py-2.5 pr-4">
													<span class="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
														{ev.action_source}
													</span>
												</td>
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
												<td data-label="Detalle" class="max-w-xs py-2.5 pr-4 text-ink-muted">
													{#if ev.match_signals && ev.match_signals.length > 0}
														<div class="mb-1 flex flex-wrap gap-1">
															{#each ev.match_signals as sig}
																<span class="rounded bg-surface px-1.5 py-0.5 text-[10px] text-ink-secondary">
																	{sig}
																</span>
															{/each}
														</div>
													{/if}
													<span class="block truncate">{ev.error_detail ?? ev.event_id}</span>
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
														count === 1
															? '1 campaña sincronizada.'
															: count > 1
																? `${count} campañas sincronizadas.`
																: 'Campañas al día.'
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
