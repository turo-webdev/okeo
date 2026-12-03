<script lang="ts">
	import type { AiRoiMetrics } from '$lib/types/domain';
	import { formatMoneyCents } from '$lib/utils/format';
	import { BarChart3 } from 'lucide-svelte';

	interface Props {
		metrics?: AiRoiMetrics | null;
	}

	let { metrics }: Props = $props();

	const handoffLabels: Record<string, string> = {
		ai_handoff: 'Escalación inteligente / fricción',
		reply_limit: 'Límite de respuestas seguidas',
		manual_human: 'Intervención de tu equipo',
		external_human: 'Respuesta externa (WhatsApp/IG)',
		audio_handoff: 'Política de audio a humano'
	};

	const originLabels: Record<string, string> = {
		ad: 'Anuncios (Ads → DM)',
		comment: 'Comentarios → DM',
		post: 'Publicación orgánica',
		direct: 'DM directo / WhatsApp'
	};

	let handoffEntries = $derived(
		Object.entries(metrics?.handoffBySource ?? {}).sort((a, b) => b[1] - a[1])
	);
</script>

{#if metrics}
	<section class="mt-10 border-t border-border pt-8">
		<div class="flex items-center gap-2">
			<BarChart3 class="size-4 text-ink-secondary" aria-hidden="true" />
			<h2 class="text-sm font-semibold text-ink">Rendimiento IA y ROI</h2>
		</div>
		<p class="mt-0.5 text-xs text-ink-secondary">
			Conversaciones resueltas sin escalación, recuperaciones de 24h e ingresos en pipeline asistidos por el asistente.
		</p>

		<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<div class="rounded-2xl border border-border bg-canvas p-4">
				<p class="text-[11px] font-medium text-ink-muted">Resolución IA</p>
				<p class="mt-1 text-xl font-semibold text-ink">{metrics.aiResolutionRatePct}%</p>
				<p class="mt-0.5 text-[11px] text-ink-secondary">
					{metrics.aiResolvedCount} de {metrics.totalAiConversations} hilos sin pausa
				</p>
			</div>

			<div class="rounded-2xl border border-border bg-canvas p-4">
				<p class="text-[11px] font-medium text-ink-muted">Ventas ganadas (IA)</p>
				<p class="mt-1 text-xl font-semibold text-sage-ink">
					{formatMoneyCents(metrics.aiTouchedWonRevenueCents, metrics.currency)}
				</p>
				<p class="mt-0.5 text-[11px] text-ink-secondary">
					{metrics.aiTouchedWonDealsCount} {metrics.aiTouchedWonDealsCount === 1 ? 'trato cerrado' : 'tratos cerrados'}
				</p>
			</div>

			<div class="rounded-2xl border border-border bg-canvas p-4">
				<p class="text-[11px] font-medium text-ink-muted">Pipeline abierto (IA)</p>
				<p class="mt-1 text-xl font-semibold text-ink">
					{formatMoneyCents(metrics.aiTouchedOpenPipelineCents, metrics.currency)}
				</p>
				<p class="mt-0.5 text-[11px] text-ink-secondary">
					Oportunidades en seguimiento activo
				</p>
			</div>

			<div class="rounded-2xl border border-border bg-canvas p-4">
				<p class="text-[11px] font-medium text-ink-muted">Seguimientos 24h</p>
				<p class="mt-1 text-xl font-semibold text-ink">{metrics.followupsSentCount}</p>
				<p class="mt-0.5 text-[11px] text-ink-secondary">
					{metrics.followupsRecoveredCount} {metrics.followupsRecoveredCount === 1 ? 'cliente respondió' : 'clientes respondieron'}
				</p>
			</div>
		</div>

		{#if handoffEntries.length > 0 || metrics.originBreakdown.length > 0}
			<div class="mt-4 grid gap-4 lg:grid-cols-2">
				{#if handoffEntries.length > 0}
					<div class="rounded-2xl border border-border bg-canvas p-4">
						<h3 class="text-xs font-semibold text-ink">Motivos de traspaso ({metrics.handoffCount})</h3>
						<ul class="mt-3 space-y-2 text-xs">
							{#each handoffEntries as [source, count] (source)}
								<li class="flex items-center justify-between gap-2">
									<span class="truncate text-ink-secondary">
										{handoffLabels[source] ?? source}
									</span>
									<span class="font-medium text-ink">{count}</span>
								</li>
							{/each}
						</ul>
					</div>
				{/if}

				{#if metrics.originBreakdown.length > 0}
					<div class="rounded-2xl border border-border bg-canvas p-4">
						<h3 class="text-xs font-semibold text-ink">Atribución por origen</h3>
						<ul class="mt-3 space-y-2 text-xs">
							{#each metrics.originBreakdown as row (row.originType)}
								<li class="flex items-center justify-between gap-2">
									<span class="truncate text-ink-secondary">
										{originLabels[row.originType] ?? row.originType}
									</span>
									<span class="shrink-0 font-medium text-ink">
										{row.conversationsCount} hilos
										{#if row.wonDealsCount > 0}
											· <span class="text-sage-ink">
												{formatMoneyCents(row.wonRevenueCents, metrics.currency)}
											</span>
										{/if}
									</span>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			</div>
		{/if}

		{#if metrics.usageByAgent}
			{@const u = metrics.usageByAgent}
			<div class="mt-4 rounded-2xl border border-border bg-canvas p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h3 class="text-xs font-semibold text-ink">Uso del pool unificado por personaje</h3>
					<span class="text-[11px] text-ink-muted">Mismo pool de respuestas IA</span>
				</div>
				<div class="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
					<div class="rounded-xl bg-surface/60 px-3 py-2">
						<p class="text-[11px] text-ink-muted">Kindred (DMs)</p>
						<p class="mt-0.5 font-semibold text-ink">{u.kindred}</p>
					</div>
					<div class="rounded-xl bg-surface/60 px-3 py-2">
						<p class="text-[11px] text-ink-muted">Pebble (Comunidad)</p>
						<p class="mt-0.5 font-semibold text-ink">{u.pebble}</p>
					</div>
					<div class="rounded-xl bg-surface/60 px-3 py-2">
						<p class="text-[11px] text-ink-muted">Nook (Content)</p>
						<p class="mt-0.5 font-semibold text-ink">{u.nook}</p>
					</div>
					<div class="rounded-xl bg-surface/60 px-3 py-2">
						<p class="text-[11px] text-ink-muted">Reach (Ads)</p>
						<p class="mt-0.5 font-semibold text-ink">{u.reach ?? 0}</p>
					</div>
				</div>
			</div>
		{/if}
	</section>
{/if}
