<script lang="ts">
	import { enhance } from '$app/forms';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { KnowledgeDocument } from '$lib/types/domain';
	import { ExternalLink, Trash2 } from 'lucide-svelte';

	interface Props {
		open: boolean;
		doc: KnowledgeDocument | null;
		orgId: string;
		orgSlug: string;
		canManage: boolean;
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		doc,
		orgId,
		orgSlug,
		canManage,
		formError,
		onClose
	}: Props = $props();

	let lastSyncedDocId: string | null = null;
	let editDocTitle = $state('');
	let editDocContent = $state('');
	let editDocUrl = $state('');
	let confirmDeleteDoc = $state(false);
	let savingDoc = $state(false);
	let deletingDoc = $state(false);
	let openingFileDocId = $state<string | null>(null);
	let openFileError = $state('');

	$effect(() => {
		if (!open || !doc) {
			lastSyncedDocId = null;
			confirmDeleteDoc = false;
			openFileError = '';
			return;
		}
		if (doc.id !== lastSyncedDocId) {
			lastSyncedDocId = doc.id;
			editDocTitle = doc.title;
			editDocContent = doc.content_preview ?? '';
			editDocUrl = doc.source_url ?? '';
			confirmDeleteDoc = false;
			openFileError = '';
		}
	});

	async function openPrivateKnowledgeFile(target: KnowledgeDocument) {
		if (!target.storage_path || openingFileDocId) return;
		openingFileDocId = target.id;
		openFileError = '';
		try {
			const qs = new URLSearchParams({
				organizationId: orgId,
				bucket: 'knowledge-files',
				path: target.storage_path
			});
			const res = await fetch(`/api/media/signed-url?${qs.toString()}`, {
				credentials: 'same-origin'
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				signedUrl?: string;
				error?: string;
			};
			if (!res.ok || !payload.ok || !payload.signedUrl) {
				throw new Error(payload.error ?? 'No pudimos abrir el archivo privado.');
			}
			window.open(payload.signedUrl, '_blank', 'noopener,noreferrer');
		} catch (err) {
			openFileError = err instanceof Error ? err.message : 'No pudimos abrir el archivo privado.';
		} finally {
			openingFileDocId = null;
		}
	}

	function sourceTypeLabel(sourceType: KnowledgeDocument['source_type']): string {
		switch (sourceType) {
			case 'faq':
				return 'FAQ';
			case 'url':
				return 'URL';
			case 'file':
				return 'Archivo';
			default:
				return 'Texto';
		}
	}

	function statusLabel(status: KnowledgeDocument['status']): string {
		switch (status) {
			case 'ready':
				return 'Lista';
			case 'processing':
				return 'Procesando';
			case 'error':
				return 'Requiere atención';
		}
	}
</script>

<SidePanel
	open={open && Boolean(doc)}
	title={canManage ? 'Editar conocimiento' : 'Detalle de conocimiento'}
	subtitle={doc?.subtitle ?? undefined}
	widthClass="lg:w-[440px]"
	{onClose}
>
	{#if doc}
		<div class="space-y-5">
			<div class="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs">
				<span class="font-medium text-ink-secondary">
					Tipo: {sourceTypeLabel(doc.source_type)}
				</span>
				<span
					class="rounded-md px-2 py-0.5 text-[11px] font-medium {doc.status === 'ready'
						? 'bg-sage-soft text-sage-ink'
						: doc.status === 'error'
							? 'bg-amber-soft text-amber-ink'
							: 'bg-canvas text-ink-muted'}"
				>
					{statusLabel(doc.status)}
				</span>
			</div>

			{#if doc.source_type === 'file' && doc.storage_path}
				<div class="space-y-1.5">
					<button
						type="button"
						disabled={openingFileDocId === doc.id}
						onclick={() => void openPrivateKnowledgeFile(doc)}
						class="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-canvas px-3 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-60"
					>
						<span>
							{openingFileDocId === doc.id ? 'Generando enlace...' : 'Abrir archivo original'}
						</span>
						<ExternalLink class="size-3.5 text-ink-muted" aria-hidden="true" />
					</button>
					{#if openFileError}
						<p role="alert" class="text-xs text-amber-ink">{openFileError}</p>
					{/if}
				</div>
			{/if}

			{#if canManage}
				<form
					method="POST"
					action="?/updateKnowledge"
					use:enhance={() => {
						savingDoc = true;
						return async ({ result, update }) => {
							savingDoc = false;
							if (result.type === 'success') {
								onClose();
								markWorkspaceViewsStale(orgSlug, ['ai']);
							}
							await update();
						};
					}}
					class="space-y-4"
				>
					<input type="hidden" name="organizationId" value={orgId} />
					<input type="hidden" name="documentId" value={doc.id} />

					<div>
						<label for="edit-kb-title" class="block text-xs font-medium text-ink-secondary">
							Título
						</label>
						<input
							id="edit-kb-title"
							name="title"
							type="text"
							required
							maxlength={140}
							bind:value={editDocTitle}
							class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm text-ink"
						/>
					</div>

					{#if doc.source_type === 'url'}
						<div>
							<label for="edit-kb-url" class="block text-xs font-medium text-ink-secondary">
								URL pública
							</label>
							<input
								id="edit-kb-url"
								name="url"
								type="url"
								required
								maxlength={500}
								bind:value={editDocUrl}
								class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm text-ink"
							/>
						</div>
					{/if}

					<div>
						<div class="flex items-center justify-between gap-2">
							<label for="edit-kb-content" class="block text-xs font-medium text-ink-secondary">
								Contenido
							</label>
							<span class="text-[11px] text-ink-muted">
								{editDocContent.length} / 6000
							</span>
						</div>
						<textarea
							id="edit-kb-content"
							name="content"
							rows="10"
							required
							maxlength={6000}
							bind:value={editDocContent}
							class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs leading-relaxed text-ink"
						></textarea>
						<p class="mt-1.5 text-[11px] text-ink-muted">
							El asistente y el simulador usan estos cambios al instante.
						</p>
					</div>

					{#if formError}
						<p role="alert" class="rounded-lg border border-amber-ink/25 bg-amber-soft/50 px-3 py-2 text-xs text-amber-ink">
							{formError}
						</p>
					{/if}

					<button
						type="submit"
						disabled={savingDoc || !editDocTitle.trim() || !editDocContent.trim()}
						class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover disabled:opacity-50"
					>
						{savingDoc ? 'Guardando...' : 'Guardar cambios'}
					</button>
				</form>

				<div class="mt-6 border-t border-border pt-4">
					{#if !confirmDeleteDoc}
						<button
							type="button"
							onclick={() => (confirmDeleteDoc = true)}
							class="inline-flex items-center gap-1.5 text-xs font-medium text-coral hover:underline"
						>
							<Trash2 class="size-3.5" aria-hidden="true" />
							<span>Eliminar fuente</span>
						</button>
					{:else}
						<div class="space-y-3 rounded-lg border border-coral/30 bg-coral/5 p-3">
							<p class="text-xs leading-relaxed text-ink">
								¿Eliminar «{doc.title}»? La IA dejará de usar esta información.
							</p>
							<div class="flex items-center gap-2">
								<button
									type="button"
									onclick={() => (confirmDeleteDoc = false)}
									disabled={deletingDoc}
									class="h-8 rounded-lg border border-border bg-canvas px-3 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
								>
									Cancelar
								</button>
								<form
									method="POST"
									action="?/deleteKnowledge"
									use:enhance={() => {
										deletingDoc = true;
										return async ({ result, update }) => {
											deletingDoc = false;
											if (result.type === 'success') {
												onClose();
												markWorkspaceViewsStale(orgSlug, ['ai']);
											}
											await update();
										};
									}}
								>
									<input type="hidden" name="organizationId" value={orgId} />
									<input type="hidden" name="documentId" value={doc.id} />
									<button
										type="submit"
										disabled={deletingDoc}
										class="h-8 rounded-lg bg-coral px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
									>
										{deletingDoc ? 'Eliminando...' : 'Sí, eliminar'}
									</button>
								</form>
							</div>
						</div>
					{/if}
				</div>
			{:else}
				<div class="space-y-4">
					<div>
						<p class="text-xs font-medium text-ink-muted">Título</p>
						<p class="mt-1 text-sm font-medium text-ink">{doc.title}</p>
					</div>
					{#if doc.source_url}
						<div>
							<p class="text-xs font-medium text-ink-muted">URL pública</p>
							<p class="mt-1 break-all text-xs text-ink-secondary">{doc.source_url}</p>
						</div>
					{/if}
					<div>
						<p class="text-xs font-medium text-ink-muted">Contenido</p>
						<div class="mt-1.5 rounded-lg border border-border bg-surface/40 p-3 text-xs leading-relaxed whitespace-pre-line text-ink">
							{doc.content_preview ?? 'Sin contenido disponible.'}
						</div>
					</div>
					<p class="text-[11px] text-ink-muted">
						Solo administradores pueden editar la base de conocimiento.
					</p>
				</div>
			{/if}
		</div>
	{/if}
</SidePanel>
