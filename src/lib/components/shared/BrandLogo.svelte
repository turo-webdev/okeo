<script lang="ts">
	interface Props {
		size?: 'sm' | 'md';
		variant?: 'wordmark' | 'mark';
	}
	let { size = 'md', variant = 'wordmark' }: Props = $props();
</script>

{#if variant === 'mark'}
	<img
		src="/product/logos/okeo-platform-logomark.svg"
		alt="Okeo"
		width={size === 'sm' ? 24 : 28}
		height={size === 'sm' ? 24 : 28}
		decoding="async"
		class={size === 'sm' ? 'h-6 w-6' : 'h-7 w-7'}
	/>
{:else}
	<img
		src="/product/logos/okeo-platform-wordmark.svg"
		alt="Okeo"
		width={size === 'sm' ? 76 : 92}
		height={size === 'sm' ? 24 : 29}
		decoding="async"
		class={size === 'sm' ? 'h-6 w-auto' : 'h-7 w-auto'}
	/>
{/if}
