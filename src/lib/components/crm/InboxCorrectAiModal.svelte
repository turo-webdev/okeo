<script lang="ts">
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';

	interface Props {
		open: boolean;
		orgId: string;
		conversationId: string;
		messageId: number;
		initialQuestion: string;
		originalReply: string;
		onClose: () => void;
		onSaved: () => void;
	}

	let {
		open = $bindable(false),
		orgId,
		conversationId,
		messageId,
		initialQuestion,
		originalReply,
		onClose,
		onSaved
	}: Props = $props();

	let question = $state('');
	let correctedAnswer = $state('');
	let saving = $state(false);
	let errorMsg = $state('');

	let lastSeededKey = '';
	$effect(() => {
		if (!open) return;
		const key = `${conversationId}:${messageId}`;
		if (key !== lastSeededKey) {
			lastSeededKey = key;
			question = initialQuestion;
			correctedAnswer = originalReply;
			errorMsg = '';
		}
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (saving) return;
		saving = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/ai/correct-reply', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					conversationId,
					messageId,
					customerQuestion: question.trim(),
					originalReply,
					correctedAnswer: correctedAnswer.trim()
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
			};
			if (!res.ok || !payload.ok) {
				throw new Error(payload.error ?? 'No se pudo guardar la corrección');
			}
			open = false;
			onSaved();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Error guardando la regla en Base de Conocimiento';
		} finally {
			saving = false;
		}
	}
</script>

<ModalDialog
	{open}
	title="Enseñar respuesta correcta a la IA"
	subtitle="Se guardará como una FAQ prioritaria en tu Base de Conocimiento para futuras conversaciones."
	{onClose}
>
	<form onsubmit={handleSubmit} class="space-y-4 text-xs">
		<div>
			<label for="correct-q" class="mb-1 block font-medium text-ink-secondary">
				Cuando el cliente pregunta o dice:
			</label>
			<input
				id="correct-q"
				type="text"
				required
				maxlength={400}
				bind:value={question}
				class="h-9 w-full rounded-lg border border-border bg-canvas px-3 text-xs text-ink"
			/>
		</div>

		{#if originalReply.trim()}
			<div class="rounded-lg border border-border bg-surface/50 p-3">
				<p class="text-[11px] font-medium text-ink-muted">Respuesta anterior de la IA</p>
				<p class="mt-1 whitespace-pre-line text-xs text-ink-secondary">{originalReply}</p>
			</div>
		{/if}

		<div>
			<label for="correct-a" class="mb-1 block font-medium text-ink-secondary">
				¿Cómo debería responder la IA la próxima vez?
			</label>
			<textarea
				id="correct-a"
				rows="4"
				required
				maxlength={2000}
				bind:value={correctedAnswer}
				placeholder="Escribe la respuesta clara y precisa (precios, políticas o paso siguiente)..."
				class="w-full rounded-lg border border-border bg-canvas p-3 text-xs leading-relaxed text-ink"
			></textarea>
		</div>

		{#if errorMsg}
			<p role="alert" class="text-xs text-amber-ink">{errorMsg}</p>
		{/if}

		<div class="flex justify-end gap-2 pt-1">
			<button
				type="button"
				onclick={onClose}
				class="h-9 rounded-lg border border-border px-4 text-xs font-medium text-ink hover:bg-surface"
			>
				Cancelar
			</button>
			<button
				type="submit"
				disabled={saving || !question.trim() || !correctedAnswer.trim()}
				class="h-9 rounded-lg bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
			>
				{saving ? 'Guardando...' : 'Guardar en conocimiento'}
			</button>
		</div>
	</form>
</ModalDialog>
