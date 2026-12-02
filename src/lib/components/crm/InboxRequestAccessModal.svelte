<script lang="ts">
	import { enhance } from '$app/forms';
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';

	interface Props {
		open: boolean;
		orgId: string;
		orgName: string;
	}

	let { open = $bindable(false), orgId, orgName }: Props = $props();
	let requestSent = $state(false);
</script>

<ModalDialog bind:open title="Solicitar acceso para responder">
	{#if requestSent}
		<p class="text-sm font-medium text-ink">Tu solicitud está pendiente.</p>
		<p class="mt-1.5 text-sm text-ink-secondary">
			Te avisaremos cuando un administrador de {orgName} la revise.
		</p>
		<div class="mt-5 flex justify-end">
			<button
				type="button"
				onclick={() => (open = false)}
				class="h-10 rounded-full bg-cta px-4 text-sm font-medium text-white"
			>
				Seguir en modo lectura
			</button>
		</div>
	{:else}
		<p class="text-sm text-ink-secondary">
			Se enviará una solicitud al administrador de {orgName}.
		</p>
		<div class="mt-4">
			<p class="text-xs text-ink-muted">Acceso solicitado</p>
			<span class="mt-1.5 inline-block rounded-full bg-mint-soft px-3 py-1 text-xs font-medium text-sage-ink">
				Agente
			</span>
			<p class="mt-2 text-xs text-ink-secondary">
				Podrás responder chats y actualizar oportunidades.
			</p>
		</div>
		<form
			method="POST"
			action="?/requestAccess"
			use:enhance={() => {
				return async ({ result, update }) => {
					if (result.type === 'success') requestSent = true;
					await update();
				};
			}}
			class="mt-6 flex justify-end gap-2"
		>
			<input type="hidden" name="organizationId" value={orgId} />
			<input type="hidden" name="requestedRole" value="agent" />
			<button
				type="button"
				onclick={() => (open = false)}
				class="h-10 rounded-full border border-border px-4 text-sm text-ink-secondary"
			>
				Cancelar
			</button>
			<button
				type="submit"
				class="h-10 rounded-full bg-cta px-4 text-sm font-medium text-white hover:bg-cta-hover"
			>
				Enviar solicitud
			</button>
		</form>
	{/if}
</ModalDialog>
