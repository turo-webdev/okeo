<script lang="ts">
	import type { Message, MessageAttachment, Platform } from '$lib/types/domain';
	import { formatBytesCompact } from '$lib/utils/format';
	import { Clock, FileText, Lock, Send, Sparkles, X } from 'lucide-svelte';
	import InboxWhatsAppTemplateBar from './InboxWhatsAppTemplateBar.svelte';

	interface Props {
		orgId: string;
		activeConvId: string;
		activeChannelId?: string;
		activePlatform?: Platform;
		within24h?: boolean;
		canAct: boolean;
		canManage?: boolean;
		inboxActionError: string;
		noteSavedFeedback: boolean;
		formSavedNote: boolean;
		composerTab?: 'reply' | 'note';
		replyText?: string;
		noteText?: string;
		pendingAttachment?: MessageAttachment | null;
		pendingAttachmentPreview?: string | null;
		onRequestAccess: () => void;
		onSubmitReply: (e: SubmitEvent) => void;
		onSubmitNote: (e: SubmitEvent) => void;
		onUploadedAttachment: (attachment: MessageAttachment, previewUrl: string | null) => void;
		onActionError: (message: string) => void;
		onTemplateSent?: (message: Message) => void;
	}

	let {
		orgId,
		activeConvId,
		activeChannelId = '',
		activePlatform = 'whatsapp',
		within24h = true,
		canAct,
		canManage = false,
		inboxActionError,
		noteSavedFeedback,
		formSavedNote,
		composerTab = $bindable<'reply' | 'note'>('reply'),
		replyText = $bindable(''),
		noteText = $bindable(''),
		pendingAttachment = $bindable<MessageAttachment | null>(null),
		pendingAttachmentPreview = $bindable<string | null>(null),
		onRequestAccess,
		onSubmitReply,
		onSubmitNote,
		onUploadedAttachment,
		onActionError,
		onTemplateSent
	}: Props = $props();

	let fileInputEl = $state<HTMLInputElement | null>(null);
	let uploadingAttachment = $state(false);
	let draftLoading = $state(false);
	let draftError = $state<string | null>(null);
	let lastConvId = '';

	$effect(() => {
		if (activeConvId !== lastConvId) {
			lastConvId = activeConvId;
			draftError = null;
			uploadingAttachment = false;
		}
	});

	function formatAttachmentBytes(bytes: number): string {
		if (!Number.isFinite(bytes) || bytes <= 0) return '';
		return formatBytesCompact(bytes);
	}

	async function handleInboxFileChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !canAct) return;

		if (file.size > 10 * 1024 * 1024) {
			onActionError('El archivo excede el límite máximo de 10 MB.');
			return;
		}

		uploadingAttachment = true;
		onActionError('');
		try {
			const fd = new FormData();
			fd.set('organizationId', orgId);
			fd.set('conversationId', activeConvId);
			fd.set('file', file);

			const res = await fetch('/api/media/upload', {
				method: 'POST',
				body: fd
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				attachment?: MessageAttachment;
				previewUrl?: string | null;
				error?: string;
			};
			if (!res.ok || !payload.ok || !payload.attachment) {
				throw new Error(payload.error ?? 'No se pudo subir el archivo.');
			}

			pendingAttachment = payload.attachment;
			pendingAttachmentPreview = payload.previewUrl ?? null;
			onUploadedAttachment(payload.attachment, payload.previewUrl ?? null);
		} catch (err) {
			onActionError(err instanceof Error ? err.message : 'No se pudo adjuntar el archivo.');
		} finally {
			uploadingAttachment = false;
		}
	}

	async function suggestAiDraft() {
		if (!canAct) return;
		draftLoading = true;
		draftError = null;
		composerTab = 'reply';
		try {
			const res = await fetch('/api/ai/draft', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					conversationId: activeConvId
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				draftError = payload.error ?? 'No se pudo sugerir una respuesta.';
			} else {
				replyText = payload.draft;
			}
		} catch {
			draftError = 'Error de red al consultar al asistente.';
		} finally {
			draftLoading = false;
		}
	}

	function handleReplySubmit(e: SubmitEvent) {
		if (uploadingAttachment) {
			e.preventDefault();
			return;
		}
		onSubmitReply(e);
	}

	function handleComposerKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			if (uploadingAttachment || (!replyText.trim() && !pendingAttachment)) return;
			const formEl = (e.currentTarget as HTMLTextAreaElement).closest('form');
			formEl?.requestSubmit();
		}
	}
