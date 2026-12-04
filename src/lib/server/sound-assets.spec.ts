import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DiskAudioStore } from './audio-store';
import {
	buildMusicRequestBody,
	buildSfxRequestBody,
	generateMusicAsset,
	generateSfxAsset,
	MUSIC_CATALOG,
	SFX_CATALOG
} from './sound-assets';
import { extractWordTimings, synthesizeSpeech } from './tts';

const ORIGINAL_ENV = {
	ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
	ELEVENLABS_VOICE_FR_CA: process.env.ELEVENLABS_VOICE_FR_CA,
	ELEVENLABS_VOICE_HOST: process.env.ELEVENLABS_VOICE_HOST,
	ELEVENLABS_MODEL: process.env.ELEVENLABS_MODEL,
	ELEVENLABS_SFX_MODEL: process.env.ELEVENLABS_SFX_MODEL,
	ELEVENLABS_MUSIC_MODEL: process.env.ELEVENLABS_MUSIC_MODEL
};

const tempDirs: string[] = [];

async function makeTempStore(): Promise<DiskAudioStore> {
	const dir = await mkdtemp(join(tmpdir(), 'teach-game-assets-'));
	tempDirs.push(dir);
	return new DiskAudioStore(dir);
}

afterEach(async () => {
	for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) await rm(dir, { recursive: true, force: true });
	}
});

describe('word timestamp alignment', () => {
	it('groups French characters and contractions into word timing spans', () => {
		const text = 'Après l’école !';
		const chars = [...text];
		const starts = chars.map((_, idx) => Number((idx * 0.1).toFixed(2)));
		const ends = starts.map((s) => Number((s + 0.08).toFixed(2)));

		const words = extractWordTimings({
			characters: chars,
			character_start_times_seconds: starts,
			character_end_times_seconds: ends
		});

		expect(words).toEqual([
			{ word: 'Après', start: 0, end: 0.48 },
			{ word: 'l’école', start: 0.6, end: 1.28 },
			{ word: '!', start: 1.4, end: 1.48 }
		]);
	});

	it('caches both decoded MP3 and word alignment sidecar from /with-timestamps JSON', async () => {
		process.env.ELEVENLABS_API_KEY = 'sk_test_key';
		process.env.ELEVENLABS_VOICE_FR_CA = 'voice-ca';
		process.env.ELEVENLABS_MODEL = 'eleven_flash_v2_5';
		const store = await makeTempStore();

		const mp3Bytes = Buffer.from('fake-mp3-payload');
		let calls = 0;
		const fakeFetch: typeof fetch = (input) => {
			calls += 1;
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			expect(url).toContain('/with-timestamps');
			return Promise.resolve(
				new Response(
					JSON.stringify({
						audio_base64: mp3Bytes.toString('base64'),
						alignment: {
							characters: ['O', 'n', ' ', 'v', 'a'],
							character_start_times_seconds: [0, 0.1, 0.2, 0.25, 0.35],
							character_end_times_seconds: [0.1, 0.2, 0.25, 0.35, 0.5]
						}
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);
		};

		const first = await synthesizeSpeech('On va', 'fr-CA', { store, fetcher: fakeFetch });
		expect(first.cache).toBe('MISS');
		expect(first.audio.equals(mp3Bytes)).toBe(true);
		expect(first.words).toEqual([
			{ word: 'On', start: 0, end: 0.2 },
			{ word: 'va', start: 0.25, end: 0.5 }
		]);

		const second = await synthesizeSpeech('On va', 'fr-CA', { store, fetcher: fakeFetch });
		expect(calls).toBe(1);
		expect(second.cache).toBe('HIT');
		expect(second.words).toEqual(first.words);
	});
});

describe('SFX v3 & Music v2.5 catalog and generators', () => {
	it('builds clamped SFX v3 and instrumental Music v2.5 request payloads', () => {
		expect(SFX_CATALOG.length).toBe(12);
		expect(MUSIC_CATALOG.length).toBe(3);

		expect(
			buildSfxRequestBody({ prompt: 'Game buzzer', durationSeconds: 0.1, promptInfluence: 2 })
		).toEqual({
			text: 'Game buzzer',
			model_id: 'eleven_text_to_sound_v3',
			duration_seconds: 0.5,
			prompt_influence: 1
		});

		expect(buildMusicRequestBody({ prompt: 'Lobby groove', durationSeconds: 30 })).toEqual({
			prompt: 'Lobby groove',
			model_id: 'music_v2_5',
			music_length_ms: 30000,
			force_instrumental: true
		});
	});

	it('generates and stores namespaced SFX and Music clips on disk', async () => {
		process.env.ELEVENLABS_API_KEY = 'sk_test_key';
		const store = await makeTempStore();
		const fakeFetch: typeof fetch = () =>
			Promise.resolve(
				new Response(new Uint8Array([10, 20, 30, 40]), {
					status: 200,
					headers: { 'Content-Type': 'audio/mpeg' }
				})
			);

		const sfxRes = await generateSfxAsset('buzz', { prompt: 'Red buzzer' }, { store, fetcher: fakeFetch });
		expect(sfxRes.bytes).toBe(4);
		expect(await store.hasAsset('sfx', 'buzz')).toBe(true);

		const musicRes = await generateMusicAsset(
			'lobby',
			{ prompt: 'Funk lounge', durationSeconds: 20 },
			{ store, fetcher: fakeFetch }
		);
		expect(musicRes.bytes).toBe(4);
		expect(await store.hasAsset('music', 'lobby')).toBe(true);
	});
});
