<script lang="ts">
	import { flip } from 'svelte/animate';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { PublicPlayer, Snapshot } from '#lib/game/types.ts';

	let {
		players,
		mode,
		myPlayerId = null,
		leaderId = null,
		fastestPlayerId = null,
		revealSlamNonce = 0,
		newlyLockedIds = [],
		newlyJoinedIds = [],
		reactions = []
	}: {
		players: PublicPlayer[];
		mode: 'waiting' | 'reveal' | 'lobby';
		myPlayerId?: string | null;
		leaderId?: string | null;
		fastestPlayerId?: string | null;
		revealSlamNonce?: number;
		newlyLockedIds?: string[];
		newlyJoinedIds?: string[];
		reactions?: Snapshot['reactions'];
	} = $props();

	const latestReactionByPlayer = $derived(
		new Map(reactions.map((reaction) => [reaction.playerId, reaction]))
	);
	const newlyJoinedSet = $derived(new Set(newlyJoinedIds));
	const lockedCount = $derived(players.filter((player) => player.lockedIn).length);
	const lockRatio = $derived(
		players.length > 0 ? Math.max(0, Math.min(1, lockedCount / players.length)) : 0
	);

	function lockDelayMs(playerId: string): number {
		const idx = newlyLockedIds.indexOf(playerId);
		return idx >= 0 ? idx * 75 : 0;
	}
</script>

