<script lang="ts">
	import type { AiRoiMetrics } from '$lib/types/domain';
	import AiRoiDashboardPanel from './AiRoiDashboardPanel.svelte';
	let { orgSlug, revision = '' }: { orgSlug: string; revision?: string } = $props();
	let element: HTMLDivElement;
	let metrics = $state<AiRoiMetrics | null>(null);
	let error = $state('');
	let visible = $state(false);
	let retry = $state(0);
	$effect(() => {
		if (!element) return;
		if (typeof IntersectionObserver === 'undefined') {
			visible = true;
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					visible = true;
					observer.disconnect();
				}
			},
			{ rootMargin: '200px' }
		);
		observer.observe(element);
		return () => observer.disconnect();
	});
	$effect(() => {
		if (!visible) return;
		retry;
		revision;
		const controller = new AbortController();
		metrics = null;
		error = '';
		void fetch(`/api/workspace/${encodeURIComponent(orgSlug)}/view?name=ai-roi`, {
			signal: controller.signal
		})
			.then(async (response) => {
				if (!response.ok) throw new Error('No se pudo cargar el rendimiento.');
				const payload = await response.json();
				if (!controller.signal.aborted) metrics = payload.data.metrics;
			})
			.catch(() => {
				if (!controller.signal.aborted) error = 'No se pudo cargar el rendimiento.';
			});
		return () => controller.abort();
	});
</script>

<div bind:this={element} class="min-h-16">
	{#if metrics}
		<AiRoiDashboardPanel {metrics} />
		<p class="mt-2 text-xs text-ink-muted">
			Conversaciones y ventas: histórico. Consumo por agente: período actual.
		</p>
		<button
			type="button"
			class="mt-2 text-xs text-ink-secondary underline"
			onclick={() => (retry += 1)}>Actualizar rendimiento</button
		>
	{:else if error}
		<p role="alert" class="mt-8 text-xs text-ink-secondary">
			{error}
			<button type="button" class="underline" onclick={() => (retry += 1)}>Reintentar</button>
		</p>
	{:else if visible}
		<p role="status" class="mt-8 text-xs text-ink-muted">Cargando rendimiento y ROI…</p>
	{/if}
</div>
