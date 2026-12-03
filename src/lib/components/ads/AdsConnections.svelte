<script lang="ts">
	import { untrack } from 'svelte';
	import type { AdsConnectionsData } from '$lib/types/ads-views';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import CapiSettings from './CapiSettings.svelte';
	import TrackingSites from './TrackingSites.svelte';
	import SalesSources from './SalesSources.svelte';
	import ConversionLog from './ConversionLog.svelte';
	let {
		orgSlug,
		canManage,
		salesBanner
	}: { orgSlug: string; canManage: boolean; salesBanner: AdsConnectionsData['salesBanner'] } =
		$props();
	let payload = $state<Omit<AdsConnectionsData, 'salesBanner'> | null>(null);
	let error = $state('');
	let retry = $state(0);
	let generation = 0;
	const workspaceSlug = $derived(orgSlug);
	async function reload(afterMutation = true) {
		if (afterMutation) markWorkspaceViewsStale(orgSlug);
		const current = ++generation;
		error = '';
		try {
			const response = await fetch(
				`/api/workspace/${encodeURIComponent(orgSlug)}/view?name=ads-connections`
			);
			if (!response.ok) throw new Error('No se pudo cargar la configuración.');
			const result = await response.json();
			if (current === generation) payload = result.data;
		} catch {
			if (current === generation) error = 'No se pudo cargar la configuración.';
		}
	}
	$effect(() => {
		workspaceSlug;
		retry;
		payload = null;
		untrack(() => void reload(false));
		return () => {
			generation++;
		};
	});
	let data = $derived(payload ? { ...payload, salesBanner } : null);
</script>

{#if data}
	<!-- Conversiones CAPI (Round-Trip, Deep Dive 3C) -->
	<section id="capi" class="mt-6 space-y-6 rounded-[24px] border border-border bg-card p-6 sm:p-8">
		<CapiSettings {data} {canManage} {reload} />
		<!-- Tracking Web y Fuentes de Venta (Best of Both Worlds) -->
		<div class="space-y-4 border-t border-border pt-6">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h3 class="text-base font-semibold text-ink">
						Tracking Web y Fuentes de Venta (Purchase)
					</h3>
					<p class="mt-0.5 text-xs text-ink-secondary">
						Captura clics de anuncios (`fbclid`, `gclid`, `ttclid`) en tu sitio web y reporta
						compras reales desde Stripe, tu tienda/POS o el pipeline.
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

			<div class="grid gap-6 lg:grid-cols-2">
				<TrackingSites {data} {canManage} {reload} />
				<SalesSources {data} {canManage} {reload} />
			</div>
		</div>

		<ConversionLog {data} />
	</section>
{/if}
{#if error}<p role="alert" class="mt-6 text-sm text-ink-secondary">
		{error} <button type="button" class="underline" onclick={() => retry++}>Reintentar</button>
	</p>
{:else if !data}<p role="status" class="mt-6 text-sm text-ink-muted">
		Cargando configuración de conversiones…
	</p>{/if}
