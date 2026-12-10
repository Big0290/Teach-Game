<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { CutscenePayload } from '#lib/game/types.ts';

	let {
		banner = null,
		onDone
	}: {
		banner: CutscenePayload | null;
		onDone: () => void;
	} = $props();

	let activeNonce = 0;

	const theme = $derived.by(() => {
		switch (banner?.kind) {
			case 'round-intro':
				return {
					kicker: 'NEXT ROUND',
					borderClass: 'border-lime/75 bg-ink/94',
					accentClass: 'text-lime',
					pillClass: 'bg-lime text-ink',
					icon: '🎬',
					durationMs: 1450
				};
			case 'finale':
				return {
					kicker: '2X FINAL ROUND',
					borderClass: 'border-gold bg-ink/95 shadow-[0_0_32px_rgba(255,193,77,0.4)]',
					accentClass: 'text-gold',
					pillClass: 'bg-gold text-ink',
					icon: '⚡',
					durationMs: 2400
				};
			case 'lead-change':
				return {
					kicker: 'NEW LEADER',
					borderClass: 'border-gold bg-ink/95 shadow-[0_0_28px_rgba(255,193,77,0.35)]',
					accentClass: 'text-gold',
					pillClass: 'bg-gold text-ink',
					icon: '👑',
					durationMs: 2400
				};
			case 'streak':
				return {
					kicker: 'ON FIRE',
					borderClass: 'border-hot bg-ink/95 shadow-[0_0_28px_rgba(255,77,28,0.4)]',
					accentClass: 'text-hot',
					pillClass: 'bg-hot text-white',
					icon: '🔥',
					durationMs: 2200
				};
			case 'sweep':
				return {
					kicker: 'PERFECT ROUND',
					borderClass: 'border-lime bg-ink/95 shadow-[0_0_28px_rgba(223,242,90,0.35)]',
					accentClass: 'text-lime',
					pillClass: 'bg-lime text-ink',
					icon: '✨',
					durationMs: 2200
				};
			case 'podium':
				return {
					kicker: 'CHAMPION CROWNED',
					borderClass: 'border-gold bg-ink/95 shadow-[0_0_34px_rgba(255,193,77,0.45)]',
					accentClass: 'text-gold',
					pillClass: 'bg-gold text-ink',
					icon: '🏆',
					durationMs: 2000
				};
			case 'showtime':
			default:
				return {
					kicker: 'LIVE ON STAGE',
					borderClass: 'border-lime/80 bg-ink/94',
					accentClass: 'text-lime',
					pillClass: 'bg-lime text-ink',
					icon: '🎙️',
					durationMs: 1900
				};
		}
	});

	const resolvedKicker = $derived(banner?.kicker || theme.kicker);
	const resolvedDurationMs = $derived(
		banner?.durationMs ? Math.min(banner.durationMs, 2500) : theme.durationMs
	);

	function autoDismiss(payload: CutscenePayload | null, ms: number): Attachment<HTMLDivElement> {
		return () => {
			if (!payload || payload.nonce <= 0 || payload.nonce === activeNonce) return;
			activeNonce = payload.nonce;
			const reduced =
				typeof window !== 'undefined' &&
				window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			const timer = setTimeout(
				() => {
					onDone();
				},
				reduced ? Math.min(1000, ms) : ms
			);
			return () => clearTimeout(timer);
		};
	}
</script>

{#if banner}
	{#key banner.nonce}
		<div
			{@attach autoDismiss(banner, resolvedDurationMs)}
			class="pointer-events-none fixed inset-x-0 top-3 z-45 flex justify-center px-3"
		>
			<button
				type="button"
				onclick={onDone}
				style:--banner-dur="{resolvedDurationMs}ms"
				class="{banner.kind === 'round-intro'
					? 'banner-wipe'
					: 'banner-slam'} pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-3xl border-2 px-4 py-3 text-left shadow-2xl backdrop-blur-md {theme.borderClass}"
			>
				{#if banner.featuredPlayer}
					<div class="relative shrink-0">
						<PlayerAvatar
							avatar={banner.featuredPlayer.avatar}
							avatarColor={banner.featuredPlayer.avatarColor}
							avatarUrl={banner.featuredPlayer.avatarUrl}
							name={banner.featuredPlayer.name}
							size="sm"
							ring
						/>
						<span
							aria-hidden="true"
							class="absolute -top-2 -right-1.5 text-base leading-none select-none"
						>
							{theme.icon}
						</span>
					</div>
				{:else}
					<span
						aria-hidden="true"
						class="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-2xl {theme.pillClass}"
					>
						{banner.kind === 'finale' ? '2X' : theme.icon}
					</span>
				{/if}

				<div class="min-w-0 flex-1">
					<p class="text-[10px] font-black tracking-[0.28em] uppercase {theme.accentClass}">
						{resolvedKicker}
					</p>
					<p class="truncate text-xl leading-tight font-black uppercase {theme.accentClass}">
						{banner.headline}
					</p>
					{#if banner.subline}
						<p class="truncate font-sans text-xs font-bold text-paper/85">{banner.subline}</p>
					{/if}
					{#if banner.kind === 'streak'}
						<div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
							<div
								class="banner-heat h-full rounded-full bg-linear-to-r from-gold via-hot to-lime"
							></div>
						</div>
					{/if}
				</div>

				{#if !banner.featuredPlayer && banner.castPlayers && banner.castPlayers.length > 0 && banner.kind !== 'round-intro'}
					<div class="hidden shrink-0 -space-x-2 sm:flex">
						{#each banner.castPlayers.slice(0, 3) as p (p.id)}
							<PlayerAvatar
								avatar={p.avatar}
								avatarColor={p.avatarColor}
								avatarUrl={p.avatarUrl}
								name={p.name}
								size="xs"
							/>
						{/each}
					</div>
				{/if}
			</button>
		</div>
	{/key}
{/if}

<style>
	.banner-slam {
		animation: phone-banner-slam var(--banner-dur, 2200ms) cubic-bezier(0.16, 1.35, 0.32, 1)
			forwards;
	}

	.banner-wipe {
		animation: phone-banner-wipe var(--banner-dur, 1450ms) cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	.banner-heat {
		transform-origin: left center;
		animation: phone-heat-fill 0.65s cubic-bezier(0.18, 1.35, 0.35, 1) 0.12s both;
	}

	@keyframes phone-banner-slam {
		0% {
			opacity: 0;
			transform: translateY(-28px) scale(0.86);
		}
		14% {
			opacity: 1;
			transform: translateY(3px) scale(1.03);
		}
		22% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
		84% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateY(-18px) scale(0.95);
		}
	}

	@keyframes phone-banner-wipe {
		0% {
			opacity: 0;
			transform: translateX(-36px) scale(0.95);
		}
		18% {
			opacity: 1;
			transform: translateX(0) scale(1);
		}
		82% {
			opacity: 1;
			transform: translateX(0) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateX(36px) scale(0.95);
		}
	}

	@keyframes phone-heat-fill {
		from {
			transform: scaleX(0.08);
		}
		to {
			transform: scaleX(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.banner-slam,
		.banner-wipe,
		.banner-heat {
			animation: none;
		}
	}
</style>
