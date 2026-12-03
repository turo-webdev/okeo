<script lang="ts">
	let {
		offset,
		hasMore,
		onChange
	}: { offset: number; hasMore: boolean; onChange: (offset: number) => void } = $props();
</script>

{#if offset > 0 || hasMore}
	<nav
		aria-label="Páginas del Inbox"
		class="flex shrink-0 items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-ink-secondary"
	>
		<button
			type="button"
			disabled={offset === 0}
			onclick={() => onChange(Math.max(0, offset - 50))}
			class="rounded-full px-2 py-1 hover:bg-surface disabled:opacity-40">Anteriores</button
		>
		<span>Página {Math.floor(offset / 50) + 1}</span>
		<button
			type="button"
			disabled={!hasMore}
			onclick={() => onChange(offset + 50)}
			class="rounded-full px-2 py-1 hover:bg-surface disabled:opacity-40">Siguientes</button
		>
	</nav>
{/if}
