<script lang="ts">
	import { deserialize } from '$app/forms';
	import type { AdCampaign } from '$lib/types/domain';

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
		value: string;
		loading: boolean;
		validSelection: boolean;
	}

	let {
		orgId,
		orgSlug,
		value = $bindable(''),
		loading = $bindable(true),
		validSelection = $bindable(false)
	}: Props = $props();

	let adAccounts = $state<AdAccountOption[]>([]);
	let adAccountsError = $state<string | null>(null);
	let accountsRetry = $state(0);

	$effect(() => {
		accountsRetry;
		const controller = new AbortController();
		void fetchAdAccounts(orgId, orgSlug, controller.signal);
		return () => controller.abort();
	});

	async function fetchAdAccounts(organizationId: string, slug: string, signal: AbortSignal) {
		loading = true;
		adAccountsError = null;
		adAccounts = [];
		const body = new FormData();
		body.set('organizationId', organizationId);
		try {
			const response = await fetch(`/${encodeURIComponent(slug)}/ads?/loadAdAccounts`, {
				method: 'POST',
				body,
				headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
				signal
			});
			const result = deserialize<
				{ adAccounts: AdAccountOption[]; adAccountsError: string | null },
				{ error: string }
			>(await response.text());
			if (signal.aborted) return;
			if (!response.ok || result.type !== 'success' || !Array.isArray(result.data?.adAccounts)) {
				throw new Error('No se pudieron cargar las cuentas publicitarias. Intenta de nuevo.');
			}
			adAccounts = result.data.adAccounts;
			adAccountsError = result.data.adAccountsError;
		} catch {
			if (!signal.aborted) {
				adAccountsError = 'No se pudieron cargar las cuentas publicitarias. Intenta de nuevo.';
			}
		} finally {
			if (!signal.aborted) loading = false;
		}
	}

	$effect(() => {
		if (!value && adAccounts.length > 0) value = adAccounts[0].adAccountId;
		validSelection = adAccounts.some((account) => account.adAccountId === value);
	});
</script>

<label for="ad-account" class="block text-xs font-medium text-ink-secondary">
	Cuenta publicitaria
</label>
{#if loading}
	<p role="status" class="mt-1.5 text-xs text-ink-secondary">
		Cargando cuentas publicitarias…
	</p>
{:else if adAccounts.length > 0}
	<select
		id="ad-account"
		bind:value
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
	<button
		type="button"
		onclick={() => accountsRetry += 1}
		class="mt-2 text-xs font-medium text-ink underline"
	>
		Reintentar
	</button>
{/if}
