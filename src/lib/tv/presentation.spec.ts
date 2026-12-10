import { describe, expect, it } from 'vitest';
import type { PublicPlayer, Snapshot } from '#lib/game/types.ts';
import {
	comparePresentationPriority,
	createDirectorState,
	directSnapshot,
	phraseRevealTiles,
	pickHighestPriority,
	PRESENTATION_DURATION_MS,
	PRESENTATION_PRIORITY,
	shouldReplaceCutscene
} from './presentation';

function makePlayer(overrides: Partial<PublicPlayer> & { id: string; name: string }): PublicPlayer {
	return {
		avatar: '🦊',
		avatarColor: '#dff25a',
		avatarUrl: null,
		level: 'spicy',
		team: null,
		score: 0,
		gameScore: 0,
		lastDelta: 0,
		lastWagered: false,
		rankDelta: 0,
		connected: true,
		title: null,
		streak: 0,
		lockedIn: false,
		...overrides
	};
}

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
	return {
		code: 'ABCD',
		phase: 'lobby',
		viewer: 'tv',
		you: null,
		players: [
			makePlayer({ id: 'p1', name: 'Alex', gameScore: 1200, score: 1200, streak: 1 }),
			makePlayer({ id: 'p2', name: 'Sam', gameScore: 900, score: 900, streak: 3 }),
			makePlayer({ id: 'p3', name: 'Jo', gameScore: 600, score: 600, streak: 0 }),
			makePlayer({ id: 'p4', name: 'Mia', gameScore: 200, score: 200, streak: 0 })
		],
		leaderId: 'p1',
		poster: null,
		mode: 'mix',
		roundMode: 'eclair',
		round: 0,
		rounds: 5,
		roundMultiplier: 1,
		isFinalRound: false,
		endsAt: null,
		autoAdvanceAt: null,
		autoAdvancePaused: false,
		paused: false,
		hostLine: null,
		hostSpeak: null,
		hostSpeakNonce: 0,
		stamp: null,
		celebration: null,
		speak: null,
		speakRate: 1,
		speakNonce: 0,
		sfx: null,
		sfxNonce: 0,
		note: null,
		pronunciation: null,
		pronounceTarget: null,
		pronounceDone: false,
		pronunciations: [],
		startBlock: null,
		writing: false,
		rules: null,
		deckNote: null,
		voice: 'fr-CA',
		prompt: null,
		choices: null,
		tiles: null,
		votes: null,
		taboo: null,
		imposter: null,
		scatter: null,
		reactions: [],
		titles: null,
		recap: null,
		reveal: null,
		settings: null,
		pairCode: null,
		claimed: true,
		cast: null,
		...overrides
	};
}

