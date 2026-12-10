<script lang="ts">
	import { flip } from 'svelte/animate';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { GameMode, Mode, Phase, PublicPlayer } from '#lib/game/types.ts';

	let {
		players,
		phase,
		mode,
		roundMode,
		leaderId = null,
		myPlayerId = null,
		revealSlamNonce = 0,
		variant = 'sidebar'
	}: {
		players: PublicPlayer[];
		phase: Phase;
		mode: GameMode;
		roundMode?: Mode;
		leaderId?: string | null;
		myPlayerId?: string | null;
		revealSlamNonce?: number;
		variant?: 'compact' | 'sidebar';
	} = $props();

	const activeMode = $derived<Mode>(roundMode ?? (mode === 'mix' ? 'eclair' : mode));
	const inMatch = $derived(phase !== 'lobby');
	const revealing = $derived(
		phase === 'reveal' ||
			phase === 'bluff-reveal' ||
			phase === 'imposter-reveal' ||
			phase === 'scatter-reveal' ||
			phase === 'taboo'
	);

	const ranked = $derived(
		[...players].sort((a, b) =>
			inMatch ? b.gameScore - a.gameScore || b.score - a.score : b.score - a.score
		)
	);

	const compactRows = $derived.by(() => {
		const top = ranked.slice(0, 3).map((player, idx) => ({ player, rank: idx + 1 }));
		if (myPlayerId && !top.some((item) => item.player.id === myPlayerId)) {
			const myIdx = ranked.findIndex((player) => player.id === myPlayerId);
			if (myIdx >= 0) top.push({ player: ranked[myIdx], rank: myIdx + 1 });
		}
		return top;
	});

	const teamTotals = $derived.by(() => {
		if (activeMode !== 'taboo') return null;
		const aPlayers = players.filter((p) => p.team === 'a');
		const bPlayers = players.filter((p) => p.team === 'b');
		if (aPlayers.length === 0 || bPlayers.length === 0) return null;
		return {
			a: aPlayers.reduce((sum, p) => sum + (inMatch ? p.gameScore : p.score), 0),
			b: bPlayers.reduce((sum, p) => sum + (inMatch ? p.gameScore : p.score), 0)
		};
	});
</script>

