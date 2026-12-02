<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SettingsChannelsPanel from '$lib/components/settings/SettingsChannelsPanel.svelte';
	import SettingsPlanPanel from '$lib/components/settings/SettingsPlanPanel.svelte';
	import SettingsProfilePanel from '$lib/components/settings/SettingsProfilePanel.svelte';
	import SettingsTeamPanel from '$lib/components/settings/SettingsTeamPanel.svelte';
	import SettingsWorkspacePanel from '$lib/components/settings/SettingsWorkspacePanel.svelte';
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';
	import { formatCurrencyAmount, getChannelUnitPrice } from '$lib/constants/plans';
	import { hasMinRole, type Platform, type SubscriptionStatus } from '$lib/types/domain';
	import { ChevronRight } from 'lucide-svelte';

	let { data, form } = $props();

	type SettingsPanel = '' | 'perfil' | 'workspace' | 'canales' | 'equipo' | 'plan';
	let activePanel = $state<SettingsPanel>('');
	let helpOpen = $state(false);
	let desiredSlots = $state(1);
	let connectingKey = $state<string | null>(null);
	let showDowngradeOffer = $state(false);
	let connectError = $state<string | null>(null);
	let billingBusy = $state<'checkout' | 'quantity' | 'portal' | 'credits' | null>(null);
	let billingError = $state<string | null>(null);
	let billingNotice = $state<string | null>(null);

	let lastAppliedInitialPanel = '';
	let lastOrgSlots: number | null = null;
	$effect(() => {
		if (data.denied) return;
		const p = data.initialPanel;
		if (p !== lastAppliedInitialPanel) {
			lastAppliedInitialPanel = p;
			if (p === 'perfil' || p === 'workspace' || p === 'canales' || p === 'equipo' || p === 'plan') {
				activePanel = p;
			}
		}
		if (data.org.channel_slots !== lastOrgSlots) {
			lastOrgSlots = data.org.channel_slots;
			desiredSlots = data.org.channel_slots;
		}
	});

	let canManage = $derived(!data.denied && hasMinRole(data.effectiveRole, 'admin'));
	let activeChannels = $derived(
		data.denied ? [] : data.channels.filter((c) => c.status === 'active')
	);
	let activeChannelsCount = $derived(activeChannels.length);
	let hasActiveStripeSubscription = $derived(
		!data.denied &&
			Boolean(
				data.org.stripe_subscription_id &&
					data.org.subscription_status !== 'canceled' &&
					data.org.subscription_status !== 'expired'
			)
	);
	let canConnectRealChannels = $derived(
		!data.denied &&
			data.org.billing_mode === 'per_channel' &&
			data.org.subscription_status === 'active'
	);

	function subscriptionStatusLabel(status: SubscriptionStatus, billingMode: string): {
		label: string;
		className: string;
	} {
		if (status === 'active') {
			return { label: 'Suscripción activa', className: 'bg-sage-soft text-sage-ink' };
		}
		if (status === 'trialing') {
			return {
				label: billingMode === 'trial' ? 'Sin plan activo' : 'Periodo de prueba',
				className: 'bg-surface text-ink-secondary'
			};
		}
		if (status === 'past_due') {
			return { label: 'Pago pendiente', className: 'bg-note-soft text-amber-ink' };
		}
		if (status === 'canceled') {
			return { label: 'Cancelada', className: 'bg-note-soft text-amber-ink' };
		}
		return { label: 'Expirada', className: 'bg-note-soft text-amber-ink' };
	}

	async function startStripeCheckout() {
		if (data.denied || billingBusy) return;
		billingError = null;
		billingNotice = null;
		billingBusy = 'checkout';
		try {
			const res = await fetch('/api/billing/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: data.org.id,
					channelSlots: desiredSlots
				})
			});
			const payload = (await res.json()) as { checkoutUrl?: string; error?: string };
			if (!res.ok || !payload.checkoutUrl) {
				billingError = payload.error ?? 'No se pudo iniciar el proceso de pago.';
				return;
			}
			window.location.href = payload.checkoutUrl;
		} catch {
			billingError = 'Error de red al abrir la pasarela de pagos.';
		} finally {
			billingBusy = null;
		}
	}

	async function updateStripeChannelsQuantity(
		targetSlots = desiredSlots,
		channelIdsToPause?: string[]
	) {
		if (data.denied || billingBusy) return;
		billingError = null;
		billingNotice = null;
		billingBusy = 'quantity';
		try {
			const res = await fetch('/api/billing/channels-quantity', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: data.org.id,
					channelSlots: targetSlots,
					...(channelIdsToPause && channelIdsToPause.length > 0 ? { channelIdsToPause } : {})
				})
			});
			const payload = (await res.json()) as {
				ok?: boolean;
				channelSlots?: number;
				pausedChannelIds?: string[];
				reactivatedChannelIds?: string[];
				error?: string;
			};
			if (!res.ok || !payload.ok) {
				billingError = payload.error ?? 'No se pudo actualizar los cupos contratados.';
				return;
			}

			desiredSlots = payload.channelSlots ?? targetSlots;
			showDowngradeOffer = false;

			const parts = [
				`Cupos actualizados a ${payload.channelSlots ?? targetSlots} canal(es) con ajuste prorrateado.`
			];
			if (payload.pausedChannelIds && payload.pausedChannelIds.length > 0) {
				parts.push(`${payload.pausedChannelIds.length} canal(es) excedente(s) pasaron a pausa.`);
			} else if (payload.reactivatedChannelIds && payload.reactivatedChannelIds.length > 0) {
				parts.push(`${payload.reactivatedChannelIds.length} canal(es) reactivado(s).`);
			}
			billingNotice = parts.join(' ');
			markWorkspaceViewsStale(data.org.slug, ['settings', 'inbox']);
			await invalidateAll();
		} catch {
			billingError = 'Error de red al actualizar cupos.';
		} finally {
			billingBusy = null;
		}
	}

	async function openStripePortal() {
		if (data.denied || billingBusy) return;
		billingError = null;
		billingNotice = null;
		billingBusy = 'portal';
		try {
			const res = await fetch('/api/billing/portal', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ organizationId: data.org.id })
			});
			const payload = (await res.json()) as { portalUrl?: string; error?: string };
			if (!res.ok || !payload.portalUrl) {
				billingError = payload.error ?? 'No se pudo abrir el portal de facturación.';
				return;
			}
			window.location.href = payload.portalUrl;
		} catch {
			billingError = 'Error de red al abrir el portal.';
		} finally {
			billingBusy = null;
		}
	}

	async function buyAiCreditsPack(packs: number) {
		if (data.denied || billingBusy) return;
		billingError = null;
		billingNotice = null;
		billingBusy = 'credits';
		try {
			const res = await fetch('/api/billing/ai-credits/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ organizationId: data.org.id, packs })
			});
			const payload = (await res.json()) as { checkoutUrl?: string; error?: string };
			if (!res.ok || !payload.checkoutUrl) {
				billingError = payload.error ?? 'No se pudo iniciar la compra de créditos extra.';
				return;
			}
			window.location.href = payload.checkoutUrl;
		} catch {
			billingError = 'Error de red al abrir el pago de créditos.';
		} finally {
			billingBusy = null;
		}
	}

	async function startChannelOAuth(platform: Platform, channelId?: string) {
		if (data.denied) return;
		connectError = null;
		connectingKey = channelId ?? platform;
		try {
			const res = await fetch('/api/channels/connect', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: data.org.id,
					platform,
					...(channelId ? { channelId } : {})
				})
			});
			const payload = (await res.json()) as { ok?: boolean; authUrl?: string; error?: string };
			if (!res.ok || !payload.authUrl) {
				connectError = payload.error ?? 'No se pudo iniciar la conexión del canal.';
				return;
			}
			window.location.href = payload.authUrl;
		} catch {
			connectError = 'Error de red al conectar con el servidor.';
		} finally {
			connectingKey = null;
		}
	}
