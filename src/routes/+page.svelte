<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';

	let origin = $state<{ origin: string; tunnel: boolean; lan: boolean } | null>(null);

	onMount(() => {
		void fetch('/api/origin')
			.then((response) => response.json())
			.then((body: { origin: string; tunnel: boolean; lan: boolean }) => {
				origin = body;
			});
	});
</script>

<main class="grid min-h-dvh content-center gap-6 px-6 py-10 text-paper">
	<p class="text-sm font-black tracking-[0.4em] text-lime uppercase">Chasse aux Mots</p>
	<h1 class="max-w-xl text-6xl leading-none font-black tracking-tight">The TV is the stage. Your phone is the controller.</h1>
	{#if origin && !origin.tunnel}
		<p class="max-w-lg text-lg text-gold">Phones are on a LAN address and iPhones may sleep. Run npm run party for HTTPS.</p>
	{/if}
	<div class="flex flex-wrap gap-3">
		<a class="rounded-full bg-lime px-6 py-4 text-xl font-black text-ink" href={resolve('/tv')}>Open on the TV</a>
		<a class="rounded-full bg-white/10 px-6 py-4 text-xl font-black" href={resolve('/play')}>Join on this phone</a>
		<a class="rounded-full border border-white/20 bg-white/5 px-6 py-4 text-xl font-black text-gold" href={resolve('/studio')}>Content Studio</a>
	</div>
</main>
