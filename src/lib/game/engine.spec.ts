import { describe, expect, it } from 'vitest';
import { clampSettings, defaultRounds, defaultSeconds, roundSecondsFor } from './settings';
import {
	applyStakes,
	assignTitles,
	emptyStats,
	isClutch,
	speedPoints,
	streakMultiplier
} from './scoring';
import { choicesFor, seatCast, startBlock, tabooCardFor, tilesFor, tilesMatch } from './machine';
import { cards } from '../deck/cards';

describe('settings', () => {
	it('clamps rounds, seconds, and mode defaults', () => {
		expect(defaultRounds('eclair')).toBe(5);
		expect(defaultRounds('phrase')).toBe(3);
		expect(defaultRounds('bluff')).toBe(2);
		expect(defaultRounds('taboo')).toBe(4);
		expect(defaultRounds('mix')).toBe(6);
		expect(defaultSeconds('taboo')).toBe(60);
		expect(defaultSeconds('mix')).toBe(20);
		const mixSettings = clampSettings({ mode: 'mix', seconds: 20 });
		expect(mixSettings.finalDouble).toBe(true);
		expect(mixSettings.allowWager).toBe(true);
		expect(mixSettings.autoAdvance).toBe(true);
		expect(roundSecondsFor('eclair', mixSettings)).toBe(20);
		expect(roundSecondsFor('phrase', mixSettings)).toBe(30);
		expect(roundSecondsFor('bluff', mixSettings)).toBe(45);
		const settings = clampSettings({
			mode: 'eclair',
			rounds: 40,
			seconds: 1,
			basePoints: 2500,
			deckId: 7
		});
		expect(settings.rounds).toBe(12);
		expect(settings.seconds).toBe(5);
		expect(settings.basePoints).toBe(2500);
		expect(settings.deckId).toBe(7);
		expect(settings.ai).toBe(false);
		expect(settings.sfxVolume).toBe(80);
		expect(settings.musicVolume).toBe(35);
		expect(settings.voiceVolume).toBe(100);
		expect(clampSettings({ deckId: -3 }).deckId).toBeNull();
		const volClamped = clampSettings({ sfxVolume: 250, musicVolume: -10, voiceVolume: 55 });
		expect(volClamped.sfxVolume).toBe(100);
		expect(volClamped.musicVolume).toBe(0);
		expect(volClamped.voiceVolume).toBe(55);
	});
});

describe('scoring', () => {
	it('scales speed points and caps streaks at double', () => {
		expect(speedPoints(1000, 100, 0, 15000, true)).toBe(1000);
		expect(speedPoints(1000, 100, 15000, 15000, true)).toBe(100);
		expect(speedPoints(1000, 100, 0, 15000, false)).toBe(1000);
		expect(streakMultiplier(1, true)).toBe(1);
		expect(streakMultiplier(3, true)).toBe(1.5);
		expect(streakMultiplier(8, true)).toBe(2);
		expect(streakMultiplier(4, false)).toBe(1);
		expect(isClutch(14000, 15000)).toBe(true);
		expect(isClutch(1000, 15000)).toBe(false);
	});

	it('shares titles and falls back when a game was quiet', () => {
		const quiet = assignTitles([{ id: 'a', stats: emptyStats() }]);
		expect(quiet[0]?.title).toBe('Just vibing');
		const loud = assignTitles([
			{ id: 'a', stats: { ...emptyStats(), tabooWon: 4, correct: 1 } },
			{ id: 'b', stats: { ...emptyStats(), fooled: 3 } }
		]);
		expect(loud.find((row) => row.playerId === 'a')?.title).toBe('Hot mic');
		expect(loud.find((row) => row.playerId === 'b')?.title).toBe('Menace');
	});

	it('applies final round 2x, 2x all-in wagers, and clamps bust penalties at 0', () => {
		expect(
			applyStakes({
				baseEarned: 1000,
				roundMultiplier: 2,
				wagered: false,
				hit: true,
				currentScore: 500
			})
		).toEqual({ delta: 2000, nextScore: 2500 });
		expect(
			applyStakes({
				baseEarned: 1000,
				roundMultiplier: 2,
				wagered: true,
				hit: true,
				currentScore: 500
			})
		).toEqual({ delta: 4000, nextScore: 4500 });
		expect(
			applyStakes({
				baseEarned: 0,
				roundMultiplier: 1,
				wagered: true,
				hit: false,
				currentScore: 800
			})
		).toEqual({ delta: -500, nextScore: 300 });
		expect(
			applyStakes({
				baseEarned: 0,
				roundMultiplier: 1,
				wagered: true,
				hit: false,
				currentScore: 200
			})
		).toEqual({ delta: -200, nextScore: 0 });
		expect(
			applyStakes({
				baseEarned: 0,
				roundMultiplier: 1,
				wagered: false,
				hit: false,
				currentScore: 200
			})
		).toEqual({ delta: 0, nextScore: 200 });
	});
});

describe('hands and seats', () => {
	it('gives chill players fewer choices and no distractor tiles', () => {
		const eclair = cards.find((card) => card.id === 'e1');
		const phrase = cards.find((card) => card.id === 'p1');
		expect(eclair).toBeTruthy();
		expect(phrase).toBeTruthy();
		if (!eclair || !phrase) return;
		const chill = choicesFor(eclair, 'chill');
		const spicy = choicesFor(eclair, 'spicy');
		expect(chill).toHaveLength(2);
		expect(spicy).toHaveLength(4);
		expect(chill.some((choice) => choice.correct)).toBe(true);
		expect(tilesFor(phrase, 'chill').map((tile) => tile.text)).not.toContain('trois');
		expect(tilesFor(phrase, 'spicy').map((tile) => tile.text)).toContain('trois');
		expect(
			tilesMatch(['Je', "n'", 'ai', 'pas', "d'", 'argent'], ['Je', 'n’ai', 'pas', 'd’argent'])
		).toBe(true);
		expect(tilesMatch(['Je', 'n', 'ai', 'pas', 'd', 'argent'], ['Je', 'n’ai', 'pas', 'd’argent'])).toBe(
			true
		);
		expect(tilesMatch(['C', 'est', 'ma', 'blonde'], ['C’est', 'ma', 'blonde'])).toBe(true);
		expect(tilesMatch(['qu', 'on', 'y', 'va'], ["qu'on", 'y', 'va'])).toBe(true);
	});

	it('rotates a 3-player hot seat and blocks short rooms', () => {
		const players = [
			{ id: 'a', name: 'A', team: null },
			{ id: 'b', name: 'B', team: null },
			{ id: 'c', name: 'C', team: null }
		];
		expect(startBlock('taboo', players.slice(0, 2))).toMatch(/3/);
		expect(startBlock('taboo', players)).toBeNull();
		expect(seatCast(players, 0)).toEqual({ guesserId: 'a', clueIds: ['b'], refereeId: 'c' });
		expect(seatCast(players, 1)?.guesserId).toBe('b');
		const card = cards.find((item) => item.id === 't1');
		expect(card).toBeTruthy();
		if (!card) return;
		expect(tabooCardFor('couch', 'guesser', card)).toEqual({ lookAway: true });
		expect(tabooCardFor('couch', 'referee', card).forbidden).toEqual(['neige', 'froid', 'janvier']);
		expect(tabooCardFor('forehead', 'tv', card).french).toBeUndefined();
		expect(tabooCardFor('forehead', 'guesser', card).french).toBe('l’hiver');
	});
});
