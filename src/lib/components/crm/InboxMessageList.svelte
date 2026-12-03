<script lang="ts">
	import { enhance } from '$app/forms';
	import MessageAttachments from '$lib/components/inbox/MessageAttachments.svelte';
	import type { ContactNote, Message } from '$lib/types/domain';
	import type { InboxConversationItem } from '$lib/types/workspace-views';
	import { AlertTriangle, Clock, GitBranch, Lock, Sparkles } from 'lucide-svelte';
	import type { InboxConvOrigin, InboxHistoryMeta } from './inbox-types';

	interface Props {
		orgId: string;
		orgSlug: string;
		activeConv: InboxConversationItem;
		origin: InboxConvOrigin;
		historyMeta: InboxHistoryMeta | null;
		olderBeforeId?: number | null;
		messages: Message[];
		notes: ContactNote[];
		localAttachmentUrls: Record<string, string>;
		canAct: boolean;
		canCorrectAi?: boolean;
		onLoadOlder: (convId: string, beforeId: number) => void;
		onEditFailedMessage: (msg: Message) => void;
		onCorrectAiReply?: (payload: {
			messageId: number;
			customerQuestion: string;
			originalReply: string;
		}) => void;
	}

	let {
		orgId,
		orgSlug,
		activeConv,
		origin,
		historyMeta,
		olderBeforeId = null,
		messages,
		notes,
		localAttachmentUrls,
		canAct,
		canCorrectAi = false,
		onLoadOlder,
		onEditFailedMessage,
		onCorrectAiReply
	}: Props = $props();

	function findPrecedingInboundQuestion(messageIndex: number): string {
		for (let i = messageIndex - 1; i >= 0; i--) {
			const candidate = messages[i];
			if (candidate?.direction === 'inbound' && candidate.body.trim()) {
				return candidate.body.trim().slice(0, 380);
			}
		}
		return 'Consulta del cliente en conversación';
	}

	let conversationNotes = $derived(notes.filter((n) => n.conversation_id === activeConv.id));
	let effectiveBeforeId = $derived(
		historyMeta?.hasMore && historyMeta.nextBeforeId ? historyMeta.nextBeforeId : olderBeforeId
	);
</script>

