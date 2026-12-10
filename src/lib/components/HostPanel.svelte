<script lang="ts">
	import { onMount } from 'svelte';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import { CATEGORY_CATALOG, defaultRounds, defaultSeconds } from '#lib/game/settings.ts';
	import type {
		CategoryInfo,
		GameMode,
		GameSettings,
		Mode,
		Phase,
		PublicDeck,
		PublicPlayer,
		ScatterView
	} from '#lib/game/types.ts';

	let {
		settings,
		players,
		phase,
		startBlock,
		endsAt = null,
		autoAdvanceAt = null,
		autoAdvancePaused = false,
		paused = false,
		round = 1,
		rounds = 1,
		roundMode = 'eclair',
		isFinalRound = false,
		scatter = null,
		onchange,
		onaction
	}: {
		settings: GameSettings;
		players: PublicPlayer[];
		phase: Phase;
		startBlock: string | null;
		endsAt?: number | null;
		autoAdvanceAt?: number | null;
		autoAdvancePaused?: boolean;
		paused?: boolean;
		round?: number;
		rounds?: number;
		roundMode?: Mode;
		isFinalRound?: boolean;
		scatter?: ScatterView | null;
		onchange: (settings: GameSettings) => void;
		onaction: (type: string, extra?: Record<string, unknown>) => void;
	} = $props();

	let now = $state(Date.now());
	let confirmRemove = $state<string | null>(null);
	let confirmReset = $state(false);
	let decks = $state.raw<PublicDeck[]>([]);
	let categories = $state.raw<CategoryInfo[]>([...CATEGORY_CATALOG]);
	let totalApproved = $state<Record<Mode, number>>({
		eclair: 0,
		phrase: 0,
		bluff: 0,
		taboo: 0,
		imposter: 0,
		scattergories: 0
	});
	let aiConfigured = $state(true);

	const modes: { id: Mode; label: string; hint: string }[] = [
		{ id: 'eclair', label: 'Éclair', hint: 'Speed picks' },
		{ id: 'phrase', label: 'Phrase', hint: 'Word tiles' },
		{ id: 'bluff', label: 'Bluff', hint: 'Fake meanings' },
		{ id: 'taboo', label: 'Interdit', hint: 'Team clues' },
		{ id: 'imposter', label: 'Imposteur', hint: 'Secret word & clues' },
		{ id: 'scattergories', label: 'Petit Bac', hint: 'Letter categories' }
	];

	function countForMode(counts: Record<Mode, number>, mode: GameMode): number {
		if (mode === 'mix') return counts.eclair + counts.phrase + counts.bluff;
		return counts[mode];
	}

	function modeLabel(mode: GameMode): string {
		if (mode === 'mix') return 'Soirée Mix';
		if (mode === 'phrase') return 'La Phrase';
		if (mode === 'bluff') return 'Le Bluff';
		if (mode === 'taboo') return 'Interdit';
		if (mode === 'imposter') return 'L’Imposteur';
		if (mode === 'scattergories') return 'Le Petit Bac';
		return 'Éclair';
	}

	const setup = $derived(phase === 'lobby' || phase === 'results');
	const revealing = $derived(
		phase === 'reveal' ||
			phase === 'bluff-reveal' ||
			phase === 'imposter-reveal' ||
			phase === 'scatter-reveal'
	);
	const awaitingAnswers = $derived(
		phase === 'question' ||
			phase === 'bluff-write' ||
			phase === 'bluff-vote' ||
			phase === 'imposter-clue' ||
			phase === 'imposter-vote' ||
			phase === 'scatter-write'
	);
	const left = $derived(endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null);
	const autoLeft = $derived(
		autoAdvanceAt ? Math.max(0, Math.ceil((autoAdvanceAt - now) / 1000)) : null
	);
	const readyCount = $derived(players.filter((player) => player.lockedIn).length);
	const onlineCount = $derived(players.filter((player) => player.connected).length);
	const canExtendTimer = $derived(
		left !== null ||
			(paused && (awaitingAnswers || phase === 'taboo')) ||
			(revealing && settings.autoAdvance)
	);
	const deckSelectValue = $derived(
		settings.ai ? 'ai' : settings.deckId ? `deck:${settings.deckId}` : 'all'
	);
	const selectedDeck = $derived(
		settings.deckId ? (decks.find((deck) => deck.id === settings.deckId) ?? null) : null
	);
	const selectedDeckEmpty = $derived(
		Boolean(!settings.ai && selectedDeck && countForMode(selectedDeck.counts, settings.mode) === 0)
	);
	const scoringSummary = $derived.by(() => {
		if (settings.mode === 'taboo') {
			return `+${settings.tabooWord} / −${settings.tabooPenalty} pts${settings.streaks ? ' · Streaks' : ''}`;
		}
		if (settings.mode === 'bluff') {
			return `Truth +${settings.bluffTruth} · Fool +${settings.bluffFool} · Vote ${settings.voteSeconds}s`;
		}
		if (settings.mode === 'imposter') {
			return `Catch +${settings.imposterCatch} · Escape +${settings.imposterEscape} · Vote ${settings.voteSeconds}s`;
		}
		if (settings.mode === 'scattergories') {
			return `Unique +${settings.scatterUnique} · Sheet +200 · AI Judge`;
		}
		const extras = [
			`${settings.basePoints} pts`,
			settings.speedBonus ? 'Speed' : 'Flat',
			settings.streaks ? 'Streaks' : null,
			settings.pronunciation ? 'Mic +250' : null
		].filter(Boolean);
		return extras.join(' · ');
	});
	const topicsSummary = $derived(
		settings.categories.length === 0
			? 'All Topics'
			: `${settings.categories.length} topic${settings.categories.length === 1 ? '' : 's'}`
	);
	const voiceLabel = $derived(
		settings.voice === 'fr-CA' ? 'fr-CA' : settings.voice === 'fr-FR' ? 'fr-FR' : 'Silent'
	);

	async function loadDecks() {
		try {
			const res = await fetch('/api/decks');
			if (!res.ok) return;
			const body = (await res.json()) as {
				decks?: PublicDeck[];
				categories?: CategoryInfo[];
				totalApproved?: Record<Mode, number>;
				aiConfigured?: boolean;
			};
			if (body.decks) decks = body.decks;
			if (body.categories && body.categories.length > 0) categories = body.categories;
			if (body.totalApproved) totalApproved = body.totalApproved;
			if (typeof body.aiConfigured === 'boolean') aiConfigured = body.aiConfigured;
		} catch {
			// Non-fatal: fallback options still work.
		}
	}

	onMount(() => {
		void loadDecks();
		const timer = setInterval(() => {
			if (endsAt !== null || autoAdvanceAt !== null) {
				now = Date.now();
			}
		}, 250);
		return () => clearInterval(timer);
	});

	function selectDeckOption(value: string) {
		if (value === 'ai') {
			update({ ai: true, deckId: null });
		} else if (value === 'all') {
			update({ ai: false, deckId: null });
		} else if (value.startsWith('deck:')) {
			const id = Number(value.slice(5));
			update({ ai: false, deckId: Number.isSafeInteger(id) && id > 0 ? id : null });
		}
	}

	function update(patch: Partial<GameSettings>) {
		const next = { ...settings, ...patch };
		if (patch.mode) {
			next.rounds = defaultRounds(patch.mode);
			next.seconds = defaultSeconds(patch.mode);
		}
		onchange(next);
	}

	function stepNumber(
		key:
			| 'rounds'
			| 'seconds'
			| 'voteSeconds'
			| 'basePoints'
			| 'speedFloor'
			| 'bluffTruth'
			| 'bluffFool'
			| 'tabooWord'
			| 'tabooPenalty'
			| 'imposterCatch'
			| 'imposterEscape'
			| 'scatterUnique',
		delta: number,
		min: number,
		max: number
	) {
		update({ [key]: Math.min(max, Math.max(min, settings[key] + delta)) });
	}

	function toggleCategory(slug: string) {
		const has = settings.categories.includes(slug);
		const next = has
			? settings.categories.filter((item) => item !== slug)
			: [...settings.categories, slug];
		update({ categories: next });
	}
