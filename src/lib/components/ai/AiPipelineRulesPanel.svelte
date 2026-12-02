<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { PipelineStage } from '$lib/types/domain';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		canManage: boolean;
		stages: PipelineStage[];
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		orgSlug,
		canManage,
		stages,
		formError,
		onClose
	}: Props = $props();
</script>

<SidePanel {open} title="Reglas del pipeline" {onClose}>
	<form
		method="POST"
		action="?/updateRules"
		use:enhance={() => {
			return async ({ result, update }) => {
				if (result.type === 'success') onClose();
				await update();
			};
		}}
		class="space-y-4"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		<div class="divide-y divide-border">
			{#each stages as stage (stage.id)}
				<div class="space-y-2 py-3">
					<label for="rule-{stage.id}" class="block text-xs font-medium text-ink">
						{stage.name}
					</label>
					<input
						id="rule-{stage.id}"
						name="rule_{stage.id}"
						type="text"
						disabled={!canManage}
						value={stage.ai_qualification_hint}
						class="h-9 w-full rounded-lg border border-border px-2.5 text-xs text-ink-secondary disabled:bg-surface/50 disabled:opacity-75"
					/>
					<div class="flex items-center justify-between gap-2">
						<label for="capi-{stage.id}" class="text-[11px] text-ink-muted">
							Evento CAPI al entrar
						</label>
						<select
							id="capi-{stage.id}"
							name="capi_{stage.id}"
							disabled={!canManage}
							value={stage.capi_event_name ?? ''}
							class="h-8 rounded-lg border border-border bg-card px-2 text-[11px] text-ink-secondary disabled:opacity-75"
						>
							<option value="">Sin evento CAPI</option>
							<option value="Lead">Lead</option>
							<option value="QualifiedLead">QualifiedLead</option>
							<option value="Purchase">Purchase</option>
							<option value="Disqualified">Disqualified (no enviar)</option>
						</select>
					</div>
				</div>
			{/each}
		</div>
		<p class="text-[11px] text-ink-muted">
			Ganado y Perdido solo los cambia tu equipo; mapea sus eventos CAPI y píxeles en
			<a href="/{orgSlug}/ads?tab=results#capi" class="underline hover:text-ink">
				Anuncios → Resultados CAPI
			</a>.
		</p>
		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}
		{#if canManage}
			<button type="submit" class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover">
				Guardar reglas
			</button>
		{/if}
	</form>
</SidePanel>
