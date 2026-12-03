<script lang="ts">
	import { enhance } from '$app/forms';
	import type {
		Contact,
		ContactIdentity,
		ContactNote,
		Deal,
		OrganizationMember,
		PipelineStage,
		TimelineEvent
	} from '$lib/types/domain';
	import { formatMoneyCents, formatPlatformLabel } from '$lib/utils/format';
	import { ChevronRight, Plus, X } from 'lucide-svelte';

	interface Props {
		open?: boolean;
		orgId: string;
		orgSlug: string;
		canAct: boolean;
		activeContact: Contact;
		activeDeal: Deal | null;
		activeIdentities: ContactIdentity[];
		activeNotes: ContactNote[];
		activeTimeline: TimelineEvent[];
		members: OrganizationMember[];
		membersById: Map<string, OrganizationMember>;
		stages: PipelineStage[];
		onOpenCreateDeal: () => void;
		hasMoreContext?: boolean;
		loadingMoreContext?: boolean;
		onLoadMoreContext?: () => void;
	}

	let {
		open = $bindable(false),
		orgId,
		orgSlug,
		canAct,
		activeContact,
		activeDeal,
		activeIdentities,
		activeNotes,
		activeTimeline,
		members,
		membersById,
		stages,
		onOpenCreateDeal,
		hasMoreContext = false,
		loadingMoreContext = false,
		onLoadMoreContext
	}: Props = $props();

	let editingNextStep = $state(false);
	let showTeamNotes = $state(false);
	let showHistory = $state(false);
	let lastContactId = '';

	$effect(() => {
		if (activeContact.id !== lastContactId) {
			lastContactId = activeContact.id;
			editingNextStep = false;
		}
	});
</script>

<aside
	aria-label="Contexto del cliente"
	class="{open
		? 'fixed inset-0 z-40 flex flex-col bg-card p-5'
		: 'hidden'} xl:static xl:z-auto xl:flex xl:w-[312px] xl:shrink-0 xl:flex-col xl:rounded-[24px] xl:border xl:border-border xl:bg-card xl:p-6 overflow-y-auto"
