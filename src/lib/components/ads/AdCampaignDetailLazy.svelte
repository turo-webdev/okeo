<script lang="ts">
	import type { AdCampaign, ContentPost } from '$lib/types/domain';
	import type { AdDetailData } from '$lib/types/ads-views';
	import AdCampaignDetail from './AdCampaignDetail.svelte';
	let {
		orgId,
		orgSlug,
		campaignId,
		canAct,
		onBack,
		onStatusChanged,
		onEditDraft,
		onDeleted
	}: {
		orgId: string;
		orgSlug: string;
		campaignId: string;
		canAct: boolean;
		onBack: () => void;
		onStatusChanged: () => void;
		onEditDraft?: (campaign: AdCampaign, post?: ContentPost | null) => void;
		onDeleted?: () => void;
	} = $props();
	let detail = $state<AdDetailData | null>(null);
	let error = $state('');
	let retry = $state(0);
	$effect(() => {
		retry;
		const controller = new AbortController();
		detail = null;
		error = '';
		void fetch(
			`/api/workspace/${encodeURIComponent(orgSlug)}/view?name=ad-detail&id=${encodeURIComponent(campaignId)}`,
			{ signal: controller.signal }
		)
			.then(async (response) => {
				if (!response.ok) throw new Error('No se pudo cargar la campaña.');
				const result = await response.json();
				if (!controller.signal.aborted) detail = result.data;
			})
			.catch(() => {
				if (!controller.signal.aborted) error = 'No se pudo cargar la campaña.';
			});
		return () => controller.abort();
	});
</script>

{#if detail}
	<AdCampaignDetail
		{orgId}
		{orgSlug}
		{...detail}
		{canAct}
		{onBack}
		onEditDraft={(campaign) => onEditDraft?.(campaign, detail?.sourcePost)}
		{onDeleted}
		onStatusChanged={() => {
			retry++;
			onStatusChanged();
		}}
	/>
{:else}
	<button type="button" class="text-sm underline" onclick={onBack}>Volver a campañas</button>
	{#if error}<p role="alert" class="mt-4 text-sm">
			{error} <button type="button" class="underline" onclick={() => retry++}>Reintentar</button>
		</p>
	{:else}<p role="status" class="mt-4 text-sm text-ink-muted">Cargando campaña…</p>{/if}
{/if}
