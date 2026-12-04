import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DiskAudioStore } from './audio-store';
import { createSessionToken } from './auth';
import {
	buildElevenLabsBody,
	prewarmCardsAudio,
	synthesizeSpeech,
	ttsCacheKey,
	TtsNotConfiguredError
} from './tts';
import { isTtsAuthorized } from './tts-auth';

const ORIGINAL_ENV = {
	ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
	SESSION_SECRET: process.env.SESSION_SECRET,
	ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
	ELEVENLABS_VOICE_FR_CA: process.env.ELEVENLABS_VOICE_FR_CA,
	ELEVENLABS_VOICE_FR_FR: process.env.ELEVENLABS_VOICE_FR_FR,
	ELEVENLABS_MODEL: process.env.ELEVENLABS_MODEL,
	ELEVENLABS_OUTPUT_FORMAT: process.env.ELEVENLABS_OUTPUT_FORMAT
};

const tempDirs: string[] = [];

async function makeTempStore(): Promise<DiskAudioStore> {
	const dir = await mkdtemp(join(tmpdir(), 'teach-game-tts-'));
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

describe('DiskAudioStore', () => {
	it('writes atomically, reads back, reports stats, and rejects unsafe keys', async () => {
		const store = await makeTempStore();
		const key = ttsCacheKey('C’est tiguidou', 'voice-ca', 'eleven_flash_v2_5', 'mp3_44100_128');
		expect(await store.has(key)).toBe(false);
		expect(await store.get(key)).toBeNull();

		const mp3 = Buffer.from('ID3-fake-mp3-bytes');
		await store.put(key, mp3);
		expect(await store.has(key)).toBe(true);
		expect((await store.get(key))?.equals(mp3)).toBe(true);
		expect(await store.stats()).toEqual({ files: 1, bytes: mp3.byteLength });

		await expect(store.put('../escape', mp3)).rejects.toThrow(/Invalid audio cache key/);
		expect(await store.remove(key)).toBe(true);
		expect(await store.has(key)).toBe(false);
	});
});

describe('ElevenLabs TTS helpers', () => {
	it('sends language_code for Flash/Turbo/v4 models and omits it for Multilingual v2', () => {
		expect(buildElevenLabsBody('le party', 'eleven_flash_v2_5')).toEqual({
			text: 'le party',
			model_id: 'eleven_flash_v2_5',
			language_code: 'fr'
		});
		expect(buildElevenLabsBody('le party', 'eleven_multilingual_v2')).toEqual({
			text: 'le party',
			model_id: 'eleven_multilingual_v2'
		});
	});

	it('produces deterministic cache keys that invalidate on text or voice changes', () => {
		const a = ttsCacheKey('Bonjour !', 'v1', 'eleven_flash_v2_5', 'mp3_44100_128');
		const b = ttsCacheKey('  Bonjour !  ', 'v1', 'eleven_flash_v2_5', 'mp3_44100_128');
		const c = ttsCacheKey('Bonjour !', 'v2', 'eleven_flash_v2_5', 'mp3_44100_128');
		expect(a).toBe(b);
		expect(a).not.toBe(c);
	});

	it('deduplicates concurrent cache misses and serves subsequent hits from disk', async () => {
		process.env.ELEVENLABS_API_KEY = 'sk_test_key';
		process.env.ELEVENLABS_VOICE_FR_CA = 'voice-quebec-1';
		process.env.ELEVENLABS_MODEL = 'eleven_flash_v2_5';

		const store = await makeTempStore();
		let calls = 0;
		const fakeFetch: typeof fetch = async () => {
			calls += 1;
			await new Promise((r) => setTimeout(r, 20));
			return new Response(new Uint8Array([1, 2, 3, 4]), {
				status: 200,
				headers: { 'Content-Type': 'audio/mpeg' }
			});
		};

		const [first, second] = await Promise.all([
			synthesizeSpeech('Cette toune est malade.', 'fr-CA', { store, fetcher: fakeFetch }),
			synthesizeSpeech('Cette toune est malade.', 'fr-CA', { store, fetcher: fakeFetch })
		]);
		expect(calls).toBe(1);
		expect(first.audio.byteLength).toBe(4);
		expect(second.audio.byteLength).toBe(4);

		const third = await synthesizeSpeech('Cette toune est malade.', 'fr-CA', {
			store,
			fetcher: fakeFetch
		});
		expect(calls).toBe(1);
		expect(third.cache).toBe('HIT');
	});

	it('throws TtsNotConfiguredError when credentials are missing', async () => {
		process.env.ELEVENLABS_API_KEY = '';
		process.env.ELEVENLABS_VOICE_FR_CA = '';
		process.env.ELEVENLABS_VOICE_FR_FR = '';
		const store = await makeTempStore();
		await expect(synthesizeSpeech('Salut', 'fr-CA', { store })).rejects.toBeInstanceOf(
			TtsNotConfiguredError
		);
	});

	it('prewarms only missing unique phrases and skips already cached ones', async () => {
		process.env.ELEVENLABS_API_KEY = 'sk_test_key';
		process.env.ELEVENLABS_VOICE_FR_CA = 'voice-quebec-1';
		const store = await makeTempStore();

		let calls = 0;
		const fakeFetch: typeof fetch = () => {
			calls += 1;
			return Promise.resolve(new Response(new Uint8Array([9, 8, 7]), { status: 200 }));
		};

		const pass1 = await prewarmCardsAudio(
			['On s’en va.', 'On s’en va.', 'Je suis partant.'],
			['fr-CA'],
			{
				store,
				fetcher: fakeFetch
			}
		);
		expect(pass1.generated).toBe(2);
		expect(pass1.skipped).toBe(0);
		expect(pass1.failed).toBe(0);
		expect(calls).toBe(2);

		const pass2 = await prewarmCardsAudio(['On s’en va.', 'Je suis partant.'], ['fr-CA'], {
			store,
			fetcher: fakeFetch
		});
		expect(pass2.generated).toBe(0);
		expect(pass2.skipped).toBe(2);
		expect(calls).toBe(2);
	});
});

describe('TTS access guard', () => {
	it('allows valid studio session, matching room tvToken, or valid playerToken and rejects strangers', () => {
		process.env.ADMIN_PASSWORD = 'admin-secret';
		const token = createSessionToken() ?? '';
		const lookup = (code: string) =>
			code === 'ABCD'
				? {
						tvToken: 'tv-secret-123',
						playerByToken: (pt: string) => (pt === 'player-tok-1' ? { id: 'p1' } : undefined)
					}
				: undefined;

		expect(isTtsAuthorized({ sessionCookie: token, lookupRoom: lookup })).toBe(true);
		expect(
			isTtsAuthorized({ roomCode: 'ABCD', tvToken: 'tv-secret-123', lookupRoom: lookup })
		).toBe(true);
		expect(
			isTtsAuthorized({ roomCode: 'ABCD', playerToken: 'player-tok-1', lookupRoom: lookup })
		).toBe(true);
		expect(
			isTtsAuthorized({ roomCode: 'ABCD', playerToken: 'bad-player-tok', lookupRoom: lookup })
		).toBe(false);
		expect(isTtsAuthorized({ roomCode: 'ABCD', tvToken: 'wrong', lookupRoom: lookup })).toBe(false);
		expect(isTtsAuthorized({ lookupRoom: lookup })).toBe(false);
	});
});
