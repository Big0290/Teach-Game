import { createHash } from 'node:crypto';
import { getAudioStore, type AudioStore, type AudioStoreStats } from './audio-store';
import { serverEnv } from './env';

export type TtsVoice = 'fr-CA' | 'fr-FR' | 'host';

export type WordTiming = {
	word: string;
	start: number;
	end: number;
};

export type CharacterAlignment = {
	characters: string[];
	character_start_times_seconds: number[];
	character_end_times_seconds: number[];
};

export type TtsStatus = {
	configured: boolean;
	model: string;
	outputFormat: string;
	voices: {
		'fr-CA': boolean;
		'fr-FR': boolean;
		host: boolean;
	};
	cache: AudioStoreStats;
};

export type SynthesizeResult = {
	audio: Buffer;
	words: WordTiming[];
	cache: 'HIT' | 'MISS';
	key: string;
	contentType: string;
};

export type PrewarmSummary = {
	generated: number;
	skipped: number;
	failed: number;
	errors: string[];
	cache: AudioStoreStats;
};

export const DEFAULT_TTS_MODEL = 'eleven_flash_v2_5';
export const DEFAULT_TTS_FORMAT = 'mp3_44100_128';
export const MAX_TTS_TEXT_LENGTH = 360;

export class TtsNotConfiguredError extends Error {
	constructor(message = 'ElevenLabs TTS is not configured.') {
		super(message);
		this.name = 'TtsNotConfiguredError';
	}
}

export class TtsProviderError extends Error {
	readonly status: number;

	constructor(message: string, status = 502) {
		super(message);
		this.name = 'TtsProviderError';
		this.status = status;
	}
}

export function isTtsVoice(value: unknown): value is TtsVoice {
	return value === 'fr-CA' || value === 'fr-FR' || value === 'host';
}

export function resolveVoiceId(voice: TtsVoice): string | null {
	const frCa = serverEnv('ELEVENLABS_VOICE_FR_CA');
	const frFr = serverEnv('ELEVENLABS_VOICE_FR_FR');
	const host = serverEnv('ELEVENLABS_VOICE_HOST');
	if (voice === 'host') return host ?? frCa ?? frFr ?? null;
	if (voice === 'fr-CA') return frCa ?? frFr ?? null;
	return frFr ?? frCa ?? null;
}

export function ttsModel(): string {
	return serverEnv('ELEVENLABS_MODEL') ?? DEFAULT_TTS_MODEL;
}

export function ttsOutputFormat(): string {
	return serverEnv('ELEVENLABS_OUTPUT_FORMAT') ?? DEFAULT_TTS_FORMAT;
}

export function supportsLanguageCode(model: string): boolean {
	const normalized = model.trim().toLowerCase();
	if (
		normalized === 'eleven_multilingual_v2' ||
		normalized === 'eleven_multilingual_v1' ||
		normalized === 'eleven_monolingual_v1'
	) {
		return false;
	}
	return true;
}

export function buildElevenLabsBody(
	text: string,
	model: string,
	voice: TtsVoice = 'fr-CA'
): Record<string, unknown> {
	const body: Record<string, unknown> = {
		text: text.trim(),
		model_id: model
	};
	if (supportsLanguageCode(model)) {
		body.language_code = voice === 'host' ? (serverEnv('ELEVENLABS_HOST_LANGUAGE') ?? 'en') : 'fr';
	}
	return body;
}

export function extractWordTimings(alignment?: CharacterAlignment | null): WordTiming[] {
	if (
		!alignment ||
		!Array.isArray(alignment.characters) ||
		!Array.isArray(alignment.character_start_times_seconds) ||
		!Array.isArray(alignment.character_end_times_seconds)
	) {
		return [];
	}

	const {
		characters,
		character_start_times_seconds: starts,
		character_end_times_seconds: ends
	} = alignment;
	const length = Math.min(characters.length, starts.length, ends.length);
	const words: WordTiming[] = [];

	let current = '';
	let wordStart = -1;
	let wordEnd = -1;

	const flush = () => {
		const trimmed = current.trim();
		if (trimmed && wordStart >= 0) {
			words.push({
				word: trimmed,
				start: Math.max(0, Number(wordStart.toFixed(3))),
				end: Math.max(wordStart, Number(wordEnd.toFixed(3)))
			});
		}
		current = '';
		wordStart = -1;
		wordEnd = -1;
	};

	for (let index = 0; index < length; index += 1) {
		const ch = characters[index] ?? '';
		const start = Number(starts[index] ?? 0);
		const end = Number(ends[index] ?? start);
		if (/^\s+$/.test(ch)) {
			flush();
			continue;
		}
		if (wordStart < 0) wordStart = start;
		wordEnd = Math.max(wordEnd, end);
		current += ch;
	}
	flush();

	return words;
}

