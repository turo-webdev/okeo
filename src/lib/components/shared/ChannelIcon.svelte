<script lang="ts">
	import type { Platform } from '$lib/types/domain';

	interface Props {
		platform: Platform;
		class?: string;
	}
	let { platform, class: className = 'size-3.5 text-ink-muted' }: Props = $props();
</script>

{#if platform === 'whatsapp'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M3 20l1.3-3.9A9 9 0 1 1 7.9 19.7L3 20z" />
		<path d="M9.5 9.5c.3 1.8 2.2 3.7 4 4l1.2-1.2 2 .8-.5 1.8c-2.6.5-6.6-3.5-6.1-6.1l1.8-.5.8 2-1.2 1.2z" />
	</svg>
{:else if platform === 'instagram'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<rect x="3" y="3" width="18" height="18" rx="5" />
		<circle cx="12" cy="12" r="4" />
		<circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
	</svg>
{:else if platform === 'googlebusiness'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
		<circle cx="12" cy="11" r="2.2" />
	</svg>
{:else if platform === 'tiktok' || platform === 'tiktokads'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M14 4v10.5a3.5 3.5 0 1 1-2.5-3.35" />
		<path d="M14 4c1 2.2 2.9 3.5 5 3.8" />
	</svg>
{:else if platform === 'youtube'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<rect x="3" y="6" width="18" height="12" rx="3.5" />
		<polygon points="10,9.5 15.5,12 10,14.5" fill="currentColor" stroke="none" />
	</svg>
{:else if platform === 'linkedin'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<rect x="3" y="3" width="18" height="18" rx="4" />
		<path d="M8 11v5" />
		<circle cx="8" cy="8" r="0.8" fill="currentColor" stroke="none" />
		<path d="M12 16v-5m0 2c0-1.4 1.1-2 2.2-2 1.2 0 1.8.8 1.8 2v3" />
	</svg>
{:else if platform === 'metaads'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M3 13.5c0-3.2 2.3-5.5 4.8-5.5 2.1 0 3.4 1.6 4.2 3.2.8-1.6 2.1-3.2 4.2-3.2C18.7 8 21 10.3 21 13.5c0 2.6-1.7 4.5-4.1 4.5-1.9 0-3.2-1.2-4.9-4.1-1.7 2.9-3 4.1-4.9 4.1C4.7 18 3 16.1 3 13.5z" />
	</svg>
{:else if platform === 'googleads'}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M5 18L11.5 6.5a2 2 0 0 1 3.5 0L19 13.5" />
		<path d="M13 18l6-10.5" />
		<circle cx="6.5" cy="17.5" r="2.2" />
	</svg>
{:else}
	<svg aria-hidden="true" class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
		<path d="M12 3c5 0 9 3.7 9 8.3 0 4.6-4 8.3-9 8.3-1 0-1.9-.1-2.8-.4L5 21l.9-3.6C4 16 3 13.8 3 11.3 3 6.7 7 3 12 3z" />
		<path d="M8.5 13l2.7-2.8 1.9 1.9L15.8 9.5" />
	</svg>
{/if}
