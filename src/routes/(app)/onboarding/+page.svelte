<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import BrandLogo from '$lib/components/shared/BrandLogo.svelte';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import { ADS_PLATFORM_OPTIONS, ORGANIC_PLATFORM_OPTIONS } from '$lib/constants/channels';
	import {
		ONBOARDING_BOT_GOALS,
		ONBOARDING_HOURS_PRESETS,
		ONBOARDING_INDUSTRIES,
		ONBOARDING_OFFER_TYPES,
		ONBOARDING_TONES
	} from '$lib/constants/onboarding';
	import { CHANNEL_PRICE_USD, INCLUDED_AI_REPLIES_PER_CHANNEL } from '$lib/constants/plans';
	import type {
		AiSettings,
		BotGoal,
		OfferType,
		OnboardingProfile,
		Platform
	} from '$lib/types/domain';
	import { formatPlatformLabel } from '$lib/utils/format';
	import { ArrowLeft, ArrowRight, Check, CreditCard, Sparkles } from 'lucide-svelte';

	let { data, form } = $props();

	const ALL_PLATFORMS = [...ORGANIC_PLATFORM_OPTIONS, ...ADS_PLATFORM_OPTIONS];

	const initSnapshot = untrack(() => {
		const saved = (data.draftOrg?.onboarding_profile ?? {}) as OnboardingProfile;
		const ind = data.draftOrg?.industry || 'Servicios profesionales';
		const isPreset = (ONBOARDING_INDUSTRIES as readonly string[]).includes(ind);
		const used: Platform[] = saved.used_platforms?.length
			? [...saved.used_platforms]
			: ['whatsapp', 'instagram'];
		const selected: Platform[] = saved.selected_platforms?.length
			? [...saved.selected_platforms]
			: [...used];
		const first: Platform =
			saved.first_platform && selected.includes(saved.first_platform)
				? saved.first_platform
				: selected[0] ?? 'whatsapp';
		return {
			step: data.initialStep,
			ownerName: saved.owner_name ?? data.user.full_name ?? '',
			ownerEmail: saved.owner_email ?? data.user.email ?? '',
			ownerWhatsapp: saved.owner_whatsapp ?? data.user.whatsapp_phone ?? '',
			businessName: data.draftOrg?.name ?? '',
			selectedIndustry: isPreset ? ind : 'Otro',
			customIndustry: isPreset ? '' : ind,
			offerType: (saved.offer_type ?? 'services') as OfferType,
			currency: (data.draftOrg?.currency === 'USD' ? 'USD' : 'MXN') as 'MXN' | 'USD',
			offerSummary: saved.offer_summary ?? '',
			customQuoteOnly: (saved.price_range ?? '')
				.toLowerCase()
				.includes('cotización personalizada'),
			priceRange: saved.price_range ?? '',
			businessHours: saved.business_hours ?? 'Lunes a viernes de 9:00 a 18:00',
			botGoal: (saved.bot_goal ?? 'book_appointments') as BotGoal,
			tone: (saved.tone ?? 'professional') as AiSettings['tone'],
			autoReplyEnabled: saved.auto_reply_enabled ?? true,
			usedPlatforms: used,
			selectedPlatforms: selected,
			firstPlatform: first
		};
	});

	let step = $state<1 | 2 | 3 | 4 | 5>(initSnapshot.step);
	let stepError = $state<string>('');
	let submitting = $state(false);
	let showAllStep5 = $state(false);

	// Paso 1 — Datos básicos
	let ownerName = $state(initSnapshot.ownerName);
	let ownerEmail = $state(initSnapshot.ownerEmail);
	let ownerWhatsapp = $state(initSnapshot.ownerWhatsapp);
	let businessName = $state(initSnapshot.businessName);

	// Paso 2 — Giro y tipo de oferta
	let selectedIndustry = $state<string>(initSnapshot.selectedIndustry);
	let customIndustry = $state<string>(initSnapshot.customIndustry);
	let offerType = $state<OfferType>(initSnapshot.offerType);
	let currency = $state<'MXN' | 'USD'>(initSnapshot.currency);

	// Paso 3 — Contexto para el asistente IA
	let offerSummary = $state(initSnapshot.offerSummary);
	let customQuoteOnly = $state(initSnapshot.customQuoteOnly);
	let priceRange = $state(initSnapshot.priceRange);
	let businessHours = $state(initSnapshot.businessHours);
	let botGoal = $state<BotGoal>(initSnapshot.botGoal);
	let tone = $state<AiSettings['tone']>(initSnapshot.tone);
	let autoReplyEnabled = $state<boolean>(initSnapshot.autoReplyEnabled);

	// Paso 4 — Redes y cuentas que usa hoy
	let usedPlatforms = $state<Platform[]>(initSnapshot.usedPlatforms);

	// Paso 5 — Cuáles conectar hoy + prioridad + calculadora
	let selectedPlatforms = $state<Platform[]>(initSnapshot.selectedPlatforms);
	let firstPlatform = $state<Platform>(initSnapshot.firstPlatform);

	let resolvedIndustry = $derived(
		selectedIndustry === 'Otro'
			? customIndustry.trim() || 'Otro'
			: selectedIndustry
	);

	let resolvedPriceRange = $derived(
		customQuoteOnly ? 'Cotización personalizada según requerimiento' : priceRange.trim()
	);

	let step5Options = $derived(
		showAllStep5
			? ALL_PLATFORMS
			: ALL_PLATFORMS.filter(
					(opt) => usedPlatforms.includes(opt.id) || selectedPlatforms.includes(opt.id)
				)
	);

	let slotCount = $derived(Math.max(1, selectedPlatforms.length));
	let monthlyTotalUsd = $derived(slotCount * CHANNEL_PRICE_USD);
	let includedRepliesFormatted = $derived(
		new Intl.NumberFormat('es-MX').format(slotCount * INCLUDED_AI_REPLIES_PER_CHANNEL)
	);
	let progressPercent = $derived(Math.round((step / 5) * 100));

	let serializedPayload = $derived(
		JSON.stringify({
			...(data.draftOrg?.id ? { existingOrgId: data.draftOrg.id } : {}),
			ownerName: ownerName.trim(),
			ownerEmail: ownerEmail.trim(),
			ownerWhatsapp: ownerWhatsapp.trim(),
			businessName: businessName.trim(),
			industry: resolvedIndustry,
			offerType,
			currency,
			language: 'es',
			offerSummary: offerSummary.trim(),
			priceRange: resolvedPriceRange || 'Cotización personalizada',
			businessHours: businessHours.trim() || 'Lunes a viernes de 9:00 a 18:00',
			botGoal,
			tone,
			autoReplyEnabled,
			usedPlatforms,
			selectedPlatforms,
			firstPlatform: selectedPlatforms.includes(firstPlatform)
				? firstPlatform
				: selectedPlatforms[0]
		})
	);

	function toggleUsedPlatform(id: Platform) {
		const isAlreadyUsed = usedPlatforms.includes(id);
		if (isAlreadyUsed) {
			if (usedPlatforms.length <= 1) return;
			usedPlatforms = usedPlatforms.filter((item) => item !== id);
			if (selectedPlatforms.includes(id) && selectedPlatforms.length > 1) {
				selectedPlatforms = selectedPlatforms.filter((item) => item !== id);
				if (firstPlatform === id) {
					firstPlatform = selectedPlatforms[0];
				}
			}
			return;
		}
		usedPlatforms = [...usedPlatforms, id];
		if (!selectedPlatforms.includes(id)) {
			selectedPlatforms = [...selectedPlatforms, id];
		}
	}

	function toggleSelectedPlatform(id: Platform) {
		if (selectedPlatforms.includes(id)) {
			if (selectedPlatforms.length <= 1) return;
			selectedPlatforms = selectedPlatforms.filter((item) => item !== id);
			if (firstPlatform === id) {
				firstPlatform = selectedPlatforms[0];
			}
			return;
		}
		selectedPlatforms = [...selectedPlatforms, id];
		if (!usedPlatforms.includes(id)) {
			usedPlatforms = [...usedPlatforms, id];
		}
	}

	function validateStep(current: 1 | 2 | 3 | 4 | 5): string {
		if (current === 1) {
			if (ownerName.trim().length < 2) return 'Escribe tu nombre completo para continuar.';
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
				return 'Escribe un correo electrónico válido.';
			}
			if (
				ownerWhatsapp.trim().length < 7 ||
				!/^[+\d\s()-]+$/.test(ownerWhatsapp.trim())
			) {
				return 'Escribe un WhatsApp válido con lada (ej. +52 55 1234 5678).';
			}
			if (businessName.trim().length < 2) return 'Escribe el nombre de tu negocio.';
			return '';
		}
		if (current === 2) {
			if (selectedIndustry === 'Otro' && customIndustry.trim().length < 2) {
				return 'Indica cuál es el giro de tu negocio.';
			}
			return '';
		}
		if (current === 3) {
			if (offerSummary.trim().length < 4) {
				return 'Cuéntanos brevemente qué servicios o productos ofreces para entrenar al asistente.';
			}
			return '';
		}
		if (current === 4) {
			if (usedPlatforms.length === 0) {
				return 'Selecciona al menos una red o cuenta publicitaria.';
			}
			return '';
		}
		if (selectedPlatforms.length === 0) {
			return 'Selecciona al menos un canal para conectar.';
		}
		return '';
	}

	function goNext() {
		const err = validateStep(step);
		if (err) {
			stepError = err;
			return;
		}
		stepError = '';
		if (step === 4) {
			const intersection = selectedPlatforms.filter((id) => usedPlatforms.includes(id));
			selectedPlatforms = intersection.length > 0 ? intersection : [...usedPlatforms];
			if (!selectedPlatforms.includes(firstPlatform)) {
				firstPlatform = selectedPlatforms[0];
			}
		}
		if (step < 5) {
			step = (step + 1) as 1 | 2 | 3 | 4 | 5;
		}
	}

	function goBack() {
		stepError = '';
		if (step > 1) {
			step = (step - 1) as 1 | 2 | 3 | 4 | 5;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		const target = event.target as HTMLElement | null;
		if (!target) return;
		const tag = target.tagName;
		if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
		if (step < 5) {
			event.preventDefault();
			goNext();
		}
	}
</script>

<svelte:head>
	<title>Configura tu espacio · okeo</title>
</svelte:head>

<div class="flex min-h-dvh flex-col bg-canvas text-ink">
	<!-- Barra de progreso superior estilo Typeform -->
	<div class="h-1 w-full bg-surface">
		<div
			class="h-full bg-sage-ink transition-all duration-300 ease-out"
			style="width: {progressPercent}%"
		></div>
	</div>

	<header class="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-5 sm:px-10">
		<a href={data.marketingHomeUrl}><BrandLogo /></a>
		<div class="flex items-center gap-4 text-xs text-ink-muted">
			<span class="rounded-full bg-surface px-3 py-1 font-medium text-ink-secondary">
				Paso {step} de 5
			</span>
			<form method="POST" action="/logout">
				<button type="submit" class="hover:text-ink">Cerrar sesión</button>
			</form>
		</div>
	</header>

	<main class="mx-auto flex w-full max-w-[600px] flex-1 flex-col justify-center px-6 pt-2 pb-14">
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<form
			method="POST"
			use:enhance={() => {
				submitting = true;
				stepError = '';
				return async ({ result, update }) => {
					if (result.type === 'success') {
						const payload = result.data as { checkoutUrl?: string } | undefined;
						if (payload?.checkoutUrl) {
							window.location.href = payload.checkoutUrl;
							return;
						}
					}
					submitting = false;
					await update();
				};
			}}
			onkeydown={handleKeydown}
			class="space-y-6"
		>
			<input type="hidden" name="onboardingJson" value={serializedPayload} />

			{#if step === 1}
				<div class="space-y-6">
					<div>
						<p class="text-xs font-medium uppercase tracking-wide text-sage-ink">
							1 · Tus datos básicos
						</p>
						<h1 class="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
							Primero, cuéntanos quién eres y cómo se llama tu negocio.
						</h1>
						<p class="mt-2 text-sm text-ink-secondary">
							Usaremos estos datos para personalizar tu espacio de trabajo.
						</p>
					</div>

					<div class="space-y-4">
						<div>
							<label for="ob-owner-name" class="block text-xs font-medium text-ink-secondary">
								Tu nombre
							</label>
							<input
								id="ob-owner-name"
								type="text"
								required
								bind:value={ownerName}
								placeholder="Ej. Ana López"
								class="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
							/>
						</div>

						<div class="grid gap-4 sm:grid-cols-2">
							<div>
								<label for="ob-email" class="block text-xs font-medium text-ink-secondary">
									Correo electrónico
								</label>
								<input
									id="ob-email"
									type="email"
									required
									bind:value={ownerEmail}
									placeholder="ana@tunegocio.com"
									class="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
								/>
							</div>

							<div>
								<label for="ob-whatsapp" class="block text-xs font-medium text-ink-secondary">
									WhatsApp de contacto
								</label>
								<input
									id="ob-whatsapp"
									type="tel"
									required
									bind:value={ownerWhatsapp}
									placeholder="+52 55 1234 5678"
									class="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
								/>
							</div>
						</div>

						<div>
							<label for="ob-business-name" class="block text-xs font-medium text-ink-secondary">
								Nombre del negocio
							</label>
							<input
								id="ob-business-name"
								type="text"
								required
								bind:value={businessName}
								placeholder="Ej. Clínica Dental Sonrisa"
								class="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
							/>
						</div>
					</div>
				</div>
			{:else if step === 2}
				<div class="space-y-6">
					<div>
						<p class="text-xs font-medium uppercase tracking-wide text-sage-ink">
							2 · Tu negocio
						</p>
						<h1 class="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
							¿A qué se dedica {businessName.trim() || 'tu negocio'}?
						</h1>
						<p class="mt-2 text-sm text-ink-secondary">
							Esto ajusta el vocabulario del asistente y tu embudo comercial.
						</p>
					</div>

					<div class="space-y-5">
						<div>
							<span class="block text-xs font-medium text-ink-secondary">Industria o giro</span>
							<div class="mt-2 flex flex-wrap gap-2">
								{#each ONBOARDING_INDUSTRIES as ind (ind)}
									<button
										type="button"
										onclick={() => (selectedIndustry = ind)}
										class="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors {selectedIndustry === ind
											? 'border-transparent bg-sage-soft text-sage-ink'
											: 'border-border bg-card text-ink-secondary hover:bg-surface hover:text-ink'}"
									>
										{#if selectedIndustry === ind}
											<Check class="size-3.5" aria-hidden="true" />
										{/if}
										<span>{ind}</span>
									</button>
								{/each}
							</div>
							{#if selectedIndustry === 'Otro'}
								<input
									type="text"
									bind:value={customIndustry}
									placeholder="Escribe el giro de tu negocio"
									class="mt-3 h-10 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
								/>
							{/if}
						</div>

						<div>
							<span class="block text-xs font-medium text-ink-secondary">¿Qué ofreces?</span>
							<div class="mt-2 grid gap-2.5 sm:grid-cols-3">
								{#each ONBOARDING_OFFER_TYPES as opt (opt.id)}
									<button
										type="button"
										onclick={() => (offerType = opt.id)}
										class="rounded-2xl border p-3.5 text-left transition-all {offerType === opt.id
											? 'border-transparent bg-sage-soft ring-1 ring-sage-ink/30'
											: 'border-border bg-card hover:bg-surface'}"
									>
										<p class="text-sm font-semibold text-ink">{opt.label}</p>
										<p class="mt-1 text-[11px] leading-snug text-ink-secondary">{opt.desc}</p>
									</button>
								{/each}
							</div>
						</div>

						<div>
							<span class="block text-xs font-medium text-ink-secondary">Moneda principal</span>
							<div class="mt-2 inline-flex rounded-xl border border-border bg-card p-1 text-xs">
								<button
									type="button"
									onclick={() => (currency = 'MXN')}
									class="rounded-lg px-4 py-2 font-medium transition-colors {currency === 'MXN'
										? 'bg-sage-soft text-sage-ink'
										: 'text-ink-secondary hover:text-ink'}"
								>
									MXN · Pesos mexicanos
								</button>
								<button
									type="button"
									onclick={() => (currency = 'USD')}
									class="rounded-lg px-4 py-2 font-medium transition-colors {currency === 'USD'
										? 'bg-sage-soft text-sage-ink'
										: 'text-ink-secondary hover:text-ink'}"
								>
									USD · Dólares
								</button>
							</div>
						</div>
					</div>
				</div>
			{:else if step === 3}
				<div class="space-y-6">
					<div>
						<p class="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-sage-ink">
							<Sparkles class="size-3.5" aria-hidden="true" />
							<span>3 · Contexto para tu asistente IA</span>
						</p>
						<h1 class="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[32px]">
							Dale lo mínimo para empezar a responder por ti.
						</h1>
						<p class="mt-2 text-sm text-ink-secondary">
							Guardaremos esto en tu Base de Conocimiento desde el primer minuto (luego puedes subir PDFs o links).
						</p>
					</div>

					<div class="space-y-4">
						<div>
							<label for="ob-offer-summary" class="block text-xs font-medium text-ink-secondary">
								{offerType === 'products'
									? '¿Qué productos vendes?'
									: offerType === 'both'
										? '¿Qué servicios y productos ofreces?'
										: '¿Qué servicios principales ofreces?'}
							</label>
							<textarea
								id="ob-offer-summary"
								rows="3"
								bind:value={offerSummary}
								placeholder="Ej. Limpieza dental, resinas, ortodoncia invisible y blanqueamiento LED en consulta de 45 min..."
								class="mt-1.5 w-full rounded-xl border border-border bg-card p-3.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted"
							></textarea>
						</div>

						<div>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<label for="ob-prices" class="text-xs font-medium text-ink-secondary">
									Precios o rangos aproximados ({currency})
								</label>
								<label class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-secondary">
									<input
										type="checkbox"
										bind:checked={customQuoteOnly}
										class="size-3.5 accent-sage-ink"
									/>
									<span>Cotización personalizada</span>
								</label>
							</div>
							{#if !customQuoteOnly}
								<input
									id="ob-prices"
									type="text"
									bind:value={priceRange}
									placeholder="Ej. Desde $700 {currency} · Paquetes desde $2,500 {currency}"
									class="mt-1.5 h-10 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink placeholder:text-ink-muted"
								/>
							{/if}
						</div>

						<div>
							<label for="ob-hours" class="block text-xs font-medium text-ink-secondary">
								Horario de atención
							</label>
							<input
								id="ob-hours"
								type="text"
								bind:value={businessHours}
								class="mt-1.5 h-10 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-ink"
							/>
							<div class="mt-2 flex flex-wrap gap-1.5">
								{#each ONBOARDING_HOURS_PRESETS as preset (preset)}
									<button
										type="button"
										onclick={() => (businessHours = preset)}
										class="rounded-full border px-2.5 py-1 text-[11px] transition-colors {businessHours === preset
											? 'border-transparent bg-sage-soft font-medium text-sage-ink'
											: 'border-border bg-card text-ink-muted hover:text-ink'}"
									>
										{preset}
									</button>
								{/each}
							</div>
						</div>

						<div>
							<span class="block text-xs font-medium text-ink-secondary">
								Objetivo principal del asistente
							</span>
							<div class="mt-2 grid gap-2 sm:grid-cols-2">
								{#each ONBOARDING_BOT_GOALS as goal (goal.id)}
									<button
										type="button"
										onclick={() => (botGoal = goal.id)}
										class="rounded-xl border p-3 text-left transition-all {botGoal === goal.id
											? 'border-transparent bg-sage-soft ring-1 ring-sage-ink/30'
											: 'border-border bg-card hover:bg-surface'}"
									>
										<p class="text-xs font-semibold text-ink">{goal.label}</p>
										<p class="mt-0.5 text-[11px] leading-snug text-ink-secondary">{goal.desc}</p>
									</button>
								{/each}
							</div>
						</div>

						<div class="grid gap-4 sm:grid-cols-2">
							<div>
								<span class="block text-xs font-medium text-ink-secondary">Tono de respuesta</span>
								<div class="mt-1.5 flex flex-wrap gap-1.5">
									{#each ONBOARDING_TONES as t (t.id)}
										<button
											type="button"
											onclick={() => (tone = t.id)}
											class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors {tone === t.id
												? 'border-transparent bg-sage-soft text-sage-ink'
												: 'border-border bg-card text-ink-secondary hover:text-ink'}"
										>
											{t.label}
										</button>
									{/each}
								</div>
							</div>

							<div>
								<span class="block text-xs font-medium text-ink-secondary">Modo inicial</span>
								<div class="mt-1.5 inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
									<button
										type="button"
										onclick={() => (autoReplyEnabled = false)}
										class="rounded-md px-3 py-1.5 font-medium { !autoReplyEnabled ? 'bg-sage-soft text-sage-ink' : 'text-ink-secondary'}"
									>
										Copiloto
									</button>
									<button
										type="button"
										onclick={() => (autoReplyEnabled = true)}
										class="rounded-md px-3 py-1.5 font-medium { autoReplyEnabled ? 'bg-sage-soft text-sage-ink' : 'text-ink-secondary'}"
									>
										Automático
									</button>
								</div>
							</div>
						</div>
					</div>
				</div>
			{:else if step === 4}
				<div class="space-y-6">
					<div>
						<p class="text-xs font-medium uppercase tracking-wide text-sage-ink">
							4 · Tus canales actuales
						</p>
						<h1 class="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
							¿Qué redes y cuentas de Ads usa tu negocio hoy?
						</h1>
						<p class="mt-2 text-sm text-ink-secondary">
							Marca todas las que utilices. En el siguiente paso elegirás cuáles conectar hoy y verás tu total.
						</p>
					</div>

					<div class="space-y-4">
						<div class="space-y-2">
							<p class="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
								Canales orgánicos (7)
							</p>
							<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
								{#each ORGANIC_PLATFORM_OPTIONS as p (p.id)}
									{@const active = usedPlatforms.includes(p.id)}
									<button
										type="button"
										aria-pressed={active}
										onclick={() => toggleUsedPlatform(p.id)}
										class="flex min-h-13 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors {active
											? 'border-transparent bg-sage-soft font-medium text-ink'
											: 'border-border bg-card text-ink-secondary hover:bg-surface'}"
									>
										<span class="flex min-w-0 items-center gap-2">
											<ChannelIcon platform={p.id} class="size-4 shrink-0 text-ink-muted" />
											<span class="truncate">{p.label}</span>
										</span>
										{#if active}
											<Check class="size-3.5 shrink-0 text-sage-ink" aria-hidden="true" />
										{/if}
									</button>
								{/each}
							</div>
						</div>

						<div class="space-y-2">
							<p class="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
								Cuentas de Ads (3)
							</p>
							<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
								{#each ADS_PLATFORM_OPTIONS as p (p.id)}
									{@const active = usedPlatforms.includes(p.id)}
									<button
										type="button"
										aria-pressed={active}
										onclick={() => toggleUsedPlatform(p.id)}
										class="flex min-h-13 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors {active
											? 'border-transparent bg-sage-soft font-medium text-ink'
											: 'border-border bg-card text-ink-secondary hover:bg-surface'}"
									>
										<span class="flex min-w-0 items-center gap-2">
											<ChannelIcon platform={p.id} class="size-4 shrink-0 text-ink-muted" />
											<span class="truncate">{p.label}</span>
										</span>
										{#if active}
											<Check class="size-3.5 shrink-0 text-sage-ink" aria-hidden="true" />
										{/if}
									</button>
								{/each}
							</div>
						</div>
					</div>
				</div>
			{:else}
				<div class="space-y-6">
					<div>
						<p class="text-xs font-medium uppercase tracking-wide text-sage-ink">
							5 · Activa tus conexiones
						</p>
						<h1 class="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[32px]">
							Elige cuántas conectar hoy y cuál va primero.
						</h1>
						<p class="mt-2 text-sm text-ink-secondary">
							Activa o desactiva canales para ajustar tu plan antes de pagar (${CHANNEL_PRICE_USD} USD/canal/mes).
						</p>
					</div>

					{#if data.billingCanceled}
						<p role="status" class="rounded-xl border border-note-border bg-note-soft px-4 py-3 text-xs text-amber-ink">
							Cancelaste el pago anterior; tus respuestas siguen guardadas. Ajusta tus canales o continúa al pago cuando estés listo.
						</p>
					{/if}

					<div class="space-y-3">
						<div class="flex items-center justify-between">
							<span class="text-xs font-medium text-ink-secondary">Canales incluidos en tu plan</span>
							<button
								type="button"
								onclick={() => (showAllStep5 = !showAllStep5)}
								class="text-xs font-medium text-sage-ink hover:underline"
							>
								{showAllStep5 ? 'Ver solo los míos' : '+ Agregar otra red'}
							</button>
						</div>

						<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
							{#each step5Options as opt (opt.id)}
								{@const active = selectedPlatforms.includes(opt.id)}
								<button
									type="button"
									aria-pressed={active}
									onclick={() => toggleSelectedPlatform(opt.id)}
									class="flex min-h-13 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors {active
										? 'border-transparent bg-sage-soft font-medium text-ink ring-1 ring-sage-ink/25'
										: 'border-border bg-card text-ink-secondary hover:bg-surface'}"
								>
									<span class="flex min-w-0 items-center gap-2">
										<ChannelIcon platform={opt.id} class="size-4 shrink-0 text-ink-muted" />
										<span class="truncate">{opt.label}</span>
									</span>
									{#if active}
										<Check class="size-3.5 shrink-0 text-sage-ink" aria-hidden="true" />
									{/if}
								</button>
							{/each}
						</div>
					</div>

					<div class="space-y-2">
						<span class="block text-xs font-medium text-ink-secondary">
							¿Cuál conectamos primero apenas termine el pago?
						</span>
						<div class="flex flex-wrap gap-2">
							{#each selectedPlatforms as pid (pid)}
								<button
									type="button"
									onclick={() => (firstPlatform = pid)}
									class="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors {firstPlatform === pid
										? 'border-accent bg-accent-soft text-ink'
										: 'border-border bg-card text-ink-secondary hover:text-ink'}"
								>
									<ChannelIcon platform={pid} class="size-3.5 text-ink-muted" />
									<span>{formatPlatformLabel(pid)}</span>
									{#if firstPlatform === pid}
										<span class="text-[10px] text-sage-ink">· Primero</span>
									{/if}
								</button>
							{/each}
						</div>
					</div>

					<!-- Calculadora en vivo -->
					<div class="rounded-2xl border border-border bg-card p-5">
						<div class="flex items-baseline justify-between gap-4">
							<div>
								<p class="text-xs text-ink-muted">Resumen de suscripción</p>
								<p class="mt-1 text-base font-semibold text-ink">
									{slotCount} {slotCount === 1 ? 'canal seleccionado' : 'canales seleccionados'} × ${CHANNEL_PRICE_USD} USD
								</p>
							</div>
							<div class="text-right">
								<p class="text-2xl font-semibold tracking-tight text-ink">
									${monthlyTotalUsd} <span class="text-xs font-normal text-ink-muted">USD/mes</span>
								</p>
							</div>
						</div>
						<p class="mt-3 border-t border-border pt-3 text-xs text-ink-secondary">
							Incluye <strong>{includedRepliesFormatted} respuestas IA/mes</strong> en pool compartido · <strong>Usuarios ilimitados</strong> · Primer canal a conectar: <strong>{formatPlatformLabel(firstPlatform)}</strong>.
						</p>
						<p class="mt-1.5 text-[11px] text-ink-muted">
							¿Tienes un código promocional? Podrás aplicarlo directamente en la siguiente pantalla de pago.
						</p>
						{#if !data.stripeConfigured}
							<p class="mt-2 rounded-lg border border-note-border bg-note-soft px-3 py-2 text-[11px] text-amber-ink">
								La pasarela de pagos (Stripe) no está disponible temporalmente. Intenta más tarde.
							</p>
						{/if}
					</div>
				</div>
			{/if}

			{#if stepError || form?.error}
				<p role="alert" class="rounded-xl border border-note-border bg-note-soft px-4 py-2.5 text-xs text-amber-ink">
					{stepError || form?.error}
				</p>
			{/if}

			<div class="flex items-center justify-between gap-3 pt-2">
				{#if step > 1}
					<button
						type="button"
						disabled={submitting}
						onclick={goBack}
						class="inline-flex h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
					>
						<ArrowLeft class="size-4" aria-hidden="true" />
						<span>Atrás</span>
					</button>
				{:else}
					<span></span>
				{/if}

				{#if step < 5}
					<button
						type="button"
						onclick={goNext}
						class="inline-flex h-11 items-center gap-2 rounded-xl bg-cta px-6 text-sm font-medium text-white transition-colors hover:bg-cta-hover"
					>
						<span>Continuar</span>
						<ArrowRight class="size-4" aria-hidden="true" />
					</button>
				{:else}
					<button
						type="submit"
						disabled={submitting || !data.stripeConfigured}
						class="inline-flex h-11 items-center gap-2 rounded-xl bg-cta px-6 text-sm font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-50"
					>
						<CreditCard class="size-4" aria-hidden="true" />
						<span>
							{submitting
								? 'Preparando pago seguro...'
								: `Ir al pago ($${monthlyTotalUsd} USD/mes)`}
						</span>
					</button>
				{/if}
			</div>
		</form>
	</main>
</div>
