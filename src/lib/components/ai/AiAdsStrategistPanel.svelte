<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { AiSettings } from '$lib/types/domain';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		canManage: boolean;
		aiSettings: AiSettings;
		formError?: string;
		onClose: () => void;
	}

	let { open, orgId, orgSlug, canManage, aiSettings, formError, onClose }: Props = $props();
</script>

<SidePanel
	{open}
	title="Reach · Ads y ROAS"
	subtitle="Diseña anuncios de respuesta directa y analiza el rendimiento frente a tu CRM."
	widthClass="lg:w-[440px]"
	{onClose}
>
	<div class="mb-4 flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3">
		<img
			src="/landing/characters/reach.webp"
			alt="Reach"
			width="48"
			height="48"
			class="size-12 shrink-0 rounded-xl object-contain"
		/>
		<div class="text-xs">
			<p class="font-medium text-ink">Reach optimiza tus campañas en Ads</p>
			<p class="mt-0.5 text-[11px] text-ink-secondary">
				Redacta ángulos de conversión, sugiere audiencia/presupuesto y evalúa tu ROAS real usando el mismo pool de IA.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/updateAdsStrategistSettings"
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
			<label for="reach-focus-goal" class="text-ink-secondary">Objetivo principal</label>
			<select
				id="reach-focus-goal"
				name="adsFocusGoal"
				value={aiSettings.ads_focus_goal ?? 'messages'}
				disabled={!canManage}
				class="bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="messages">Conversaciones a DM / WhatsApp</option>
				<option value="traffic">Tráfico / Reservas en web</option>
				<option value="engagement">Interacción y alcance local</option>
			</select>
		</div>

		<div>
			<label for="reach-instructions" class="block text-xs font-medium text-ink-secondary">
				Metas de pauta y restricciones (opcional)
			</label>
			<textarea
				id="reach-instructions"
				name="adsInstructions"
				rows="4"
				maxlength={1500}
				placeholder="Ej. Ticket promedio de $1,200 MXN, busca costo por conversación debajo de $35 MXN, no prometer envíos gratis..."
				disabled={!canManage}
				value={aiSettings.ads_instructions ?? ''}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs leading-relaxed text-ink disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}

		{#if canManage}
			<button
				type="submit"
				class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover"
			>
				Guardar estrategia de Reach
			</button>
		{/if}

		<a
			href="/{orgSlug}/ads"
			class="flex h-10 w-full items-center justify-center rounded-lg border border-border text-xs font-medium text-ink hover:bg-surface"
		>
			Abrir Ads con Reach ↗
		</a>
	</form>
</SidePanel>
