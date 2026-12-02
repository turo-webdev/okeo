<script lang="ts">
	import { enhance } from '$app/forms';
	import { markWorkspaceViewsStale, revalidateWorkspaceViewNow } from '$lib/client/workspace-cache';
	import ModalDialog from '$lib/components/ui/ModalDialog.svelte';
	import type { Contact, PipelineStage } from '$lib/types/domain';
	import type { InboxConversationItem } from '$lib/types/workspace-views';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		orgCurrency: string;
		userId: string;
		loadNonce: string;
		activeConv: InboxConversationItem;
		activeContact: Contact;
		stages: PipelineStage[];
		originBadgeLabel: string;
		hasOrigin: boolean;
	}

	let {
		open = $bindable(false),
		orgId,
		orgSlug,
		orgCurrency,
		userId,
		loadNonce,
		activeConv,
		activeContact,
		stages,
		originBadgeLabel,
		hasOrigin
	}: Props = $props();
</script>

<ModalDialog bind:open title="Crear oportunidad">
	<form
		method="POST"
		action="?/createDeal"
		use:enhance={() => {
			return async ({ result }) => {
				if (result.type === 'success') {
					open = false;
					markWorkspaceViewsStale(orgSlug, ['inbox', 'pipeline', 'contacts']);
					await revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', loadNonce);
				}
			};
		}}
		class="space-y-4"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		<input type="hidden" name="contactId" value={activeContact.id} />
		<input type="hidden" name="conversationId" value={activeConv.id} />
		<input type="hidden" name="sourcePostId" value={activeConv.source_post_id ?? ''} />
		<input type="hidden" name="sourceAdId" value={activeConv.source_ad_id ?? ''} />
		<input type="hidden" name="sourceCommentId" value={activeConv.source_comment_id ?? ''} />

		{#if hasOrigin}
			<div class="rounded-2xl bg-accent-soft/60 px-3.5 py-2.5 text-xs text-ink">
				<span class="font-medium text-accent-ink">Origen conservado:</span>
				<span>
					{originBadgeLabel}
					{#if activeConv.origin_label}
						· {activeConv.origin_label}
					{/if}
				</span>
			</div>
		{/if}

		<div>
			<label for="inbox-deal-title" class="block text-xs font-medium text-ink-secondary">
				Título de la oportunidad
			</label>
			<input
				id="inbox-deal-title"
				name="title"
				type="text"
				required
				value="Proyecto {activeContact.name}"
				class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-sm"
			/>
		</div>
		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label for="inbox-deal-stage" class="block text-xs font-medium text-ink-secondary">
					Etapa
				</label>
				<select
					id="inbox-deal-stage"
					name="stageId"
					class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-2.5 text-sm"
				>
					{#each stages.filter((s) => !s.is_terminal) as s (s.id)}
						<option value={s.id}>{s.name}</option>
					{/each}
				</select>
			</div>
			<div>
				<label for="inbox-deal-value" class="block text-xs font-medium text-ink-secondary">
					Valor ({orgCurrency})
				</label>
				<input
					id="inbox-deal-value"
					name="valueAmount"
					type="number"
					min="0"
					required
					value="18000"
					class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-sm"
				/>
			</div>
		</div>
		<div class="flex justify-end gap-2 pt-2">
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
				Crear oportunidad
			</button>
		</div>
	</form>
</ModalDialog>
