import { describe, expect, it } from 'vitest';
import { HostDirector, STATIC_HOST_LINES } from './host';
import { rulesFor, STATIC_RULES_SCRIPTS } from './rules';
import { defaultSettings } from './settings';
import { GameRoom } from '../server/rooms';
import { MAX_TTS_TEXT_LENGTH } from '../server/tts';

describe('mode-aware rules briefings', () => {
	it('produces 3 steps and tailored scripts for all modes and taboo variants', () => {
		for (const mode of [
			'eclair',
			'phrase',
			'bluff',
			'taboo',
			'imposter',
			'scattergories'
		] as const) {
			const briefing = rulesFor(defaultSettings(mode));
			expect(briefing.mode).toBe(mode);
			expect(briefing.steps).toHaveLength(3);
			expect(briefing.spokenScript.length).toBeGreaterThan(40);
			expect(briefing.spokenScript.length).toBeLessThanOrEqual(MAX_TTS_TEXT_LENGTH);
		}

		const couchFr = rulesFor({
			...defaultSettings('taboo'),
			tabooLayout: 'couch',
			clueLanguage: 'french'
		});
		const foreheadFrang = rulesFor({
			...defaultSettings('taboo'),
			tabooLayout: 'forehead',
			clueLanguage: 'franglais'
		});
		expect(couchFr.spokenScript).toContain('French only');
		expect(foreheadFrang.spokenScript).toContain('forehead');
		expect(STATIC_RULES_SCRIPTS.every((item) => item.text.length <= MAX_TTS_TEXT_LENGTH)).toBe(
			true
		);
	});
});

describe('HostDirector commentary variety', () => {
	it('rotates through situational pools without repeating back-to-back', () => {
		const director = new HostDirector();
		const seenWrong: string[] = [];
		for (let i = 0; i < 12; i += 1) {
			seenWrong.push(director.solo({ allWrong: true, streak: 0 }));
		}
		expect(new Set(seenWrong).size).toBeGreaterThanOrEqual(5);
		for (let i = 1; i < seenWrong.length; i += 1) {
			expect(seenWrong[i]).not.toBe(seenWrong[i - 1]);
		}

		expect(director.solo({ allWrong: false, streak: 4, streakName: 'Alex' })).toContain('Alex');
		expect(director.bluff({ liar: 'Sam', fooled: 2 })).toContain('Sam');
		expect(director.imposter({ imposterName: 'Lina', caught: true, caughtCount: 2 })).toContain(
			'Lina'
		);
		expect(
			director.scattergories({
				topName: 'Alex',
				topPoints: 900,
				duplicateCount: 0,
				anyScored: true
			})
		).toContain('Alex');
		expect(director.results({ winnerName: 'Jo', closeFinish: true })).toContain('Jo');
		expect(director.results({ tied: true })).toBeTruthy();
		expect(STATIC_HOST_LINES.length).toBeGreaterThanOrEqual(35);
	});
});

describe('GameRoom pre-game intro phase', () => {
	it('shows the rules briefing before Round 1 by default and skips it when showRules is false', () => {
		const room = new GameRoom('RULE', false);
		room.join('Alex', '🦊', 'chill');
		room.updateSettings({ mode: 'eclair', ai: false, showRules: true });
		room.start();

		const introSnap = room.snapshot('tv');
		expect(introSnap.phase).toBe('intro');
		expect(introSnap.rules?.mode).toBe('eclair');
		expect(introSnap.hostSpeak).toBe(introSnap.rules?.spokenScript);

		const prevNonce = introSnap.hostSpeakNonce;
		room.replay();
		expect(room.snapshot('tv').hostSpeakNonce).toBe(prevNonce + 1);

		room.next();
		expect(room.phase).toBe('question');
		expect(room.snapshot('tv').rules).toBeNull();

		const fastRoom = new GameRoom('FAST', false);
		fastRoom.join('Alex', '🦊', 'chill');
		fastRoom.updateSettings({ mode: 'eclair', ai: false, showRules: false });
		fastRoom.start();
		expect(fastRoom.phase).toBe('question');
	});
});
