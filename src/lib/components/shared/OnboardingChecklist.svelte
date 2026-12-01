<script lang="ts">
	import type { OnboardingChecklistState } from '$lib/utils/onboarding';
	import { Check, ChevronRight, Sparkles } from 'lucide-svelte';

	interface Props {
		orgName: string;
		checklist: OnboardingChecklistState;
		onRefreshInbox?: () => void;
		onDismiss?: () => void;
	}

	let { orgName, checklist, onRefreshInbox, onDismiss }: Props = $props();

	let firstIncompleteIndex = $derived(checklist.steps.findIndex((s) => !s.completed));
</script>

<section
	aria-label="Guía de inicio del workspace"
	class="w-full max-w-xl rounded-[24px] border border-border bg-card p-6 sm:p-7"
>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="flex items-start gap-3">
			<span
				class="inline-flex size-9 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink"
				aria-hidden="true"
			>
				<Sparkles class="size-4" />
			</span>
			<div>
				<h2 class="text-base font-semibold tracking-tight text-ink">
					Pon en marcha {orgName}
				</h2>
				<p class="mt-0.5 text-xs leading-relaxed text-ink-secondary">
					Completa estos pasos para recibir mensajes, calificar prospectos y publicar desde un solo lugar.
				</p>
			</div>
		</div>

		{#if onDismiss}
			<button
				type="button"
				onclick={onDismiss}
				class="rounded-full px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink"
			>
				Ocultar guía
			</button>
		{/if}
	</div>

	<div class="mt-5">
		<div class="flex items-center justify-between text-xs">
			<span class="font-medium text-ink-secondary">Progreso inicial</span>
			<span class="font-medium text-ink">
				{checklist.completedCount} de {checklist.totalCount} completados
			</span>
		</div>
		<div
			role="progressbar"
			aria-label="Progreso de configuración inicial"
			aria-valuenow={checklist.completedCount}
			aria-valuemin="0"
			aria-valuemax={checklist.totalCount}
			class="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface"
		>
			<div
				class="h-full rounded-full bg-accent transition-all duration-300"
				style="width: {checklist.percent}%"
			></div>
		</div>
	</div>

	<ol class="mt-5 space-y-2.5">
		{#each checklist.steps as step, index (step.id)}
			{@const isPrimary = !step.completed && index === firstIncompleteIndex}
			<li
				class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors {step.completed
					? 'border-border/70 bg-surface/60'
					: isPrimary
						? 'border-accent/40 bg-accent-soft/25'
						: 'border-border bg-canvas'}"
			>
				<div class="flex min-w-0 flex-1 items-start gap-3">
					{#if step.completed}
						<span
							class="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sage-ink"
							aria-label="Completado"
						>
							<Check class="size-3.5" aria-hidden="true" />
						</span>
					{:else}
						<span
							class="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold text-ink-secondary"
							aria-hidden="true"
						>
							{index + 1}
						</span>
					{/if}
					<div class="min-w-0">
						<p
							class="text-sm font-medium {step.completed
								? 'text-ink-secondary line-through'
								: 'text-ink'}"
						>
							{step.title}
						</p>
						<p class="mt-0.5 text-xs leading-snug text-ink-secondary">
							{step.description}
						</p>
					</div>
				</div>

				<div class="shrink-0">
					{#if step.completed}
						<span class="rounded-full bg-mint-soft px-2.5 py-1 text-[11px] font-medium text-sage-ink">
							Listo
						</span>
					{:else if step.ctaHref}
						<a
							href={step.ctaHref}
							class="inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-medium transition-colors {isPrimary
								? 'bg-cta text-white hover:bg-cta-hover'
								: 'border border-border bg-canvas text-ink hover:bg-surface'}"
						>
							<span>{step.ctaLabel}</span>
							<ChevronRight class="size-3.5" aria-hidden="true" />
						</a>
					{:else if step.id === 'conversation' && onRefreshInbox}
						<button
							type="button"
							onclick={onRefreshInbox}
							class="inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-medium transition-colors {isPrimary
								? 'bg-cta text-white hover:bg-cta-hover'
								: 'border border-border bg-canvas text-ink hover:bg-surface'}"
						>
							<span>{step.ctaLabel}</span>
						</button>
					{:else}
						<span
							title={step.disabledReason}
							class="inline-flex h-8 items-center rounded-full border border-border bg-surface px-3 text-xs font-medium text-ink-muted"
						>
							{step.ctaLabel}
						</span>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
</section>
