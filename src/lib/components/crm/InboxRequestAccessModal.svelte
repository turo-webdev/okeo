<script lang="ts">
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';
	interface Props {
		open: boolean;
		orgId: string;
		orgName: string;
	}
	let { open = $bindable(false), orgName }: Props = $props();
</script>

<ModalDialog bind:open title="Acceso para responder">
	<p class="text-sm text-ink-secondary">
		Pide a un administrador de {orgName} que cambie tu rol a Agente en Ajustes → Equipo.
	</p>
	<p class="mt-2 text-xs text-ink-muted">
		El envío de solicitudes desde esta pantalla todavía no está disponible.
	</p>
	<div class="mt-5 flex justify-end">
		<button
			type="button"
			onclick={() => (open = false)}
			class="h-10 rounded-full bg-cta px-4 text-sm font-medium text-white"
		>
			Entendido
		</button>
	</div>
</ModalDialog>