{#if players.length > 0}
	{#if variant === 'compact'}
		<div class="grid gap-1.5 rounded-3xl border border-white/15 bg-white/8 p-3 text-left">
			<p class="text-[11px] font-black tracking-[0.22em] text-lime uppercase">Standings</p>
			<div class="grid gap-1.5">
				{#each compactRows as row (row.player.id)}
					{@const isMe = row.player.id === myPlayerId}
					<div
						class="flex items-center justify-between gap-2 rounded-2xl border px-2.5 py-1.5 font-sans text-xs {isMe
							? 'border-lime/55 bg-lime/12'
							: 'border-white/10 bg-ink/45'}"
					>
						<span class="flex min-w-0 items-center gap-2 font-extrabold">
							<span class="w-5 text-lime tabular-nums">#{row.rank}</span>
							<PlayerAvatar
								avatar={row.player.avatar}
								avatarColor={row.player.avatarColor}
								avatarUrl={row.player.avatarUrl}
								name={row.player.name}
								size="xs"
								ring={isMe}
							/>
							<span class="truncate">{row.player.name}{isMe ? ' (You)' : ''}</span>
							{#if row.player.streak >= 2}
								<span class="shrink-0 text-gold">🔥{row.player.streak}</span>
							{/if}
							{#if revealing && row.player.rankDelta > 0}
								<span class="shrink-0 text-lime">↑{row.player.rankDelta}</span>
							{:else if revealing && row.player.rankDelta < 0}
								<span class="shrink-0 text-hot">↓{Math.abs(row.player.rankDelta)}</span>
							{/if}
						</span>
						<span class="shrink-0 text-right font-extrabold tabular-nums">
							<span>{inMatch ? row.player.gameScore : row.player.score}</span>
							{#if revealing && row.player.lastDelta > 0}
								<span class="ml-1 text-lime">+{row.player.lastDelta}</span>
							{:else if revealing && row.player.lastDelta < 0}
								<span class="ml-1 text-hot">{row.player.lastDelta}</span>
							{/if}
						</span>
					</div>
				{/each}
			</div>
		</div>
	{:else}
		<aside
			class="grid gap-3 rounded-3xl border border-white/15 bg-white/8 p-4 text-left backdrop-blur-xs"
		>
			<div class="flex items-baseline justify-between gap-2">
				<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">Live Leaderboard</p>
				<p class="font-sans text-xs font-bold text-paper/65">{players.length} playing</p>
			</div>

			{#if teamTotals}
				<div class="grid grid-cols-2 gap-2">
					<div class="rounded-2xl border border-lime/40 bg-lime/15 px-3 py-2 text-center">
						<p class="text-[10px] font-black tracking-widest text-lime uppercase">Team A</p>
						<p class="mt-0.5 text-xl leading-none font-black tabular-nums">{teamTotals.a}</p>
					</div>
					<div class="rounded-2xl border border-hot/40 bg-hot/15 px-3 py-2 text-center">
						<p class="text-[10px] font-black tracking-widest text-hot uppercase">Team B</p>
						<p class="mt-0.5 text-xl leading-none font-black tabular-nums">{teamTotals.b}</p>
					</div>
				</div>
			{/if}

			<ol class="grid max-h-[62dvh] gap-2 overflow-y-auto pr-0.5">
				{#each ranked as player, index (player.id)}
					{@const isMe = player.id === myPlayerId}
					<li
						animate:flip={{ duration: 320 }}
						class="flex items-center gap-2.5 rounded-2xl border px-3 py-2 transition-colors {player.lockedIn
							? 'side-pop border-lime bg-lime text-ink'
							: revealing && player.lastDelta > 0
								? 'side-pop border-lime/55 bg-lime/15 text-paper'
								: revealing && player.lastDelta < 0
									? 'side-shake border-hot/55 bg-hot/15 text-paper'
									: isMe
										? 'border-lime/55 bg-white/14 text-paper'
										: player.id === leaderId
											? 'border-gold/45 bg-white/12 text-paper'
											: 'border-white/10 bg-ink/45 text-paper'}"
					>
						<span
							class="grid h-7 w-7 shrink-0 place-items-center rounded-xl text-xs font-black tabular-nums {player.lockedIn
								? 'bg-ink text-lime'
								: index === 0 && (inMatch ? player.gameScore : player.score) > 0
									? 'bg-lime text-ink'
									: 'bg-white/10 text-paper/80'}"
						>
							{index + 1}
						</span>

						<PlayerAvatar
							avatar={player.avatar}
							avatarColor={player.avatarColor}
							avatarUrl={player.avatarUrl}
							name={player.name}
							size="xs"
							ring={isMe || (player.id === leaderId && !player.lockedIn)}
						/>

						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-1">
								<p class="truncate font-sans text-sm leading-tight font-extrabold">
									{player.name}
								</p>
								{#if isMe}
									<span
										class="shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase {player.lockedIn
											? 'bg-ink/20 text-ink'
											: 'bg-lime/20 text-lime'}"
									>
										You
									</span>
								{/if}
								{#if activeMode === 'taboo' && player.team}
									<span
										class="shrink-0 rounded-md px-1 py-0.5 text-[9px] font-black uppercase {player.team ===
										'a'
											? 'bg-lime/25 text-lime'
											: 'bg-hot/25 text-hot'}"
									>
										{player.team}
									</span>
								{/if}
							</div>
							<div
								class="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-sans text-[11px] font-extrabold"
							>
								{#if player.lockedIn}
									<span class="uppercase">Locked in</span>
								{:else}
									{#if player.streak >= 2}
										<span class="text-gold">🔥 {player.streak}</span>
									{/if}
									{#if revealing && player.rankDelta > 0}
										<span class="text-lime">↑{player.rankDelta}</span>
									{:else if revealing && player.rankDelta < 0}
										<span class="text-hot">↓{Math.abs(player.rankDelta)}</span>
									{/if}
									{#if !player.connected}
										<span class="opacity-55">offline</span>
									{/if}
								{/if}
							</div>
						</div>

						<div class="shrink-0 text-right">
							<p class="text-base leading-none font-black tabular-nums">
								{player.lockedIn ? 'IN' : inMatch ? player.gameScore : player.score}
							</p>
							{#if !player.lockedIn && inMatch && player.score !== player.gameScore}
								<p
									class="mt-0.5 font-sans text-[10px] leading-none font-bold tabular-nums opacity-65"
								>
									Room {player.score}
								</p>
							{/if}
							{#if revealing && (player.lastDelta !== 0 || player.lastWagered)}
								{#key `sd-${revealSlamNonce}-${player.lastDelta}`}
									<p
										class="side-delta mt-0.5 font-sans text-[11px] leading-none font-extrabold tabular-nums {player.lastDelta >
										0
											? 'text-lime'
											: 'text-hot'}"
									>
										{#if player.lastDelta > 0}
											+{player.lastDelta}{player.lastWagered ? ' 2X' : ''}
										{:else if player.lastDelta < 0}
											{player.lastDelta}{player.lastWagered ? ' BUST' : ''}
										{:else if player.lastWagered}
											BUST
										{/if}
									</p>
								{/key}
							{/if}
						</div>
					</li>
				{/each}
			</ol>
		</aside>
	{/if}
{/if}

<style>
	.side-pop {
		animation: side-row-pop 0.42s cubic-bezier(0.18, 1.5, 0.35, 1) both;
	}

	.side-shake {
		animation: side-row-shake 0.45s ease-in-out both;
	}

	.side-delta {
		animation: side-delta-pop 0.42s cubic-bezier(0.16, 1.55, 0.32, 1) both;
	}

	@keyframes side-row-pop {
		0% {
			transform: scale(0.94);
		}
		55% {
			transform: scale(1.04);
		}
		100% {
			transform: scale(1);
		}
	}

	@keyframes side-row-shake {
		0%,
		100% {
			transform: translateX(0);
		}
		25% {
			transform: translateX(-6px);
		}
		50% {
			transform: translateX(6px);
		}
		75% {
			transform: translateX(-3px);
		}
	}

	@keyframes side-delta-pop {
		0% {
			opacity: 0;
			transform: translateY(5px) scale(0.7);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.side-pop,
		.side-shake,
		.side-delta {
			animation: none;
		}
	}
</style>
