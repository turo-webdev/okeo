<script lang="ts">
	import { enhance } from '$app/forms';
	import type { AdCampaign, ContentPost } from '$lib/types/domain';
	import { formatPlatformLabel } from '$lib/utils/format';
	import { ArrowLeft, Check, Copy, Image as ImageIcon, Sparkles } from 'lucide-svelte';

	interface AdAccountOption {
		adAccountId: string;
		name: string;
		currency: string;
		businessName?: string;
		status?: string;
		externalAccountId: string;
		platform: AdCampaign['platform'];
	}

	interface Props {
		orgId: string;
		orgSlug: string;
		currency: string;
		posts: ContentPost[];
		initialPostId?: string | null;
		editingDraft?: AdCampaign | null;
		zernioLive?: boolean;
		adAccounts?: AdAccountOption[];
		adAccountsError?: string | null;
		onCancel: () => void;
		onCreated: (campaign: AdCampaign) => void;
	}

	let {
		orgId,
		orgSlug,
		currency,
		posts,
		initialPostId = null,
		editingDraft = null,
		zernioLive = false,
		adAccounts = [],
		adAccountsError = null,
		onCancel,
		onCreated
	}: Props = $props();

	let step = $state<1 | 2>(1);
	let objective = $state<AdCampaign['objective']>('messages');
	let sourcePostId = $state<string>('');
	let campaignName = $state('');
	let platform = $state<AdCampaign['platform']>('instagram');
	let audienceLabel = $state('Ciudad de México · +10 km');
	let adHeadline = $state('');
	let adBody = $state('');
	let reachOffer = $state('');
	let reachLoading = $state(false);
	let reachError = $state('');
	let reachCopied = $state(false);
	let reachProposal = $state<{
		campaignName: string;
		headline: string;
		primaryText: string;
		callToAction: string;
		suggestedAudience: string;
		suggestedDailyBudget: number;
		rationale: string;
	} | null>(null);
	let adAccountId = $state('');
	let countryCode = $state('MX');
	let linkUrl = $state('');
	let dailyBudgetAmount = $state<number>(150);
	let durationDays = $state<number>(7);
	let submitStatus = $state<'draft' | 'active'>('active');
	let errorMsg = $state('');
	let submitting = $state(false);
	let didInit = false;

	$effect(() => {
		if (!adAccountId && adAccounts.length > 0) {
			adAccountId = adAccounts[0].adAccountId;
		}
		if (didInit) return;
		didInit = true;
		if (editingDraft) {
			campaignName = editingDraft.name;
			sourcePostId = editingDraft.source_post_id ?? '';
			platform = editingDraft.platform;
			objective = editingDraft.objective;
			dailyBudgetAmount = Math.max(20, Math.round(editingDraft.daily_budget_cents / 100));
			durationDays = editingDraft.duration_days;
			audienceLabel =
				typeof editingDraft.metrics?.audience === 'string'
					? editingDraft.metrics.audience
					: 'Ciudad de México · +10 km';
			if (editingDraft.external_ad_account_id) {
				adAccountId = editingDraft.external_ad_account_id;
			}
			return;
		}
		const matched =
			(initialPostId ? posts.find((p) => p.id === initialPostId) : null) ?? posts[0] ?? null;
		if (matched) {
			sourcePostId = matched.id;
			campaignName = `Promo · ${matched.title}`.slice(0, 120);
			platform =
				matched.platform === 'facebook'
					? 'facebook'
					: matched.platform === 'tiktok'
						? 'tiktokads'
						: 'instagram';
		} else {
			campaignName = 'Campaña de mensajes';
		}
	});

	let selectedPost = $derived(posts.find((p) => p.id === sourcePostId) ?? null);
	let maxSpend = $derived(
		Math.max(0, Math.round((Number(dailyBudgetAmount) || 0) * (Number(durationDays) || 0)))
	);

	function formatCurrencyWhole(amount: number): string {
		return new Intl.NumberFormat('es-MX', {
			style: 'currency',
			currency: currency || 'MXN',
			maximumFractionDigits: 0
		}).format(amount);
	}

	function objectiveLabel(obj: AdCampaign['objective']): string {
		if (obj === 'traffic') return 'Visitas al sitio';
		if (obj === 'engagement') return 'Interacción en publicación';
		return 'Conversaciones en Instagram y Facebook';
	}

	function goToReview() {
		errorMsg = '';
		if (!campaignName.trim() || campaignName.trim().length < 2) {
			errorMsg = 'Escribe un nombre para la campaña.';
			return;
		}
		if (!Number.isFinite(dailyBudgetAmount) || dailyBudgetAmount < 20) {
			errorMsg = 'El presupuesto diario mínimo es de 20.';
			return;
		}
		if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 365) {
			errorMsg = 'La duración debe estar entre 1 y 365 días.';
			return;
		}
		if (zernioLive && !adAccountId) {
			errorMsg = 'Selecciona una cuenta publicitaria conectada antes de lanzar la campaña.';
			return;
		}
		if (zernioLive && objective === 'traffic' && !/^https:\/\/[^\s]+$/i.test(linkUrl.trim())) {
			errorMsg = 'Para tráfico al sitio ingresa una URL válida que inicie con https://.';
			return;
		}
		step = 2;
	}

	async function generateWithReach() {
		if (reachLoading) return;
		const cleanOffer = reachOffer.trim();
		if (cleanOffer.length < 2) {
			reachError = 'Describe la oferta o promoción (ej. 20% en limpieza dental esta semana).';
			return;
		}
		reachLoading = true;
		reachError = '';
		try {
			const res = await fetch('/api/ai/ads-copy', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					platform,
					objective,
					offerOrAngle: cleanOffer
				})
			});
			const data = (await res.json()) as {
				error?: string;
				proposal?: typeof reachProposal;
			};
			if (!res.ok || !data.proposal) {
				reachError = data.error || 'No se pudo generar la propuesta con Reach.';
				return;
			}
			reachProposal = data.proposal;
			campaignName = data.proposal.campaignName;
			audienceLabel = data.proposal.suggestedAudience;
			adHeadline = data.proposal.headline;
			adBody = data.proposal.primaryText;
			if (data.proposal.suggestedDailyBudget >= 20) {
				dailyBudgetAmount = data.proposal.suggestedDailyBudget;
			}
		} catch {
			reachError = 'Error de conexión al consultar a Reach.';
		} finally {
			reachLoading = false;
		}
	}

	async function copyReachCopy() {
		if (!adHeadline && !adBody) return;
		try {
			await navigator.clipboard.writeText(
				[adHeadline, adBody, reachProposal?.callToAction].filter(Boolean).join('\n\n')
			);
			reachCopied = true;
			setTimeout(() => (reachCopied = false), 2000);
		} catch {
			// Ignorar si clipboard no está disponible
		}
	}
