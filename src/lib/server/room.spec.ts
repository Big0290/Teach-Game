import { describe, expect, it } from 'vitest';
import { createRoom, disposeAllRooms, GameRoom, getRoom, reapIdleRooms } from './rooms';

function play(room: GameRoom, names: string[]) {
	return names.map((name) => room.join(name, '🦊', 'spicy'));
}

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
			speedBonus: false
		});
		expect(room.snapshot('tv').poster).toBe('eclair');
		room.start();
		const view = room.snapshot('player', player.playerId);
		expect(view.choices?.length).toBeGreaterThan(0);
		expect(JSON.stringify(view)).not.toContain('"correct":true');
		const correct = view.choices?.find(
			(choice) =>
				choice.text.includes('école') ||
				choice.text.includes('poutine') ||
				choice.text.includes('devoirs') ||
				choice.text.includes('malade') ||
				choice.text.includes('retard')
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
			speedBonus: false
		});
		room.start();

		const view1 = room.snapshot('player', p1.playerId);
		const view2 = room.snapshot('player', p2.playerId);
		expect(view1.tiles?.length).toBeGreaterThan(2);

		// Build the exact sentence for p1 ("Je voudrais deux cafés s’il vous plaît")
		const ordered = ['Je', 'voudrais', 'deux', 'cafés', 's’il', 'vous', 'plaît'];
		const p1Ids = ordered.map((word) => view1.tiles?.find((t) => t.text === word)?.id ?? '');
		expect(p1Ids.every(Boolean)).toBe(true);
		room.answer(p1.playerId, { tileIds: p1Ids });

		// p2 builds the right sentence as a draft without hitting Lock it before expiry
		const p2Ids = ordered.map((word) => view2.tiles?.find((t) => t.text === word)?.id ?? '');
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
		room.answer(p1.playerId, { tileIds: wrongIds });
		room.next();
		const r2Rev = room.snapshot('player', p1.playerId);
		expect(r2Rev.reveal?.yourResult?.correct).toBe(false);
		expect(r2Rev.reveal?.yourResult?.submitted).toBeTruthy();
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
				c.text.includes('école') ||
				c.text.includes('poutine') ||
				c.text.includes('devoirs') ||
				c.text.includes('malade') ||
				c.text.includes('retard')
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
});
