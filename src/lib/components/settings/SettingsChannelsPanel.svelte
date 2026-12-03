<script lang="ts">
	import { CHANNEL_ACTIVATION_REQUIRED } from '$lib/constants/plans';

	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import ChannelIcon from '$lib/components/shared/ChannelIcon.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { ADS_PLATFORM_OPTIONS, ORGANIC_PLATFORM_OPTIONS } from '$lib/constants/channels';
	import {
		formatCurrencyAmount,
		getChannelUnitPrice,
		normalizeCurrency
	} from '$lib/constants/plans';
	import type { ConnectedChannel, OrgRole, Organization, Platform } from '$lib/types/domain';
	import { formatPlatformLabel, formatRoleLabel } from '$lib/utils/format';
	import { Lock } from 'lucide-svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		org: Organization;
		effectiveRole: OrgRole;
		channels: ConnectedChannel[];
		activeChannelsCount: number;
		canManage: boolean;
		canConnectRealChannels: boolean;
		hasActiveStripeSubscription: boolean;
		stripeConfigured: boolean;
		connectedPlatform: string;
		firstPlatform?: string;
		channelError: string;
		connectError: string | null;
		connectingKey: string | null;
		billingBusy: 'checkout' | 'quantity' | 'portal' | 'credits' | null;
		billingNotice: string | null;
		billingError: string | null;
		showDowngradeOffer: boolean;
		onStartChannelOAuth: (platform: Platform, channelId?: string) => void;
		onOpenPlan: () => void;
		onUpdateStripeQuantity: (targetSlots: number) => void;
		onClearConnectError: () => void;
		onSetConnectError: (msg: string) => void;
	}

	let {
		open,
		onClose,
		org,
		effectiveRole,
		channels,
		activeChannelsCount,
		canManage,
		canConnectRealChannels,
		hasActiveStripeSubscription,
		stripeConfigured,
		connectedPlatform,
		firstPlatform = '',
		channelError,
		connectError,
		connectingKey,
		billingBusy,
		billingNotice,
		billingError,
		showDowngradeOffer = $bindable(false),
		onStartChannelOAuth,
		onOpenPlan,
		onUpdateStripeQuantity,
		onClearConnectError,
		onSetConnectError
	}: Props = $props();

	let adminNotified = $state(false);
	let disconnectingChannelId = $state<string | null>(null);
	let currency = $derived(normalizeCurrency(org.currency));
	let unitPrice = $derived(getChannelUnitPrice(currency));
	let prioritizedPlatform = $derived(
		firstPlatform && !channels.some((c) => c.platform === firstPlatform && c.status === 'active')
			? (firstPlatform as Platform)
			: null
	);

	function mapChannelErrorMessage(code: string): string {
		switch (code) {
			case 'subscription_required':
				return CHANNEL_ACTIVATION_REQUIRED;
			case 'account_in_other_org':
				return 'Esa cuenta social ya está conectada en otro workspace de Okeo.';
			case 'channel_slots_full':
				return 'Alcanzaste el límite de canales contratados en este workspace.';
			case 'oauth_cancelled':
				return 'Cancelaste la autorización con la red social antes de completarla.';
			case 'oauth_denied':
				return 'No se otorgaron los permisos necesarios para conectar la cuenta.';
			case 'no_facebook_pages':
				return 'No recibimos Páginas de Facebook disponibles. Asegúrate de seleccionar al menos una Página durante el permiso de Meta.';
			case 'session_expired':
				return 'La sesión de conexión expiró por seguridad. Inicia el proceso nuevamente.';
			case 'connect_session_invalid':
				return 'La sesión de conexión ya fue utilizada o no es válida. Intenta conectar de nuevo.';
			case 'platform_mismatch':
				return 'La cuenta autorizada no coincide con el canal seleccionado.';
			case 'account_not_found':
				return 'No encontramos la cuenta seleccionada. Intenta conectarla de nuevo.';
			case 'missing_account_id':
				return 'No se recibió el identificador de la cuenta conectada.';
			case 'provider_verify_failed':
			case 'provider_error':
			case 'zernio_verify_failed':
				return 'No pudimos verificar la cuenta conectada. Intenta de nuevo.';
			default:
				return 'No se pudo completar la conexión del canal. Intenta de nuevo.';
		}
	}
</script>

