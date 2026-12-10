import type {
	CelebrationKind,
	CutsceneKind,
	CutscenePayload,
	GameMode,
	Phase,
	PublicPlayer,
	Snapshot
} from '#lib/game/types.ts';

export type TvLocalBeatKind = 'reveal-slam' | 'round-intro' | 'lock-cascade';

export type PresentationKind = CelebrationKind | 'showtime' | TvLocalBeatKind;

export const PRESENTATION_PRIORITY: Record<PresentationKind, number> = {
	podium: 70,
	finale: 60,
	'lead-change': 50,
	streak: 40,
	sweep: 30,
	showtime: 25,
	'reveal-slam': 20,
	'round-intro': 10,
	'lock-cascade': 5
};

export const PRESENTATION_DURATION_MS: Record<PresentationKind, number> = {
	podium: 2200,
	finale: 2500,
	'lead-change': 2600,
	streak: 2300,
	sweep: 2300,
	showtime: 2100,
	'round-intro': 1550,
	'reveal-slam': 900,
	'lock-cascade': 650
};

export function comparePresentationPriority(a: PresentationKind, b: PresentationKind): number {
	return PRESENTATION_PRIORITY[a] - PRESENTATION_PRIORITY[b];
}

export function pickHighestPriority<T extends PresentationKind>(kinds: readonly T[]): T | null {
	if (kinds.length === 0) return null;
	let best = kinds[0];
	for (let i = 1; i < kinds.length; i += 1) {
		if (PRESENTATION_PRIORITY[kinds[i]] > PRESENTATION_PRIORITY[best]) {
			best = kinds[i];
		}
	}
	return best;
}

export function shouldReplaceCutscene(
	activeKind: CutsceneKind | null,
	nextKind: CutsceneKind,
	phaseChanged = false
): boolean {
	if (!activeKind) return true;
	if (phaseChanged) return true;
	return PRESENTATION_PRIORITY[nextKind] >= PRESENTATION_PRIORITY[activeKind];
}

export function modeDisplayLabel(mode: GameMode | null | undefined): string {
	if (mode === 'mix') return 'Soirée Mix';
	if (mode === 'phrase') return 'La Phrase';
	if (mode === 'bluff') return 'Le Bluff';
	if (mode === 'taboo') return 'Interdit';
	if (mode === 'imposter') return 'L’Imposteur';
	if (mode === 'scattergories') return 'Le Petit Bac';
	return 'Éclair';
}

export function isLivePlayPhase(phase: Phase | ''): boolean {
	return (
		phase === 'question' ||
		phase === 'bluff-write' ||
		phase === 'imposter-clue' ||
		phase === 'scatter-write' ||
		phase === 'taboo'
	);
}

export function isRevealPhase(phase: Phase | ''): boolean {
	return (
		phase === 'reveal' ||
		phase === 'bluff-reveal' ||
		phase === 'imposter-reveal' ||
		phase === 'scatter-reveal'
	);
}

export function isAwaitingPhase(phase: Phase | ''): boolean {
	return (
		phase === 'question' ||
		phase === 'bluff-write' ||
		phase === 'bluff-vote' ||
		phase === 'imposter-clue' ||
		phase === 'imposter-vote' ||
		phase === 'scatter-write'
	);
}

export function phraseRevealTiles(correctText: string | null | undefined): string[] {
	if (!correctText) return [];
	return correctText
		.trim()
		.split(/\s+/)
		.map((token) => token.trim())
		.filter(Boolean);
}

export type DirectorState = {
	prevPhase: Phase | '';
	prevRound: number;
	lastCelebrationNonce: number;
	prevLockedIds: string[];
	prevPlayerIds: string[];
	cutsceneSeq: number;
	revealSlamSeq: number;
};

export type DirectorResult = {
	state: DirectorState;
	cutscene: CutscenePayload | null;
	clearCutscene: boolean;
	phaseChanged: boolean;
	revealSlamNonce: number | null;
	newlyLockedIds: string[];
	newlyJoinedIds: string[];
};

export function createDirectorState(): DirectorState {
	return {
		prevPhase: '',
		prevRound: 0,
		lastCelebrationNonce: 0,
		prevLockedIds: [],
		prevPlayerIds: [],
		cutsceneSeq: 0,
		revealSlamSeq: 0
	};
}

function sortByMatchRank(players: PublicPlayer[]): PublicPlayer[] {
	return [...players].sort((a, b) => b.gameScore - a.gameScore || b.score - a.score);
}

type CutsceneCandidate = Omit<CutscenePayload, 'nonce'>;