>
	<div class="mb-3 flex items-center justify-between xl:hidden">
		<span class="text-xs font-semibold uppercase tracking-wide text-ink-muted"> Contacto </span>
		<button
			type="button"
			onclick={() => (open = false)}
			aria-label="Cerrar panel de contacto"
			class="rounded-full p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
		>
			<X class="size-4" aria-hidden="true" />
		</button>
	</div>

	<h2 class="text-xl font-semibold text-ink">{activeContact.name}</h2>
	{#if activeContact.company}
		<p class="mt-0.5 text-sm text-ink-secondary">{activeContact.company}</p>
	{/if}
	{#if activeContact.email}
		<p class="mt-1.5 text-xs text-ink-muted">{activeContact.email}</p>
	{/if}

	<div class="mt-4 flex items-center justify-between border-b border-border pb-4 text-xs">
		<span class="text-ink-muted">Vendedor</span>
		{#if canAct}
			<form method="POST" action="?/updateClientMeta" use:enhance>
				<input type="hidden" name="organizationId" value={orgId} />
				<input type="hidden" name="contactId" value={activeContact.id} />
				<select
					name="ownerUserId"
					aria-label="Vendedor asignado"
					onchange={(e) => e.currentTarget.form?.requestSubmit()}
					class="rounded-md bg-transparent py-1 text-right text-xs font-medium text-ink"
				>
					<option value="">Sin asignar</option>
					{#each members as m (m.user_id)}
						<option value={m.user_id} selected={activeContact.owner_user_id === m.user_id}>
							{m.profile.full_name}
						</option>
					{/each}
				</select>
			</form>
		{:else}
			<span class="font-medium text-ink">
				{(activeContact.owner_user_id
					? membersById.get(activeContact.owner_user_id)?.profile.full_name
					: undefined) ?? 'Sin asignar'}
			</span>
		{/if}
	</div>

	<div class="border-b border-border py-4">
		<p class="text-xs text-ink-muted">Resumen IA</p>
		<p class="mt-1.5 text-sm leading-relaxed text-ink">
			{activeContact.lead_summary ?? 'Sin resumen todavía.'}
		</p>
		<a
			href="/{orgSlug}/crm/contacts/{activeContact.id}"
			class="mt-2 inline-block text-xs font-medium text-ink hover:underline"
		>
			Ver detalle
		</a>
	</div>

	<!-- Oportunidad -->
	<div class="border-b border-border py-4">
		<div class="flex items-center justify-between gap-2">
			<p class="text-xs text-ink-muted">Oportunidad</p>
			{#if canAct}
				<button
					type="button"
					onclick={onOpenCreateDeal}
					class="inline-flex items-center gap-1 text-xs font-medium text-accent-ink hover:underline"
				>
					<Plus class="size-3" aria-hidden="true" />
					<span>{activeDeal ? 'Nueva' : 'Crear oportunidad'}</span>
				</button>
			{/if}
		</div>

		{#if activeDeal}
			<p class="mt-1.5 text-sm font-semibold text-ink">{activeDeal.title}</p>
			<p class="mt-0.5 text-sm text-ink-secondary">
				{formatMoneyCents(activeDeal.value_cents, activeDeal.currency)}
			</p>
			{#if canAct}
				<form method="POST" action="?/updateDealStage" use:enhance class="mt-2.5">
					<input type="hidden" name="organizationId" value={orgId} />
					<input type="hidden" name="dealId" value={activeDeal.id} />
					<select
						name="stageId"
						aria-label="Etapa de la oportunidad"
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="w-full rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink"
					>
						{#each stages as st (st.id)}
							<option value={st.id} selected={activeDeal.stage_id === st.id}>
								{st.name}
							</option>
						{/each}
					</select>
				</form>
			{/if}
			{#if activeDeal.ai_updated_label}
				<p class="mt-1.5 text-[11px] text-ink-muted">{activeDeal.ai_updated_label}</p>
			{/if}
		{:else}
			<p class="mt-1.5 text-xs text-ink-secondary">
				Aún no hay oportunidad activa para {activeContact.name}.
			</p>
		{/if}
	</div>

	<!-- Siguiente paso -->
	<div class="border-b border-border py-4">
		<p class="text-xs text-ink-muted">Siguiente paso</p>
		{#if editingNextStep && canAct}
			<form
				method="POST"
				action="?/updateClientMeta"
				use:enhance={() => {
					return async ({ update }) => {
						editingNextStep = false;
						await update();
					};
				}}
				class="mt-2 space-y-2"
			>
				<input type="hidden" name="organizationId" value={orgId} />
				<input type="hidden" name="contactId" value={activeContact.id} />
				<input
					name="nextStepTitle"
					type="text"
					value={activeContact.next_step_title ?? ''}
					placeholder="Ej. Llamada con Mariana"
					class="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs"
				/>
				<input
					name="nextStepAtLabel"
					type="text"
					value={activeContact.next_step_at_label ?? ''}
					placeholder="Ej. Hoy, 16:00"
					class="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs"
				/>
				<div class="flex justify-end gap-2">
					<button
						type="button"
						onclick={() => (editingNextStep = false)}
						class="text-xs text-ink-muted"
					>
						Cancelar
					</button>
					<button
						type="submit"
						class="rounded-full bg-cta px-3 py-1 text-xs font-medium text-white"
					>
						Guardar
					</button>
				</div>
			</form>
		{:else}
			<div class="mt-1.5 flex items-start justify-between gap-2">
				<div>
					<p class="text-sm font-medium text-ink">
						{activeContact.next_step_title ?? 'Sin definir'}
					</p>
					{#if activeContact.next_step_at_label}
						<p class="mt-0.5 text-xs text-ink-muted">{activeContact.next_step_at_label}</p>
					{/if}
				</div>
				{#if canAct}
					<button
						type="button"
						onclick={() => (editingNextStep = true)}
						class="text-xs text-ink-secondary hover:text-ink"
					>
						Editar
					</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if activeIdentities.length > 0}
		<div class="border-b border-border py-4">
			<p class="text-xs text-ink-muted">Canales vinculados</p>
			<ul class="mt-2 space-y-1.5 text-xs">
				{#each activeIdentities as ident (ident.id)}
					<li class="flex items-center justify-between text-ink-secondary">
						<span>{formatPlatformLabel(ident.platform)}</span>
						<span class="text-ink">{ident.username_or_phone}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<div class="divide-y divide-border border-b border-border">
		<div>
			<button
				type="button"
				onclick={() => (showTeamNotes = !showTeamNotes)}
				aria-expanded={showTeamNotes}
				class="flex w-full items-center justify-between py-3.5 text-sm text-ink"
			>
				<span>Notas del equipo ({activeNotes.length})</span>
				<ChevronRight
					class="size-4 text-ink-muted transition-transform {showTeamNotes ? 'rotate-90' : ''}"
					aria-hidden="true"
				/>
			</button>
			{#if showTeamNotes}
				<div class="space-y-2 pb-3.5">
					{#each activeNotes as n (n.id)}
						<div class="rounded-xl bg-note-soft p-2.5 text-xs text-ink">
							<p class="whitespace-pre-line">{n.body}</p>
							<p class="mt-1 text-[10px] text-ink-muted">{n.author_name} · {n.display_time}</p>
						</div>
					{:else}
						<p class="text-xs text-ink-muted">Sin notas internas.</p>
					{/each}
				</div>
			{/if}
		</div>

		<div>
			<button
				type="button"
				onclick={() => (showHistory = !showHistory)}
				aria-expanded={showHistory}
				class="flex w-full items-center justify-between py-3.5 text-sm text-ink"
			>
				<span>Historial ({activeTimeline.length})</span>
				<ChevronRight
					class="size-4 text-ink-muted transition-transform {showHistory ? 'rotate-90' : ''}"
					aria-hidden="true"
				/>
			</button>
			{#if showHistory}
				<ul class="space-y-2 pb-3.5 text-xs">
					{#each activeTimeline as evt (evt.id)}
						<li>
							<p class="font-medium text-ink">{evt.title}</p>
							<p class="text-ink-muted">{evt.detail} · {evt.timestamp_label}</p>
						</li>
					{:else}
						<li class="text-ink-muted">Sin eventos registrados.</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>

	<a
		href="/{orgSlug}/crm/contacts/{activeContact.id}"
		class="mt-4 inline-block text-xs font-medium text-ink hover:underline"
	>
		Ver perfil completo
	</a>
	{#if hasMoreContext}
		<button
			type="button"
			class="mt-4 text-xs text-ink-secondary underline disabled:opacity-50"
			disabled={loadingMoreContext}
			onclick={onLoadMoreContext}
		>
			{loadingMoreContext ? 'Cargando…' : 'Cargar notas e historial anteriores'}
		</button>
	{/if}
</aside>