<SidePanel {open} title="Canales" {onClose}>
	{#if !canManage}
		<div class="rounded-xl border border-border p-5">
			<Lock class="size-4 text-ink-muted" aria-hidden="true" />
			<h3 class="mt-3 text-base font-semibold text-ink">Necesitas un administrador.</h3>
			<p class="mt-1.5 text-xs leading-relaxed text-ink-secondary">
				Tu rol ({formatRoleLabel(effectiveRole)}) permite atender clientes, pero no gestionar
				canales. Pide al administrador que reconecte o agregue redes.
			</p>
			{#if adminNotified}
				<p class="mt-4 rounded-lg bg-sage-soft p-3 text-xs text-ink">
					✓ Avisamos al administrador de {org.name}.
				</p>
			{:else}
				<button
					type="button"
					onclick={() => (adminNotified = true)}
					class="mt-5 h-10 w-full rounded-lg bg-cta text-xs font-medium text-white hover:bg-cta-hover"
				>
					Avisar al administrador
				</button>
			{/if}
		</div>
	{:else}
		{#if connectedPlatform}
			<p class="mb-4 rounded-lg bg-accent-soft px-3 py-2 text-xs text-ink">
				✓ {formatPlatformLabel(connectedPlatform)} conectado correctamente.
			</p>
		{/if}

		{#if canConnectRealChannels && prioritizedPlatform}
			<div class="mb-4 space-y-2.5 rounded-xl border border-accent/30 bg-accent-soft/60 p-4">
				<p class="text-xs font-semibold text-ink">
					¡Plan activado! Conecta {formatPlatformLabel(prioritizedPlatform)} primero
				</p>
				<p class="text-[11px] leading-relaxed text-ink-secondary">
					Es la primera red que seleccionaste. Vincula tu cuenta ahora para activar tu Inbox,
					Comentarios o Calendario.
				</p>
				<button
					type="button"
					disabled={connectingKey !== null}
					onclick={() => prioritizedPlatform && onStartChannelOAuth(prioritizedPlatform)}
					class="inline-flex h-9 items-center gap-2 rounded-lg bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
				>
					<ChannelIcon platform={prioritizedPlatform} class="size-3.5 text-white" />
					<span>
						{connectingKey === prioritizedPlatform
							? 'Abriendo autorización...'
							: `Conectar ${formatPlatformLabel(prioritizedPlatform)} ahora`}
					</span>
				</button>
			</div>
		{/if}

		{#if channelError || connectError}
			<p
				class="mb-4 rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
			>
				{connectError ?? mapChannelErrorMessage(channelError)}
			</p>
		{/if}

		<div class="divide-y divide-border">
			{#each channels as channel (channel.id)}
				<div class="flex items-center justify-between py-3.5 text-sm">
					<div class="flex items-center gap-2.5">
						<ChannelIcon platform={channel.platform} class="size-4 text-ink-muted" />
						<div>
							<p class="font-medium text-ink">{channel.display_name}</p>
							<p class="text-xs text-ink-muted">{channel.handle_or_phone}</p>
						</div>
					</div>
					{#if channel.status === 'active'}
						<div class="flex items-center gap-3">
							<span class="text-xs text-ink-muted">Conectado</span>
							<form
								method="POST"
								action="?/disconnectChannel"
								use:enhance={() => {
									disconnectingChannelId = channel.id;
									onClearConnectError();
									return async ({ result }) => {
										disconnectingChannelId = null;
										if (result.type === 'success') {
											markWorkspaceViewsStale(org.slug, ['settings', 'inbox']);
											await invalidateAll();
											if (hasActiveStripeSubscription && org.channel_slots > 1) {
												showDowngradeOffer = true;
											}
										} else if (result.type === 'failure') {
											onSetConnectError(
												(result.data as { error?: string } | undefined)?.error ??
													'No se pudo desconectar el canal.'
											);
										}
									};
								}}
							>
								<input type="hidden" name="organizationId" value={org.id} />
								<input type="hidden" name="channelId" value={channel.id} />
								<button
									type="submit"
									disabled={disconnectingChannelId !== null}
									class="text-[11px] text-ink-muted hover:text-ink disabled:opacity-50"
								>
									{disconnectingChannelId === channel.id ? 'Desconectando...' : 'Desconectar'}
								</button>
							</form>
						</div>
					{:else if channel.status === 'paused_billing'}
						<div class="flex items-center gap-2.5">
							<span
								class="rounded-full bg-note-soft px-2 py-0.5 text-[11px] font-medium text-amber-ink"
							>
								Pausado por plan
							</span>
							<button
								type="button"
								onclick={onOpenPlan}
								class="text-xs font-medium text-ink hover:underline"
							>
								Ajustar plan
							</button>
						</div>
					{:else if canConnectRealChannels}
						<button
							type="button"
							disabled={connectingKey !== null}
							onclick={() => onStartChannelOAuth(channel.platform, channel.id)}
							class="text-xs font-medium text-amber-ink hover:underline disabled:opacity-50"
						>
							{connectingKey === channel.id ? 'Conectando...' : 'Reconectar'}
						</button>
					{:else}
						<button
							type="button"
							onclick={onOpenPlan}
							class="text-xs font-medium text-ink hover:underline"
						>
							Activar plan
						</button>
					{/if}
				</div>
			{/each}
		</div>

		{#if !canConnectRealChannels}
			<div class="mt-5 rounded-xl border border-border bg-sidebar p-4">
				<p class="text-xs leading-relaxed text-ink-secondary">
					Activa tu suscripción (<strong class="font-medium text-ink"
						>{formatCurrencyAmount(unitPrice, currency)}/canal/mes</strong
					>) para conectar tus canales reales.
				</p>
				<button
					type="button"
					onclick={onOpenPlan}
					class="mt-3 h-10 w-full rounded-lg bg-cta text-xs font-medium text-white transition-colors hover:bg-cta-hover"
				>
					Activar plan ({formatCurrencyAmount(unitPrice, currency)}/canal/mes)
				</button>
			</div>
		{:else}
			<p class="mt-5 text-xs text-ink-muted">
				{activeChannelsCount} de {org.channel_slots} canales contratados
			</p>

			{#if billingNotice}
				<p class="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-xs text-ink">
					✓ {billingNotice}
				</p>
			{/if}
			{#if billingError}
				<p
					class="mt-3 rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
				>
					{billingError}
				</p>
			{/if}

			{#if hasActiveStripeSubscription && org.channel_slots > 1 && activeChannelsCount < org.channel_slots && showDowngradeOffer}
				{@const recommendedSlots = Math.max(1, activeChannelsCount)}
				<div class="mt-3 space-y-2.5 rounded-xl border border-border bg-sidebar p-3.5">
					<p class="text-xs leading-relaxed text-ink">
						Ahora usas <strong>{activeChannelsCount}</strong> de
						<strong>{org.channel_slots}</strong> espacios contratados. ¿Quieres bajar tu plan para no
						pagar el espacio libre?
					</p>
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							disabled={!stripeConfigured || billingBusy !== null}
							onclick={() => onUpdateStripeQuantity(recommendedSlots)}
							class="h-8 rounded-lg bg-cta px-3 text-[11px] font-medium text-white hover:bg-cta-hover disabled:opacity-50"
						>
							{billingBusy === 'quantity'
								? 'Actualizando...'
								: `Reducir plan a ${recommendedSlots} ${recommendedSlots === 1 ? 'canal' : 'canales'} (${formatCurrencyAmount(recommendedSlots * unitPrice, currency)}/mes)`}
						</button>
						<button
							type="button"
							disabled={billingBusy !== null}
							onclick={() => (showDowngradeOffer = false)}
							class="h-8 rounded-lg border border-border px-3 text-[11px] font-medium text-ink-secondary hover:bg-surface hover:text-ink"
						>
							Mantener {org.channel_slots} espacios
						</button>
					</div>
				</div>
			{/if}

			{#if activeChannelsCount < org.channel_slots}
				<div class="mt-4 space-y-4 border-t border-border pt-4">
					<div class="space-y-2">
						<p class="text-xs font-medium text-ink">Canales orgánicos (7)</p>
						<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
							{#each ORGANIC_PLATFORM_OPTIONS as option (option.id)}
								<button
									type="button"
									disabled={connectingKey !== null}
									onclick={() => onStartChannelOAuth(option.id)}
									class="flex flex-col items-start gap-1 rounded-xl border border-border px-3 py-2.5 text-left transition-colors hover:bg-surface disabled:opacity-50"
								>
									<span class="flex items-center gap-1.5 text-xs font-medium text-ink">
										<ChannelIcon platform={option.id} class="size-3.5 shrink-0 text-ink-muted" />
										<span>{connectingKey === option.id ? 'Conectando...' : option.label}</span>
									</span>
									<span class="text-[11px] leading-snug text-ink-muted">{option.shortHint}</span>
								</button>
							{/each}
						</div>
					</div>

					<div class="space-y-2">
						<p class="text-xs font-medium text-ink">Cuentas de Ads (3)</p>
						<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
							{#each ADS_PLATFORM_OPTIONS as option (option.id)}
								<button
									type="button"
									disabled={connectingKey !== null}
									onclick={() => onStartChannelOAuth(option.id)}
									class="flex flex-col items-start gap-1 rounded-xl border border-border px-3 py-2.5 text-left transition-colors hover:bg-surface disabled:opacity-50"
								>
									<span class="flex items-center gap-1.5 text-xs font-medium text-ink">
										<ChannelIcon platform={option.id} class="size-3.5 shrink-0 text-ink-muted" />
										<span>{connectingKey === option.id ? '...' : option.label}</span>
									</span>
									<span class="text-[11px] leading-snug text-ink-muted">{option.shortHint}</span>
								</button>
							{/each}
						</div>
					</div>
				</div>
			{:else}
				<button
					type="button"
					onclick={onOpenPlan}
					class="mt-4 h-10 w-full rounded-lg border border-border text-xs font-medium text-ink hover:bg-surface"
				>
					Añadir otro canal (+{formatCurrencyAmount(unitPrice, currency)}/mes)
				</button>
			{/if}
		{/if}
	{/if}
</SidePanel>