export function ttsCacheKey(
	text: string,
	voiceId: string,
	model: string,
	outputFormat: string
): string {
	return createHash('sha256')
		.update(`${model}|${voiceId}|${outputFormat}|${text.trim()}`, 'utf8')
		.digest('hex');
}

function getTtsConfig(voice: TtsVoice): {
	apiKey: string;
	voiceId: string;
	model: string;
	outputFormat: string;
} | null {
	const apiKey = serverEnv('ELEVENLABS_API_KEY');
	const voiceId = resolveVoiceId(voice);
	if (!apiKey || !voiceId) return null;
	return {
		apiKey,
		voiceId,
		model: ttsModel(),
		outputFormat: ttsOutputFormat()
	};
}

export async function getTtsStatus(store: AudioStore = getAudioStore()): Promise<TtsStatus> {
	const apiKey = Boolean(serverEnv('ELEVENLABS_API_KEY'));
	const frCa = Boolean(resolveVoiceId('fr-CA'));
	const frFr = Boolean(resolveVoiceId('fr-FR'));
	const host = Boolean(resolveVoiceId('host'));
	const cache = await store.stats().catch(() => ({ files: 0, bytes: 0 }));
	return {
		configured: apiKey && (frCa || frFr || host),
		model: ttsModel(),
		outputFormat: ttsOutputFormat(),
		voices: {
			'fr-CA': apiKey && Boolean(serverEnv('ELEVENLABS_VOICE_FR_CA')),
			'fr-FR': apiKey && Boolean(serverEnv('ELEVENLABS_VOICE_FR_FR')),
			host: apiKey && Boolean(serverEnv('ELEVENLABS_VOICE_HOST'))
		},
		cache
	};
}

export async function hasCachedSpeech(
	text: string,
	voice: TtsVoice,
	store: AudioStore = getAudioStore()
): Promise<boolean> {
	const trimmed = text.trim();
	if (!trimmed) return false;
	const voiceId = resolveVoiceId(voice);
	if (!voiceId) return false;
	const key = ttsCacheKey(trimmed, voiceId, ttsModel(), ttsOutputFormat());
	return store.has(key);
}

const inFlight = new Map<string, Promise<{ audio: Buffer; words: WordTiming[] }>>();