describe('tv presentation director', () => {
	it('orders presentation priorities strictly from podium down to lock-cascade', () => {
		const ordered = [
			'podium',
			'finale',
			'lead-change',
			'streak',
			'sweep',
			'showtime',
			'reveal-slam',
			'round-intro',
			'lock-cascade'
		] as const;

		for (let i = 0; i < ordered.length - 1; i += 1) {
			expect(comparePresentationPriority(ordered[i], ordered[i + 1])).toBeGreaterThan(0);
		}
		expect(pickHighestPriority(['round-intro', 'finale', 'reveal-slam'])).toBe('finale');
		expect(pickHighestPriority(['streak', 'lead-change', 'sweep'])).toBe('lead-change');
		expect(pickHighestPriority([])).toBeNull();
	});

	it('keeps cutscene durations snappy and under TV budget', () => {
		expect(PRESENTATION_DURATION_MS['round-intro']).toBeLessThanOrEqual(1700);
		expect(PRESENTATION_DURATION_MS.finale).toBeLessThan(2700);
		expect(PRESENTATION_DURATION_MS['lead-change']).toBeLessThan(2700);
		expect(PRESENTATION_DURATION_MS.podium).toBeLessThan(2700);
		expect(PRESENTATION_PRIORITY.podium).toBeGreaterThan(PRESENTATION_PRIORITY.finale);
	});

	it('respects shouldReplaceCutscene rules across priority and phase changes', () => {
		expect(shouldReplaceCutscene(null, 'round-intro', false)).toBe(true);
		expect(shouldReplaceCutscene('finale', 'round-intro', false)).toBe(false);
		expect(shouldReplaceCutscene('round-intro', 'lead-change', false)).toBe(true);
		expect(shouldReplaceCutscene('streak', 'round-intro', true)).toBe(true);
	});

	it('fires showtime on round 1, round-intro on round 2+, and lets finale win on the final round', () => {
		let state = createDirectorState();

		// Initial lobby snapshot
		let res = directSnapshot(state, makeSnapshot({ phase: 'lobby', round: 0 }));
		state = res.state;
		expect(res.cutscene).toBeNull();
		expect(res.newlyJoinedIds).toEqual([]);

		// Late joiner in lobby
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'lobby',
				round: 0,
				players: [...makeSnapshot().players, makePlayer({ id: 'p5', name: 'Leo' })]
			})
		);
		state = res.state;
		expect(res.newlyJoinedIds).toEqual(['p5']);

		// Enter round 1 -> showtime
		res = directSnapshot(state, makeSnapshot({ phase: 'question', round: 1, roundMode: 'eclair' }));
		state = res.state;
		expect(res.cutscene?.kind).toBe('showtime');
		expect(res.revealSlamNonce).toBeNull();

		// Enter round 1 reveal -> reveal slam without full-screen cutscene
		res = directSnapshot(state, makeSnapshot({ phase: 'reveal', round: 1, roundMode: 'eclair' }));
		state = res.state;
		expect(res.cutscene).toBeNull();
		expect(res.revealSlamNonce).toBe(1);

		// Enter round 2 -> round-intro (~1.55s)
		res = directSnapshot(state, makeSnapshot({ phase: 'question', round: 2, roundMode: 'phrase' }));
		state = res.state;
		expect(res.cutscene?.kind).toBe('round-intro');
		expect(res.cutscene?.kicker).toBe('ROUND 2 OF 5');
		expect(res.cutscene?.headline).toBe('La Phrase');
		expect(res.cutscene?.durationMs).toBe(PRESENTATION_DURATION_MS['round-intro']);

		// Same round update does not re-fire round-intro
		res = directSnapshot(state, makeSnapshot({ phase: 'question', round: 2, roundMode: 'phrase' }));
		state = res.state;
		expect(res.cutscene).toBeNull();

		// Enter final round 5 with finale celebration -> finale beats round-intro
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'question',
				round: 5,
				rounds: 5,
				isFinalRound: true,
				celebration: {
					nonce: 1,
					kind: 'finale',
					headline: 'FINAL ROUND · 2X POINTS',
					subline: 'Every point counts double!'
				}
			})
		);
		expect(res.cutscene?.kind).toBe('finale');
	});

	it('fires reveal slam alongside server celebrations, detects lock cascades, and casts top-3 on podium', () => {
		let state = createDirectorState();
		const basePlayers = makeSnapshot().players;

		let res = directSnapshot(
			state,
			makeSnapshot({ phase: 'question', round: 1, players: basePlayers })
		);
		state = res.state;
		expect(res.newlyLockedIds).toEqual([]);

		// Two players lock in -> lock-cascade reports only newly locked players
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'question',
				round: 1,
				players: basePlayers.map((p) =>
					p.id === 'p1' || p.id === 'p2' ? { ...p, lockedIn: true } : p
				)
			})
		);
		state = res.state;
		expect(res.newlyLockedIds).toEqual(['p1', 'p2']);

		// Third player locks in -> only p3 is new
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'question',
				round: 1,
				players: basePlayers.map((p) =>
					p.id === 'p1' || p.id === 'p2' || p.id === 'p3' ? { ...p, lockedIn: true } : p
				)
			})
		);
		state = res.state;
		expect(res.newlyLockedIds).toEqual(['p3']);

		// Reveal + lead-change celebration simultaneously: celebration wins cutscene AND revealSlamNonce still fires
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'reveal',
				round: 1,
				leaderId: 'p2',
				celebration: {
					nonce: 2,
					kind: 'lead-change',
					headline: 'NEW LEADER',
					subline: 'Sam takes #1!'
				}
			})
		);
		state = res.state;
		expect(res.cutscene?.kind).toBe('lead-change');
		expect(res.cutscene?.featuredPlayer?.id).toBe('p2');
		expect(res.revealSlamNonce).toBe(1);

		// Streak celebration features highest-streak player (p2 has streak 3)
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'reveal',
				round: 2,
				celebration: {
					nonce: 3,
					kind: 'streak',
					headline: '3 IN A ROW',
					subline: 'Sam is on fire!'
				}
			})
		);
		state = res.state;
		expect(res.cutscene?.kind).toBe('streak');
		expect(res.cutscene?.featuredPlayer?.id).toBe('p2');

		// Podium celebration returns top-3 cast sorted by match rank
		res = directSnapshot(
			state,
			makeSnapshot({
				phase: 'results',
				round: 5,
				celebration: {
					nonce: 4,
					kind: 'podium',
					headline: 'ALEX WINS!',
					subline: 'Champion!'
				}
			})
		);
		state = res.state;
		expect(res.cutscene?.kind).toBe('podium');
		expect(res.cutscene?.featuredPlayer?.id).toBe('p1');
		expect(res.cutscene?.castPlayers?.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);

		// Leaving results back to lobby clears lingering cutscenes
		res = directSnapshot(state, makeSnapshot({ phase: 'lobby', round: 0 }));
		expect(res.clearCutscene).toBe(true);
	});

	it('splits Phrase reveal targets cleanly into tile tokens', () => {
		expect(phraseRevealTiles('Je voudrais deux cafés s’il vous plaît')).toEqual([
			'Je',
			'voudrais',
			'deux',
			'cafés',
			's’il',
			'vous',
			'plaît'
		]);
		expect(phraseRevealTiles('')).toEqual([]);
		expect(phraseRevealTiles(null)).toEqual([]);
	});
});
