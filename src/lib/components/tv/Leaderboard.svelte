<script lang="ts">
	import { flip } from 'svelte/animate';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { GameMode, Mode, Phase, PublicPlayer } from '#lib/game/types.ts';

	let {
		players,
		mode,
		roundMode,
		phase,
		leaderId = null,
		playerQr = '',
		roomCode = ''
	}: {
		players: PublicPlayer[];
		mode: GameMode;
		roundMode?: Mode;
		phase: Phase;
		leaderId?: string | null;
		playerQr?: string;
		roomCode?: string;
	} = $props();

	const activeMode = $derived<Mode>(roundMode ?? (mode === 'mix' ? 'eclair' : mode));
	const ranked = $derived([...players].sort((a, b) => b.score - a.score));
	const revealing = $derived(phase === 'reveal' || phase === 'bluff-reveal' || phase === 'taboo');

	const teamTotals = $derived.by(() => {
		if (activeMode !== 'taboo') return null;
		const aPlayers = players.filter((p) => p.team === 'a');
		const bPlayers = players.filter((p) => p.team === 'b');
		if (aPlayers.length === 0 || bPlayers.length === 0) return null;
		return {
			a: aPlayers.reduce((sum, p) => sum + p.score, 0),
			b: bPlayers.reduce((sum, p) => sum + p.score, 0)
		};
	});

	function rankBadgeClass(index: number, score: number): string {
		if (score <= 0) return 'bg-white/10 text-paper/65';
		if (index === 0) return 'bg-lime text-ink';
		if (index === 1) return 'bg-paper text-ink';
		if (index === 2) return 'bg-gold text-ink';
		return 'bg-white/10 text-paper/75';
	}
</script>

<aside
	class="flex h-full min-h-0 flex-col justify-between gap-3 overflow-hidden border-t border-white/10 bg-ink/90 p-4 lg:border-t-0 lg:border-l lg:px-5 lg:py-4"
>
	<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
		<div class="flex shrink-0 items-baseline justify-between gap-2">
			<p class="text-xs font-black tracking-[0.28em] text-lime uppercase xl:text-sm">Leaderboard</p>
			<p class="font-sans text-xs font-bold text-paper/70 xl:text-sm">{players.length} playing</p>
		</div>

		{#if teamTotals}
			<div class="grid shrink-0 grid-cols-2 gap-2.5">
				<div class="rounded-2xl border border-lime/40 bg-lime/15 px-3 py-2 text-center">
					<p class="text-[11px] font-black tracking-widest text-lime uppercase">Team A</p>
					<p class="mt-0.5 text-2xl leading-none font-black tabular-nums xl:text-3xl">
						{teamTotals.a}
					</p>
				</div>
				<div class="rounded-2xl border border-hot/40 bg-hot/15 px-3 py-2 text-center">
					<p class="text-[11px] font-black tracking-widest text-hot uppercase">Team B</p>
					<p class="mt-0.5 text-2xl leading-none font-black tabular-nums xl:text-3xl">
						{teamTotals.b}
					</p>
				</div>
			</div>
		{/if}

		<ol class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
			{#each ranked as player, index (player.id)}
				<li
					animate:flip={{ duration: 350 }}
					class="flex shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 transition-colors xl:gap-3 xl:px-3.5 xl:py-2.5 {player.lockedIn
						? 'border-lime bg-lime text-ink'
						: player.id === leaderId
							? 'border-lime/55 bg-white/15 text-paper'
							: 'border-white/10 bg-white/8 text-paper'}"
				>
					<span
						class="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-base font-black tabular-nums xl:h-9 xl:w-9 xl:text-lg {player.lockedIn
							? 'bg-ink text-lime'
							: rankBadgeClass(index, player.score)}"
					>
						{index + 1}
					</span>

					<PlayerAvatar
						avatar={player.avatar}
						avatarColor={player.avatarColor}
						avatarUrl={player.avatarUrl}
						name={player.name}
						size="sm"
						ring={player.id === leaderId && !player.lockedIn}
					/>

					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<p class="truncate font-sans text-lg leading-tight font-extrabold xl:text-xl">
								{player.name}
							</p>
							{#if activeMode === 'taboo' && player.team}
								<span
									class="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-black uppercase {player.team ===
									'a'
										? 'bg-lime/25 text-lime'
										: 'bg-hot/25 text-hot'}"
								>
									{player.team}
								</span>
							{/if}
						</div>
						<div
							class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-sans text-xs font-extrabold xl:text-sm"
						>
							{#if player.lockedIn}
								<span class="tracking-wide uppercase">Locked in</span>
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
						<p class="text-xl leading-none font-black tabular-nums xl:text-2xl">
							{player.lockedIn ? 'IN' : player.score}
						</p>
						{#if revealing && (player.lastDelta !== 0 || player.lastWagered)}
							<p
								class="mt-0.5 font-sans text-xs leading-none font-extrabold tabular-nums xl:text-sm {player.lastDelta >
								0
									? 'text-lime'
									: 'text-hot'}"
							>
								{#if player.lastDelta > 0}
									+{player.lastDelta}{player.lastWagered ? ' · 2X' : ''}
								{:else if player.lastDelta < 0}
									{player.lastDelta}{player.lastWagered ? ' · BUST' : ''}
								{:else if player.lastWagered}
									BUST
								{/if}
							</p>
						{/if}
					</div>
				</li>
			{/each}
		</ol>
	</div>

	{#if playerQr && roomCode}
		<div class="hidden shrink-0 items-center gap-3 rounded-2xl bg-paper/95 p-2.5 text-ink lg:flex">
			<img
				src={playerQr}
				alt="QR code to join the room"
				class="h-20 w-20 shrink-0 rounded-xl xl:h-22 xl:w-22"
			/>
			<div class="min-w-0">
				<p class="text-[11px] font-black tracking-widest uppercase opacity-65">Join room</p>
				<p class="text-3xl leading-none font-black tracking-wider xl:text-4xl">{roomCode}</p>
				<p class="mt-0.5 font-sans text-xs font-bold opacity-75">Scan to play along</p>
			</div>
		</div>
	{/if}
</aside>
