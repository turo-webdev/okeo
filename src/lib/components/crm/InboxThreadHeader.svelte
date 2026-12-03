<script lang="ts">
	import PopupMenu from '$lib/components/ui/PopupMenu.svelte';
	import type { AiPauseSource, Contact, OrganizationMember } from '$lib/types/domain';
	import type { InboxConversationItem } from '$lib/types/workspace-views';
	import { formatPlatformLabel, formatRoleLabel } from '$lib/utils/format';
	import { ArrowLeft, Check, RotateCcw, Users } from 'lucide-svelte';
	import type { InboxConvPatch } from './inbox-types';

	const PAUSE_SOURCE_LABELS: Record<AiPauseSource, string> = {
		ai_handoff: 'Escalado por IA',
		reply_limit: 'Límite de respuestas',
		audio_handoff: 'Nota de voz',
		external_human: 'App externa',
		manual_human: 'Intervención humana'
	};

	interface Props {
		activeConv: InboxConversationItem;
		activeContact: Contact;
		assignedMember: OrganizationMember | null;
		members: OrganizationMember[];
		canAct: boolean;
		clientPanelOpen: boolean;
		onBackMobile: () => void;
		onToggleClientPanel: () => void;
		onUpdateConversation: (convId: string, patch: InboxConvPatch) => void;
	}

	let {
		activeConv,
		activeContact,
		assignedMember,
		members,
		canAct,
		clientPanelOpen,
		onBackMobile,
		onToggleClientPanel,
		onUpdateConversation
	}: Props = $props();
</script>

<header class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
	<div class="flex items-center gap-3">
		<button
			type="button"
			onclick={onBackMobile}
			aria-label="Volver a conversaciones"
			class="rounded-full p-1.5 text-ink-secondary hover:bg-surface lg:hidden"
		>
			<ArrowLeft class="size-4" aria-hidden="true" />
		</button>
		<div>
			<p class="text-base font-semibold text-ink">{activeContact.name}</p>
			<p class="text-xs text-ink-muted">{formatPlatformLabel(activeConv.platform)}</p>
		</div>
	</div>

	<div class="flex flex-wrap items-center gap-2">
		{#if canAct}
			<PopupMenu
				label={assignedMember?.profile.full_name ?? 'Sin asignar'}
				menuLabel="Asignar conversación"
				triggerClass="rounded-full bg-surface px-3 py-1.5 text-xs text-ink-secondary hover:bg-surface/80"
			>
				{#snippet children({ close })}
					<div class="px-2.5 py-1.5 text-xs font-medium text-ink">Asignar conversación</div>
					{#each members as member (member.user_id)}
						<button
							type="button"
							onclick={() => {
								onUpdateConversation(activeConv.id, {
									assigned_to: member.user_id
								});
								close();
							}}
							class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs hover:bg-surface"
						>
							<span>
								<span class="block font-medium text-ink">{member.profile.full_name}</span>
								<span class="block text-[11px] text-ink-muted">{formatRoleLabel(member.role)}</span>
							</span>
							{#if activeConv.assigned_to === member.user_id}
								<Check class="size-3.5 text-accent" aria-hidden="true" />
							{/if}
						</button>
					{/each}
					<button
						type="button"
						onclick={() => {
							onUpdateConversation(activeConv.id, { assigned_to: null });
							close();
						}}
						class="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs text-ink-secondary hover:bg-surface"
					>
						<span>Sin asignar</span>
					</button>
				{/snippet}
			</PopupMenu>

			<button
				type="button"
				onclick={() =>
					onUpdateConversation(activeConv.id, {
						ai_paused: !activeConv.ai_paused
					})}
				title={activeConv.ai_handoff_reason ?? 'Cambiar estado de IA en este chat'}
				class="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-xs text-ink-secondary hover:text-ink"
			>
				<span
					class="size-1.5 rounded-full {activeConv.ai_paused ? 'bg-ink-muted' : 'bg-sage-ink'}"
				></span>
				<span>{activeConv.ai_paused ? 'IA pausada' : 'IA activa'}</span>
			</button>

			<button
				type="button"
				onclick={() => {
					const reopening = activeConv.status === 'closed';
					onUpdateConversation(activeConv.id, {
						status: reopening ? 'pending' : 'closed',
						unread_count: reopening ? activeConv.unread_count : 0,
						needs_reply: reopening ? activeConv.needs_reply : false
					});
				}}
				class="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface"
			>
				<Check class="size-3.5" aria-hidden="true" />
				<span>{activeConv.status === 'closed' ? 'Reabrir' : 'Resolver'}</span>
			</button>
		{/if}

		<button
			type="button"
			onclick={onToggleClientPanel}
			aria-expanded={clientPanelOpen}
			class="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface hover:text-ink xl:hidden"
		>
			<Users class="size-3.5" aria-hidden="true" />
			<span>Contacto</span>
		</button>
	</div>
</header>

{#if activeConv.ai_paused}
	{@const pauseBadge = activeConv.ai_pause_source
		? PAUSE_SOURCE_LABELS[activeConv.ai_pause_source]
		: 'IA pausada'}
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-amber-soft/35 px-4 py-2 text-xs sm:px-6"
	>
		<div class="min-w-0 flex-1 space-y-0.5">
			<div class="flex flex-wrap items-center gap-1.5">
				<span class="rounded-full bg-amber-soft px-2 py-0.5 text-[10px] font-semibold text-amber-ink">
					{pauseBadge}
				</span>
				{#if activeConv.ai_handoff_reason}
					<span class="truncate text-ink">{activeConv.ai_handoff_reason}</span>
				{/if}
			</div>
			{#if activeContact.lead_summary}
				<p class="truncate text-[11px] text-ink-secondary">
					Resumen: {activeContact.lead_summary}
				</p>
			{/if}
		</div>

		{#if canAct}
			<button
				type="button"
				onclick={() =>
					onUpdateConversation(activeConv.id, {
						ai_paused: false
					})}
				class="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-surface"
			>
				<RotateCcw class="size-3" aria-hidden="true" />
				<span>Reactivar IA</span>
			</button>
		{/if}
	</div>
{/if}