export async function synthesizeSpeech(
	text: string,
	voice: TtsVoice,
	options: {
		signal?: AbortSignal;
		store?: AudioStore;
		fetcher?: typeof fetch;
	} = {}
): Promise<SynthesizeResult> {
	const trimmed = text.trim();
	if (!trimmed) {
		throw new TtsProviderError('Text is required.', 400);
	}
	if (trimmed.length > MAX_TTS_TEXT_LENGTH) {
		throw new TtsProviderError(`Text exceeds ${MAX_TTS_TEXT_LENGTH} character limit.`, 400);
	}

	const config = getTtsConfig(voice);
	if (!config) {
		throw new TtsNotConfiguredError(
			'ElevenLabs TTS requires ELEVENLABS_API_KEY and ELEVENLABS_VOICE_FR_CA (or ELEVENLABS_VOICE_FR_FR).'
		);
	}

	const store = options.store ?? getAudioStore();
	const key = ttsCacheKey(trimmed, config.voiceId, config.model, config.outputFormat);
	const cached = await store.get(key);
	if (cached) {
		const words = (await store.getJson<WordTiming[]>('align', key)) ?? [];
		return { audio: cached, words, cache: 'HIT', key, contentType: 'audio/mpeg' };
	}

	const existing = inFlight.get(key);
	if (existing) {
		const result = await existing;
		return {
			audio: result.audio,
			words: result.words,
			cache: 'HIT',
			key,
			contentType: 'audio/mpeg'
		};
	}

	const doFetch = options.fetcher ?? fetch;
	const work = (async () => {
		const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.voiceId)}/with-timestamps?output_format=${encodeURIComponent(config.outputFormat)}`;
		const response = await doFetch(url, {
			method: 'POST',
			headers: {
				'xi-api-key': config.apiKey,
				'Content-Type': 'application/json',
				Accept: 'application/json'
			},
			body: JSON.stringify(buildElevenLabsBody(trimmed, config.model, voice)),
			signal: options.signal
		});

		if (!response.ok) {
			let detail = response.statusText || 'ElevenLabs request rejected';
			try {
				const errJson = (await response.json()) as {
					detail?: { message?: string; status?: string } | string;
					message?: string;
				};
				if (typeof errJson.detail === 'string') detail = errJson.detail;
				else if (errJson.detail?.message) detail = errJson.detail.message;
				else if (errJson.message) detail = errJson.message;
			} catch {
				// Ignore non-JSON error body.
			}
			const safeDetail = detail.replace(/sk_[A-Za-z0-9_-]{6,}/g, '[redacted-key]');
			throw new TtsProviderError(`ElevenLabs error (${response.status}): ${safeDetail}`, response.status);
		}

		let audio: Buffer;
		let words: WordTiming[] = [];
		const contentType = response.headers.get('content-type') ?? '';
		if (contentType.includes('application/json')) {
			const payload = (await response.json()) as {
				audio_base64?: string;
				alignment?: CharacterAlignment | null;
				normalized_alignment?: CharacterAlignment | null;
			};
			if (!payload.audio_base64) {
				throw new TtsProviderError('ElevenLabs returned JSON without audio_base64.', 502);
			}
			audio = Buffer.from(payload.audio_base64, 'base64');
			words = extractWordTimings(payload.alignment ?? payload.normalized_alignment);
		} else {
			audio = Buffer.from(await response.arrayBuffer());
		}

		if (audio.byteLength === 0) {
			throw new TtsProviderError('ElevenLabs returned an empty audio clip.', 502);
		}

		try {
			await store.put(key, audio);
			if (words.length > 0) {
				await store.putJson('align', key, words);
			}
		} catch (err) {
			console.error('[tts] failed persisting audio cache:', err instanceof Error ? err.message : err);
		}
		return { audio, words };
	})();

	inFlight.set(key, work);
	try {
		const result = await work;
		return {
			audio: result.audio,
			words: result.words,
			cache: 'MISS',
			key,
			contentType: 'audio/mpeg'
		};
	} finally {
		inFlight.delete(key);
	}
}

export async function prewarmCardsAudio(
	texts: string[],
	voices: TtsVoice[],
	options: {
		concurrency?: number;
		signal?: AbortSignal;
		store?: AudioStore;
		fetcher?: typeof fetch;
	} = {}
): Promise<PrewarmSummary> {
	const store = options.store ?? getAudioStore();
	const activeVoices = voices.filter((voice) => Boolean(getTtsConfig(voice)));
	if (activeVoices.length === 0) {
		throw new TtsNotConfiguredError('ElevenLabs TTS is not configured for the selected voice(s).');
	}

	const uniqueTasks: { text: string; voice: TtsVoice }[] = [];
	const seen = new Set<string>();
	for (const rawText of texts) {
		const text = rawText.trim();
		if (!text || text.length > MAX_TTS_TEXT_LENGTH) continue;
		for (const voice of activeVoices) {
			const config = getTtsConfig(voice);
			if (!config) continue;
			const key = ttsCacheKey(text, config.voiceId, config.model, config.outputFormat);
			if (seen.has(key)) continue;
			seen.add(key);
			uniqueTasks.push({ text, voice });
		}
	}

	let generated = 0;
	let skipped = 0;
	let failed = 0;
	const errors: string[] = [];

	const missing: { text: string; voice: TtsVoice }[] = [];
	for (const task of uniqueTasks) {
		const exists = await hasCachedSpeech(task.text, task.voice, store);
		if (exists) skipped += 1;
		else missing.push(task);
	}

	const concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2));
	let cursor = 0;

	async function worker(): Promise<void> {
		while (cursor < missing.length) {
			if (options.signal?.aborted) return;
			const idx = cursor;
			cursor += 1;
			const task = missing[idx];
			if (!task) return;
			try {
				const res = await synthesizeSpeech(task.text, task.voice, {
					signal: options.signal,
					store,
					fetcher: options.fetcher
				});
				if (res.cache === 'HIT') skipped += 1;
				else generated += 1;
			} catch (err) {
				failed += 1;
				const msg = err instanceof Error ? err.message : 'TTS generation failed';
				if (errors.length < 10) errors.push(`"${task.text}" (${task.voice}): ${msg}`);
			}
		}
	}

	await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, () => worker()));
	const cache = await store.stats().catch(() => ({ files: 0, bytes: 0 }));

	return { generated, skipped, failed, errors, cache };
}
