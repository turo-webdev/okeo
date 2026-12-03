<script lang="ts">
	import { untrack } from 'svelte';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import {
		AI_CREDIT_PACK_REPLIES,
		INCLUDED_AI_REPLIES_PER_CHANNEL,
		formatCurrencyAmount,
		getAiCreditPackPrice,
		getChannelUnitPrice,
		normalizeCurrency
	} from '$lib/constants/plans';
	import type { ConnectedChannel, Organization, SubscriptionStatus } from '$lib/types/domain';
	import type { UsageSummary } from '$lib/types/workspace-views';
	import { Check, ExternalLink, Sparkles } from 'lucide-svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		org: Organization;
		usageSummary: UsageSummary | null;
		membersCount: number;
		activeChannels: ConnectedChannel[];
		canManage: boolean;
		hasActiveStripeSubscription: boolean;
		stripeConfigured: boolean;
		billingFeedback: string;
		billingBusy: 'checkout' | 'quantity' | 'portal' | 'credits' | null;
		billingNotice: string | null;
		billingError: string | null;
		desiredSlots: number;
		subscriptionStatusLabel: (
			status: SubscriptionStatus,
			billingMode: string
		) => { label: string; className: string };
		onStartCheckout: () => void;
		onUpdateQuantity: (targetSlots: number, channelIdsToPause?: string[]) => void;
		onOpenPortal: () => void;
		onBuyAiCredits?: (packs: number) => void;
	}

	let {
		open,
		onClose,
		org,
		usageSummary,
		membersCount,
		activeChannels,
		canManage,
		hasActiveStripeSubscription,
		stripeConfigured,
		billingFeedback,
		billingBusy,
		billingNotice,
		billingError,
		desiredSlots = $bindable(1),
		subscriptionStatusLabel,
		onStartCheckout,
		onUpdateQuantity,
		onOpenPortal,
		onBuyAiCredits
	}: Props = $props();

	let selectedPauseChannelIds = $state<string[]>([]);
	let creditPacks = $state(1);

	let unitPrice = $derived(getChannelUnitPrice(org.currency));
	let creditPackPrice = $derived(getAiCreditPackPrice(org.currency));
	let currency = $derived(normalizeCurrency(org.currency));
	let activeChannelsCount = $derived(activeChannels.length);
	let channelsToPauseCount = $derived(
		hasActiveStripeSubscription && desiredSlots < activeChannelsCount
			? activeChannelsCount - desiredSlots
			: 0
	);

	$effect(() => {
		const need = channelsToPauseCount;
		const list = activeChannels;
		const prev = untrack(() => selectedPauseChannelIds);
		if (need <= 0) {
			if (prev.length > 0) selectedPauseChannelIds = [];
			return;
		}
		const activeIdSet = new Set(list.map((c) => c.id));
		const kept = prev.filter((id) => activeIdSet.has(id)).slice(0, need);
		if (kept.length < need) {
			const keptSet = new Set(kept);
			const remaining = list.filter((c) => !keptSet.has(c.id));
			const fallback = remaining.slice(-(need - kept.length)).map((c) => c.id);
			selectedPauseChannelIds = [...kept, ...fallback];
		} else if (kept.length !== prev.length) {
			selectedPauseChannelIds = kept;
		}
	});

	function togglePauseChannel(channelId: string) {
		if (channelsToPauseCount === 1) {
			selectedPauseChannelIds = [channelId];
			return;
		}
		if (selectedPauseChannelIds.includes(channelId)) {
			selectedPauseChannelIds = selectedPauseChannelIds.filter((id) => id !== channelId);
			return;
		}
		if (selectedPauseChannelIds.length < channelsToPauseCount) {
			selectedPauseChannelIds = [...selectedPauseChannelIds, channelId];
		}
	}
</script>

