<script lang="ts">
	let {
		avatar = '🦊',
		avatarColor = '#dff25a',
		avatarUrl = null,
		name = 'Player',
		size = 'md',
		ring = false
	}: {
		avatar?: string;
		avatarColor?: string;
		avatarUrl?: string | null;
		name?: string;
		size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
		ring?: boolean;
	} = $props();

	let failedUrl = $state<string | null>(null);
	const showImage = $derived(Boolean(avatarUrl && failedUrl !== avatarUrl));

	const sizeClasses: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', string> = {
		xs: 'h-7 w-7 text-base',
		sm: 'h-10 w-10 text-xl',
		md: 'h-12 w-12 text-2xl',
		lg: 'h-16 w-16 text-4xl',
		xl: 'h-24 w-24 text-6xl'
	};
</script>

<span
	class="relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full select-none {sizeClasses[
		size
	]} {ring ? 'ring-3 ring-lime' : 'ring-2 ring-white/20'}"
	style="background-color: {showImage ? '#140e09' : avatarColor};"
	aria-label={name}
>
	{#if showImage && avatarUrl}
		<img
			src={avatarUrl}
			alt="{name} avatar"
			decoding="async"
			class="h-full w-full object-cover"
			onerror={() => {
				failedUrl = avatarUrl;
			}}
		/>
	{:else}
		<span class="leading-none">{avatar}</span>
	{/if}
</span>
