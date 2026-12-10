<script lang="ts">
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { PublicPlayer, Snapshot } from '#lib/game/types.ts';

	let {
		players,
		mode,
		fastestPlayerId = null,
		revealSlamNonce = 0,
		newlyLockedIds = [],
		reactions = []
	}: {
		players: PublicPlayer[];
		mode: 'waiting' | 'reveal';
		fastestPlayerId?: string | null;
		revealSlamNonce?: number;
		newlyLockedIds?: string[];
		reactions?: Snapshot['reactions'];
	} = $props();

	const latestReactionByPlayer = $derived(
		new Map(reactions.map((reaction) => [reaction.playerId, reaction]))
	);

	function lockDelayMs(playerId: string): number {
		const pos = newlyLockedIds.indexOf(playerId);
		return pos >= 0 ? pos * 80 : 0;
	}
</script>

{#if players.length > 0}
	<div
		class="mx-auto flex w-full max-w-4xl shrink-0 flex-wrap items-end justify-center gap-3.5 pt-2 md:gap-5"
	>
		{#each players as player, idx (player.id)}
			{@const isWinner = mode === 'reveal' && player.lastDelta > 0}
			{@const isFastest = mode === 'reveal' && fastestPlayerId === player.id}
			{@const isBust = mode === 'reveal' && player.lastDelta <= 0}
			{@const isLocked = mode === 'waiting' && player.lockedIn}
			{@const anchoredReaction = latestReactionByPlayer.get(player.id)}
			{@const animKey = mode === 'waiting' ? `w-${player.lockedIn}` : `r-${revealSlamNonce}`}
			<div class="relative flex flex-col items-center gap-1 pt-6 transition-transform duration-300">
				{#if anchoredReaction}
					{#key anchoredReaction.id}
						<div
							class="avatar-react-pop pointer-events-none absolute -top-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-2 border-lime/80 bg-ink/95 px-2.5 py-1 whitespace-nowrap shadow-2xl"
						>
							<span class="text-2xl leading-none">{anchoredReaction.emoji}</span>
							{#if anchoredReaction.label}
								<span class="font-sans text-[11px] font-black tracking-wide text-lime uppercase">
									{anchoredReaction.label}
								</span>
							{/if}
						</div>
					{/key}
				{/if}

				{#key animKey}
					{#if mode === 'waiting'}
						{#if isLocked}
							<span
								class="lock-badge absolute top-0 rounded-full bg-lime px-2.5 py-0.5 text-[11px] font-black tracking-wider text-ink uppercase shadow-lg"
								style:animation-delay="{lockDelayMs(player.id)}ms"
							>
								✓ Locked!
							</span>
						{:else}
							<span
								class="think-dots absolute top-0.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-black tracking-widest text-paper/70"
							>
								•••
							</span>
						{/if}
					{:else if isWinner}
						<span
							class="score-float absolute -top-1 rounded-full px-2.5 py-0.5 font-sans text-xs font-black tracking-wide whitespace-nowrap uppercase shadow-lg {isFastest
								? 'bg-gold text-ink'
								: 'bg-lime text-ink'}"
							style:animation-delay="{idx * 55}ms"
						>
							{isFastest ? '⚡ ' : ''}+{player.lastDelta}{player.lastWagered ? ' · 2X!' : ''}
						</span>
					{:else if isBust}
						<span
							class="bust-badge absolute top-0 rounded-full bg-hot/90 px-2.5 py-0.5 font-sans text-[11px] font-black tracking-wider text-white uppercase shadow-lg"
							style:animation-delay="{idx * 45}ms"
						>
							{player.lastWagered
								? player.lastDelta < 0
									? `BUST ${player.lastDelta}`
									: 'BUST'
								: '✗'}
						</span>
					{/if}

					<div
						class="relative rounded-full p-0.5 {isLocked
							? 'avatar-lock-jump'
							: mode === 'waiting'
								? 'avatar-think'
								: isWinner
									? 'avatar-win-dance'
									: 'avatar-miss-settle'}"
						style:animation-delay={mode === 'waiting'
							? `${isLocked ? lockDelayMs(player.id) : idx * 110}ms`
							: `${idx * 55}ms`}
					>
						{#if isLocked}
							<span
								aria-hidden="true"
								class="lock-ring-burst pointer-events-none absolute -inset-1.5 rounded-full border-3 border-lime"
								style:animation-delay="{lockDelayMs(player.id)}ms"
							></span>
						{:else if isWinner}
							<span
								aria-hidden="true"
								class="pulse-halo pointer-events-none absolute -inset-1.5 rounded-full border-3 {isFastest
									? 'border-gold'
									: 'border-lime'}"
							></span>
						{/if}
						<PlayerAvatar
							avatar={player.avatar}
							avatarColor={player.avatarColor}
							avatarUrl={player.avatarUrl}
							name={player.name}
							size={players.length > 6 ? 'sm' : 'md'}
							ring={isLocked || isWinner}
						/>
					</div>
				{/key}

				<span
					class="max-w-24 truncate font-sans text-xs font-extrabold md:text-sm {isLocked || isWinner
						? 'text-lime'
						: isBust
							? 'text-paper/60'
							: 'text-paper/85'}"
				>
					{player.name}
				</span>
				{#if mode === 'reveal' && player.lastBonusTag}
					<span
						class="rounded-full bg-gold/20 px-2 py-0.5 font-sans text-[10px] font-black tracking-wide text-gold uppercase"
					>
						{player.lastBonusTag}
					</span>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	.avatar-think {
		animation: think-sway 2.2s ease-in-out infinite;
	}

	.think-dots {
		animation: dots-pulse 1.4s ease-in-out infinite;
	}

	.avatar-lock-jump {
		animation: lock-launch 0.52s cubic-bezier(0.18, 1.55, 0.35, 1) both;
	}

	.lock-badge {
		animation: badge-pop 0.38s cubic-bezier(0.18, 1.5, 0.35, 1) both;
	}

	.lock-ring-burst {
		animation: lock-ring 0.65s ease-out both;
	}

	.avatar-win-dance {
		animation:
			win-pop 0.42s cubic-bezier(0.16, 1.55, 0.32, 1) both,
			win-dance 0.9s ease-in-out 0.42s infinite;
	}

	.avatar-miss-settle {
		animation: miss-settle 0.48s ease-out both;
	}

	.score-float {
		animation: score-rise 0.55s cubic-bezier(0.16, 1.45, 0.3, 1) both;
	}

	.bust-badge {
		animation: badge-pop 0.32s ease-out both;
	}

	.pulse-halo {
		animation: halo-ping 1.2s ease-out infinite;
	}

	.avatar-react-pop {
		animation: react-bubble 3.1s cubic-bezier(0.18, 1.45, 0.32, 1) forwards;
	}

	@keyframes think-sway {
		0%,
		100% {
			transform: translateY(0) rotate(-2deg);
		}
		50% {
			transform: translateY(-5px) rotate(2deg);
		}
	}

	@keyframes dots-pulse {
		0%,
		100% {
			opacity: 0.45;
			transform: translateY(0);
		}
		50% {
			opacity: 1;
			transform: translateY(-3px);
		}
	}

	@keyframes lock-launch {
		0% {
			transform: translateY(10px) scale(0.84);
		}
		42% {
			transform: translateY(-22px) scale(1.24) rotate(-6deg);
		}
		74% {
			transform: translateY(-3px) scale(1.05) rotate(3deg);
		}
		100% {
			transform: translateY(-6px) scale(1.06) rotate(0deg);
		}
	}

	@keyframes lock-ring {
		0% {
			opacity: 0.95;
			transform: scale(0.92);
		}
		100% {
			opacity: 0;
			transform: scale(1.55);
		}
	}

	@keyframes badge-pop {
		0% {
			opacity: 0;
			transform: translateY(8px) scale(0.5);
		}
		70% {
			opacity: 1;
			transform: translateY(-3px) scale(1.12);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes win-pop {
		0% {
			transform: scale(0.8) translateY(8px);
		}
		60% {
			transform: scale(1.18) translateY(-16px) rotate(-4deg);
		}
		100% {
			transform: scale(1.04) translateY(0) rotate(0deg);
		}
	}

	@keyframes win-dance {
		0%,
		100% {
			transform: translateY(0) rotate(-3deg) scale(1.02);
		}
		45% {
			transform: translateY(-11px) rotate(4deg) scale(1.1);
		}
	}

	@keyframes miss-settle {
		0% {
			transform: translateY(-3px) scale(1.02);
			opacity: 1;
		}
		40% {
			transform: translateX(-5px) translateY(3px) rotate(-4deg) scale(0.96);
		}
		100% {
			transform: translateY(4px) scale(0.94);
			opacity: 0.82;
		}
	}

	@keyframes score-rise {
		0% {
			opacity: 0;
			transform: translateY(18px) scale(0.6);
		}
		65% {
			opacity: 1;
			transform: translateY(-6px) scale(1.15);
		}
		100% {
			opacity: 1;
			transform: translateY(-2px) scale(1);
		}
	}

	@keyframes halo-ping {
		0% {
			opacity: 0.9;
			transform: scale(0.95);
		}
		100% {
			opacity: 0;
			transform: scale(1.38);
		}
	}

	@keyframes react-bubble {
		0% {
			opacity: 0;
			transform: translate(-50%, 16px) scale(0.5) rotate(-8deg);
		}
		14% {
			opacity: 1;
			transform: translate(-50%, -6px) scale(1.12) rotate(4deg);
		}
		24% {
			opacity: 1;
			transform: translate(-50%, -2px) scale(1) rotate(-2deg);
		}
		78% {
			opacity: 1;
			transform: translate(-50%, -12px) scale(1) rotate(1deg);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -24px) scale(0.88) rotate(0deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.avatar-think,
		.think-dots,
		.avatar-lock-jump,
		.lock-badge,
		.lock-ring-burst,
		.avatar-win-dance,
		.avatar-miss-settle,
		.score-float,
		.bust-badge,
		.pulse-halo,
		.avatar-react-pop {
			animation: none;
		}
	}
</style>