export function directSnapshot(prev: DirectorState, snap: Snapshot): DirectorResult {
	const phaseChanged = prev.prevPhase !== '' && prev.prevPhase !== snap.phase;

	// 1. Non-blocking lock-in cascade detection
	const awaiting = isAwaitingPhase(snap.phase);
	const currentLockedIds = awaiting ? snap.players.filter((p) => p.lockedIn).map((p) => p.id) : [];
	let newlyLockedIds: string[] = [];
	if (awaiting) {
		const sameStage = prev.prevPhase === snap.phase && prev.prevRound === snap.round;
		if (sameStage) {
			const prevLockedSet = new Set(prev.prevLockedIds);
			newlyLockedIds = currentLockedIds.filter((id) => !prevLockedSet.has(id));
		} else {
			newlyLockedIds = currentLockedIds;
		}
	}

	// 2. Lobby / late join detection
	const currentPlayerIds = snap.players.map((p) => p.id);
	let newlyJoinedIds: string[] = [];
	if (prev.prevPhase !== '') {
		const prevPlayerSet = new Set(prev.prevPlayerIds);
		newlyJoinedIds = currentPlayerIds.filter((id) => !prevPlayerSet.has(id));
	}

	// 3. Reveal slam detection (non-blocking accent on underlying reveal UI)
	let revealSlamSeq = prev.revealSlamSeq;
	let revealSlamNonce: number | null = null;
	const enteredReveal =
		isRevealPhase(snap.phase) && (prev.prevPhase !== snap.phase || prev.prevRound !== snap.round);
	if (enteredReveal) {
		revealSlamSeq += 1;
		revealSlamNonce = revealSlamSeq;
	}

	// 4. Full-screen cutscene candidates ranked by PRESENTATION_PRIORITY
	const candidates: CutsceneCandidate[] = [];
	let lastCelebrationNonce = prev.lastCelebrationNonce;

	if (snap.celebration && snap.celebration.nonce !== prev.lastCelebrationNonce) {
		lastCelebrationNonce = snap.celebration.nonce;
		const kind = snap.celebration.kind;
		const sorted = sortByMatchRank(snap.players);
		const streakStar =
			kind === 'streak'
				? ([...snap.players].sort((a, b) => b.streak - a.streak || b.gameScore - a.gameScore)[0] ??
					null)
				: null;
		const leaderPlayer = snap.players.find((p) => p.id === snap.leaderId) ?? sorted[0] ?? null;
		const featured =
			kind === 'lead-change'
				? leaderPlayer
				: kind === 'podium'
					? (sorted[0] ?? null)
					: kind === 'streak'
						? streakStar
						: null;
		const castPlayers =
			kind === 'podium' ? sorted.slice(0, 3) : featured ? undefined : snap.players;

		candidates.push({
			kind,
			headline: snap.celebration.headline,
			subline: snap.celebration.subline,
			durationMs: PRESENTATION_DURATION_MS[kind],
			featuredPlayer: featured,
			castPlayers
		});
	}

	const enteredMatchStart =
		(prev.prevPhase === 'lobby' || prev.prevPhase === 'writing' || prev.prevPhase === 'intro') &&
		isLivePlayPhase(snap.phase) &&
		snap.round === 1;

	if (enteredMatchStart) {
		candidates.push({
			kind: 'showtime',
			kicker: 'LIVE ON STAGE',
			headline: `${modeDisplayLabel(snap.mode)}!`,
			subline: `Round 1 of ${snap.rounds} · Let’s Play!`,
			durationMs: PRESENTATION_DURATION_MS.showtime,
			castPlayers: snap.players
		});
	}

	const enteredNextRound =
		prev.prevPhase !== '' &&
		isLivePlayPhase(snap.phase) &&
		snap.round > 1 &&
		snap.round !== prev.prevRound;

	if (enteredNextRound) {
		candidates.push({
			kind: 'round-intro',
			kicker: `ROUND ${snap.round} OF ${snap.rounds}`,
			headline: modeDisplayLabel(snap.roundMode),
			subline: snap.isFinalRound
				? 'Final Round · 2X Points'
				: snap.mode === 'mix'
					? 'Soirée Mix · Next Mode'
					: 'Get Ready!',
			durationMs: PRESENTATION_DURATION_MS['round-intro']
		});
	}

	let bestCandidate: CutsceneCandidate | null = null;
	for (const candidate of candidates) {
		if (
			!bestCandidate ||
			PRESENTATION_PRIORITY[candidate.kind] > PRESENTATION_PRIORITY[bestCandidate.kind]
		) {
			bestCandidate = candidate;
		}
	}

	let cutsceneSeq = prev.cutsceneSeq;
	let cutscene: CutscenePayload | null = null;
	if (bestCandidate) {
		cutsceneSeq += 1;
		cutscene = { ...bestCandidate, nonce: cutsceneSeq };
	}

	// Clear stale cutscene when returning to lobby / writing with no new cutscene
	const clearCutscene =
		!cutscene &&
		phaseChanged &&
		(snap.phase === 'lobby' || snap.phase === 'writing' || snap.phase === 'intro');

	return {
		state: {
			prevPhase: snap.phase,
			prevRound: snap.round,
			lastCelebrationNonce,
			prevLockedIds: currentLockedIds,
			prevPlayerIds: currentPlayerIds,
			cutsceneSeq,
			revealSlamSeq
		},
		cutscene,
		clearCutscene,
		phaseChanged,
		revealSlamNonce,
		newlyLockedIds,
		newlyJoinedIds
	};
}