<div class="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7">
	<div class="mx-auto w-full min-w-0 max-w-2xl space-y-5">
		{#if origin.hasOrigin}
			<div class="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl bg-accent-soft/55 px-3.5 py-2.5 text-xs">
				<div class="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-0.5">
					<GitBranch class="size-3.5 shrink-0 text-accent-ink" aria-hidden="true" />
					<span class="shrink-0 font-medium text-accent-ink">{origin.badgeLabel}</span>
					{#if activeConv.origin_label || origin.campaign?.name || origin.post?.title}
						<span class="min-w-0 break-words text-ink">
							{activeConv.origin_label ??
								origin.campaign?.name ??
								origin.post?.title}
						</span>
					{/if}
				</div>
				<div class="flex items-center gap-2 text-[11px] font-medium">
					{#if origin.campaign}
						<a href="/{orgSlug}/ads" class="text-accent-ink hover:underline">
							Ver anuncio
						</a>
					{/if}
					{#if origin.post}
						<a href="/{orgSlug}/content" class="text-accent-ink hover:underline">
							Ver publicación
						</a>
					{/if}
				</div>
			</div>
		{/if}

		{#if !activeConv.within24h && activeConv.last_inbound_at}
			<div
				role="status"
				class="flex items-center gap-2 rounded-2xl border border-note-border bg-note-soft px-3.5 py-2 text-xs text-note-ink"
			>
				<Clock class="size-3.5 shrink-0" aria-hidden="true" />
				<span>
					Ventana de 24h de Meta cerrada (último mensaje del cliente hace más de 24 horas).
				</span>
			</div>
		{/if}

		{#if effectiveBeforeId}
			{@const targetBeforeId = effectiveBeforeId}
			<div class="flex justify-center">
				<button
					type="button"
					disabled={historyMeta?.loading ?? false}
					onclick={() => onLoadOlder(activeConv.id, targetBeforeId)}
					class="rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs text-ink-secondary transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
				>
					{historyMeta?.loading ? 'Cargando mensajes...' : 'Cargar mensajes anteriores'}
				</button>
			</div>
		{/if}

		{#if messages[0]}
			<p class="text-xs text-ink-muted">{messages[0].day_group}</p>
		{/if}

		{#each messages as msg, msgIdx (msg.id)}
			{#if msg.direction === 'inbound'}
				<div class="flex flex-col items-start">
					<div class="max-w-[85%] rounded-2xl bg-surface px-4 py-3 text-sm leading-relaxed whitespace-pre-line text-ink sm:max-w-[75%]">
						{#if msg.attachments.length > 0}
							<MessageAttachments
								organizationId={orgId}
								attachments={msg.attachments}
								initialUrls={localAttachmentUrls}
							/>
						{/if}
						{#if msg.body.trim() && !(msg.attachments.length > 0 && msg.body.trim() === '[Archivo adjunto]')}
							<p class={msg.attachments.length > 0 ? 'mt-2' : ''}>{msg.body}</p>
						{/if}
					</div>
					<span class="mt-1.5 text-[11px] text-ink-muted">
						{msg.sender_label} · {msg.display_time}
					</span>
				</div>
			{:else}
				<div class="flex flex-col items-end">
					<div
						class="max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line text-ink sm:max-w-[75%] {msg.sender_type === 'ai'
							? 'border border-border bg-canvas'
							: 'bg-accent-soft'}"
					>
						{#if msg.attachments.length > 0}
							<MessageAttachments
								organizationId={orgId}
								attachments={msg.attachments}
								initialUrls={localAttachmentUrls}
							/>
						{/if}
						{#if msg.body.trim()}
							<p class={msg.attachments.length > 0 ? 'mt-2' : ''}>{msg.body}</p>
						{/if}
					</div>
					<span class="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
						{#if msg.sender_type === 'ai'}
							<Sparkles class="size-3" aria-hidden="true" />
						{/if}
						<span>{msg.sender_label} · {msg.display_time}</span>
						{#if msg.sender_type === 'ai' && canCorrectAi && onCorrectAiReply && msg.body.trim()}
							<button
								type="button"
								onclick={() =>
									onCorrectAiReply({
										messageId: msg.id,
										customerQuestion: findPrecedingInboundQuestion(msgIdx),
										originalReply: msg.body
									})}
								class="ml-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-accent-ink hover:bg-accent-soft/60"
							>
								Corregir
							</button>
						{/if}
					</span>

					{#if msg.status === 'failed'}
						<div class="mt-2 flex flex-wrap items-center justify-end gap-2 text-xs">
							<span class="inline-flex items-center gap-1 text-amber-ink">
								<AlertTriangle class="size-3.5" aria-hidden="true" />
								<span>{msg.error_detail ?? 'No se pudo enviar.'}</span>
							</span>
							{#if canAct}
								<form method="POST" action="?/sendMessage" use:enhance class="inline">
									<input type="hidden" name="organizationId" value={orgId} />
									<input type="hidden" name="conversationId" value={activeConv.id} />
									<input type="hidden" name="body" value={msg.body} />
									<input type="hidden" name="retryMessageId" value={msg.id} />
									{#if msg.attachments[0]}
										<input type="hidden" name="attachmentJson" value={JSON.stringify(msg.attachments[0])} />
									{/if}
									<button
										type="submit"
										class="rounded-full bg-cta px-2.5 py-1 text-[11px] font-medium text-white hover:bg-cta-hover"
									>
										Reintentar envío
									</button>
								</form>
								<button
									type="button"
									onclick={() => onEditFailedMessage(msg)}
									class="text-[11px] text-ink-secondary hover:text-ink"
								>
									Editar mensaje
								</button>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		{/each}

		{#each conversationNotes as note (note.id)}
			<div class="rounded-2xl border border-note-border bg-note-soft p-4">
				<div class="flex items-center gap-1.5 text-xs font-medium text-note-ink">
					<Lock class="size-3.5" aria-hidden="true" />
					<span>Nota interna · {note.author_name}</span>
				</div>
				<p class="mt-2 text-sm leading-relaxed whitespace-pre-line text-ink">
					{note.body}
				</p>
				<p class="mt-2 text-[11px] text-ink-muted">{note.display_time} · Solo tu equipo</p>
			</div>
		{/each}
	</div>
</div>
