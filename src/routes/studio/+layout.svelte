<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
	<title>Content Studio · Chasse aux Mots</title>
</svelte:head>

<div class="studio-shell min-h-dvh text-paper">
	{@render children()}
</div>

<style>
	.studio-shell {
		font-family:
			ui-sans-serif,
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			Roboto,
			Helvetica,
			Arial,
			sans-serif;
	}
</style>