</script>

<div class="min-w-0 border-t border-border px-4 py-3 sm:px-7 sm:py-4">
	<div class="mx-auto w-full min-w-0 max-w-2xl">
		{#if !canAct}
			<div class="flex items-start gap-3 rounded-2xl border border-border bg-surface p-4">
				<Lock class="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden="true" />
				<div class="text-xs">
					<p class="font-medium text-ink">Tu rol es de solo lectura.</p>
					<p class="mt-0.5 text-ink-secondary">
						Puedes consultar, pero no responder o editar.
					</p>
					<button
						type="button"
						onclick={onRequestAccess}
						class="mt-2 font-medium text-accent-ink hover:underline"
					>
						Solicitar acceso para responder
					</button>
				</div>
			</div>
		{:else}
			<div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-5 text-xs">
					<button
						type="button"
						onclick={() => (composerTab = 'reply')}
						class="pb-1 transition-colors {composerTab === 'reply' ? 'border-b-2 border-ink font-medium text-ink' : 'text-ink-muted hover:text-ink'}"
					>
						Responder
					</button>
					<button
						type="button"
						onclick={() => (composerTab = 'note')}
						class="pb-1 transition-colors {composerTab === 'note' ? 'border-b-2 border-note-ink font-medium text-ink' : 'text-ink-muted hover:text-ink'}"
					>
						Nota interna
					</button>
				</div>

				<button
					type="button"
					onclick={suggestAiDraft}
					disabled={draftLoading}
					class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink disabled:opacity-60"
				>
					<Sparkles class="size-3.5 text-accent" aria-hidden="true" />
					<span>{draftLoading ? 'Generando...' : 'Sugerir respuesta'}</span>
				</button>
			</div>

			{#if inboxActionError}
				<p role="alert" class="mb-2 text-xs text-amber-ink">{inboxActionError}</p>
			{/if}
			{#if draftError}
				<p role="alert" class="mb-2 text-xs text-amber-ink">{draftError}</p>
			{/if}

			{#if composerTab === 'reply'}
				{#if !within24h && activePlatform === 'whatsapp' && activeChannelId}
					<InboxWhatsAppTemplateBar
						{orgId}
						conversationId={activeConvId}
						channelId={activeChannelId}
						{canManage}
						onTemplateSent={(msg) => onTemplateSent?.(msg)}
					/>
				{:else}
					{#if !within24h}
						<div class="mb-2 flex items-center gap-2 rounded-xl border border-amber-ink/25 bg-amber-soft/35 px-3 py-2 text-[11px] text-amber-ink">
							<Clock class="size-3.5 shrink-0" aria-hidden="true" />
							<span>La ventana de 24h de Meta expiró; el canal podría rechazar mensajes libres hasta que el cliente responda.</span>
						</div>
					{/if}
					<form
						onsubmit={handleReplySubmit}
						class="rounded-2xl border border-border bg-canvas p-3 focus-within:border-border-strong"
					>
					<label for="inbox-file-upload" class="visually-hidden">
						Adjuntar imagen, audio o documento
					</label>
					<input
						id="inbox-file-upload"
						bind:this={fileInputEl}
						type="file"
						accept="image/jpeg,image/png,image/webp,image/gif,audio/ogg,audio/mpeg,audio/mp4,audio/wav,audio/webm,.pdf,.txt,.csv,.docx,.xlsx"
						onchange={handleInboxFileChange}
						class="visually-hidden"
					/>

					{#if uploadingAttachment}
						<div
							role="status"
							class="mb-2 flex items-center justify-between rounded-xl border border-border bg-surface/60 px-3 py-2 text-xs text-ink-secondary"
						>
							<span>Subiendo adjunto...</span>
						</div>
					{:else if pendingAttachment}
						<div class="mb-2 flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2 text-xs">
							<div class="flex min-w-0 items-center gap-2.5">
								{#if pendingAttachment.kind === 'image' && pendingAttachmentPreview}
									<img
										src={pendingAttachmentPreview}
										alt={pendingAttachment.file_name}
										class="size-9 shrink-0 rounded object-cover"
									/>
								{:else}
									<FileText class="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
								{/if}
								<div class="min-w-0">
									<p class="truncate font-medium text-ink">{pendingAttachment.file_name}</p>
									<p class="text-[11px] text-ink-muted">
										{formatAttachmentBytes(pendingAttachment.size_bytes)}
									</p>
								</div>
							</div>
							<button
								type="button"
								onclick={() => {
									pendingAttachment = null;
									pendingAttachmentPreview = null;
								}}
								aria-label="Quitar adjunto"
								class="rounded p-1 text-ink-muted hover:bg-canvas hover:text-ink"
							>
								<X class="size-3.5" aria-hidden="true" />
							</button>
						</div>
					{/if}

					<label for="reply-composer" class="visually-hidden">Escribe tu respuesta</label>
					<textarea
						id="reply-composer"
						name="body"
						rows="2"
						bind:value={replyText}
						onkeydown={handleComposerKeydown}
						placeholder="Escribe tu respuesta..."
						class="w-full resize-none bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
					></textarea>
					<div class="mt-2 flex items-center justify-between">
						<button
							type="button"
							disabled={uploadingAttachment}
							onclick={() => fileInputEl?.click()}
							title="Adjuntar archivo (máx. 10 MB)"
							aria-label="Adjuntar archivo"
							class="rounded-full p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-50"
						>
							<FileText class="size-4" aria-hidden="true" />
						</button>
						<button
							type="submit"
							aria-label="Enviar"
							disabled={uploadingAttachment || (!replyText.trim() && !pendingAttachment)}
							class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-45"
						>
							<span class="hidden sm:inline">Enviar</span>
							<Send class="size-3.5 sm:hidden" aria-hidden="true" />
						</button>
					</div>
				</form>
				{/if}
			{:else}
				<form
					onsubmit={onSubmitNote}
					class="rounded-2xl border border-note-border bg-note-soft p-3.5"
				>
					<div class="mb-2 flex items-center gap-1.5 text-xs font-medium text-note-ink">
						<Lock class="size-3.5" aria-hidden="true" />
						<span>Solo visible para tu equipo</span>
					</div>
					<label for="note-composer" class="visually-hidden">Escribe una nota interna</label>
					<textarea
						id="note-composer"
						name="body"
						rows="2"
						bind:value={noteText}
						placeholder="Escribe una nota interna para tu equipo..."
						class="w-full resize-none bg-transparent text-sm text-ink placeholder:text-note-ink/60 focus:outline-none"
					></textarea>
					<div class="mt-2 flex items-center justify-between">
						<span class="text-[11px] text-ink-muted">Esta nota no se envía al cliente.</span>
						<button
							type="submit"
							disabled={!noteText.trim()}
							class="h-9 rounded-full bg-cta px-4 text-xs font-medium text-white transition-colors hover:bg-cta-hover disabled:opacity-45"
						>
							Guardar nota
						</button>
					</div>
				</form>
				{#if noteSavedFeedback || formSavedNote}
					<p class="mt-2 text-xs text-sage-ink">
						✓ Nota guardada. Tu cliente no recibe un mensaje.
					</p>
				{/if}
			{/if}
		{/if}
	</div>
</div>
