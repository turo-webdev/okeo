<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { AiSettings } from '$lib/types/domain';

	interface Props {
		open: boolean;
		orgId: string;
		canManage: boolean;
		aiSettings: AiSettings;
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		canManage,
		aiSettings,
		formError,
		onClose
	}: Props = $props();
</script>

<SidePanel {open} title="Preferencias" widthClass="lg:w-[440px]" {onClose}>
	<form
		method="POST"
		action="?/updatePreferences"
		use:enhance={() => {
			return async ({ result, update }) => {
				if (result.type === 'success') onClose();
				await update();
			};
		}}
		class="space-y-4 text-sm"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-tone" class="text-ink-secondary">Tono</label>
			<select
				id="pref-tone"
				name="tone"
				value={aiSettings.tone}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="professional">Profesional</option>
				<option value="friendly">Cercano</option>
				<option value="direct">Directo</option>
			</select>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-qualify" class="text-ink-secondary">Calificar leads</label>
			<input
				id="pref-qualify"
				name="autoQualifyEnabled"
				type="checkbox"
				checked={aiSettings.auto_qualify_enabled}
				disabled={!canManage}
				class="size-4 accent-accent disabled:opacity-60"
			/>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-max" class="text-ink-secondary">Respuestas seguidas</label>
			<select
				id="pref-max"
				name="maxAiRepliesPerThread"
				value={String(aiSettings.max_ai_replies_per_thread)}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="3">3</option>
				<option value="5">5</option>
				<option value="8">8</option>
				<option value="10">10</option>
			</select>
		</div>

		<div>
			<label for="pref-context" class="block text-xs font-medium text-ink-secondary">
				Contexto del negocio
			</label>
			<p class="mt-0.5 text-[11px] text-ink-muted">
				Describe tu negocio, oferta, objetivo principal y reglas comerciales globales del asistente.
			</p>
			<textarea
				id="pref-context"
				name="businessContext"
				rows="5"
				maxlength={4000}
				disabled={!canManage}
				value={aiSettings.business_context}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs leading-relaxed text-ink disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		<div>
			<label for="pref-handoff" class="block text-xs font-medium text-ink-secondary">
				Pasar a una persona cuando...
			</label>
			<textarea
				id="pref-handoff"
				name="handoffRules"
				rows="3"
				disabled={!canManage}
				value={aiSettings.handoff_rules}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}

		{#if canManage}
			<button type="submit" class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover">
				Guardar preferencias
			</button>
		{:else}
			<p class="text-[11px] text-ink-muted">
				Solo administradores pueden modificar las preferencias.
			</p>
		{/if}
	</form>
</SidePanel>