{#if players.length > 0}
	<div
		class="rounded-3xl border border-white/15 bg-white/8 px-3 pt-3 pb-3 text-left backdrop-blur-xs"
	>
		{#if mode === 'waiting'}
			<div class="mb-1.5 flex items-center justify-between gap-2 px-1">
				<p class="text-[11px] font-black tracking-[0.22em] text-lime uppercase">
					Room Check-In · {lockedCount}/{players.length} Locked
				</p>
				<div class="h-1.5 w-20 overflow-hidden rounded-full bg-white/10">
					<div
						class="h-full origin-left rounded-full bg-lime transition-transform duration-300"
						style:transform="scaleX({lockRatio})"
					></div>
				</div>
			</div>
		{:else if mode === 'lobby'}
			<div class="mb-1 flex items-center justify-between gap-2 px-1">
				<p class="text-[11px] font-black tracking-[0.22em] text-lime uppercase">
					In Room ({players.length})
				</p>
				<p class="font-sans text-[11px] font-bold text-paper/60">Live cast</p>
			</div>
		{:else}
			<div class="mb-1 flex items-center justify-between gap-2 px-1">
				<p class="text-[11px] font-black tracking-[0.22em] text-lime uppercase">Round Results</p>
				<p class="font-sans text-[11px] font-bold text-paper/60">
					{players.filter((p) => p.lastDelta > 0).length}/{players.length} scored
				</p>
			</div>
		{/if}

		<div class="flex flex-wrap items-end justify-center gap-x-3 gap-y-2 pt-9 pb-0.5 sm:gap-x-4">
			{#each players as player, idx (player.id)}
				{@const isMe = player.id === myPlayerId}
				{@const isLeader = player.id === leaderId}
				{@const isLocked = mode === 'waiting' && player.lockedIn}
				{@const isWinner = mode === 'reveal' && player.lastDelta > 0}
				{@const isFastest = mode === 'reveal' && fastestPlayerId === player.id}
				{@const isBust = mode === 'reveal' && player.lastDelta <= 0}
				{@const isFresh = mode === 'lobby' && newlyJoinedSet.has(player.id)}
				{@const anchoredReaction = latestReactionByPlayer.get(player.id)}
				{@const animKey =
					mode === 'waiting'
						? `pw-${player.lockedIn}`
						: mode === 'reveal'
							? `pr-${revealSlamNonce}`
							: `pl-${isFresh}`}
				<div
					animate:flip={{ duration: 300 }}
					class="relative flex w-14 flex-col items-center gap-0.5 pt-5"
				>
					{#if anchoredReaction}
						{#key anchoredReaction.id}
							<span
								class="cast-react-pop pointer-events-none absolute -top-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-lime/80 bg-ink/95 px-2 py-0.5 whitespace-nowrap shadow-xl"
							>
								<span class="text-lg leading-none">{anchoredReaction.emoji}</span>
								{#if anchoredReaction.label}
									<span class="font-sans text-[10px] font-black text-lime uppercase">
										{anchoredReaction.label}
									</span>
								{/if}
							</span>
						{/key}
					{/if}

					{#key animKey}
						{#if mode === 'waiting'}
							{#if isLocked}
								<span
									class="cast-badge-pop absolute top-0 rounded-full bg-lime px-1.5 py-0.5 text-[10px] font-black text-ink uppercase shadow-md"
									style:animation-delay="{lockDelayMs(player.id)}ms"
								>
									✓
								</span>
							{:else}
								<span
									class="cast-dots absolute top-0.5 rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-black tracking-widest text-paper/65"
								>
									•••
								</span>
							{/if}
						{:else if mode === 'reveal'}
							{#if isWinner}
								<span
									class="cast-score-rise absolute -top-0.5 rounded-full px-1.5 py-0.5 font-sans text-[10px] font-black whitespace-nowrap uppercase shadow-md {isFastest
										? 'bg-gold text-ink'
										: 'bg-lime text-ink'}"
									style:animation-delay="{idx * 50}ms"
								>
									{isFastest ? '⚡' : ''}+{player.lastDelta}
								</span>
							{:else if isBust}
								<span
									class="cast-badge-pop absolute top-0 rounded-full bg-hot/90 px-1.5 py-0.5 font-sans text-[10px] font-black text-white uppercase shadow-md"
									style:animation-delay="{idx * 40}ms"
								>
									{player.lastWagered ? 'BUST' : '✗'}
								</span>
							{/if}
						{:else if isLeader && player.score > 0}
							<span aria-hidden="true" class="absolute -top-0.5 text-sm leading-none select-none">
								👑
							</span>
						{/if}

						<div
							class="relative rounded-full p-0.5 {isLocked
								? 'cast-lock-hop'
								: mode === 'waiting'
									? 'cast-think'
									: isWinner
										? 'cast-win-hop'
										: isBust
											? 'cast-miss-settle'
											: isFresh
												? 'cast-join-pop'
												: ''}"
							style:animation-delay={mode === 'waiting'
								? `${isLocked ? lockDelayMs(player.id) : idx * 90}ms`
								: `${idx * 50}ms`}
						>
							{#if isLocked}
								<span
									aria-hidden="true"
									class="cast-ring-burst pointer-events-none absolute -inset-1 rounded-full border-2 border-lime"
									style:animation-delay="{lockDelayMs(player.id)}ms"
								></span>
							{:else if isWinner}
								<span
									aria-hidden="true"
									class="cast-halo pointer-events-none absolute -inset-1 rounded-full border-2 {isFastest
										? 'border-gold'
										: 'border-lime'}"
								></span>
							{/if}
							<PlayerAvatar
								avatar={player.avatar}
								avatarColor={player.avatarColor}
								avatarUrl={player.avatarUrl}
								name={player.name}
								size="xs"
								ring={isMe || isLocked || isWinner || isFresh}
							/>
						</div>
					{/key}

					<span
						class="w-full truncate text-center font-sans text-[11px] leading-tight font-extrabold {isMe
							? 'text-lime'
							: isLocked || isWinner
								? 'text-paper'
								: isBust
									? 'text-paper/55'
									: 'text-paper/80'}"
					>
						{isMe ? 'You' : player.name}
					</span>
					{#if mode === 'lobby' && player.score > 0}
						<span class="font-sans text-[10px] leading-none font-bold text-gold tabular-nums">
							{player.score}
						</span>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/if}

<style>
	.cast-think {
		animation: cast-sway 2.2s ease-in-out infinite;
	}

	.cast-dots {
		animation: cast-dot-pulse 1.4s ease-in-out infinite;
	}

	.cast-lock-hop {
		animation: cast-hop 0.48s cubic-bezier(0.18, 1.55, 0.35, 1) both;
	}

	.cast-ring-burst {
		animation: cast-ring 0.6s ease-out both;
	}

	.cast-win-hop {
		animation:
			cast-win-pop 0.42s cubic-bezier(0.16, 1.55, 0.32, 1) both,
			cast-win-bob 0.9s ease-in-out 0.42s infinite;
	}

	.cast-miss-settle {
		animation: cast-miss 0.42s ease-out both;
	}

	.cast-join-pop {
		animation: cast-hop 0.45s cubic-bezier(0.18, 1.5, 0.32, 1) both;
	}

	.cast-badge-pop {
		animation: cast-badge 0.34s cubic-bezier(0.18, 1.5, 0.35, 1) both;
	}

	.cast-score-rise {
		animation: cast-score 0.5s cubic-bezier(0.16, 1.45, 0.3, 1) both;
	}

	.cast-halo {
		animation: cast-ring 1.2s ease-out infinite;
	}

	.cast-react-pop {
		animation: cast-react 3s cubic-bezier(0.18, 1.45, 0.32, 1) forwards;
	}

	@keyframes cast-sway {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-3px);
		}
	}

	@keyframes cast-dot-pulse {
		0%,
		100% {
			opacity: 0.45;
		}
		50% {
			opacity: 1;
		}
	}

	@keyframes cast-hop {
		0% {
			transform: translateY(6px) scale(0.85);
		}
		48% {
			transform: translateY(-12px) scale(1.18) rotate(-5deg);
		}
		100% {
			transform: translateY(-3px) scale(1.04) rotate(0deg);
		}
	}

	@keyframes cast-ring {
		0% {
			opacity: 0.9;
			transform: scale(0.95);
		}
		100% {
			opacity: 0;
			transform: scale(1.48);
		}
	}

	@keyframes cast-win-pop {
		0% {
			transform: scale(0.8) translateY(6px);
		}
		60% {
			transform: scale(1.16) translateY(-10px);
		}
		100% {
			transform: scale(1.04) translateY(0);
		}
	}

	@keyframes cast-win-bob {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-6px);
		}
	}

	@keyframes cast-miss {
		0% {
			opacity: 1;
			transform: translateY(0);
		}
		100% {
			opacity: 0.78;
			transform: translateY(3px) scale(0.94);
		}
	}

	@keyframes cast-badge {
		0% {
			opacity: 0;
			transform: translateY(6px) scale(0.5);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes cast-score {
		0% {
			opacity: 0;
			transform: translateY(12px) scale(0.6);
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

	@keyframes cast-react {
		0% {
			opacity: 0;
			transform: translate(-50%, 10px) scale(0.55) rotate(-6deg);
		}
		15% {
			opacity: 1;
			transform: translate(-50%, -4px) scale(1.1) rotate(3deg);
		}
		26% {
			opacity: 1;
			transform: translate(-50%, -1px) scale(1) rotate(-1deg);
		}
		78% {
			opacity: 1;
			transform: translate(-50%, -8px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -18px) scale(0.88);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cast-think,
		.cast-dots,
		.cast-lock-hop,
		.cast-ring-burst,
		.cast-win-hop,
		.cast-miss-settle,
		.cast-join-pop,
		.cast-badge-pop,
		.cast-score-rise,
		.cast-halo,
		.cast-react-pop {
			animation: none;
		}
	}
</style>
