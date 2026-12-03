<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { DEFAULT_DM_REPLY_VARIATIONS, type AiSettings } from '$lib/types/domain';

	interface Props {
		open: boolean;
		orgId: string;
		canManage: boolean;
		aiSettings: AiSettings;
		formError?: string;
		onClose: () => void;
	}

	let { open, orgId, canManage, aiSettings, formError, onClose }: Props = $props();

	let variationsText = $derived(
		(aiSettings.comment_dm_reply_variations && aiSettings.comment_dm_reply_variations.length > 0
			? aiSettings.comment_dm_reply_variations
			: DEFAULT_DM_REPLY_VARIATIONS
		).join('\n')
	);
</script>

<SidePanel
	{open}
	title="Pebble · Community Manager"
	subtitle="Gestiona respuestas públicas en comentarios y reseñas con tu pool unificado."
	widthClass="lg:w-[460px]"
	{onClose}
>
	<div class="mb-4 flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3">
		<img
			src="/landing/characters/pebble.webp"
			alt="Pebble"
			width="48"
			height="48"
			class="size-12 shrink-0 rounded-xl object-contain"
		/>
		<div class="text-xs">
			<p class="font-medium text-ink">Pebble habla en comentarios y reseñas</p>
			<p class="mt-0.5 text-[11px] text-ink-secondary">
				Usa la misma base de conocimiento del workspace y consume respuestas del pool mensual compartido.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/updateCommunitySettings"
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
			<label for="pebble-cmt-mode" class="text-ink-secondary">Modo en comentarios</label>
			<select
				id="pebble-cmt-mode"
				name="commentAiMode"
				value={aiSettings.comment_ai_mode ?? 'copilot'}
				disabled={!canManage}
				class="bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="off">Apagado</option>
				<option value="copilot">Copiloto (sugerir borrador)</option>
				<option value="auto">Automático</option>
			</select>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pebble-personality" class="text-ink-secondary">Personalidad pública</label>
			<select
				id="pebble-personality"
				name="commentPersonality"
				value={aiSettings.comment_personality ?? 'friendly'}
				disabled={!canManage}
				class="bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="friendly">Cercano y cálido</option>
				<option value="playful">Divertido e ingenioso</option>
				<option value="professional">Profesional y sobrio</option>
			</select>
		</div>

		<div class="space-y-2.5 rounded-xl border border-border bg-surface/40 p-3.5 text-xs">
			<div class="flex items-center justify-between gap-2">
				<div>
					<label for="pebble-dm-handoff" class="font-medium text-ink">
						Avisar &laquo;Ya te mandamos DM&raquo; en dudas de info/precio/link
					</label>
					<p class="mt-0.5 text-[11px] text-ink-muted">
						Pebble responde en el comentario rotando frases para evitar spam de Meta y envía el DM inicial para que Kindred continúe.
					</p>
				</div>
				<input
					id="pebble-dm-handoff"
					name="commentDmHandoffEnabled"
					type="checkbox"
					checked={aiSettings.comment_dm_handoff_enabled ?? true}
					disabled={!canManage}
					class="size-4 shrink-0 accent-accent disabled:opacity-60"
				/>
			</div>

			<div>
				<label for="pebble-variations" class="mb-1 block text-[11px] font-medium text-ink-secondary">
					Variaciones rotativas de respuesta pública (una por línea)
				</label>
				<textarea
					id="pebble-variations"
					name="commentDmReplyVariationsRaw"
					rows="3"
					disabled={!canManage}
					value={variationsText}
					class="w-full rounded-lg border border-border bg-card p-2.5 text-xs leading-relaxed text-ink disabled:opacity-75"
				></textarea>
			</div>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pebble-pos" class="text-ink-secondary">
				Responder comentarios positivos (&laquo;¡Gracias!&raquo;)
			</label>
			<input
				id="pebble-pos"
				name="commentAutoReplyPositive"
				type="checkbox"
				checked={aiSettings.comment_auto_reply_positive ?? true}
				disabled={!canManage}
				class="size-4 accent-accent disabled:opacity-60"
			/>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pebble-playful" class="text-ink-secondary">
				Contestar comentarios divertidos / bromas
			</label>
			<input
				id="pebble-playful"
				name="commentAutoReplyPlayful"
				type="checkbox"
				checked={aiSettings.comment_auto_reply_playful ?? true}
				disabled={!canManage}
				class="size-4 accent-accent disabled:opacity-60"
			/>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pebble-neg" class="text-ink-secondary">Comentarios negativos o quejas</label>
			<select
				id="pebble-neg"
				name="commentNegativePolicy"
				value={aiSettings.comment_negative_policy ?? 'empathy_to_dm'}
				disabled={!canManage}
				class="max-w-[220px] bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="empathy_to_dm">Empatía pública + invitar a DM</option>
				<option value="draft_only">Solo sugerir borrador (revisión humana)</option>
				<option value="ignore">Solo alertar sin responder</option>
			</select>
		</div>

		<div class="border-b border-border pb-3">
			<div class="flex items-center justify-between gap-2">
				<label for="pebble-rev-mode" class="text-ink-secondary">
					Reseñas de Google y Facebook
				</label>
				<select
					id="pebble-rev-mode"
					name="reviewAiMode"
					value={aiSettings.review_ai_mode ?? 'copilot'}
					disabled={!canManage}
					class="bg-transparent text-right font-medium text-ink disabled:opacity-60"
				>
					<option value="off">Apagado</option>
					<option value="copilot">Copiloto (sugerir borrador)</option>
					<option value="auto">Automático (solo 3★–5★)</option>
				</select>
			</div>
			<p class="mt-1 text-[11px] text-ink-muted">
				Las reseñas de 1★–2★ o alto riesgo siempre quedan como borrador para tu aprobación.
			</p>
		</div>

		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}

		{#if canManage}
			<button
				type="submit"
				class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover"
			>
				Guardar ajustes de Pebble
			</button>
		{:else}
			<p class="text-[11px] text-ink-muted">
				Solo administradores pueden modificar a Pebble.
			</p>
		{/if}
	</form>
</SidePanel>
