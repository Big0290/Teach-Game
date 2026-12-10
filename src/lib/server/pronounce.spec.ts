import { describe, expect, it } from 'vitest';
import { gradePronunciation, PRONOUNCE_BONUS_POINTS } from './pronounce';
import { GameRoom } from './rooms';

describe('French pronunciation grading', () => {
	it('grades exact and mildly accent-varied French transcripts as passing', () => {
		const exact = gradePronunciation(
			'Tu veux qu’on se voie après l’école ?',
			"Tu veux qu'on se voit apres l'ecole"
		);
		expect(exact.scorePct).toBe(100);
		expect(exact.passed).toBe(true);
		expect(exact.bonus).toBe(PRONOUNCE_BONUS_POINTS);
		expect(exact.words.every((w) => w.hit)).toBe(true);
	});

	it('marks missed words accurately and withholds bonus below threshold', () => {
		const partial = gradePronunciation(
			'Je voudrais deux cafés s’il vous plaît',
			'Je voudrais trois thé'
		);
		expect(partial.passed).toBe(false);
		expect(partial.bonus).toBe(0);
		expect(partial.words[0]?.hit).toBe(true);
		expect(partial.words[1]?.hit).toBe(true);
		expect(partial.words[2]?.hit).toBe(false);
	});
});

describe('GameRoom engagement audio features', () => {
	it('supports slow replay (0.75x), reaction SFX, and once-per-round pronunciation bonuses', () => {
		const room = new GameRoom('AUDIO', false);
		const player = room.join('Alex', '🦊', 'spicy');
		room.updateSettings({
			mode: 'eclair',
			rounds: 2,
			ai: false,
			showRules: false,
			basePoints: 800,
			speedBonus: false,
			spicyBonus: false,
			hostVoice: true,
			music: true
		});
		room.start();

		const view = room.snapshot('player', player.playerId);
		const correct = view.choices?.find((c) => c.text === 'Tu veux qu’on se voie après l’école ?');
		expect(correct).toBeTruthy();
		room.answer(player.playerId, { choiceId: correct?.id });

		const tvReveal = room.snapshot('tv');
		expect(tvReveal.phase).toBe('reveal');
		expect(tvReveal.speakRate).toBe(1);
		expect(tvReveal.hostSpeak).toBeTruthy();

		room.replay(0.75);
		expect(room.snapshot('tv').speakRate).toBe(0.75);

		// Audio mixer controls still update live during active rounds without changing game mode
		room.updateSettings({ mode: 'taboo', musicVolume: 15, sfxVolume: 60, voiceVolume: 90 });
		expect(room.settings.mode).toBe('eclair');
		expect(room.settings.musicVolume).toBe(15);
		expect(room.settings.sfxVolume).toBe(60);
		expect(room.settings.voiceVolume).toBe(90);

		room.react(player.playerId, '🔥');
		expect(room.snapshot('tv').sfx).toBe('react-fire');

		const target = room.pronounceTargetFor(player.playerId);
		expect(target).toBeTruthy();
		const grade = gradePronunciation(target ?? '', target ?? '');
		const attempt = room.recordPronunciation(player.playerId, grade);
		expect(attempt?.passed).toBe(true);
		expect(room.players[0]?.score).toBe(800 + PRONOUNCE_BONUS_POINTS);
		expect(room.pronounceTargetFor(player.playerId)).toBeNull();
	});
});