</script>

<div class="space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-3">
			{#if step === 2}
				<button
					type="button"
					onclick={() => (step = 1)}
					class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface"
				>
					<ArrowLeft class="size-3.5" aria-hidden="true" />
					<span>Editar</span>
				</button>
			{:else}
				<button
					type="button"
					onclick={onCancel}
					class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface"
				>
					<ArrowLeft class="size-3.5" aria-hidden="true" />
					<span>Campañas</span>
				</button>
			{/if}
			<h1 class="text-2xl font-semibold tracking-tight text-ink">
				{step === 1 ? 'Crear campaña' : 'Revisar campaña'}
			</h1>
		</div>

		<span class="text-xs text-ink-secondary">
			{step === 1 ? 'Paso 1 de 2 · Configuración' : 'Paso 2 de 2 · Confirmación'} · {currency}
		</span>
	</div>

	<form
		method="POST"
		action="?/createCampaign"
		use:enhance={() => {
			submitting = true;
			errorMsg = '';
			return async ({ result }) => {
				submitting = false;
				if (result.type === 'success') {
					const payload = result.data as { campaign?: AdCampaign } | undefined;
					if (payload?.campaign) {
						onCreated(payload.campaign);
					}
				} else if (result.type === 'failure') {
					errorMsg =
						(result.data as { error?: string } | undefined)?.error ??
						'No se pudo crear la campaña.';
				}
			};
		}}
		class="space-y-5"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		{#if editingDraft}
			<input type="hidden" name="draftCampaignId" value={editingDraft.id} />
		{/if}
		<input type="hidden" name="sourcePostId" value={sourcePostId} />
		<input type="hidden" name="name" value={campaignName} />
		<input type="hidden" name="platform" value={platform} />
		<input type="hidden" name="objective" value={objective} />
		<input type="hidden" name="currency" value={currency} />
		<input type="hidden" name="dailyBudgetAmount" value={dailyBudgetAmount} />
		<input type="hidden" name="durationDays" value={durationDays} />
		<input type="hidden" name="audienceLabel" value={audienceLabel} />
		<input type="hidden" name="adHeadline" value={adHeadline} />
		<input type="hidden" name="adBody" value={adBody} />
		<input type="hidden" name="adAccountId" value={adAccountId} />
		<input type="hidden" name="countryCode" value={countryCode} />
		<input type="hidden" name="linkUrl" value={linkUrl} />
		<input type="hidden" name="status" value={submitStatus} />

		<div class="grid gap-6 lg:grid-cols-[1.25fr_0.9fr]">
			{#if step === 1}
				<!-- Step 1: Configuration (Frame 34) -->
				<div class="space-y-6 rounded-[24px] border border-border bg-card p-6">
					<!-- Reach Direct-Response Ads Assistant -->
					<div class="rounded-2xl border border-border bg-canvas p-4">
						<div class="flex items-start gap-3">
							<img
								src="/landing/characters/reach.webp"
								alt="Reach"
								width="36"
								height="36"
								class="size-9 shrink-0 rounded-xl object-contain"
							/>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<p class="text-xs font-semibold text-ink">Diseñar anuncio con Reach</p>
									<span class="text-[10px] font-medium text-ink-muted">Usa pool unificado de IA</span>
								</div>
								<p class="mt-0.5 text-[11px] text-ink-secondary">
									Escribe tu oferta o ángulo y Reach genera titular, copy directo, audiencia y presupuesto sugerido.
								</p>
							</div>
						</div>

						<div class="mt-3 flex flex-col gap-2 sm:flex-row">
							<input
								type="text"
								bind:value={reachOffer}
								maxlength={500}
								placeholder="Ej. Consulta de valoración sin costo al escribir hoy por DM"
								class="h-9 flex-1 rounded-xl border border-border bg-card px-3 text-xs text-ink placeholder:text-ink-muted"
							/>
							<button
								type="button"
								disabled={reachLoading}
								onclick={() => void generateWithReach()}
								class="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cta px-3.5 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-50"
							>
								<Sparkles class="size-3.5" aria-hidden="true" />
								<span>{reachLoading ? 'Generando...' : 'Generar con Reach'}</span>
							</button>
						</div>

						{#if reachError}
							<p role="alert" class="mt-2 text-[11px] text-amber-ink">{reachError}</p>
						{/if}

						{#if reachProposal}
							<div class="mt-3 space-y-2 rounded-xl border border-border bg-card p-3 text-xs">
								<div class="flex items-center justify-between gap-2">
									<span class="text-[11px] font-semibold text-accent-ink">
										Propuesta de Reach aplicada
									</span>
									<button
										type="button"
										onclick={() => void copyReachCopy()}
										class="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium text-ink hover:bg-surface"
									>
										{#if reachCopied}
											<Check class="size-3 text-sage-ink" aria-hidden="true" />
											<span>Copiado</span>
										{:else}
											<Copy class="size-3" aria-hidden="true" />
											<span>Copiar copy</span>
										{/if}
									</button>
								</div>
								<div class="grid gap-2 sm:grid-cols-2">
									<div>
										<label for="reach-headline" class="block text-[10px] font-medium text-ink-muted">
											Titular del anuncio
										</label>
										<input
											id="reach-headline"
											type="text"
											bind:value={adHeadline}
											maxlength={120}
											class="mt-1 h-8 w-full rounded-lg border border-border bg-canvas px-2.5 text-xs font-medium text-ink"
										/>
									</div>
									<div>
										<span class="block text-[10px] font-medium text-ink-muted">CTA sugerido</span>
										<p class="mt-1 flex h-8 items-center rounded-lg bg-surface/60 px-2.5 text-xs font-medium text-ink">
											{reachProposal.callToAction}
										</p>
									</div>
								</div>
								<div>
									<label for="reach-body" class="block text-[10px] font-medium text-ink-muted">
										Texto principal (respuesta directa)
									</label>
									<textarea
										id="reach-body"
										rows="3"
										bind:value={adBody}
										maxlength={1200}
										class="mt-1 w-full rounded-lg border border-border bg-canvas p-2.5 text-xs leading-relaxed text-ink"
									></textarea>
								</div>
								{#if reachProposal.rationale}
									<p class="text-[11px] text-ink-secondary">
										<strong class="text-ink">Por qué funciona:</strong> {reachProposal.rationale}
									</p>
								{/if}
							</div>
						{/if}
					</div>

					<div>
						<h2 class="text-sm font-semibold text-ink">1. ¿Qué quieres conseguir?</h2>
						<div class="mt-3 grid gap-3 sm:grid-cols-3">
							{#each [
								{
									id: 'messages',
									title: 'Conversaciones',
									desc: 'Lleva las respuestas directo a tu Inbox.'
								},
								{
									id: 'traffic',
									title: 'Visitas al sitio',
									desc: 'Lleva personas a tu página.'
								},
								{
									id: 'engagement',
									title: 'Interacción',
									desc: 'Impulsa comentarios y alcance.'
								}
							] as opt (opt.id)}
								<button
									type="button"
									onclick={() => (objective = opt.id as AdCampaign['objective'])}
									class="rounded-2xl border p-3.5 text-left transition-all {objective === opt.id
										? 'border-accent bg-accent-soft/55 ring-1 ring-accent/25'
										: 'border-border bg-canvas hover:bg-surface'}"
								>
									<p class="text-sm font-semibold text-ink">{opt.title}</p>
									<p class="mt-1 text-xs leading-snug text-ink-secondary">{opt.desc}</p>
								</button>
							{/each}
						</div>
					</div>

					<div>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div>
								<h2 class="text-sm font-semibold text-ink">2. Elige una publicación</h2>
								<p class="text-xs text-ink-secondary">
									Desde Content · Conserva el origen hasta Pipeline.
								</p>
							</div>
							<a
								href="/{orgSlug}/content"
								class="text-xs font-medium text-accent-ink hover:underline"
							>
								Ver biblioteca →
							</a>
						</div>

						{#if posts.length > 0}
							<div class="mt-3 grid gap-2.5 sm:grid-cols-3">
								{#each posts.slice(0, 6) as post (post.id)}
									<button
										type="button"
										onclick={() => {
											sourcePostId = post.id;
											if (!campaignName.trim() || campaignName.startsWith('Promo · ')) {
												campaignName = `Promo · ${post.title}`.slice(0, 120);
											}
										}}
										class="flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all {sourcePostId === post.id
											? 'border-accent bg-accent-soft/45 ring-1 ring-accent/25'
											: 'border-border bg-canvas hover:border-border-strong'}"
									>
										{#if post.media_urls[0]}
											<img
												src={post.media_urls[0]}
												alt=""
												width="44"
												height="44"
												class="size-11 shrink-0 rounded-xl object-cover"
											/>
										{:else}
											<div class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface text-ink-muted">
												<ImageIcon class="size-4" aria-hidden="true" />
											</div>
										{/if}
										<span class="min-w-0 flex-1">
											<span class="line-clamp-2 text-xs font-medium text-ink">
												{post.title}
											</span>
										</span>
									</button>
								{/each}
							</div>
						{:else}
							<p class="mt-2 rounded-2xl bg-surface p-3 text-xs text-ink-secondary">
								Aún no tienes publicaciones guardadas en Content. Puedes continuar creando la campaña o crear una publicación primero.
							</p>
						{/if}
					</div>

					<div class="space-y-4">
						<h2 class="text-sm font-semibold text-ink">3. Audiencia y presupuesto</h2>

						<div class="grid gap-3 sm:grid-cols-2">
							<div>
								<label for="ad-name" class="block text-xs font-medium text-ink-secondary">
									Nombre de la campaña
								</label>
								<input
									id="ad-name"
									type="text"
									required
									bind:value={campaignName}
									class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-sm text-ink"
								/>
							</div>
							<div>
								<span class="block text-xs font-medium text-ink-secondary">Canal</span>
								<div class="mt-1.5 flex flex-wrap gap-1.5">
									{#each [
										{ id: 'instagram', label: 'Instagram' },
										{ id: 'facebook', label: 'Facebook' },
										{ id: 'metaads', label: 'Meta Ads' },
										{ id: 'googleads', label: 'Google Ads' },
										{ id: 'tiktokads', label: 'TikTok Ads' }
									] as pl (pl.id)}
										<button
											type="button"
											onclick={() => {
												platform = pl.id as AdCampaign['platform'];
												if (
													(pl.id === 'googleads' || pl.id === 'tiktokads') &&
													objective === 'messages'
												) {
													objective = 'traffic';
												}
											}}
											class="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors {platform === pl.id
												? 'border-accent bg-accent-soft/60 text-ink'
												: 'border-border bg-canvas text-ink-secondary'}"
										>
											{#if platform === pl.id}
												<Check class="size-3.5 text-accent" aria-hidden="true" />
											{/if}
											<span>{pl.label}</span>
										</button>
									{/each}
								</div>
							</div>
						</div>

						<div class="grid gap-3 sm:grid-cols-3">
							<div>
								<label for="ad-audience" class="block text-xs font-medium text-ink-secondary">
									Audiencia
								</label>
								<input
									id="ad-audience"
									type="text"
									bind:value={audienceLabel}
									class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-ink"
								/>
							</div>
							<div>
								<label for="ad-budget" class="block text-xs font-medium text-ink-secondary">
									Presupuesto diario ({currency})
								</label>
								<input
									id="ad-budget"
									type="number"
									min="20"
									step="10"
									required
									bind:value={dailyBudgetAmount}
									class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-sm font-medium text-ink"
								/>
							</div>
							<div>
								<label for="ad-days" class="block text-xs font-medium text-ink-secondary">
									Duración (días)
								</label>
								<input
									id="ad-days"
									type="number"
									min="1"
									max="365"
									required
									bind:value={durationDays}
									class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-sm font-medium text-ink"
								/>
							</div>
						</div>

						<p class="text-xs text-ink-secondary">
							{durationDays} {durationDays === 1 ? 'día' : 'días'} · Inversión máxima estimada:
							<strong class="text-ink">{formatCurrencyWhole(maxSpend)} {currency}</strong>
						</p>

						{#if zernioLive}
							<div class="space-y-3 rounded-2xl border border-border bg-canvas p-4">
								<div class="grid gap-3 sm:grid-cols-2">
									<div>
										<label for="ad-account" class="block text-xs font-medium text-ink-secondary">
											Cuenta publicitaria
										</label>
										{#if adAccounts.length > 0}
											<select
												id="ad-account"
												bind:value={adAccountId}
												class="mt-1.5 h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-medium text-ink"
											>
												{#each adAccounts as acc (acc.adAccountId)}
													<option value={acc.adAccountId}>
														{acc.name} ({acc.currency})
													</option>
												{/each}
											</select>
										{:else}
											<p class="mt-1.5 rounded-xl bg-peach-soft/70 px-3 py-2 text-[11px] font-medium text-amber-ink">
												{adAccountsError || 'Sin cuentas publicitarias detectadas.'}
												<a href="/{orgSlug}/settings/channels" class="ml-1 underline">
													Revisar canales →
												</a>
											</p>
										{/if}
									</div>

									<div>
										<label for="ad-country" class="block text-xs font-medium text-ink-secondary">
											País objetivo
										</label>
										<select
											id="ad-country"
											bind:value={countryCode}
											class="mt-1.5 h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-medium text-ink"
										>
											<option value="MX">México (MX)</option>
											<option value="US">Estados Unidos (US)</option>
											<option value="CO">Colombia (CO)</option>
											<option value="ES">España (ES)</option>
											<option value="AR">Argentina (AR)</option>
											<option value="CL">Chile (CL)</option>
											<option value="PE">Perú (PE)</option>
										</select>
									</div>
								</div>

								{#if objective === 'traffic' || platform === 'googleads' || platform === 'tiktokads'}
									<div>
										<label for="ad-link-url" class="block text-xs font-medium text-ink-secondary">
											URL de destino (https://)
										</label>
										<input
											id="ad-link-url"
											type="url"
											bind:value={linkUrl}
											placeholder="https://tunegocio.com/reserva"
											class="mt-1.5 h-10 w-full rounded-xl border border-border bg-card px-3 text-xs text-ink placeholder:text-ink-muted"
										/>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{:else}
				<!-- Step 2: Review Campaign (Frame 35) -->
				<div class="space-y-5 rounded-[24px] border border-border bg-card p-6">
					<div>
						<h2 class="text-xl font-semibold tracking-tight text-ink">Todo en su lugar.</h2>
						<p class="mt-1 text-xs text-ink-secondary">
							Revisa el contenido y el límite de inversión antes de confirmar.
						</p>
					</div>

					<dl class="divide-y divide-border text-sm">
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Campaña</dt>
							<dd class="font-medium text-ink">{campaignName}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Objetivo</dt>
							<dd class="font-medium text-ink">{objectiveLabel(objective)}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Publicación</dt>
							<dd class="font-medium text-ink">
								{selectedPost ? `${selectedPost.title} · Desde Content` : 'Sin publicación vinculada'}
							</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Canal</dt>
							<dd class="font-medium text-ink">{formatPlatformLabel(platform)}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Audiencia</dt>
							<dd class="font-medium text-ink">{audienceLabel}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Presupuesto diario</dt>
							<dd class="font-medium text-ink">{formatCurrencyWhole(dailyBudgetAmount)} {currency}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Duración</dt>
							<dd class="font-medium text-ink">{durationDays} días</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-3">
							<dt class="text-xs text-ink-muted">Inversión máxima</dt>
							<dd class="text-base font-semibold text-ink">
								{formatCurrencyWhole(maxSpend)} {currency}
							</dd>
						</div>
					</dl>

					<p class="rounded-xl bg-surface px-3.5 py-2.5 text-[11px] text-ink-secondary">
						{#if zernioLive}
							Esta campaña se lanzará en {formatPlatformLabel(platform)} a través de Zernio usando la cuenta publicitaria seleccionada y conservará la atribución completa hasta Inbox y Pipeline.
						{:else}
							Esta campaña se registra en Okeo vinculada a su publicación de origen para rastrear conversaciones y oportunidades hasta Pipeline; no realiza cargos ni lanzamiento externo en plataformas publicitarias sin conexión activa.
						{/if}
					</p>
				</div>
			{/if}

			<!-- Live Creative Preview Card -->
			<div class="self-start rounded-[24px] border border-border bg-card p-6">
				<p class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
					Vista previa · Publicidad ({platform})
				</p>
				<div class="mt-3 flex items-center gap-2.5">
					<span class="inline-flex size-7 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">
						{orgSlug.slice(0, 1).toUpperCase()}
					</span>
					<div>
						<p class="text-xs font-semibold text-ink">{orgSlug}</p>
						<p class="text-[10px] text-ink-muted">Publicidad</p>
					</div>
				</div>

				{#if selectedPost?.media_urls[0]}
					<img
						src={selectedPost.media_urls[0]}
						alt={selectedPost.title}
						width="400"
						height="320"
						class="mt-4 aspect-[4/3] w-full rounded-2xl object-cover"
					/>
				{:else}
					<div class="mt-4 flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-surface text-ink-muted">
						<ImageIcon class="size-7" aria-hidden="true" />
					</div>
				{/if}

				<p class="mt-4 text-sm font-semibold text-ink">
					{adHeadline || selectedPost?.title || campaignName}
				</p>
				<p class="mt-1 text-xs leading-relaxed text-ink-secondary">
					{adBody || selectedPost?.caption || 'Los mensajes llegarán a Inbox con el anuncio como contexto.'}
				</p>

				<div class="mt-4 flex h-10 w-full items-center justify-center rounded-full bg-accent text-xs font-semibold text-white">
					{reachProposal?.callToAction ||
						(objective === 'traffic'
							? 'Más información'
							: objective === 'engagement'
								? 'Ver publicación'
								: 'Enviar mensaje')}
				</div>
			</div>
		</div>

		{#if errorMsg}
			<p role="alert" class="rounded-xl bg-peach-soft px-4 py-2.5 text-xs font-medium text-amber-ink">
				{errorMsg}
			</p>
		{/if}

		<!-- Bottom Bar -->
		<div class="flex flex-wrap items-center justify-between gap-3">
			{#if step === 1}
				<button
					type="submit"
					disabled={submitting}
					onclick={() => (submitStatus = 'draft')}
					class="h-10 rounded-full border border-border bg-card px-5 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
				>
					Guardar borrador
				</button>
				<button
					type="button"
					onclick={goToReview}
					class="h-10 rounded-full bg-accent px-6 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
				>
					Revisar campaña →
				</button>
			{:else}
				<button
					type="submit"
					disabled={submitting}
					onclick={() => (submitStatus = 'draft')}
					class="h-10 rounded-full border border-border bg-card px-5 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
				>
					Guardar y volver
				</button>
				<button
					type="submit"
					disabled={submitting}
					onclick={() => (submitStatus = 'active')}
					class="h-10 rounded-full bg-accent px-6 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
				>
					{submitting ? 'Publicando...' : 'Publicar campaña'}
				</button>
			{/if}
		</div>
	</form>
</div>
