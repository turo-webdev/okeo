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
	title="Nook · Copywriter IA"
	subtitle="Redacta títulos, ganchos y captions en Content con tu conocimiento."
	widthClass="lg:w-[440px]"
	{onClose}
>
	<div class="mb-4 flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3">
		<img
			src="/landing/characters/nook.webp"
			alt="Nook"
			width="48"
			height="48"
			class="size-12 shrink-0 rounded-xl object-contain"
		/>
		<div class="text-xs">
			<p class="font-medium text-ink">Nook escribe tus publicaciones en Content</p>
			<p class="mt-0.5 text-[11px] text-ink-secondary">
				Aprende de tus documentos, eventos y preguntas reales del Inbox usando el mismo pool de IA.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/updateCopywriterSettings"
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
			<label for="nook-style" class="text-ink-secondary">Estilo de redacción</label>
			<select
				id="nook-style"
				name="copywriterStyle"
				value={aiSettings.copywriter_style ?? 'conversational'}
				disabled={!canManage}
				class="bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="conversational">Conversacional y cercano</option>
				<option value="educational">Educativo / tips</option>
				<option value="bold">Directo y persuasivo</option>
				<option value="minimal">Minimalista y breve</option>
			</select>
		</div>

		<div>
			<label for="nook-instructions" class="block text-xs font-medium text-ink-secondary">
				Lineamientos de voz y redacción (opcional)
			</label>
			<textarea
				id="nook-instructions"
				name="copywriterInstructions"
				rows="4"
				maxlength={1500}
				placeholder="Ej. Invita a comentar 'INFO' al final, habla en español neutro, evita palabras demasiado técnicas..."
				disabled={!canManage}
				value={aiSettings.copywriter_instructions ?? ''}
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
				Guardar estilo de Nook
			</button>
		{/if}

		<a
			href="/{orgSlug}/content?tab=drafts"
			class="flex h-10 w-full items-center justify-center rounded-lg border border-border text-xs font-medium text-ink hover:bg-surface"
		>
			Abrir Nook en Content ↗
		</a>
	</form>
</SidePanel>
