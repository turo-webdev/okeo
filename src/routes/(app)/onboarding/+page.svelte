<script lang="ts">
	import { enhance } from '$app/forms';
	import BrandLogo from '$lib/components/shared/BrandLogo.svelte';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import { ADS_PLATFORM_OPTIONS, ORGANIC_PLATFORM_OPTIONS } from '$lib/constants/channels';
	import { CHANNEL_PRICE_USD, INCLUDED_AI_REPLIES_PER_CHANNEL } from '$lib/constants/plans';
	import type { Platform } from '$lib/types/domain';
	import { Check, ChevronRight, ArrowRight } from 'lucide-svelte';

	let { data, form } = $props();

	let businessName = $state('');
	let selectedPlatforms = $state<Platform[]>(['whatsapp']);
	let customizeOpen = $state(false);
	let industry = $state('Servicios profesionales');
	let language = $state<'es' | 'en'>('es');
	let aiMode = $state<'copilot' | 'auto'>('copilot');
	let initialKnowledge = $state('');
	let pending = $state(false);

	function togglePlatform(id: Platform) {
		if (selectedPlatforms.includes(id)) {
			if (selectedPlatforms.length <= 1) return;
			selectedPlatforms = selectedPlatforms.filter((item) => item !== id);
			return;
		}
		selectedPlatforms = [...selectedPlatforms, id];
	}

	let slotCount = $derived(selectedPlatforms.length);
	let monthlyTotalUsd = $derived(slotCount * CHANNEL_PRICE_USD);
	let includedReplies = $derived(
		new Intl.NumberFormat('es-MX').format(slotCount * INCLUDED_AI_REPLIES_PER_CHANNEL)
	);
</script>

<svelte:head>
	<title>Empezar · okeo</title>
</svelte:head>