</script>

<svelte:head>
	<title>Ajustes · {data.denied ? 'okeo' : data.org.name}</title>
</svelte:head>

{#if !data.denied}
	<div class="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 overflow-hidden px-4 pt-2 pb-4 sm:px-6">
		<div class="flex-1 overflow-y-auto rounded-[24px] border border-border bg-card px-5 pt-7 pb-12 sm:px-9">
			<div class="mx-auto max-w-xl">
				<header>
					<h1 class="text-[26px] font-semibold tracking-tight text-ink">Ajustes</h1>
					<p class="mt-1 text-sm text-ink-secondary">Lo esencial de tu espacio.</p>
				</header>

				<div class="mt-8 divide-y divide-border border-b border-border">
					<button
						type="button"
						onclick={() => (activePanel = 'perfil')}
						class="flex w-full items-center justify-between py-5 text-left transition-colors hover:bg-surface/50"
					>
						<div class="flex items-center gap-3">
							{#if data.user.avatar_url}
								<img
									src={data.user.avatar_url}
									alt={data.user.full_name}
									width="36"
									height="36"
									class="size-9 shrink-0 rounded-full border border-border object-cover"
								/>
							{:else}
								<span
									class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink"
								>
									{data.user.initials}
								</span>
							{/if}
							<div>
								<p class="text-sm font-semibold text-ink">Mi perfil</p>
								<p class="mt-0.5 text-xs text-ink-secondary">
									{data.user.full_name} · {data.user.email}
								</p>
							</div>
						</div>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>

					<button
						type="button"
						onclick={() => (activePanel = 'workspace')}
						class="flex w-full items-center justify-between py-5 text-left transition-colors hover:bg-surface/50"
					>
						<div>
							<p class="text-sm font-semibold text-ink">Workspace</p>
							<p class="mt-1 text-xs text-ink-secondary">
								{data.org.name} · {data.org.timezone}
							</p>
						</div>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>

					<button
						type="button"
						onclick={() => (activePanel = 'canales')}
						class="flex w-full items-center justify-between py-5 text-left transition-colors hover:bg-sidebar/50"
					>
						<div>
							<p class="text-sm font-semibold text-ink">Canales</p>
							<p class="mt-1 text-xs text-ink-muted">{activeChannelsCount} conectados</p>
						</div>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>

					<button
						type="button"
						onclick={() => (activePanel = 'equipo')}
						class="flex w-full items-center justify-between py-5 text-left transition-colors hover:bg-sidebar/50"
					>
						<div>
							<p class="text-sm font-semibold text-ink">Equipo</p>
							<p class="mt-1 text-xs text-ink-muted">
								{data.members.length} personas · Usuarios ilimitados
							</p>
						</div>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>

					<button
						type="button"
						onclick={() => (activePanel = 'plan')}
						class="flex w-full items-center justify-between py-5 text-left transition-colors hover:bg-sidebar/50"
					>
						<div>
							<p class="text-sm font-semibold text-ink">Plan</p>
							<p class="mt-1 text-xs text-ink-muted">
								{subscriptionStatusLabel(data.org.subscription_status, data.org.billing_mode).label}
								{data.org.billing_mode === 'trial'
									? ` · Activa ${formatCurrencyAmount(getChannelUnitPrice(data.org.currency), data.org.currency)}/canal para conectar canales reales`
									: ` · ${formatCurrencyAmount(getChannelUnitPrice(data.org.currency), data.org.currency)}/canal · ${data.org.channel_slots} canales`}
							</p>
						</div>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>
				</div>

				<div class="mt-10 space-y-4 border-t border-border pt-6">
					<button
						type="button"
						onclick={() => (helpOpen = true)}
						class="flex w-full items-center justify-between text-left text-xs text-ink-secondary hover:text-ink"
					>
						<span>Ayuda</span>
						<ChevronRight class="size-4 text-ink-muted" aria-hidden="true" />
					</button>

					<form method="POST" action="/logout">
						<button type="submit" class="block text-xs text-ink-muted hover:text-ink">
							Cerrar sesión
						</button>
					</form>
				</div>
			</div>
		</div>

		<SettingsProfilePanel
			open={activePanel === 'perfil'}
			onClose={() => (activePanel = '')}
			orgSlug={data.org.slug}
			user={data.user}
			{form}
		/>

		<SettingsWorkspacePanel
			open={activePanel === 'workspace'}
			onClose={() => (activePanel = '')}
			org={data.org}
			organizations={data.organizations}
			{canManage}
		/>

		<SettingsChannelsPanel
			open={activePanel === 'canales'}
			onClose={() => (activePanel = '')}
			org={data.org}
			effectiveRole={data.effectiveRole}
			channels={data.channels}
			{activeChannelsCount}
			{canManage}
			{canConnectRealChannels}
			{hasActiveStripeSubscription}
			stripeConfigured={data.stripeConfigured}
			connectedPlatform={data.connectedPlatform}
			firstPlatform={data.firstPlatform}
			channelError={data.channelError}
			{connectError}
			{connectingKey}
			{billingBusy}
			{billingNotice}
			{billingError}
			bind:showDowngradeOffer
			onStartChannelOAuth={startChannelOAuth}
			onOpenPlan={() => (activePanel = 'plan')}
			onUpdateStripeQuantity={(slots) => updateStripeChannelsQuantity(slots)}
			onClearConnectError={() => {
				connectError = null;
				billingError = null;
			}}
			onSetConnectError={(msg) => {
				connectError = msg;
			}}
		/>

		<SettingsTeamPanel
			open={activePanel === 'equipo'}
			onClose={() => (activePanel = '')}
			org={data.org}
			members={data.members}
			invitations={data.invitations}
			roleChangeRequests={data.roleChangeRequests}
			{canManage}
			{form}
		/>

		<SettingsPlanPanel
			open={activePanel === 'plan'}
			onClose={() => (activePanel = '')}
			org={data.org}
			usageSummary={data.usageSummary}
			membersCount={data.members.length}
			{activeChannels}
			{canManage}
			{hasActiveStripeSubscription}
			stripeConfigured={data.stripeConfigured}
			billingFeedback={data.billingFeedback}
			{billingBusy}
			{billingNotice}
			{billingError}
			bind:desiredSlots
			{subscriptionStatusLabel}
			onStartCheckout={startStripeCheckout}
			onUpdateQuantity={updateStripeChannelsQuantity}
			onOpenPortal={openStripePortal}
			onBuyAiCredits={buyAiCreditsPack}
		/>
	</div>

	<ModalDialog bind:open={helpOpen} title="Ayuda y soporte">
		<p class="text-sm text-ink-secondary">
			¿Necesitas ayuda conectando WhatsApp Cloud API o Instagram? Escríbenos a soporte@okeo.app o consulta la guía rápida del workspace.
		</p>
		<div class="mt-5 flex justify-end">
			<button
				type="button"
				onclick={() => (helpOpen = false)}
				class="h-10 rounded-lg bg-cta px-4 text-sm font-medium text-white"
			>
				Entendido
			</button>
		</div>
	</ModalDialog>
{/if}