</script>

<div class="grid gap-3.5 pb-6 text-left sm:gap-4">
	{#if !setup}
		<section class="rounded-[1.75rem] border border-white/10 bg-white/10 px-4 py-4 sm:px-5 sm:py-5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">
						{settings.mode === 'mix' ? `Mix · ${modeLabel(roundMode)}` : modeLabel(settings.mode)} · {phase ===
						'intro'
							? 'Rules'
							: `${round}/${rounds}`}
					</p>
					{#if isFinalRound}
						<span
							class="rounded-full bg-gold px-2.5 py-0.5 text-[11px] font-black tracking-wider text-ink uppercase"
						>
							2x Finale
						</span>
					{/if}
				</div>

				{#if settings.mode !== 'taboo'}
					<button
						type="button"
						aria-pressed={settings.autoAdvance}
						class="rounded-full border px-3 py-1 font-sans text-xs font-extrabold uppercase transition active:scale-95 {settings.autoAdvance
							? 'border-lime/60 bg-lime/20 text-lime'
							: 'border-white/20 bg-white/10 text-paper/75'}"
						onclick={() => update({ autoAdvance: !settings.autoAdvance })}
					>
						Auto-Next: {settings.autoAdvance ? 'On' : 'Off'}
					</button>
				{/if}
			</div>

			<p
				class="mt-1.5 text-6xl leading-none font-black tabular-nums sm:text-7xl {left !== null &&
				left <= 5
					? 'text-hot'
					: ''}"
			>
				{phase === 'intro'
					? 'Rules'
					: paused
						? 'Paused'
						: left !== null
							? `${left}s`
							: revealing
								? autoLeft !== null
									? `${autoLeft}s`
									: 'Reveal'
								: phase}
			</p>

			<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
				<p class="font-sans text-sm font-bold text-paper/85 sm:text-base">
					{#if phase === 'intro'}
						Everyone ready with the rules — tap Start Round 1 when set
					{:else if revealing && autoAdvancePaused}
						{paused ? 'Auto-next paused' : 'Waiting for mic pronunciation bonus…'}
					{:else if revealing && autoLeft !== null}
						Auto-advancing to next round in {autoLeft}s
					{:else if revealing}
						Manual pacing — tap Next when ready
					{:else}
						{readyCount} of {players.length} locked in
					{/if}
				</p>
				<span
					class="rounded-full px-2.5 py-0.5 font-sans text-xs font-extrabold {onlineCount ===
					players.length
						? 'bg-lime/15 text-lime'
						: 'bg-gold/15 text-gold'}"
				>
					● {onlineCount}/{players.length} live
				</span>
			</div>

			{#if awaitingAnswers && players.length > 0}
				<div class="mt-3 flex flex-wrap gap-1.5 border-t border-white/10 pt-3">
					{#each players as player (player.id)}
						<span
							class="flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-1 font-sans text-xs font-extrabold {player.lockedIn
								? 'bg-lime text-ink'
								: player.connected
									? 'bg-white/10 text-paper/85'
									: 'bg-white/5 text-paper/45'}"
						>
							<PlayerAvatar
								avatar={player.avatar}
								avatarColor={player.avatarColor}
								avatarUrl={player.avatarUrl}
								name={player.name}
								size="xs"
							/>
							<span
								class="h-2 w-2 rounded-full {player.connected ? 'bg-emerald-400' : 'bg-paper/35'}"
								title={player.connected ? 'Live' : 'Offline'}
							></span>
							{player.name}
							<span class="opacity-80">{player.lockedIn ? '✓' : '…'}</span>
						</span>
					{/each}
				</div>
			{/if}
		</section>

		{#if phase === 'intro'}
			<button
				type="button"
				class="rounded-[1.75rem] bg-lime py-5 text-2xl font-black text-ink uppercase transition active:scale-[0.98] sm:py-6 sm:text-3xl"
				onclick={() => onaction('next')}
			>
				Start Round 1
			</button>
		{:else if phase === 'scatter-judging'}
			<p
				class="rounded-[1.75rem] bg-gold/20 py-5 text-center text-xl font-black text-gold uppercase"
			>
				Judging French answers…
			</p>
		{:else if revealing}
			<button
				type="button"
				class="rounded-[1.75rem] bg-lime py-5 text-2xl font-black text-ink uppercase transition active:scale-[0.98] sm:py-6 sm:text-3xl"
				onclick={() => onaction('next')}
			>
				{round >= rounds && settings.mode !== 'taboo' ? 'Show Final Podium' : 'Next Round'}
			</button>
			{#if phase === 'scatter-reveal' && scatter?.categories}
				<section class="grid gap-2.5 rounded-3xl border border-white/15 bg-white/8 p-3.5">
					<div class="flex items-center justify-between gap-2">
						<p class="text-xs font-black tracking-[0.22em] text-lime uppercase">
							Host Override · Letter {scatter.letter}
						</p>
						<span class="font-sans text-[11px] font-bold text-paper/65">Tap answer to flip</span>
					</div>
					{#each scatter.categories as cat (cat.index)}
						{@const nonBlank = cat.answers.filter((a) => a.raw.trim())}
						{#if nonBlank.length > 0}
							<div class="grid gap-1.5">
								<p class="font-sans text-[11px] font-extrabold text-gold uppercase">
									{cat.index + 1}. {cat.prompt}
								</p>
								<div class="flex flex-wrap gap-1.5">
									{#each nonBlank as ans (ans.playerId)}
										<button
											type="button"
											class="rounded-xl border px-2.5 py-1.5 font-sans text-xs font-extrabold transition active:scale-95 {ans.valid
												? 'border-lime/55 bg-lime/15 text-lime'
												: 'border-hot/55 bg-hot/15 text-hot'}"
											onclick={() =>
												onaction('scatter-override', {
													playerId: ans.playerId,
													categoryIndex: cat.index,
													valid: !ans.valid
												})}
										>
											{ans.valid ? '✓' : '✗'}
											{ans.playerName}: {ans.raw}
										</button>
									{/each}
								</div>
							</div>
						{/if}
					{/each}
				</section>
			{/if}
		{:else if phase === 'writing'}
			<button
				type="button"
				class="rounded-[1.75rem] bg-lime py-5 text-xl font-black text-ink uppercase transition active:scale-[0.98] sm:py-6 sm:text-2xl"
				onclick={() => onaction('skip-writing')}
			>
				Play the house deck
			</button>
		{:else}
			<button
				type="button"
				class="rounded-[1.75rem] bg-lime py-5 text-2xl font-black text-ink uppercase transition active:scale-[0.98] sm:py-6 sm:text-3xl"
				onclick={() => onaction('next')}
			>
				Reveal now
			</button>
		{/if}

		{#if phase === 'intro'}
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					class="rounded-2xl bg-white/10 px-3 py-3.5 text-base font-black transition active:scale-[0.98] sm:py-4"
					onclick={() => onaction('replay')}
				>
					Replay rules
				</button>
				<button
					type="button"
					class="rounded-2xl bg-white/10 px-3 py-3.5 text-base font-black transition active:scale-[0.98] sm:py-4"
					onclick={() => onaction('end')}
				>
					Back to lobby
				</button>
			</div>
		{:else}
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					class="rounded-2xl px-3 py-3.5 text-base font-black transition active:scale-[0.98] sm:py-4 {paused
						? 'bg-gold text-ink'
						: 'bg-white/10 text-paper'}"
					onclick={() => onaction('pause')}
				>
					{paused ? 'Resume' : 'Pause'}
				</button>
				{#if canExtendTimer}
					<div class="grid grid-cols-2 gap-1.5">
						<button
							type="button"
							class="rounded-2xl bg-lime/20 px-2 py-3.5 text-base font-black text-lime transition active:scale-[0.98] sm:py-4"
							onclick={() => onaction('extend-timer', { seconds: 15 })}
						>
							+15s
						</button>
						<button
							type="button"
							class="rounded-2xl bg-lime/20 px-2 py-3.5 text-base font-black text-lime transition active:scale-[0.98] sm:py-4"
							onclick={() => onaction('extend-timer', { seconds: 30 })}
						>
							+30s
						</button>
					</div>
				{/if}
				<button
					type="button"
					class="rounded-2xl bg-white/10 px-3 py-3.5 text-base font-black transition active:scale-[0.98] sm:py-4"
					onclick={() => onaction('replay')}
				>
					Say it again
				</button>
				<button
					type="button"
					class="rounded-2xl bg-white/10 px-3 py-3.5 text-base font-black text-gold transition active:scale-[0.98] sm:py-4"
					onclick={() => onaction('replay-slow')}
				>
					Say slowly (0.75x)
				</button>
				{#if settings.mode === 'taboo'}
					<button
						type="button"
						class="rounded-2xl bg-hot px-3 py-3.5 text-base font-black transition active:scale-[0.98] sm:py-4"
						onclick={() => onaction('taboo')}
					>
						Buzz
					</button>
				{/if}
				<button
					type="button"
					class="rounded-2xl bg-white/10 px-3 py-3.5 text-base font-black text-hot transition active:scale-[0.98] sm:py-4"
					onclick={() => onaction('end')}
				>
					End game
				</button>
			</div>
		{/if}
	{:else}
		{#if phase === 'results'}
			<section class="grid gap-3 rounded-[1.75rem] border border-lime/50 bg-lime/15 px-4 py-4">
				<div class="flex items-center justify-between gap-2">
					<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">
						Final Podium Live on TV
					</p>
					<span class="rounded-full bg-ink/50 px-2.5 py-0.5 font-sans text-xs font-bold text-paper">
						{players.length} players
					</span>
				</div>
				<div class="grid grid-cols-2 gap-2">
					<button
						type="button"
						disabled={Boolean(startBlock)}
						class="rounded-2xl bg-lime py-3.5 text-lg font-black text-ink uppercase transition active:scale-[0.98] disabled:opacity-40"
						onclick={() => onaction('start')}
					>
						Play Again
					</button>
					<button
						type="button"
						class="rounded-2xl bg-white/15 py-3.5 text-base font-black text-paper uppercase transition active:scale-[0.98]"
						onclick={() => onaction('next')}
					>
						Back to Lobby
					</button>
				</div>
			</section>
		{/if}
		<div class="grid gap-2">
			<p class="px-1 text-xs font-black tracking-[0.28em] text-lime uppercase">
				1. Choose Game Mode
			</p>
			<button
				type="button"
				aria-pressed={settings.mode === 'mix'}
				class="flex items-center justify-between gap-3 rounded-3xl border-4 px-4 py-3.5 text-left transition active:scale-[0.98] {settings.mode ===
				'mix'
					? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
					: 'border-gold/35 bg-gold/15 text-paper'}"
				onclick={() => update({ mode: 'mix' })}
			>
				<div>
					<span class="block text-xl font-black sm:text-2xl">
						{settings.mode === 'mix' ? '✓ ' : ''}Soirée Mix
					</span>
					<span class="font-sans text-xs font-bold opacity-85 sm:text-sm">
						Party medley · Rotates Éclair, Phrase &amp; Bluff
					</span>
				</div>
				<span
					class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black tracking-wider uppercase {settings.mode ===
					'mix'
						? 'bg-ink text-lime'
						: 'bg-gold text-ink'}"
				>
					Medley
				</span>
			</button>

			<div class="grid grid-cols-2 gap-2">
				{#each modes as mode (mode.id)}
					<button
						type="button"
						aria-pressed={settings.mode === mode.id}
						class="min-w-0 rounded-3xl border-4 px-3 py-3 text-left transition active:scale-[0.98] sm:py-3.5 {settings.mode ===
						mode.id
							? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
							: 'border-transparent bg-white/10'}"
						onclick={() => update({ mode: mode.id })}
					>
						<span class="block truncate text-xl font-black sm:text-2xl">
							{settings.mode === mode.id ? '✓ ' : ''}{mode.label}
						</span>
						<span class="font-sans text-xs font-bold opacity-80">{mode.hint}</span>
					</button>
				{/each}
			</div>
		</div>

		<div class="grid gap-2.5">
			<p class="px-1 text-xs font-black tracking-[0.28em] text-lime uppercase">
				2. Pacing &amp; Card Set
			</p>
			<div class="grid grid-cols-2 gap-2.5">
				<div class="min-w-0 rounded-3xl bg-white/10 p-3">
					<p class="text-xs font-black tracking-widest uppercase">
						{settings.mode === 'taboo' ? 'Seats' : 'Rounds'}
					</p>
					<div class="mt-2 flex items-center justify-between gap-1">
						<button
							type="button"
							class="h-10 w-10 shrink-0 rounded-2xl bg-ink text-xl font-black transition active:scale-95 sm:h-11 sm:w-11"
							onclick={() => stepNumber('rounds', -1, 1, 12)}
						>
							-
						</button>
						<span class="text-2xl font-black tabular-nums sm:text-3xl">{settings.rounds}</span>
						<button
							type="button"
							class="h-10 w-10 shrink-0 rounded-2xl bg-ink text-xl font-black transition active:scale-95 sm:h-11 sm:w-11"
							onclick={() => stepNumber('rounds', 1, 1, 12)}
						>
							+
						</button>
					</div>
				</div>
				<div class="min-w-0 rounded-3xl bg-white/10 p-3">
					<p class="text-xs font-black tracking-widest uppercase">Seconds / Round</p>
					<div class="mt-2 flex items-center justify-between gap-1">
						<button
							type="button"
							class="h-10 w-10 shrink-0 rounded-2xl bg-ink text-xl font-black transition active:scale-95 sm:h-11 sm:w-11"
							onclick={() => stepNumber('seconds', -5, 5, 90)}
						>
							-
						</button>
						<span class="text-2xl font-black tabular-nums sm:text-3xl">{settings.seconds}</span>
						<button
							type="button"
							class="h-10 w-10 shrink-0 rounded-2xl bg-ink text-xl font-black transition active:scale-95 sm:h-11 sm:w-11"
							onclick={() => stepNumber('seconds', 5, 5, 90)}
						>
							+
						</button>
					</div>
				</div>
			</div>

			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					aria-pressed={settings.autoAdvance}
					class="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] {settings.autoAdvance
						? 'border-lime/60 bg-lime/15 text-paper'
						: 'border-white/10 bg-white/8 text-paper/75'}"
					onclick={() => update({ autoAdvance: !settings.autoAdvance })}
				>
					<span class="min-w-0">
						<span class="block font-sans text-sm leading-tight font-extrabold">
							Auto-Next Round
						</span>
						<span class="block font-sans text-[11px] font-semibold opacity-75">
							{settings.autoAdvance ? 'Auto after reveal' : 'Manual Next tap'}
						</span>
					</span>
					<span
						class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black uppercase {settings.autoAdvance
							? 'bg-lime text-ink'
							: 'bg-white/15 text-paper/70'}"
					>
						{settings.autoAdvance ? 'On' : 'Off'}
					</span>
				</button>

				<button
					type="button"
					aria-pressed={settings.showRules}
					class="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] {settings.showRules
						? 'border-lime/60 bg-lime/15 text-paper'
						: 'border-white/10 bg-white/8 text-paper/75'}"
					onclick={() => update({ showRules: !settings.showRules })}
				>
					<span class="min-w-0">
						<span class="block font-sans text-sm leading-tight font-extrabold">Show Rules</span>
						<span class="block font-sans text-[11px] font-semibold opacity-75">
							{settings.showRules ? 'Briefing first' : 'Jump to Round 1'}
						</span>
					</span>
					<span
						class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black uppercase {settings.showRules
							? 'bg-lime text-ink'
							: 'bg-white/15 text-paper/70'}"
					>
						{settings.showRules ? 'On' : 'Off'}
					</span>
				</button>

				{#if settings.mode !== 'taboo'}
					<button
						type="button"
						aria-pressed={settings.finalDouble}
						class="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] {settings.finalDouble
							? 'border-gold/60 bg-gold/15 text-paper'
							: 'border-white/10 bg-white/8 text-paper/75'}"
						onclick={() => update({ finalDouble: !settings.finalDouble })}
					>
						<span class="min-w-0">
							<span class="block font-sans text-sm leading-tight font-extrabold">
								2x Final Round
							</span>
							<span class="block font-sans text-[11px] font-semibold opacity-75">
								{settings.finalDouble ? 'Double stakes' : 'Standard finale'}
							</span>
						</span>
						<span
							class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black uppercase {settings.finalDouble
								? 'bg-gold text-ink'
								: 'bg-white/15 text-paper/70'}"
						>
							{settings.finalDouble ? 'On' : 'Off'}
						</span>
					</button>

					{#if settings.mode !== 'scattergories'}
						<button
							type="button"
							aria-pressed={settings.allowWager}
							class="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] {settings.allowWager
								? 'border-gold/60 bg-gold/15 text-paper'
								: 'border-white/10 bg-white/8 text-paper/75'}"
							onclick={() => update({ allowWager: !settings.allowWager })}
						>
							<span class="min-w-0">
								<span class="block font-sans text-sm leading-tight font-extrabold">
									2x All-In Wager
								</span>
								<span class="block font-sans text-[11px] font-semibold opacity-75">
									{settings.allowWager ? '+2x / −500 risk' : 'Disabled'}
								</span>
							</span>
							<span
								class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black uppercase {settings.allowWager
									? 'bg-gold text-ink'
									: 'bg-white/15 text-paper/70'}"
							>
								{settings.allowWager ? 'On' : 'Off'}
							</span>
						</button>
					{/if}

					{#if settings.mode === 'bluff' || settings.mode === 'mix'}
						<button
							type="button"
							aria-pressed={settings.bluffAssist}
							class="col-span-2 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] {settings.bluffAssist
								? 'border-lime/60 bg-lime/15 text-paper'
								: 'border-white/10 bg-white/8 text-paper/75'}"
							onclick={() => update({ bluffAssist: !settings.bluffAssist })}
						>
							<span class="min-w-0">
								<span class="block font-sans text-sm leading-tight font-extrabold">
									Bluff Auto-Decoys
								</span>
								<span class="block font-sans text-[11px] font-semibold opacity-75">
									{settings.bluffAssist
										? 'Auto-fills missing lies so rounds never stall'
										: 'Player-written lies only'}
								</span>
							</span>
							<span
								class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black uppercase {settings.bluffAssist
									? 'bg-lime text-ink'
									: 'bg-white/15 text-paper/70'}"
							>
								{settings.bluffAssist ? 'On' : 'Off'}
							</span>
						</button>
					{/if}
				{/if}
			</div>

			<div class="rounded-3xl bg-white/10 p-3">
				<div class="flex items-center justify-between">
					<label for="host-deck-select" class="text-xs font-black tracking-widest uppercase">
						Card Set
					</label>
					<button
						type="button"
						class="text-xs font-black tracking-wider text-gold uppercase"
						onclick={() => void loadDecks()}
					>
						Refresh
					</button>
				</div>
				<select
					id="host-deck-select"
					class="mt-2 w-full rounded-2xl bg-ink px-3 py-3 font-sans text-base font-bold text-paper"
					value={deckSelectValue}
					onchange={(event) => selectDeckOption(event.currentTarget.value)}
				>
					<option value="all">
						All Approved Cards ({countForMode(totalApproved, settings.mode)} for {modeLabel(
							settings.mode
						)})
					</option>
					{#each decks as deck (deck.id)}
						<option value="deck:{deck.id}">
							{deck.name} ({countForMode(deck.counts, settings.mode)}
							{modeLabel(settings.mode)})
						</option>
					{/each}
					{#if aiConfigured}
						<option value="ai">Fresh AI (Generate Live)</option>
					{/if}
				</select>
				{#if selectedDeckEmpty}
					<p class="mt-2 font-sans text-xs font-bold text-gold">
						This set has 0 approved {modeLabel(settings.mode)} cards yet — will fall back to All Approved.
					</p>
				{/if}
			</div>
		</div>

		{#if settings.mode === 'taboo'}
			<div class="grid gap-2.5 rounded-3xl border border-white/10 bg-white/8 p-3.5">
				<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">Interdit Setup</p>
				<div class="grid grid-cols-2 gap-2">
					<button
						type="button"
						aria-pressed={settings.tabooLayout === 'couch'}
						class="rounded-2xl py-3 font-black {settings.tabooLayout === 'couch'
							? 'bg-lime text-ink'
							: 'bg-white/10'}"
						onclick={() => update({ tabooLayout: 'couch' })}
					>
						Couch Style
					</button>
					<button
						type="button"
						aria-pressed={settings.tabooLayout === 'forehead'}
						class="rounded-2xl py-3 font-black {settings.tabooLayout === 'forehead'
							? 'bg-lime text-ink'
							: 'bg-white/10'}"
						onclick={() => update({ tabooLayout: 'forehead' })}
					>
						Forehead Style
					</button>
					<button
						type="button"
						aria-pressed={settings.clueLanguage === 'franglais'}
						class="rounded-2xl py-3 font-black {settings.clueLanguage === 'franglais'
							? 'bg-lime text-ink'
							: 'bg-white/10'}"
						onclick={() => update({ clueLanguage: 'franglais' })}
					>
						Franglais OK
					</button>
					<button
						type="button"
						aria-pressed={settings.clueLanguage === 'french'}
						class="rounded-2xl py-3 font-black {settings.clueLanguage === 'french'
							? 'bg-lime text-ink'
							: 'bg-white/10'}"
						onclick={() => update({ clueLanguage: 'french' })}
					>
						French Only
					</button>
				</div>
				{#if players.length >= 4}
					<div class="grid gap-2 border-t border-white/10 pt-2.5">
						<p class="text-xs font-black tracking-widest uppercase">Teams</p>
						{#each players as player (player.id)}
							<div class="flex items-center gap-2">
								<span class="flex flex-1 items-center gap-2 font-sans text-base font-extrabold">
									<PlayerAvatar
										avatar={player.avatar}
										avatarColor={player.avatarColor}
										avatarUrl={player.avatarUrl}
										name={player.name}
										size="xs"
									/>
									{player.name}
								</span>
								<button
									type="button"
									aria-pressed={player.team === 'a'}
									class="h-10 w-12 rounded-xl font-black {player.team === 'a'
										? 'bg-lime text-ink'
										: 'bg-white/10'}"
									onclick={() => onaction('teams', { playerId: player.id, team: 'a' })}
								>
									A
								</button>
								<button
									type="button"
									aria-pressed={player.team === 'b'}
									class="h-10 w-12 rounded-xl font-black {player.team === 'b'
										? 'bg-hot text-white'
										: 'bg-white/10'}"
									onclick={() => onaction('teams', { playerId: player.id, team: 'b' })}
								>
									B
								</button>
							</div>
						{/each}
					</div>
				{:else if players.length === 3}
					<p class="rounded-2xl bg-white/10 px-4 py-2.5 font-sans text-sm font-bold">
						3 players: the hot seat rotates automatically each turn.
					</p>
				{/if}
			</div>
		{/if}

		{#if startBlock}
			<p class="rounded-2xl bg-hot/20 px-4 py-3 font-sans text-sm font-extrabold text-paper">
				{startBlock}
			</p>
		{/if}
		<button
			type="button"
			class="rounded-[1.75rem] bg-lime py-5 text-2xl font-black text-ink uppercase shadow-lg transition active:scale-[0.98] disabled:opacity-40 sm:py-6 sm:text-3xl"
			disabled={Boolean(startBlock) || players.length === 0}
			onclick={() => onaction('start')}
		>
			Start {modeLabel(settings.mode)}
		</button>

		<details class="rounded-2xl border border-white/10 bg-white/6 px-4 py-3">
			<summary
				class="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 font-black"
			>
				<span>Scoring, Timers &amp; Difficulty</span>
				<span class="font-sans text-xs font-bold text-gold">{scoringSummary}</span>
			</summary>
			<div class="mt-3.5 grid gap-3">
				{#if settings.mode !== 'taboo'}
					<div class="grid gap-1.5">
						<p class="text-xs font-black tracking-widest text-paper/75 uppercase">
							Player Difficulty
						</p>
						<div class="grid grid-cols-3 gap-1.5 font-sans text-xs font-extrabold">
							{#each [{ id: 'player', label: 'Each Picks' }, { id: 'chill', label: 'All Chill' }, { id: 'spicy', label: 'All Spicy' }] as opt (opt.id)}
								<button
									type="button"
									aria-pressed={settings.handicap === opt.id}
									class="rounded-xl py-2.5 uppercase transition {settings.handicap === opt.id
										? 'bg-lime text-ink'
										: 'bg-white/10 text-paper/80'}"
									onclick={() => update({ handicap: opt.id as GameSettings['handicap'] })}
								>
									{opt.label}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				{#if settings.mode === 'bluff' || settings.mode === 'mix'}
					<div class="grid grid-cols-2 gap-2">
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Bluff Vote Sec
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('voteSeconds', -5, 5, 90)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.voteSeconds}s</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('voteSeconds', 5, 5, 90)}
								>
									+
								</button>
							</div>
						</div>
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Bluff Truth Pts
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('bluffTruth', -100, 100, 5000)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.bluffTruth}</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('bluffTruth', 100, 100, 5000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
					<div class="rounded-2xl bg-white/8 p-2.5">
						<div class="flex items-center justify-between">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Bluff Fool Bonus (per player fooled)
							</p>
							<div class="flex items-center gap-2">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('bluffFool', -100, 100, 3000)}
								>
									-
								</button>
								<span class="min-w-12 text-center text-xl font-black tabular-nums">
									{settings.bluffFool}
								</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('bluffFool', 100, 100, 3000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
				{/if}

				{#if settings.mode === 'imposter'}
					<div class="grid grid-cols-2 gap-2">
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">Vote Sec</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('voteSeconds', -5, 5, 90)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.voteSeconds}s</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('voteSeconds', 5, 5, 90)}
								>
									+
								</button>
							</div>
						</div>
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">Catch Pts</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('imposterCatch', -100, 100, 5000)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.imposterCatch}</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('imposterCatch', 100, 100, 5000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
					<div class="rounded-2xl bg-white/8 p-2.5">
						<div class="flex items-center justify-between">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Imposter Escape Bonus
							</p>
							<div class="flex items-center gap-2">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('imposterEscape', -100, 100, 5000)}
								>
									-
								</button>
								<span class="min-w-12 text-center text-xl font-black tabular-nums">
									{settings.imposterEscape}
								</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('imposterEscape', 100, 100, 5000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
				{/if}

				{#if settings.mode === 'scattergories'}
					<div class="rounded-2xl bg-white/8 p-2.5">
						<div class="flex items-center justify-between">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Unique Answer Points
							</p>
							<div class="flex items-center gap-2">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('scatterUnique', -50, 50, 2000)}
								>
									-
								</button>
								<span class="min-w-12 text-center text-xl font-black tabular-nums">
									{settings.scatterUnique}
								</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('scatterUnique', 50, 50, 2000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
				{/if}

				{#if settings.mode === 'taboo'}
					<div class="grid grid-cols-2 gap-2">
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Word Points
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('tabooWord', -100, 100, 3000)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.tabooWord}</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('tabooWord', 100, 100, 3000)}
								>
									+
								</button>
							</div>
						</div>
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Buzz Penalty
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('tabooPenalty', -100, 0, 3000)}
								>
									-
								</button>
								<span class="text-xl font-black text-hot tabular-nums">
									−{settings.tabooPenalty}
								</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('tabooPenalty', 100, 0, 3000)}
								>
									+
								</button>
							</div>
						</div>
					</div>
				{:else if settings.mode === 'eclair' || settings.mode === 'phrase' || settings.mode === 'mix'}
					<div class="grid grid-cols-2 gap-2">
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Base Points
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('basePoints', -100, 100, 5000)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.basePoints}</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('basePoints', 100, 100, 5000)}
								>
									+
								</button>
							</div>
						</div>
						<div class="rounded-2xl bg-white/8 p-2.5">
							<p class="text-[11px] font-black tracking-wider text-paper/75 uppercase">
								Speed Floor
							</p>
							<div class="mt-1.5 flex items-center justify-between">
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('speedFloor', -50, 0, settings.basePoints)}
								>
									-
								</button>
								<span class="text-xl font-black tabular-nums">{settings.speedFloor}</span>
								<button
									type="button"
									class="h-9 w-9 rounded-xl bg-ink text-lg font-black"
									onclick={() => stepNumber('speedFloor', 50, 0, settings.basePoints)}
								>
									+
								</button>
							</div>
						</div>
					</div>
				{/if}

				<div class="grid gap-2 font-sans text-sm font-bold">
					{#if settings.mode === 'eclair' || settings.mode === 'phrase' || settings.mode === 'mix'}
						<button
							type="button"
							aria-pressed={settings.speedBonus}
							class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
							onclick={() => update({ speedBonus: !settings.speedBonus })}
						>
							<span>Speed bonus (faster locks score higher)</span>
							<span
								class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.speedBonus
									? 'bg-lime text-ink'
									: 'bg-white/15 text-paper/65'}"
							>
								{settings.speedBonus ? 'On' : 'Off'}
							</span>
						</button>
						<button
							type="button"
							aria-pressed={settings.spicyBonus}
							class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
							onclick={() => update({ spicyBonus: !settings.spicyBonus })}
						>
							<span>Spicy difficulty bonus (+25% pts)</span>
							<span
								class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.spicyBonus
									? 'bg-hot text-white'
									: 'bg-white/15 text-paper/65'}"
							>
								{settings.spicyBonus ? 'On' : 'Off'}
							</span>
						</button>
					{/if}

					{#if settings.mode === 'eclair' || settings.mode === 'phrase' || settings.mode === 'taboo' || settings.mode === 'mix'}
						<button
							type="button"
							aria-pressed={settings.streaks}
							class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
							onclick={() => update({ streaks: !settings.streaks })}
						>
							<span>Streak multipliers (up to 2x)</span>
							<span
								class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.streaks
									? 'bg-lime text-ink'
									: 'bg-white/15 text-paper/65'}"
							>
								{settings.streaks ? 'On' : 'Off'}
							</span>
						</button>
					{/if}

					{#if settings.mode !== 'taboo' && settings.mode !== 'scattergories'}
						<button
							type="button"
							aria-pressed={settings.pronunciation}
							class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
							onclick={() => update({ pronunciation: !settings.pronunciation })}
						>
							<span>Mic pronunciation bonus (+250) &amp; tips</span>
							<span
								class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.pronunciation
									? 'bg-lime text-ink'
									: 'bg-white/15 text-paper/65'}"
							>
								{settings.pronunciation ? 'On' : 'Off'}
							</span>
						</button>
					{/if}
				</div>
			</div>
		</details>

		<details class="rounded-2xl border border-white/10 bg-white/6 px-4 py-3">
			<summary
				class="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 font-black"
			>
				<span>Topics &amp; Live AI</span>
				<span class="font-sans text-xs font-bold text-gold">
					{topicsSummary}{settings.ai ? ' · Live AI' : ''}
				</span>
			</summary>
			<div class="mt-3 grid gap-3">
				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						aria-pressed={settings.categories.length === 0}
						class="rounded-full px-3 py-2 text-xs font-black uppercase {settings.categories
							.length === 0
							? 'bg-lime text-ink'
							: 'bg-white/10'}"
						onclick={() => update({ categories: [] })}
					>
						All Topics
					</button>
					{#each categories as category (category.slug)}
						<button
							type="button"
							aria-pressed={settings.categories.includes(category.slug)}
							class="rounded-full px-3 py-2 text-xs font-black uppercase {settings.categories.includes(
								category.slug
							)
								? 'bg-lime text-ink'
								: 'bg-white/10'}"
							onclick={() => toggleCategory(category.slug)}
						>
							{category.label}
						</button>
					{/each}
				</div>

				{#if aiConfigured}
					<button
						type="button"
						aria-pressed={settings.ai}
						class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5 font-sans text-sm font-bold"
						onclick={() =>
							update({
								ai: !settings.ai,
								deckId: !settings.ai ? null : settings.deckId
							})}
					>
						<span>Generate fresh AI cards live</span>
						<span
							class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.ai
								? 'bg-lime text-ink'
								: 'bg-white/15 text-paper/65'}"
						>
							{settings.ai ? 'On' : 'Off'}
						</span>
					</button>
				{/if}
			</div>
		</details>
	{/if}

	<details class="rounded-2xl border border-white/10 bg-white/6 px-4 py-3">
		<summary
			class="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 font-black"
		>
			<span>Audio, Voice &amp; Music</span>
			<span class="font-sans text-xs font-bold text-gold">
				{settings.sound
					? `${voiceLabel} · Voice ${settings.voiceVolume}% · SFX ${settings.sfxVolume}% · Music ${settings.music ? `${settings.musicVolume}%` : 'Off'}`
					: 'Muted'}
			</span>
		</summary>
		<div class="mt-3.5 grid gap-3">
			<div class="grid gap-1.5">
				<p class="text-xs font-black tracking-widest text-paper/75 uppercase">French Voice</p>
				<div class="grid grid-cols-3 gap-1.5 font-sans text-xs font-extrabold">
					{#each [{ id: 'fr-CA', label: 'Canadian' }, { id: 'fr-FR', label: 'France' }, { id: 'off', label: 'Silent' }] as opt (opt.id)}
						<button
							type="button"
							aria-pressed={settings.voice === opt.id}
							class="rounded-xl py-2.5 uppercase transition {settings.voice === opt.id
								? 'bg-lime text-ink'
								: 'bg-white/10 text-paper/80'}"
							onclick={() => update({ voice: opt.id as GameSettings['voice'] })}
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="grid gap-1">
				<div class="flex items-center justify-between font-sans text-sm font-bold">
					<label for="host-voice-vol">Voice &amp; Host</label>
					<span class="text-lime tabular-nums">{settings.voiceVolume}%</span>
				</div>
				<input
					id="host-voice-vol"
					type="range"
					min="0"
					max="100"
					step="5"
					class="h-8 w-full accent-lime"
					value={settings.voiceVolume}
					oninput={(event) => update({ voiceVolume: Number(event.currentTarget.value) })}
				/>
			</div>

			<div class="grid gap-1">
				<div class="flex items-center justify-between font-sans text-sm font-bold">
					<label for="host-sfx-vol">Sound Effects (SFX)</label>
					<span class="text-lime tabular-nums">{settings.sfxVolume}%</span>
				</div>
				<input
					id="host-sfx-vol"
					type="range"
					min="0"
					max="100"
					step="5"
					class="h-8 w-full accent-lime"
					value={settings.sfxVolume}
					oninput={(event) => update({ sfxVolume: Number(event.currentTarget.value) })}
				/>
			</div>

			<div class="grid gap-1">
				<div class="flex items-center justify-between font-sans text-sm font-bold">
					<label for="host-music-vol">Background Music</label>
					<span class="text-lime tabular-nums">{settings.musicVolume}%</span>
				</div>
				<input
					id="host-music-vol"
					type="range"
					min="0"
					max="100"
					step="5"
					class="h-8 w-full accent-lime"
					value={settings.musicVolume}
					oninput={(event) => update({ musicVolume: Number(event.currentTarget.value) })}
				/>
			</div>

			<div class="grid gap-2 border-t border-white/10 pt-2.5 font-sans text-sm font-bold">
				<button
					type="button"
					aria-pressed={settings.sound}
					class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
					onclick={() => update({ sound: !settings.sound })}
				>
					<span>TV Sound Master</span>
					<span
						class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.sound
							? 'bg-lime text-ink'
							: 'bg-hot text-white'}"
					>
						{settings.sound ? 'On' : 'Muted'}
					</span>
				</button>
				<button
					type="button"
					aria-pressed={settings.music}
					class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
					onclick={() => update({ music: !settings.music })}
				>
					<span>Background Music</span>
					<span
						class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.music
							? 'bg-lime text-ink'
							: 'bg-white/15 text-paper/65'}"
					>
						{settings.music ? 'On' : 'Off'}
					</span>
				</button>
				<button
					type="button"
					aria-pressed={settings.hostVoice}
					class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
					onclick={() => update({ hostVoice: !settings.hostVoice })}
				>
					<span>Voiced Host Banter</span>
					<span
						class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.hostVoice
							? 'bg-lime text-ink'
							: 'bg-white/15 text-paper/65'}"
					>
						{settings.hostVoice ? 'On' : 'Off'}
					</span>
				</button>
				{#if !setup && settings.mode !== 'taboo' && settings.mode !== 'scattergories'}
					<button
						type="button"
						aria-pressed={settings.pronunciation}
						class="flex items-center justify-between rounded-2xl bg-white/8 px-3.5 py-2.5"
						onclick={() => update({ pronunciation: !settings.pronunciation })}
					>
						<span>Mic Bonus (+250) &amp; Tips</span>
						<span
							class="rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase {settings.pronunciation
								? 'bg-lime text-ink'
								: 'bg-white/15 text-paper/65'}"
						>
							{settings.pronunciation ? 'On' : 'Off'}
						</span>
					</button>
				{/if}
			</div>
		</div>
	</details>

	{#if players.length > 0}
		<details open={!setup} class="rounded-2xl border border-white/10 bg-white/6 px-4 py-3">
			<summary class="flex cursor-pointer list-none items-center justify-between gap-2 font-black">
				<span>Players &amp; Scores</span>
				<span class="font-sans text-xs font-bold text-gold">
					{onlineCount}/{players.length} live
				</span>
			</summary>
			<div class="mt-3 grid gap-2.5">
				{#each players as player (player.id)}
					<div class="grid gap-2 rounded-2xl bg-white/8 px-3 py-2.5">
						<div class="flex items-center justify-between gap-2">
							<span class="flex min-w-0 items-center gap-2 font-sans text-base font-extrabold">
								<PlayerAvatar
									avatar={player.avatar}
									avatarColor={player.avatarColor}
									avatarUrl={player.avatarUrl}
									name={player.name}
									size="xs"
								/>
								<span
									class="h-2.5 w-2.5 shrink-0 rounded-full {player.connected
										? 'bg-emerald-400'
										: 'bg-paper/35'}"
									title={player.connected ? 'Live' : 'Offline'}
								></span>
								<span class="truncate {player.connected ? '' : 'opacity-60'}">{player.name}</span>
								<span
									class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase {player.connected
										? 'bg-emerald-400/15 text-emerald-300'
										: 'bg-white/10 text-paper/50'}"
								>
									{player.connected ? 'Live' : 'Offline'}
								</span>
							</span>
							{#if confirmRemove === player.id}
								<div class="flex shrink-0 items-center gap-1.5">
									<button
										type="button"
										class="rounded-xl bg-hot px-2.5 py-1 text-xs font-black uppercase"
										onclick={() => {
											confirmRemove = null;
											onaction('remove', { playerId: player.id });
										}}
									>
										Confirm
									</button>
									<button
										type="button"
										class="rounded-xl bg-white/10 px-2.5 py-1 text-xs font-black uppercase"
										onclick={() => (confirmRemove = null)}
									>
										Cancel
									</button>
								</div>
							{:else}
								<button
									type="button"
									class="shrink-0 font-sans text-xs font-extrabold text-gold uppercase"
									onclick={() => (confirmRemove = player.id)}
								>
									Remove
								</button>
							{/if}
						</div>

						<div
							class="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2"
						>
							<div
								class="flex flex-wrap items-center gap-2 font-sans text-xs font-extrabold tabular-nums"
							>
								<span class="rounded-lg bg-lime/15 px-2 py-0.5 text-lime">
									Game {player.gameScore}
								</span>
								<span class="rounded-lg bg-white/10 px-2 py-0.5 text-paper/80">
									Room {player.score}
								</span>
							</div>
							<div class="flex items-center gap-1">
								{#each [-100, 100, 250, 500] as delta (delta)}
									<button
										type="button"
										class="rounded-lg px-2 py-1 text-xs font-black tabular-nums transition active:scale-95 {delta <
										0
											? 'bg-hot/20 text-hot'
											: 'bg-lime/20 text-lime'}"
										onclick={() => onaction('adjust-score', { playerId: player.id, delta })}
									>
										{delta > 0 ? `+${delta}` : delta}
									</button>
								{/each}
							</div>
						</div>
					</div>
				{/each}

				{#if setup}
					<div class="border-t border-white/10 pt-2">
						{#if confirmReset}
							<div class="flex gap-2">
								<button
									type="button"
									class="flex-1 rounded-2xl bg-hot py-2.5 text-sm font-black uppercase"
									onclick={() => {
										confirmReset = false;
										onaction('reset');
									}}
								>
									Confirm Reset All Scores
								</button>
								<button
									type="button"
									class="rounded-2xl bg-white/10 px-4 py-2.5 text-sm font-black uppercase"
									onclick={() => (confirmReset = false)}
								>
									Cancel
								</button>
							</div>
						{:else}
							<button
								type="button"
								class="w-full rounded-2xl bg-white/10 py-2.5 font-sans text-sm font-extrabold text-paper/85 uppercase"
								onclick={() => (confirmReset = true)}
							>
								Reset Room &amp; Game Scores
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</details>
	{/if}
</div>
