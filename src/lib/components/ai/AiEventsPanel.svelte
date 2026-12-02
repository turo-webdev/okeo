<script lang="ts">
	import { enhance } from '$app/forms';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { WorkspaceEvent } from '$lib/types/domain';
	import { Trash2 } from 'lucide-svelte';
	import { formatEventWindow, getEventStatusBadge } from './events-format';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		timezone: string;
		canManage: boolean;
		events: WorkspaceEvent[];
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		orgSlug,
		timezone,
		canManage,
		events,
		formError,
		onClose
	}: Props = $props();
</script>

<SidePanel
	{open}
	title="Eventos activos"
	subtitle="La IA prioriza los próximos 5 eventos vigentes."
	widthClass="lg:w-[460px]"
	{onClose}
>
	<div class="space-y-6">
		{#if canManage}
			<form
				method="POST"
				action="?/createEvent"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'success') {
							markWorkspaceViewsStale(orgSlug, ['ai']);
						}
						await update();
					};
				}}
				class="space-y-3 rounded-xl border border-border bg-canvas p-4 text-xs"
			>
				<input type="hidden" name="organizationId" value={orgId} />
				<p class="font-semibold text-ink">Nuevo evento temporal</p>
				<div>
					<label for="evt-title" class="block font-medium text-ink-secondary">Título</label>
					<input
						id="evt-title"
						name="title"
						type="text"
						required
						placeholder="Ej. Masterclass 10 de diciembre"
						class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
					/>
				</div>
				<div class="grid gap-2.5 sm:grid-cols-2">
					<div>
						<label for="evt-start" class="block font-medium text-ink-secondary">Inicio</label>
						<input
							id="evt-start"
							name="startsAt"
							type="datetime-local"
							required
							class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-ink"
						/>
					</div>
					<div>
						<label for="evt-end" class="block font-medium text-ink-secondary">Cierre / Vigencia</label>
						<input
							id="evt-end"
							name="endsAt"
							type="datetime-local"
							required
							class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-ink"
						/>
					</div>
				</div>
				<div>
					<label for="evt-desc" class="block font-medium text-ink-secondary">Detalles para la IA</label>
					<textarea
						id="evt-desc"
						name="description"
						rows="3"
						required
						placeholder="Qué incluye, precio o requisitos del evento..."
						class="mt-1 w-full rounded-lg border border-border bg-card p-2.5 text-xs text-ink"
					></textarea>
				</div>
				<div class="grid gap-2.5 sm:grid-cols-2">
					<div>
						<label for="evt-loc" class="block font-medium text-ink-secondary">Lugar o URL (opcional)</label>
						<input
							id="evt-loc"
							name="locationOrUrl"
							type="text"
							placeholder="https://... o dirección"
							class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
						/>
					</div>
					<div>
						<label for="evt-cta" class="block font-medium text-ink-secondary">Llamado a la acción</label>
						<input
							id="evt-cta"
							name="ctaInstructions"
							type="text"
							placeholder="Ej. Pide correo para apartar lugar"
							class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
						/>
					</div>
				</div>

				{#if formError}
					<p role="alert" class="text-xs text-amber-ink">{formError}</p>
				{/if}

				<button
					type="submit"
					class="h-9 w-full rounded-lg bg-cta text-xs font-medium text-white hover:bg-cta-hover"
				>
					Agregar evento
				</button>
			</form>
		{/if}

		<div class="space-y-2.5">
			<p class="text-xs font-semibold text-ink">
				Eventos registrados ({events.length})
			</p>
			{#each events as ev (ev.id)}
				{@const badge = getEventStatusBadge(ev)}
				<div class="rounded-xl border border-border bg-canvas p-3.5 text-xs">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<p class="font-semibold text-ink">{ev.title}</p>
							<p class="mt-0.5 text-[11px] text-ink-muted">
								{formatEventWindow(ev, timezone)}
							</p>
						</div>
						<span class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium {badge.cls}">
							{badge.label}
						</span>
					</div>
					<p class="mt-2 whitespace-pre-line text-ink-secondary">{ev.description}</p>
					{#if ev.location_or_url || ev.cta_instructions}
						<p class="mt-1.5 text-[11px] text-ink-muted">
							{[ev.location_or_url, ev.cta_instructions].filter(Boolean).join(' · ')}
						</p>
					{/if}
					{#if canManage}
						<div class="mt-3 flex items-center justify-end gap-2">
							<form
								method="POST"
								action="?/toggleEvent"
								use:enhance={() => {
									return async ({ result, update }) => {
										if (result.type === 'success') {
											markWorkspaceViewsStale(orgSlug, ['ai']);
										}
										await update();
									};
								}}
							>
								<input type="hidden" name="organizationId" value={orgId} />
								<input type="hidden" name="eventId" value={ev.id} />
								<input type="hidden" name="isActive" value={String(!ev.is_active)} />
								<button
									type="submit"
									class="h-7 rounded-lg border border-border bg-card px-2.5 text-[11px] font-medium text-ink hover:bg-surface"
								>
									{ev.is_active ? 'Pausar' : 'Activar'}
								</button>
							</form>
							<form
								method="POST"
								action="?/deleteEvent"
								use:enhance={() => {
									return async ({ result, update }) => {
										if (result.type === 'success') {
											markWorkspaceViewsStale(orgSlug, ['ai']);
										}
										await update();
									};
								}}
							>
								<input type="hidden" name="organizationId" value={orgId} />
								<input type="hidden" name="eventId" value={ev.id} />
								<button
									type="submit"
									aria-label={`Eliminar ${ev.title}`}
									class="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-medium text-amber-ink hover:bg-peach-soft/40"
								>
									<Trash2 class="size-3" aria-hidden="true" />
									<span>Eliminar</span>
								</button>
							</form>
						</div>
					{/if}
				</div>
			{:else}
				<p class="text-xs text-ink-muted">Todavía no hay eventos en este workspace.</p>
			{/each}
		</div>
	</div>
</SidePanel>