<SidePanel {open} title="Plan" {onClose}>
	{#if usageSummary}
		{@const badge = subscriptionStatusLabel(org.subscription_status, org.billing_mode)}
		<div class="space-y-5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span
					class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium {badge.className}"
				>
					{badge.label}
				</span>
			</div>

			{#if billingFeedback === 'success'}
				{#if hasActiveStripeSubscription}
					<p class="rounded-lg bg-sage-soft px-3 py-2 text-xs text-ink">
						✓ Pago confirmado. Tus cupos y respuestas de IA ya están sincronizados.
					</p>
				{:else}
					<p
						class="rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
					>
						Pago recibido. Estamos sincronizando tu suscripción; recarga en unos segundos si aún no
						se refleja.
					</p>
				{/if}
			{:else if billingFeedback === 'credits_success'}
				<p class="rounded-lg bg-sage-soft px-3 py-2 text-xs text-ink">
					✓ Créditos extra de IA acreditados a tu periodo actual.
				</p>
			{:else if billingFeedback === 'canceled'}
				<p
					class="rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
				>
					El proceso de pago fue cancelado; no se realizó ningún cargo.
				</p>
			{/if}

			{#if billingNotice}
				<p class="rounded-lg bg-sage-soft px-3 py-2 text-xs text-ink">
					✓ {billingNotice}
				</p>
			{/if}

			{#if billingError}
				<p
					class="rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
				>
					{billingError}
				</p>
			{/if}

			<div>
				<p class="text-lg font-semibold text-ink">
					{org.billing_mode === 'trial'
						? 'Sin suscripción activa'
						: `${formatCurrencyAmount(usageSummary.monthlyTotal, currency)}/mes`}
				</p>
				<p class="mt-0.5 text-xs text-ink-muted">
					{formatCurrencyAmount(unitPrice, currency)}/canal · {INCLUDED_AI_REPLIES_PER_CHANNEL.toLocaleString(
						'en-US'
					)} respuestas IA por canal · Usuarios ilimitados
				</p>
			</div>

			<div>
				<div class="flex items-center justify-between text-xs">
					<span class="text-ink-secondary">Respuestas de IA</span>
					<span class="font-medium text-ink">
						{usageSummary.usedAiReplies.toLocaleString('en-US')} / {usageSummary.includedAiReplies.toLocaleString(
							'en-US'
						)}
					</span>
				</div>
				<div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
					<div
						class="h-full rounded-full bg-accent transition-all"
						style="width: {usageSummary.usagePercent}%"
					></div>
				</div>
				{#if (usageSummary.bonusAiReplies ?? 0) > 0}
					<p class="mt-1.5 text-[11px] text-sage-ink">
						Incluye +{usageSummary.bonusAiReplies?.toLocaleString('en-US')} respuestas extra compradas
						en este ciclo.
					</p>
				{/if}
			</div>

			<p class="text-xs text-ink-secondary">
				Canales {usageSummary.activeChannelsCount}/{usageSummary.channelSlots} · Equipo {membersCount}
				(Ilimitados)
			</p>

			{#if canManage}
				<div class="space-y-3 border-t border-border pt-4">
					<div class="flex items-center justify-between text-xs">
						<label for="plan-slots" class="font-medium text-ink">Canales contratados</label>
						<input
							id="plan-slots"
							type="number"
							min="1"
							max="50"
							bind:value={desiredSlots}
							disabled={billingBusy !== null}
							class="h-9 w-20 rounded-lg border border-border px-2.5 text-center text-sm"
						/>
					</div>

					<p class="text-[11px] text-ink-muted">
						Total: {formatCurrencyAmount(desiredSlots * unitPrice, currency)}/mes · {(
							desiredSlots * INCLUDED_AI_REPLIES_PER_CHANNEL
						).toLocaleString('en-US')} respuestas IA/mes incluidas
					</p>

					{#if channelsToPauseCount > 0}
						<div class="space-y-2.5 rounded-xl border border-note-border bg-note-soft p-3 text-xs">
							<p class="font-medium text-amber-ink">
								Elige qué {channelsToPauseCount === 1
									? 'canal pausar'
									: `${channelsToPauseCount} canales pausar`} al bajar a {desiredSlots}
								{desiredSlots === 1 ? 'espacio' : 'espacios'}:
							</p>
							<div class="space-y-1.5">
								{#each activeChannels as ch (ch.id)}
									{@const picked = selectedPauseChannelIds.includes(ch.id)}
									<button
										type="button"
										aria-pressed={picked}
										onclick={() => togglePauseChannel(ch.id)}
										class="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors {picked
											? 'border-accent bg-canvas text-ink'
											: 'border-border/70 bg-canvas/60 text-ink-secondary hover:bg-canvas'}"
									>
										<span class="flex min-w-0 items-center gap-2">
											<ChannelIcon
												platform={ch.platform}
												class="size-3.5 shrink-0 text-ink-muted"
											/>
											<span class="truncate font-medium">{ch.display_name}</span>
											<span class="truncate text-[11px] text-ink-muted">{ch.handle_or_phone}</span>
										</span>
										<span
											class="flex size-4 shrink-0 items-center justify-center rounded border {picked
												? 'border-accent bg-accent text-white'
												: 'border-border bg-canvas'}"
										>
											{#if picked}
												<Check class="size-3" aria-hidden="true" />
											{/if}
										</span>
									</button>
								{/each}
							</div>
							<p class="text-[11px] leading-snug text-ink-secondary">
								Seleccionados: {selectedPauseChannelIds.length}/{channelsToPauseCount}. Se pausarán
								sin borrar tu historial y se desconectarán de Okeo tras 3 días si no vuelves a subir
								tu plan.
							</p>
						</div>
					{/if}

					{#if hasActiveStripeSubscription}
						<button
							type="button"
							disabled={!stripeConfigured ||
								billingBusy !== null ||
								desiredSlots === org.channel_slots ||
								(channelsToPauseCount > 0 &&
									selectedPauseChannelIds.length !== channelsToPauseCount)}
							onclick={() =>
								onUpdateQuantity(
									desiredSlots,
									channelsToPauseCount > 0 ? selectedPauseChannelIds : undefined
								)}
							class="h-10 w-full rounded-lg bg-cta text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
						>
							{billingBusy === 'quantity'
								? 'Actualizando cupos...'
								: 'Actualizar cupos (ajuste prorrateado)'}
						</button>

						{#if org.stripe_customer_id}
							<button
								type="button"
								disabled={!stripeConfigured || billingBusy !== null}
								onclick={onOpenPortal}
								class="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
							>
								<span>
									{billingBusy === 'portal'
										? 'Abriendo portal...'
										: 'Gestionar facturación y facturas'}
								</span>
								<ExternalLink class="size-3.5 text-ink-muted" aria-hidden="true" />
							</button>
						{/if}
					{:else}
						<button
							type="button"
							disabled={!stripeConfigured || billingBusy !== null}
							onclick={onStartCheckout}
							class="h-10 w-full rounded-lg bg-cta text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
						>
							{billingBusy === 'checkout'
								? 'Abriendo pago seguro...'
								: `Activar plan (${formatCurrencyAmount(desiredSlots * unitPrice, currency)}/mes)`}
						</button>

						{#if org.stripe_customer_id}
							<button
								type="button"
								disabled={!stripeConfigured || billingBusy !== null}
								onclick={onOpenPortal}
								class="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
							>
								<span>Ver historial de facturas</span>
								<ExternalLink class="size-3.5 text-ink-muted" aria-hidden="true" />
							</button>
						{/if}
					{/if}

					{#if !stripeConfigured}
						<p class="text-[11px] text-ink-muted">
							La pasarela de pagos no está disponible temporalmente. Intenta más tarde o contacta a
							soporte.
						</p>
					{/if}
				</div>

				{#if onBuyAiCredits}
					<div class="space-y-3 rounded-xl border border-border bg-canvas p-3.5 text-xs">
						<div class="flex items-start justify-between gap-2">
							<div>
								<p class="flex items-center gap-1.5 font-semibold text-ink">
									<Sparkles class="size-3.5 text-accent-ink" aria-hidden="true" />
									<span>Créditos extra de IA (Top-Up)</span>
								</p>
								<p class="mt-0.5 text-[11px] text-ink-secondary">
									Suma +{AI_CREDIT_PACK_REPLIES.toLocaleString('en-US')} respuestas IA al instante sin
									cambiar tu suscripción.
								</p>
							</div>
							<span class="shrink-0 font-semibold text-ink">
								{formatCurrencyAmount(creditPackPrice, currency)}/pack
							</span>
						</div>
						<div class="flex items-center gap-2">
							<label for="ai-credit-packs" class="text-[11px] text-ink-secondary">Paquetes</label>
							<select
								id="ai-credit-packs"
								bind:value={creditPacks}
								disabled={billingBusy !== null}
								class="h-9 rounded-lg border border-border bg-card px-2 text-xs text-ink"
							>
								{#each [1, 2, 5, 10] as packs}
									<option value={packs}
										>{packs} (+{(packs * AI_CREDIT_PACK_REPLIES).toLocaleString('es-MX')} resp.)</option
									>
								{/each}
							</select>
							<button
								type="button"
								disabled={!stripeConfigured || billingBusy !== null}
								onclick={() => onBuyAiCredits(creditPacks)}
								class="h-9 flex-1 rounded-lg border border-border bg-card px-3 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
							>
								{billingBusy === 'credits'
									? 'Abriendo pago...'
									: `Comprar (${formatCurrencyAmount(creditPacks * creditPackPrice, currency)})`}
							</button>
						</div>
					</div>
				{/if}
			{/if}

			<p class="text-[11px] text-ink-muted">
				Puedes seguir viendo y respondiendo mensajes manualmente aunque se pause un canal o agotes
				tu cuota de IA.
			</p>
		</div>
	{/if}
</SidePanel>