<div class="flex min-h-dvh flex-col bg-canvas px-6 py-7 text-ink sm:px-10">
	<header class="flex items-center justify-between">
		<a href={data.marketingHomeUrl}><BrandLogo /></a>
	</header>

	<main class="mx-auto flex w-full max-w-[580px] flex-1 flex-col justify-center py-10">
		<h1 class="text-[32px] font-semibold tracking-tight text-ink">Vamos a empezar.</h1>
		<p class="mt-2 text-sm text-ink-secondary">
			Crea tu espacio y elige uno o varios canales o cuentas de Ads que planeas conectar.
		</p>

		<form
			method="POST"
			use:enhance={() => {
				pending = true;
				return async ({ update }) => {
					pending = false;
					await update();
				};
			}}
			class="mt-8 space-y-6"
		>
			<div>
				<label for="org-name" class="block text-xs font-medium text-ink-secondary">
					Nombre de tu negocio
				</label>
				<input
					id="org-name"
					name="name"
					type="text"
					required
					bind:value={businessName}
					placeholder="Ej. Tacos Fer"
					class="mt-1.5 h-11 w-full rounded-lg border border-border px-3.5 text-sm text-ink placeholder:text-ink-muted"
				/>
			</div>

			<fieldset class="space-y-4">
				<div class="flex flex-wrap items-baseline justify-between gap-2">
					<legend class="text-xs font-medium text-ink-secondary">
						Elige canales y cuentas a conectar
					</legend>
					<span class="text-[11px] font-medium text-sage-ink">
						{slotCount} {slotCount === 1 ? 'espacio' : 'espacios'} · ${monthlyTotalUsd} USD/mes al activar
					</span>
				</div>
				<input type="hidden" name="platform" value={selectedPlatforms[0] ?? 'whatsapp'} />
				<input type="hidden" name="platformsJson" value={JSON.stringify(selectedPlatforms)} />

				<div class="space-y-2">
					<p class="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
						Canales orgánicos (7)
					</p>
					<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
						{#each ORGANIC_PLATFORM_OPTIONS as p (p.id)}
							{@const active = selectedPlatforms.includes(p.id)}
							<button
								type="button"
								onclick={() => togglePlatform(p.id)}
								aria-pressed={active}
								class="flex min-h-12 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors {active ? 'border-transparent bg-sage-soft font-medium text-ink' : 'border-border bg-canvas text-ink-secondary hover:bg-surface'}"
							>
								<span class="flex min-w-0 items-center gap-2">
									<ChannelIcon platform={p.id} class="size-3.5 shrink-0 text-ink-muted" />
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
					<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
						{#each ADS_PLATFORM_OPTIONS as p (p.id)}
							{@const active = selectedPlatforms.includes(p.id)}
							<button
								type="button"
								onclick={() => togglePlatform(p.id)}
								aria-pressed={active}
								class="flex min-h-12 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors {active ? 'border-transparent bg-sage-soft font-medium text-ink' : 'border-border bg-canvas text-ink-secondary hover:bg-surface'}"
							>
								<span class="flex min-w-0 items-center gap-2">
									<ChannelIcon platform={p.id} class="size-3.5 shrink-0 text-ink-muted" />
									<span class="truncate">{p.label}</span>
								</span>
								{#if active}
									<Check class="size-3.5 shrink-0 text-sage-ink" aria-hidden="true" />
								{/if}
							</button>
						{/each}
					</div>
				</div>

				<p class="text-[11px] leading-relaxed text-ink-muted">
					{slotCount} {slotCount === 1 ? 'espacio reservado' : 'espacios reservados'} · {includedReplies} respuestas IA/mes incluidas al activar tu plan (${monthlyTotalUsd} USD/mes). Después podrás conectar cada cuenta en Ajustes → Canales o ajustar tus espacios en Plan.
				</p>
			</fieldset>

			<!-- Personalización progresiva (09_Empezar.png) -->
			<div>
				<button
					type="button"
					onclick={() => (customizeOpen = !customizeOpen)}
					aria-expanded={customizeOpen}
					class="flex w-full items-center justify-between py-1 text-xs font-medium text-ink-secondary hover:text-ink"
				>
					<span>Personalizar</span>
					<ChevronRight
						class="size-4 transition-transform {customizeOpen ? 'rotate-90' : ''}"
						aria-hidden="true"
					/>
				</button>

				{#if customizeOpen}
					<div class="mt-3 space-y-4 rounded-xl border border-border bg-sidebar/70 p-4">
						<div class="grid gap-3 sm:grid-cols-2">
							<div>
								<label for="org-industry" class="block text-xs text-ink-secondary">Rubro</label>
								<input
									id="org-industry"
									name="industry"
									type="text"
									bind:value={industry}
									class="mt-1 h-9 w-full rounded-lg border border-border bg-canvas px-3 text-xs"
								/>
							</div>
							<div>
								<label for="org-lang" class="block text-xs text-ink-secondary">Idioma</label>
								<select
									id="org-lang"
									name="language"
									bind:value={language}
									class="mt-1 h-9 w-full rounded-lg border border-border bg-canvas px-2.5 text-xs"
								>
									<option value="es">Español</option>
									<option value="en">English</option>
								</select>
							</div>
						</div>

						<div>
							<span class="block text-xs text-ink-secondary">Modo del asistente</span>
							<input type="hidden" name="mode" value={aiMode} />
							<div class="mt-1.5 inline-flex rounded-lg border border-border bg-canvas p-0.5 text-xs">
								<button
									type="button"
									onclick={() => (aiMode = 'copilot')}
									class="rounded-md px-3 py-1.5 {aiMode === 'copilot' ? 'bg-sage-soft font-medium text-ink' : 'text-ink-secondary'}"
								>
									Copiloto (recomendado)
								</button>
								<button
									type="button"
									onclick={() => (aiMode = 'auto')}
									class="rounded-md px-3 py-1.5 {aiMode === 'auto' ? 'bg-sage-soft font-medium text-ink' : 'text-ink-secondary'}"
								>
									Automático
								</button>
							</div>
						</div>

						<div>
							<label for="org-kb" class="block text-xs text-ink-secondary">
								Información inicial (FAQs o servicios)
							</label>
							<textarea
								id="org-kb"
								name="initialKnowledge"
								rows="3"
								bind:value={initialKnowledge}
								placeholder="Horarios, servicios principales, formas de pago..."
								class="mt-1 w-full rounded-lg border border-border bg-canvas p-2.5 text-xs"
							></textarea>
						</div>
					</div>
				{:else}
					<input type="hidden" name="industry" value={industry} />
					<input type="hidden" name="language" value={language} />
					<input type="hidden" name="mode" value={aiMode} />
					<input type="hidden" name="initialKnowledge" value={initialKnowledge} />
				{/if}
			</div>

			{#if form?.error}
				<p role="alert" class="text-xs text-amber-ink">{form.error}</p>
			{/if}

			<button
				type="submit"
				disabled={pending}
				class="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-cta text-sm font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-60"
			>
				<ArrowRight class="size-4" aria-hidden="true" />
				<span>{pending ? 'Creando espacio...' : 'Entrar a mi Inbox'}</span>
			</button>

			<p class="text-xs text-ink-muted">
				Puedes añadir información, equipo y más canales después.
			</p>
		</form>
	</main>
</div>
