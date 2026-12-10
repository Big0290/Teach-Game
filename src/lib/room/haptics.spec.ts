import { describe, expect, it, vi } from 'vitest';
import { CountdownHaptics, countdownHapticPattern, playerNeedsAction } from './haptics.ts';

describe('countdownHapticPattern', () => {
	it('escalates from a light warning tap to double pulses and a time-up buzz', () => {
		expect(countdownHapticPattern(6)).toBeNull();
		expect(countdownHapticPattern(5)).toBe(35);
		expect(countdownHapticPattern(4)).toBe(35);
		expect(countdownHapticPattern(3)).toEqual([45, 55, 45]);
		expect(countdownHapticPattern(2)).toEqual([45, 55, 45]);
		expect(countdownHapticPattern(1)).toEqual([75, 45, 110]);
		expect(countdownHapticPattern(0)).toBe(180);
		expect(countdownHapticPattern(-1)).toBeNull();
	});
});

describe('playerNeedsAction', () => {
	const base = {
		phase: 'question' as const,
		paused: false,
		lockedChoice: false,
		tilesLocked: false,
		lieSent: false,
		lockedVote: false,
		serverLockedIn: false,
		tabooLookAway: false
	};

	it('requires action only on active phases before locking in', () => {
		expect(playerNeedsAction(base)).toBe(true);
		expect(playerNeedsAction({ ...base, lockedChoice: true })).toBe(false);
		expect(playerNeedsAction({ ...base, tilesLocked: true })).toBe(false);
		expect(playerNeedsAction({ ...base, serverLockedIn: true })).toBe(false);
		expect(playerNeedsAction({ ...base, paused: true })).toBe(false);
	});

	it('tracks bluff-write, bluff-vote, taboo, and ignores reveal/lobby', () => {
		expect(playerNeedsAction({ ...base, phase: 'bluff-write' })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'bluff-write', lieSent: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'bluff-vote' })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'bluff-vote', lockedVote: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'taboo', tabooLookAway: false })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'taboo', tabooLookAway: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'imposter-clue' })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'imposter-clue', lieSent: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'imposter-vote' })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'imposter-vote', lockedVote: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'scatter-write' })).toBe(true);
		expect(playerNeedsAction({ ...base, phase: 'scatter-write', tilesLocked: true })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'scatter-judging' })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'scatter-reveal' })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'imposter-reveal' })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'reveal' })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'lobby' })).toBe(false);
		expect(playerNeedsAction({ ...base, phase: 'results' })).toBe(false);
	});
});

describe('CountdownHaptics', () => {
	it('fires once per urgent second and buzzes once at 0 when still unlocked', () => {
		const vibrate = vi.fn(() => true);
		const haptics = new CountdownHaptics(vibrate);

		expect(haptics.tick(7, 'question:1', true)).toBeNull();
		expect(haptics.tick(5, 'question:1', true)).toBe(35);
		expect(haptics.tick(5, 'question:1', true)).toBeNull();
		expect(haptics.tick(4, 'question:1', true)).toBe(35);
		expect(haptics.tick(3, 'question:1', true)).toEqual([45, 55, 45]);
		expect(haptics.tick(2, 'question:1', true)).toEqual([45, 55, 45]);
		expect(haptics.tick(1, 'question:1', true)).toEqual([75, 45, 110]);
		expect(haptics.tick(0, 'question:1', true)).toBe(180);
		expect(haptics.tick(0, 'question:1', true)).toBeNull();

		expect(vibrate).toHaveBeenNthCalledWith(1, 35);
		expect(vibrate).toHaveBeenNthCalledWith(2, 35);
		expect(vibrate).toHaveBeenNthCalledWith(3, [45, 55, 45]);
		expect(vibrate).toHaveBeenNthCalledWith(4, [45, 55, 45]);
		expect(vibrate).toHaveBeenNthCalledWith(5, [75, 45, 110]);
		expect(vibrate).toHaveBeenNthCalledWith(6, 180);
		expect(vibrate).toHaveBeenCalledTimes(6);
	});

	it('stops immediately and cancels vibration once the player locks in', () => {
		const vibrate = vi.fn(() => true);
		const haptics = new CountdownHaptics(vibrate);

		expect(haptics.tick(4, 'question:1', true)).toBe(35);
		expect(haptics.tick(3, 'question:1', false)).toBeNull();
		expect(vibrate).toHaveBeenLastCalledWith(0);
		expect(haptics.tick(2, 'question:1', false)).toBeNull();
		expect(haptics.tick(1, 'question:1', false)).toBeNull();
		expect(haptics.tick(0, 'question:1', false)).toBeNull();
		expect(vibrate).toHaveBeenCalledTimes(2);
	});

	it('does not buzz at 0 if the player arrived after the timer had already expired', () => {
		const vibrate = vi.fn(() => true);
		const haptics = new CountdownHaptics(vibrate);

		expect(haptics.tick(0, 'question:2', true)).toBeNull();
	});

	it('re-arms haptics cleanly when a new round starts or time is added', () => {
		const vibrate = vi.fn(() => true);
		const haptics = new CountdownHaptics(vibrate);

		expect(haptics.tick(5, 'question:1', true)).toBe(35);
		// Host adds time so countdown climbs back above threshold
		expect(haptics.tick(12, 'question:1', true)).toBeNull();
		expect(haptics.tick(5, 'question:1', true)).toBe(35);

		// Next round starts cleanly
		expect(haptics.tick(5, 'question:2', true)).toBe(35);
	});
});
