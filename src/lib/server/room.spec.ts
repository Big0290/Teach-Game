import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createRoom,
	disposeAllRooms,
	GameRoom,
	getRoom,
	JoinConflictError,
	reapIdleRooms
} from './rooms';

function play(room: GameRoom, names: string[]) {
	return names.map((name) => room.join(name, '🦊', 'spicy'));
}

function pickTileIds(tiles: { id: string; text: string }[], ordered: string[]): string[] {
	const pool = [...tiles];
	return ordered.map((word) => {
		const index = pool.findIndex((tile) => tile.text === word);
		if (index < 0) return '';
		const [tile] = pool.splice(index, 1);
		return tile?.id ?? '';
	});
}

afterEach(() => {
	vi.useRealTimers();
});

describe('room', () => {
	it('scores a correct éclair answer, keeps points in the lobby, and hides the key from the phone', () => {
		const room = new GameRoom('TEST', false);
		const [player] = play(room, ['Alex']);
		room.updateSettings({
			mode: 'eclair',
			rounds: 2,
			ai: false,
			showRules: false,
			basePoints: 800,
			speedBonus: false,
			spicyBonus: false
		});
		expect(room.snapshot('tv').poster).toBe('eclair');
		room.start();
		const view = room.snapshot('player', player.playerId);
		expect(view.choices?.length).toBeGreaterThan(0);
		expect(JSON.stringify(view)).not.toContain('"correct":true');
		const correct = view.choices?.find(
			(choice) =>
				choice.text === 'Tu veux qu’on se voie après l’école ?' ||
				choice.text === 'Je vais prendre une poutine, s’il vous plaît.' ||
				choice.text === 'J’ai oublié mes devoirs.' ||
				choice.text === 'Cette toune est malade.' ||
				choice.text === 'Je suis en retard.'
		);
		expect(correct).toBeTruthy();
		room.answer(player.playerId, { choiceId: correct?.id });
		expect(room.phase).toBe('reveal');
		expect(room.snapshot('tv').stamp).toBe('CLEAN');
		expect(room.snapshot('tv').hostLine).toBeTruthy();
		expect(room.players[0]?.score).toBe(800);
		room.next();
		room.endRound();
		expect(room.phase).toBe('results');
		expect(room.snapshot('tv').titles?.[0]?.title).toBeTruthy();
		room.next();
		expect(room.phase).toBe('lobby');
		expect(room.players[0]?.score).toBe(800);
	});

	it('hides a couch taboo word from the guesser, shows it to the ref, and buzzes only the active side', () => {
		const room = new GameRoom('MOTS', false);
		const people = play(room, ['Alex', 'Sam', 'Jo']);
		room.updateSettings({
			mode: 'taboo',
			ai: false,
			showRules: false,
			rounds: 1,
			tabooLayout: 'couch',
			tabooWord: 500,
			tabooPenalty: 200,
			streaks: false
		});
		room.start();
		const guesser = room.snapshot('player', people[0].playerId);
		const referee = room.snapshot('player', people[2].playerId);
		expect(guesser.taboo?.lookAway).toBe(true);
		expect(guesser.taboo?.french).toBeUndefined();
		expect(referee.taboo?.french).toBeTruthy();
		expect(referee.taboo?.forbidden?.length).toBe(3);
		const before = room.players.map((player) => player.score);
		room.taboo(people[2].playerId, 'buzz');
		expect(room.players[0]?.score).toBe(before[0] - 200);
		expect(room.players[1]?.score).toBe(before[1] - 200);
		expect(room.players[2]?.score).toBe(before[2]);
		expect(room.snapshot('tv').stamp).toBe('BUZZ');
	});

	it('claims the host once, removes a player, and pauses the clock', () => {
		const room = new GameRoom('HOST', false);
		const pair = room.pairCode ?? '';
		expect(room.claim('nope')).toBeNull();
		const host = room.claim(pair);
		expect(host).toBe(room.hostToken);
		expect(room.claim(pair)).toBeNull();
		const [player] = play(room, ['Alex']);
		room.updateSettings({ mode: 'eclair', ai: false, showRules: false, seconds: 30 });
		room.start();
		expect(room.endsAt).not.toBeNull();
		room.pause();
		expect(room.paused).toBe(true);
		expect(room.endsAt).toBeNull();
		room.pause();
		expect(room.paused).toBe(false);
		room.remove(player.playerId);
		expect(room.phase).toBe('results');
	});

	it('validates phrase tile order, grades un-locked drafts on expiry, and reports personal reveal feedback', () => {
		const room = new GameRoom('PHRS', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({
			mode: 'phrase',
			rounds: 2,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false
		});
		room.start();

		const view1 = room.snapshot('player', p1.playerId);
		const view2 = room.snapshot('player', p2.playerId);
		expect(view1.tiles?.length).toBeGreaterThan(2);

		// Build the exact sentence for p1 ("Je voudrais deux cafés s’il vous plaît")
		const ordered = ['Je', 'voudrais', 'deux', 'cafés', 's’il', 'vous', 'plaît'];
		const p1Ids = pickTileIds(view1.tiles ?? [], ordered);
		expect(p1Ids.every(Boolean)).toBe(true);
		expect(room.answer(p1.playerId, { tileIds: p1Ids })).toBe(true);

		// p2 builds the right sentence as a draft without hitting Lock it before expiry
		const p2Ids = pickTileIds(view2.tiles ?? [], ordered);
		room.draftTiles(p2.playerId, p2Ids);
		room.next(); // triggers expire() -> revealSolo()

		const rev1 = room.snapshot('player', p1.playerId);
		const rev2 = room.snapshot('player', p2.playerId);
		expect(rev1.phase).toBe('reveal');
		expect(rev1.reveal?.yourResult?.correct).toBe(true);
		expect(rev1.reveal?.yourResult?.delta).toBe(1000);
		expect(rev2.reveal?.yourResult?.correct).toBe(true);
		expect(rev2.reveal?.yourResult?.delta).toBe(1000);

		// Round 2: wrong order should fail and show submitted text
		room.next();
		const r2 = room.snapshot('player', p1.playerId);
		const wrongIds = [...(r2.tiles ?? []).slice(0, 3)].reverse().map((t) => t.id);
		expect(room.answer(p1.playerId, { tileIds: wrongIds })).toBe(true);
		room.next();
		const r2Rev = room.snapshot('player', p1.playerId);
		expect(r2Rev.reveal?.yourResult?.correct).toBe(false);
		expect(r2Rev.reveal?.yourResult?.submitted).toBeTruthy();

		// Phrase TV breakdown should include every player's submitted answer and timeouts
		const tvRev2 = room.snapshot('tv');
		const breakdown = tvRev2.reveal?.optionBreakdown ?? [];
		expect(breakdown.some((item) => item.correct)).toBe(true);
		expect(
			breakdown.some(
				(item) => !item.correct && item.pickers.some((picker) => picker.playerId === p1.playerId)
			)
		).toBe(true);
		expect(
			breakdown.some(
				(item) =>
					item.text.includes('timed out') &&
					item.pickers.some((picker) => picker.playerId === p2.playerId)
			)
		).toBe(true);
	});

	it('rejects bogus phrase locks, accepts late locks during timer grace, and is idempotent', () => {
		vi.useFakeTimers();
		const room = new GameRoom('GRCE', true);
		const [p1] = play(room, ['Alex']);
		room.updateSettings({
			mode: 'phrase',
			rounds: 1,
			ai: false,
			showRules: false,
			seconds: 20,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false
		});
		room.start();
		expect(room.phase).toBe('question');

		const view = room.snapshot('player', p1.playerId);
		const ordered = ['Je', 'voudrais', 'deux', 'cafés', 's’il', 'vous', 'plaît'];
		const ids = pickTileIds(view.tiles ?? [], ordered);
		expect(ids.every(Boolean)).toBe(true);

		expect(room.answer(p1.playerId, { tileIds: ['not-a-tile'] })).toBe(false);
		expect(room.answer(p1.playerId, { tileIds: [...ids, ids[0]] })).toBe(false);

		// Clock hits 0 → grace window, still accepting answers
		vi.advanceTimersByTime(20_000);
		expect(room.phase).toBe('question');
		expect(room.answer(p1.playerId, { tileIds: ids })).toBe(true);
		expect(room.phase).toBe('reveal');
		expect(room.snapshot('player', p1.playerId).reveal?.yourResult?.correct).toBe(true);
		expect(room.answer(p1.playerId, { tileIds: ids })).toBe(true);

		room.dispose();
	});

	it('grades phrases that reuse the same word twice (Arrête de te moquer de moi)', () => {
		const room = new GameRoom('DUPE', false);
		const [p1] = play(room, ['Alex']);
		room.updateSettings({
			mode: 'phrase',
			rounds: 12,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false
		});
		room.start();

		let guard = 0;
		while (guard < 24) {
			const snap = room.snapshot('player', p1.playerId);
			if (snap.phase === 'question' && snap.tiles?.some((tile) => tile.text === 'moquer')) {
				const ordered = ['Arrête', 'de', 'te', 'moquer', 'de', 'moi'];
				const ids = pickTileIds(snap.tiles ?? [], ordered);
				expect(ids.every(Boolean)).toBe(true);
				expect(new Set(ids).size).toBe(6);
				expect(room.answer(p1.playerId, { tileIds: ids })).toBe(true);
				expect(room.snapshot('player', p1.playerId).reveal?.yourResult?.correct).toBe(true);
				return;
			}
			room.next();
			guard += 1;
		}
		throw new Error('Did not reach the duplicate-word phrase card');
	});

	it('includes players who join during the intro rules briefing', () => {
		const room = new GameRoom('LATE', false);
		room.join('Alex', '🦊', 'chill');
		room.updateSettings({ mode: 'phrase', ai: false, showRules: true });
		room.start();
		expect(room.phase).toBe('intro');
		const late = room.join('Sam', '🐻', 'chill');
		room.next();
		expect(room.phase).toBe('question');
		expect(room.snapshot('player', late.playerId).tiles?.length).toBeGreaterThan(0);
	});

	it('runs Soirée Mix across eclair, phrase, and bluff with breakdowns, 2x finale, all-in wagers, mic hold, and phone recap', () => {
		const room = new GameRoom('MIXX', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({
			mode: 'mix',
			rounds: 3,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false,
			streaks: false,
			finalDouble: true,
			allowWager: true,
			autoAdvance: true
		});
		room.start();

		// Round 1: Éclair
		const tvR1 = room.snapshot('tv');
		expect(tvR1.mode).toBe('mix');
		expect(tvR1.roundMode).toBe('eclair');
		expect(tvR1.isFinalRound).toBe(false);
		const p1View1 = room.snapshot('player', p1.playerId);
		const p2View1 = room.snapshot('player', p2.playerId);
		const p1Right = p1View1.choices?.find(
			(c) =>
				c.text === 'Tu veux qu’on se voie après l’école ?' ||
				c.text === 'Je vais prendre une poutine, s’il vous plaît.' ||
				c.text === 'J’ai oublié mes devoirs.' ||
				c.text === 'Cette toune est malade.' ||
				c.text === 'Je suis en retard.'
		);
		const p2Wrong = p2View1.choices?.find((c) => c.text !== p1Right?.text);
		expect(p1Right).toBeTruthy();
		expect(p2Wrong).toBeTruthy();
		// p1 goes 2x all-in and hits (+2000); p2 goes 2x all-in from 0 and busts (clamped at 0)
		room.answer(p1.playerId, { choiceId: p1Right?.id, wager: true });
		room.answer(p2.playerId, { choiceId: p2Wrong?.id, wager: true });

		const tvRev1 = room.snapshot('tv');
		expect(tvRev1.phase).toBe('reveal');
		expect(tvRev1.reveal?.fastest?.playerId).toBe(p1.playerId);
		expect(
			tvRev1.reveal?.optionBreakdown?.some((opt) => opt.correct && opt.pickers.length === 1)
		).toBe(true);
		expect(
			tvRev1.reveal?.optionBreakdown?.some((opt) => !opt.correct && opt.pickers.length === 1)
		).toBe(true);
		expect(room.players[0]?.score).toBe(2000);
		expect(room.players[1]?.score).toBe(0);
		expect(tvRev1.autoAdvanceAt).not.toBeNull();

		// Mic hold pauses smart auto-advance and resumes when released
		room.setPronounceHold(p1.playerId, true);
		expect(room.snapshot('tv').autoAdvancePaused).toBe(true);
		expect(room.snapshot('tv').autoAdvanceAt).toBeNull();
		room.setPronounceHold(p1.playerId, false);
		expect(room.snapshot('tv').autoAdvancePaused).toBe(false);
		expect(room.snapshot('tv').autoAdvanceAt).not.toBeNull();

		// Round 2: La Phrase (verify prior round's pronunciation, stamp, reactions, speak, and celebration are cleared!)
		room.react(p1.playerId, '🔥');
		expect(room.snapshot('tv').reactions).toHaveLength(1);
		room.next();
		const tvR2 = room.snapshot('tv');
		expect(tvR2.roundMode).toBe('phrase');
		expect(tvR2.isFinalRound).toBe(false);
		expect(tvR2.pronunciation).toBeNull();
		expect(tvR2.stamp).toBeNull();
		expect(tvR2.speak).toBeNull();
		expect(tvR2.hostLine).toBeNull();
		expect(tvR2.reactions).toEqual([]);
		expect(tvR2.celebration).toBeNull();
		room.next(); // expire round 2 (both miss)
		expect(room.phase).toBe('reveal');

		// Round 3 (Final Round 2x): Le Bluff (verify prior round's pronunciation does not leak onto Bluff!)
		room.next();
		const tvR3 = room.snapshot('tv');
		expect(tvR3.phase).toBe('bluff-write');
		expect(tvR3.roundMode).toBe('bluff');
		expect(tvR3.isFinalRound).toBe(true);
		expect(tvR3.roundMultiplier).toBe(2);
		expect(tvR3.celebration?.kind).toBe('finale');
		expect(tvR3.pronunciation).toBeNull();
		expect(tvR3.stamp).toBeNull();
		expect(tvR3.speak).toBeNull();

		room.answer(p1.playerId, { text: 'To drop your mittens in snow' });
		room.answer(p2.playerId, { text: 'To order extra gravy' });
		expect(room.phase).toBe('bluff-vote');

		const p1Votes = room.snapshot('player', p1.playerId).votes ?? [];
		const p2Votes = room.snapshot('player', p2.playerId).votes ?? [];
		const truthChoiceP1 = p1Votes.find((v) => v.text !== 'To order extra gravy');
		const p1LieChoiceP2 = p2Votes.find((v) => v.text === 'To drop your mittens in snow');
		expect(truthChoiceP1).toBeTruthy();
		expect(p1LieChoiceP2).toBeTruthy();

		// p1 spots truth on 2x finale (+2000) AND fools p2 on 2x finale (+1000) => +3000!
		room.vote(p1.playerId, truthChoiceP1!.id, false);
		room.vote(p2.playerId, p1LieChoiceP2!.id, false);

		const tvBluffRev = room.snapshot('tv');
		expect(tvBluffRev.phase).toBe('bluff-reveal');
		const truthCard = tvBluffRev.reveal?.bluffBreakdown?.find((b) => b.isTruth);
		const p1LieCard = tvBluffRev.reveal?.bluffBreakdown?.find(
			(b) => b.author?.playerId === p1.playerId
		);
		expect(truthCard?.fooled.map((f) => f.playerId)).toEqual([p1.playerId]);
		expect(p1LieCard?.fooled.map((f) => f.playerId)).toEqual([p2.playerId]);
		expect(p1LieCard?.pointsEarned).toBe(1000);
		expect(room.players[0]?.score).toBe(5000);

		// Advance to Results: verify personalized phone recap puts missed phrases first
		room.next();
		expect(room.phase).toBe('results');
		const p1Recap = room.snapshot('player', p1.playerId).recap ?? [];
		expect(p1Recap).toHaveLength(3);
		expect(p1Recap[0]?.missed).toBe(true);
		expect(p1Recap[0]?.mode).toBe('phrase');
		expect(p1Recap.filter((r) => !r.missed)).toHaveLength(2);
		expect(room.snapshot('tv').celebration?.kind).toBe('podium');
	});

	it('increments revision monotonically on state changes for unchanged-poll short-circuiting', () => {
		const room = new GameRoom('REVS', false);
		const r0 = room.revision;
		const [p1] = play(room, ['Alex']);
		const r1 = room.revision;
		expect(r1).toBeGreaterThan(r0);
		expect(room.snapshot('tv').revision).toBe(r1);
		room.updateSettings({ mode: 'eclair', rounds: 1, showRules: false });
		const r2 = room.revision;
		expect(r2).toBeGreaterThan(r1);
		room.start();
		const r3 = room.revision;
		expect(r3).toBeGreaterThan(r2);
		expect(room.snapshot('player', p1.playerId).revision).toBe(r3);
	});

	it('wakes waitForChange waiters as soon as revision advances', async () => {
		const room = new GameRoom('WAIT', false);
		const since = room.revision;
		const pending = room.waitForChange(since, 5_000);
		queueMicrotask(() => {
			room.updateSettings({ mode: 'eclair', showRules: false });
		});
		await expect(pending).resolves.toBe(true);
		expect(room.revision).toBeGreaterThan(since);
	});

	it('reclaims existing seat for same clientKey and rejects duplicate display names', () => {
		const room = new GameRoom('SEAT', false);
		const first = room.join('Élodie', '🦊', 'chill', { clientKey: 'device-1' });
		expect(first.reclaimed).toBe(false);
		expect(room.players).toHaveLength(1);

		// Different device with same normalized name (case/accent/spacing insensitive) -> 409 conflict
		expect(() => room.join(' elodie ', '🐻', 'spicy', { clientKey: 'device-2' })).toThrow(
			JoinConflictError
		);
		expect(() => room.join('ELODIE', '🦉', 'chill')).toThrow(JoinConflictError);
		expect(room.players).toHaveLength(1);

		// Second device with distinct name succeeds
		const second = room.join('Marc', '🐻', 'spicy', { clientKey: 'device-2' });
		expect(second.reclaimed).toBe(false);
		expect(room.players).toHaveLength(2);

		// Give first player points, then reclaim with same clientKey (even with new name/level/avatar)
		room.players[0].score = 1500;
		const reclaimed = room.join('Elo', '🦄', 'spicy', { clientKey: 'device-1' });
		expect(reclaimed.reclaimed).toBe(true);
		expect(reclaimed.playerId).toBe(first.playerId);
		expect(reclaimed.playerToken).toBe(first.playerToken);
		expect(room.players).toHaveLength(2);
		expect(room.players[0].score).toBe(1500);
		expect(room.players[0].name).toBe('Elo');
		expect(room.players[0].level).toBe('spicy');
		expect(room.players[0].avatar).toBe('🦄');

		// Reclaiming with another player's name is rejected
		expect(() => room.join('marc', '🦄', 'spicy', { clientKey: 'device-1' })).toThrow(
			JoinConflictError
		);

		// Removing a player frees both name and clientKey
		room.remove(second.playerId);
		const rejoined = room.join('Marc', '🐸', 'chill', { clientKey: 'device-2' });
		expect(rejoined.reclaimed).toBe(false);
		expect(rejoined.playerId).not.toBe(second.playerId);
	});

	it('tracks distinct gameScore and cumulative room score across matches and supports host timer/score controls', () => {
		const room = new GameRoom('DUAL', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({
			mode: 'eclair',
			rounds: 1,
			seconds: 15,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false,
			streaks: false,
			finalDouble: false
		});

		// Game 1: Alex scores 1000
		room.start();
		const endsBefore = room.endsAt!;
		expect(room.extendTimer(15)).toBe(true);
		expect(room.endsAt!).toBeGreaterThanOrEqual(endsBefore + 14_000);

		const v1a = room.snapshot('player', p1.playerId);
		const v1b = room.snapshot('player', p2.playerId);
		const target1 = 'Tu veux qu’on se voie après l’école ?';
		room.answer(p1.playerId, {
			choiceId: v1a.choices?.find((c) => c.text === target1)?.id
		});
		room.answer(p2.playerId, {
			choiceId: v1b.choices?.find((c) => c.text !== target1)?.id
		});
		room.next();
		expect(room.phase).toBe('results');

		const afterGame1 = room.snapshot('tv').players;
		expect(afterGame1.find((p) => p.id === p1.playerId)?.gameScore).toBe(1000);
		expect(afterGame1.find((p) => p.id === p1.playerId)?.score).toBe(1000);
		expect(room.snapshot('tv').celebration?.kind).toBe('podium');

		// Tweaking settings while viewing results must NOT kick the TV off the podium
		room.updateSettings({ sound: false });
		expect(room.phase).toBe('results');

		// Host gives Sam +250 bonus points
		expect(room.adjustScore(p2.playerId, 250)).toBe(true);
		expect(room.snapshot('tv').players.find((p) => p.id === p2.playerId)?.score).toBe(250);
		expect(room.snapshot('tv').players.find((p) => p.id === p2.playerId)?.gameScore).toBe(250);

		// Game 2: gameScore resets to 0 while room score persists
		room.start();
		const startGame2 = room.snapshot('tv').players;
		expect(startGame2.find((p) => p.id === p1.playerId)?.gameScore).toBe(0);
		expect(startGame2.find((p) => p.id === p1.playerId)?.score).toBe(1000);
		expect(startGame2.find((p) => p.id === p2.playerId)?.gameScore).toBe(0);
		expect(startGame2.find((p) => p.id === p2.playerId)?.score).toBe(250);

		// Sam wins Game 2 (+1000): Sam has gameScore 1000 / room 1250; Alex has gameScore 0 / room 1000
		const v2a = room.snapshot('player', p1.playerId);
		const v2b = room.snapshot('player', p2.playerId);
		room.answer(p1.playerId, {
			choiceId: v2a.choices?.find((c) => c.text !== target1)?.id
		});
		room.answer(p2.playerId, {
			choiceId: v2b.choices?.find((c) => c.text === target1)?.id
		});
		room.next();
		const afterGame2 = room.snapshot('tv').players;
		expect(afterGame2.find((p) => p.id === p2.playerId)?.gameScore).toBe(1000);
		expect(afterGame2.find((p) => p.id === p2.playerId)?.score).toBe(1250);
		expect(afterGame2.find((p) => p.id === p1.playerId)?.gameScore).toBe(0);
		expect(afterGame2.find((p) => p.id === p1.playerId)?.score).toBe(1000);

		// Host reset zeros both
		room.resetScores();
		const afterReset = room.snapshot('tv').players;
		expect(afterReset.every((p) => p.score === 0 && p.gameScore === 0)).toBe(true);
	});

	it('auto-fills house decoys during Le Bluff when bluffAssist is enabled and does not award decoy points', () => {
		const room = new GameRoom('BLFA', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({
			mode: 'bluff',
			rounds: 1,
			ai: false,
			showRules: false,
			bluffAssist: true,
			bluffTruth: 1000,
			bluffFool: 500
		});
		room.start();
		expect(room.phase).toBe('bluff-write');
		// Nobody submits a lie before timer expires -> host/timer advances to vote
		room.next();
		expect(room.phase).toBe('bluff-vote');
		const voteView = room.snapshot('player', p1.playerId);
		// Real meaning + at least 2 house decoys so voting is still playable
		expect(voteView.votes?.length).toBeGreaterThanOrEqual(3);

		// p1 votes for a decoy, p2 votes for the truth
		const tvVote = room.snapshot('tv');
		const truthVote = tvVote.votes?.find((v) => v.text.includes('half-asleep'));
		const decoyVote = voteView.votes?.find((v) => v.id !== truthVote?.id);
		expect(truthVote).toBeTruthy();
		expect(decoyVote).toBeTruthy();
		room.vote(p1.playerId, decoyVote!.id);
		room.vote(p2.playerId, truthVote!.id);

		const tvRev = room.snapshot('tv');
		expect(tvRev.phase).toBe('bluff-reveal');
		// p1 got 0, p2 got 1000, and house decoys show author: null, isTruth: false, pointsEarned: 0
		expect(tvRev.players.find((p) => p.id === p1.playerId)?.gameScore).toBe(0);
		expect(tvRev.players.find((p) => p.id === p2.playerId)?.gameScore).toBe(1000);
		const decoys = (tvRev.reveal?.bluffBreakdown ?? []).filter(
			(item) => !item.isTruth && item.author === null
		);
		expect(decoys.length).toBeGreaterThanOrEqual(2);
		expect(decoys.every((item) => item.pointsEarned === 0)).toBe(true);
		// Players also receive pronunciation note during reveal for distant-player phone board
		expect(room.snapshot('player', p1.playerId).pronunciation).toBeTruthy();
	});

	it('preserves mid-round seat state on clientKey reclaim, stakes Game 2 all-in on gameScore, and supports skipBluff without duplicate truth cards', () => {
		const room = new GameRoom('EDGE', false);
		const p1 = room.join('Alex', '🦊', 'spicy', { clientKey: 'dev-a' });
		const p2 = room.join('Sam', '🐻', 'spicy', { clientKey: 'dev-b' });
		room.updateSettings({
			mode: 'eclair',
			rounds: 1,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false,
			streaks: false,
			finalDouble: false,
			allowWager: true
		});
		room.start();

		// Mid-round reclaim from same device should preserve existing seat/name/level
		const midReclaim = room.join('DifferentName', '👻', 'chill', { clientKey: 'dev-a' });
		expect(midReclaim.reclaimed).toBe(true);
		expect(midReclaim.playerId).toBe(p1.playerId);
		expect(room.players.find((p) => p.id === p1.playerId)?.name).toBe('Alex');
		expect(room.players.find((p) => p.id === p1.playerId)?.level).toBe('spicy');

		// Game 1: Alex scores 1000
		const v1a = room.snapshot('player', p1.playerId);
		const v1b = room.snapshot('player', p2.playerId);
		const target = 'Tu veux qu’on se voie après l’école ?';
		room.answer(p1.playerId, { choiceId: v1a.choices?.find((c) => c.text === target)?.id });
		room.answer(p2.playerId, { choiceId: v1b.choices?.find((c) => c.text !== target)?.id });
		room.next();
		expect(room.phase).toBe('results');
		expect(room.players.find((p) => p.id === p1.playerId)?.score).toBe(1000);

		// Game 2: Alex starts at gameScore 0, goes 2x all-in and misses -> room score 1000 stays intact!
		room.start();
		const v2a = room.snapshot('player', p1.playerId);
		const v2b = room.snapshot('player', p2.playerId);
		room.answer(p1.playerId, {
			choiceId: v2a.choices?.find((c) => c.text !== target)?.id,
			wager: true
		});
		room.answer(p2.playerId, {
			choiceId: v2b.choices?.find((c) => c.text === target)?.id
		});
		expect(room.players.find((p) => p.id === p1.playerId)?.gameScore).toBe(0);
		expect(room.players.find((p) => p.id === p1.playerId)?.score).toBe(1000);
		expect(room.players.find((p) => p.id === p1.playerId)?.lastDelta).toBe(0);
		room.next();

		// Game 3 (Bluff): p1 skips via bluffAssist, p2 submits exact real meaning -> no duplicate truth cards!
		room.updateSettings({
			mode: 'bluff',
			rounds: 1,
			ai: false,
			showRules: false,
			bluffAssist: true
		});
		room.start();
		room.answer(p1.playerId, { skipBluff: true });
		room.answer(p2.playerId, { text: 'To look half-asleep, with glazed eyes.' });
		expect(room.phase).toBe('bluff-vote');
		const tvVotes = room.snapshot('tv').votes ?? [];
		const truthMatches = tvVotes.filter((v) => v.text.includes('half-asleep'));
		expect(truthMatches).toHaveLength(1);
		expect(tvVotes.length).toBeGreaterThanOrEqual(3);
	});

	it('runs L’Imposteur with secret role isolation, leak rejection, voting, and caught/escaped scoring', () => {
		const room = new GameRoom('IMPS', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({ mode: 'imposter', rounds: 2, ai: false, showRules: false });
		room.start();
		expect(room.phase).toBe('lobby');
		expect(room.note).toContain('3 players');

		const p3 = room.join('Lina', '🐸', 'chill');
		room.start();
		expect(room.phase).toBe('imposter-clue');

		const all = [p1, p2, p3];
		const views = all.map((p) => room.snapshot('player', p.playerId));
		const impIdx = views.findIndex((v) => v.imposter?.isImposter);
		expect(impIdx).toBeGreaterThanOrEqual(0);
		expect(views.filter((v) => v.imposter?.isImposter)).toHaveLength(1);

		// TV and Imposter never see the secret word during clue phase
		const tvClue = room.snapshot('tv');
		expect(tvClue.imposter?.secretWord).toBeUndefined();
		expect(views[impIdx]?.imposter?.secretWord).toBeUndefined();
		expect(views[impIdx]?.imposter?.hint).toBeTruthy();

		const crewView = views.find((v) => !v.imposter?.isImposter)!;
		expect(crewView.imposter?.secretWord).toBeTruthy();

		// Submitting a clue containing the exact secret word is rejected
		const crewPlayer = all.find((_, idx) => idx !== impIdx)!;
		const leakAttempt = room.submitImposterClue(
			crewPlayer.playerId,
			crewView.imposter!.secretWord!
		);
		expect(leakAttempt.ok).toBe(false);

		// All 3 players submit valid clues -> automatically opens imposter-vote
		expect(room.submitImposterClue(p1.playerId, 'chaud').ok).toBe(true);
		expect(room.submitImposterClue(p2.playerId, 'fromage').ok).toBe(true);
		expect(room.submitImposterClue(p3.playerId, 'soirée').ok).toBe(true);
		expect(room.phase).toBe('imposter-vote');
		expect(room.snapshot('tv').imposter?.clues).toHaveLength(3);

		// Both crewmates vote for the Imposter -> Imposter caught!
		const imposterPlayer = all[impIdx];
		const crewPlayers = all.filter((_, idx) => idx !== impIdx);
		room.vote(crewPlayers[0].playerId, imposterPlayer.playerId);
		room.vote(crewPlayers[1].playerId, imposterPlayer.playerId);
		// Self-vote is blocked; Imposter votes for crew[0]
		room.vote(imposterPlayer.playerId, imposterPlayer.playerId);
		expect(room.phase).toBe('imposter-vote');
		room.vote(imposterPlayer.playerId, crewPlayers[0].playerId);

		expect(room.phase).toBe('imposter-reveal');
		const tvRev = room.snapshot('tv');
		expect(tvRev.imposter?.reveal?.caught).toBe(true);
		expect(tvRev.imposter?.reveal?.imposter.playerId).toBe(imposterPlayer.playerId);
		expect(tvRev.players.find((p) => p.id === crewPlayers[0].playerId)?.gameScore).toBe(1000);
		expect(tvRev.players.find((p) => p.id === imposterPlayer.playerId)?.gameScore).toBe(0);
	});

	it('runs Le Petit Bac (Scattergories) with drafts, duplicate zeroing, and live host score overrides', async () => {
		const room = new GameRoom('SCAT', false);
		const p1 = room.join('Alex', '🦊', 'chill');
		const p2 = room.join('Sam', '🐻', 'spicy');
		room.updateSettings({
			mode: 'scattergories',
			rounds: 1,
			ai: false,
			showRules: false,
			scatterUnique: 300,
			finalDouble: false
		});
		room.start();
		expect(room.phase).toBe('scatter-write');

		const v1 = room.snapshot('player', p1.playerId);
		const v2 = room.snapshot('player', p2.playerId);
		expect(v1.scatter?.yourPromptCount).toBe(3);
		expect(v2.scatter?.yourPromptCount).toBe(4);
		const letter = v1.scatter!.letter;

		// p1 submits via explicit lock; p2 leaves drafts and host expires timer
		room.answer(p1.playerId, {
			answers: [`${letter}pple`, `${letter}oisson`, `${letter}arotte`]
		});
		room.draftScatter(p2.playerId, [
			`${letter}pple`, // duplicate with p1!
			`${letter}ateau`,
			'ZZZ', // wrong starting letter unless letter === Z (excluded from default wheel)
			`${letter}able`
		]);
		room.next(); // triggers async judgeScatter (deterministic fallback in non-live test mode)
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(room.phase).toBe('scatter-reveal');
		const rev1 = room.snapshot('tv');
		const p1Before = rev1.players.find((p) => p.id === p1.playerId)!;
		const p2Before = rev1.players.find((p) => p.id === p2.playerId)!;
		// Cat 0 duplicate (0), p1 unique on cat 1 & 2 (600), p2 unique on cat 1 & 3 (600)
		expect(p1Before.gameScore).toBe(600);
		expect(p2Before.gameScore).toBe(600);

		// Host rejects p2's cat 0 answer -> p1's cat 0 becomes unique AND completes p1's 3/3 sheet (+300 + 200 bonus = 1100)!
		expect(room.overrideScatterAnswer(p2.playerId, 0, false)).toBe(true);
		const rev2 = room.snapshot('tv');
		expect(rev2.scatter?.judgedBy).toBe('host');
		expect(rev2.players.find((p) => p.id === p1.playerId)?.gameScore).toBe(1100);
		expect(rev2.players.find((p) => p.id === p1.playerId)?.score).toBe(1100);
		expect(rev2.players.find((p) => p.id === p2.playerId)?.gameScore).toBe(600);
	});

	it('awards Spicy +25% bonus, Underdog Comeback +150, French slang lobby reactions, and French night ranks', () => {
		const room = new GameRoom('TEEN', false);
		const p1 = room.join('Alex', '🦊', 'spicy');
		const p2 = room.join('Sam', '🐻', 'chill');
		const p3 = room.join('Lina', '🐸', 'chill');

		// Lobby French slang reaction sticker works before game starts
		room.react(p1.playerId, 'malade');
		const lobbySnap = room.snapshot('tv');
		expect(lobbySnap.reactions).toHaveLength(1);
		expect(lobbySnap.reactions[0]).toMatchObject({ emoji: '🔥', label: 'MALADE!' });

		room.updateSettings({
			mode: 'eclair',
			rounds: 2,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: true,
			streaks: false,
			finalDouble: false
		});
		room.start();

		// Round 1: Alex (Spicy) and Sam (Chill) both answer right, Lina misses
		const target1 = 'Tu veux qu’on se voie après l’école ?';
		const v1a = room.snapshot('player', p1.playerId);
		const v1b = room.snapshot('player', p2.playerId);
		const v1c = room.snapshot('player', p3.playerId);
		room.answer(p1.playerId, { choiceId: v1a.choices?.find((c) => c.text === target1)?.id });
		room.answer(p2.playerId, { choiceId: v1b.choices?.find((c) => c.text === target1)?.id });
		room.answer(p3.playerId, { choiceId: v1c.choices?.find((c) => c.text !== target1)?.id });

		const rev1 = room.snapshot('tv');
		expect(rev1.players.find((p) => p.id === p1.playerId)?.gameScore).toBe(1250);
		expect(rev1.players.find((p) => p.id === p1.playerId)?.lastBonusTag).toBe('SPICY +25%');
		expect(rev1.players.find((p) => p.id === p2.playerId)?.gameScore).toBe(1000);
		expect(rev1.players.find((p) => p.id === p1.playerId)?.rankTitle).toBe('Client du Dép');

		// Round 2: Lina (bottom half trailing by 1250) answers right -> gets COMEBACK +150 (1000 + 150 = 1150)!
		room.next();
		const target2 = 'Je vais prendre une poutine, s’il vous plaît.';
		const v2a = room.snapshot('player', p1.playerId);
		const v2b = room.snapshot('player', p2.playerId);
		const v2c = room.snapshot('player', p3.playerId);
		room.answer(p1.playerId, { choiceId: v2a.choices?.find((c) => c.text !== target2)?.id });
		room.answer(p2.playerId, { choiceId: v2b.choices?.find((c) => c.text !== target2)?.id });
		room.answer(p3.playerId, { choiceId: v2c.choices?.find((c) => c.text === target2)?.id });

		const rev2 = room.snapshot('tv');
		expect(rev2.players.find((p) => p.id === p3.playerId)?.gameScore).toBe(1150);
		expect(rev2.players.find((p) => p.id === p3.playerId)?.lastBonusTag).toBe('COMEBACK +150');

		// Results populate statLine superlatives
		room.next();
		const resSnap = room.snapshot('tv');
		expect(resSnap.phase).toBe('results');
		expect(resSnap.players.find((p) => p.id === p1.playerId)?.statLine).toBeTruthy();
	});

	it('reaps idle rooms without listeners past TTL while keeping active rooms alive', () => {
		disposeAllRooms();
		const idleRoom = createRoom(new URL('http://localhost:3000/api/rooms'));
		const activeRoom = createRoom(new URL('http://localhost:3000/api/rooms'));
		const unsub = activeRoom.subscribe('tv', undefined, () => {});
		const staleTime = Date.now() - 5 * 60 * 60 * 1000;
		idleRoom.lastActivityAt = staleTime;
		activeRoom.lastActivityAt = staleTime;

		const reaped = reapIdleRooms(Date.now());
		expect(reaped).toBe(1);
		expect(getRoom(idleRoom.code)).toBeUndefined();
		expect(getRoom(activeRoom.code)).toBe(activeRoom);

		unsub();
		disposeAllRooms();
	});

	it('exposes sfx and reveal-only speak/hostSpeak to distant player snapshots without leaking answers', () => {
		const room = new GameRoom('DIST', false);
		const [p1, p2] = play(room, ['Alex', 'Sam']);
		room.updateSettings({
			mode: 'eclair',
			rounds: 1,
			ai: false,
			showRules: false,
			sound: true,
			hostVoice: true
		});
		room.start();

		// Question phase: sfx is exposed, but speak and hostSpeak must NOT leak the answer
		const qSnap = room.snapshot('player', p1.playerId);
		expect(qSnap.phase).toBe('question');
		expect(qSnap.sfx).toBe('tick');
		expect(qSnap.speak).toBeNull();

		// Lock in first player -> lock sfx propagates to player snapshots
		const choice = qSnap.choices?.[0];
		expect(choice).toBeTruthy();
		room.answer(p1.playerId, { choiceId: choice?.id });
		const midSnap = room.snapshot('player', p2.playerId);
		expect(midSnap.sfx).toBe('lock');
		expect(midSnap.speak).toBeNull();

		// Reveal phase -> speak + hostSpeak + reveal sfx are available for opt-in distant phone audio
		room.next();
		const revSnap = room.snapshot('player', p1.playerId);
		expect(revSnap.phase).toBe('reveal');
		expect(revSnap.speak).toBeTruthy();
		expect(revSnap.hostSpeak).toBeTruthy();
		expect(revSnap.sfx).toBeTruthy();

		// Results phase -> fanfare sfx + hostSpeak exposed, speak cleared
		room.next();
		const resSnap = room.snapshot('player', p1.playerId);
		expect(resSnap.phase).toBe('results');
		expect(resSnap.sfx).toBe('fanfare');
		expect(resSnap.hostSpeak).toBeTruthy();
		expect(resSnap.speak).toBeNull();

		// Taboo phase -> speak must stay hidden from players so guesser cannot hear/see target
		const tabooRoom = new GameRoom('TABD', false);
		const [t1] = play(tabooRoom, ['Alex', 'Sam', 'Jo']);
		tabooRoom.updateSettings({ mode: 'taboo', rounds: 1, ai: false, showRules: false });
		tabooRoom.start();
		const tabooSnap = tabooRoom.snapshot('player', t1.playerId);
		expect(tabooSnap.phase).toBe('taboo');
		expect(tabooSnap.speak).toBeNull();
	});
});
