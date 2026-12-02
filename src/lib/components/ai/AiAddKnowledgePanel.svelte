<script lang="ts">
	import { enhance } from '$app/forms';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		kbType?: 'faq' | 'file' | 'url' | 'text';
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		orgSlug,
		kbType = $bindable<'faq' | 'file' | 'url' | 'text'>('faq'),
		formError,
		onClose
	}: Props = $props();

	let kbSubmitting = $state(false);
	let selectedKbFileName = $state('');
</script>

<SidePanel {open} title="Añadir conocimiento" {onClose}>
	<form
		method="POST"
		action="?/addKnowledge"
		enctype="multipart/form-data"
		use:enhance={() => {
			kbSubmitting = true;
			return async ({ result, update }) => {
				kbSubmitting = false;
				if (result.type === 'success') {
					selectedKbFileName = '';
					onClose();
					markWorkspaceViewsStale(orgSlug, ['ai']);
				}
				await update();
			};
		}}
		class="space-y-4"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		<div>
			<label for="kb-type" class="block text-xs text-ink-muted">Tipo de fuente</label>
			<select
				id="kb-type"
				name="sourceType"
				bind:value={kbType}
				class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm"
			>
				<option value="faq">Pregunta frecuente</option>
				<option value="file">Archivo PDF / TXT / MD / CSV</option>
				<option value="url">URL de tu sitio</option>
				<option value="text">Texto libre</option>
			</select>
		</div>

		{#if kbType === 'faq'}
			<div>
				<label for="kb-q" class="block text-xs text-ink-muted">Pregunta</label>
				<input id="kb-q" name="question" type="text" required placeholder="¿Puedo pagar en dos partes?" class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm" />
			</div>
			<div>
				<label for="kb-a" class="block text-xs text-ink-muted">Respuesta</label>
				<textarea id="kb-a" name="answer" rows="3" required placeholder="Sí, 50% al iniciar y 50% al entregar." class="mt-1.5 w-full rounded-lg border border-border p-3 text-sm"></textarea>
			</div>
		{:else if kbType === 'url'}
			<div>
				<label for="kb-url" class="block text-xs text-ink-muted">URL pública</label>
				<input
					id="kb-url"
					name="url"
					type="url"
					required
					autocorrect="off"
					autocapitalize="none"
					spellcheck="false"
					aria-describedby="kb-url-help"
					placeholder="https://tunegocio.com/servicios"
					class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm"
				/>
				<p id="kb-url-help" class="mt-1.5 text-[11px] text-ink-muted">
					Descargamos y extraemos automáticamente el texto público de esta URL.
				</p>
			</div>
			<div>
				<label for="kb-url-title" class="block text-xs text-ink-muted">Título (opcional)</label>
				<input id="kb-url-title" name="title" type="text" maxlength={140} placeholder="Catálogo de servicios" class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm" />
			</div>
		{:else if kbType === 'file'}
			<div>
				<label for="kb-file" class="block text-xs text-ink-muted">Archivo (PDF, TXT, MD o CSV)</label>
				<input
					id="kb-file"
					name="file"
					type="file"
					required
					accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv"
					aria-describedby="kb-file-help"
					onchange={(e) => {
						const f = (e.currentTarget as HTMLInputElement).files?.[0];
						selectedKbFileName = f ? f.name : '';
					}}
					class="mt-1.5 block w-full cursor-pointer rounded-lg border border-border px-3 py-2 text-xs text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-ink hover:file:bg-border"
				/>
				<p id="kb-file-help" class="mt-1.5 text-[11px] text-ink-muted">
					{selectedKbFileName
						? `Seleccionado: ${selectedKbFileName} · máx. 10 MB.`
						: 'PDF, TXT, MD o CSV · máx. 10 MB. Extraemos el texto automáticamente para tu asistente.'}
				</p>
			</div>
			<div>
				<label for="kb-file-title" class="block text-xs text-ink-muted">Título (opcional)</label>
				<input id="kb-file-title" name="title" type="text" maxlength={140} placeholder="Catálogo 2026" class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm" />
			</div>
		{:else}
			<div>
				<label for="kb-title" class="block text-xs text-ink-muted">Título</label>
				<input id="kb-title" name="title" type="text" required placeholder="Políticas de envío" class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm" />
			</div>
			<div>
				<label for="kb-content" class="block text-xs text-ink-muted">Contenido</label>
				<textarea id="kb-content" name="content" rows="4" required class="mt-1.5 w-full rounded-lg border border-border p-3 text-sm"></textarea>
			</div>
		{/if}

		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}

		<button
			type="submit"
			disabled={kbSubmitting}
			class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover disabled:opacity-60"
		>
			{kbSubmitting ? 'Procesando fuente...' : 'Guardar'}
		</button>
	</form>
</SidePanel>
