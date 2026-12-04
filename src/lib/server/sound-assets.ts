import type { MusicTrack, Sfx } from '../game/types';
import { getAudioStore, type AudioStore } from './audio-store';
import { listAudioAssetOverrides, upsertAudioAssetOverride } from './db/audio-assets';
import { serverEnv } from './env';
import { TtsNotConfiguredError, TtsProviderError } from './tts';

export type SfxDefinition = {
	id: Sfx;
	label: string;
	category: 'core' | 'moment' | 'reaction';
	description: string;
	defaultPrompt: string;
	defaultDuration: number;
	defaultInfluence: number;
};

export type MusicDefinition = {
	id: MusicTrack;
	label: string;
	description: string;
	defaultPrompt: string;
	defaultDuration: number;
};

export type AudioCatalogItem = {
	id: string;
	kind: 'sfx' | 'music';
	label: string;
	category?: 'core' | 'moment' | 'reaction';
	description: string;
	prompt: string;
	defaultPrompt: string;
	durationSeconds: number;
	promptInfluence: number | null;
	cached: boolean;
	bytes: number;
	version: number;
	url: string;
};

export const DEFAULT_SFX_MODEL = 'eleven_text_to_sound_v3';
export const DEFAULT_MUSIC_MODEL = 'music_v2_5';

export const SFX_CATALOG: SfxDefinition[] = [
	{
		id: 'tick',
		label: 'Round Start Tick',
		category: 'core',
		description: 'Plays when a question or prompt opens.',
		defaultPrompt:
			'Crisp wooden game-show countdown tick, clean studio percussion click, dry and punchy',
		defaultDuration: 0.5,
		defaultInfluence: 0.6
	},
	{
		id: 'win',
		label: 'Correct / Win Chime',
		category: 'core',
		description: 'Plays when players nail an answer or Taboo word.',
		defaultPrompt:
			'Bright joyful TV game show correct answer chime with sparkling marimba chord, upbeat and celebratory',
		defaultDuration: 1.4,
		defaultInfluence: 0.6
	},
	{
		id: 'wrong',
		label: 'Wrong / Caught',
		category: 'core',
		description: 'Plays when everyone misses a question.',
		defaultPrompt:
			'Playful comedic game show wrong answer sound with short descending brass wah, lighthearted',
		defaultDuration: 1.3,
		defaultInfluence: 0.6
	},
	{
		id: 'buzz',
		label: 'Taboo Buzzer',
		category: 'core',
		description: 'Plays when the referee buzzes a forbidden word.',
		defaultPrompt: 'Bold punchy TV quiz show red buzzer horn, crisp broadcast sound effect, short',
		defaultDuration: 0.9,
		defaultInfluence: 0.65
	},
	{
		id: 'fanfare',
		label: 'Results Fanfare',
		category: 'core',
		description: 'Plays on the end-of-game scoreboard reveal.',
		defaultPrompt:
			'Energetic TV game show victory fanfare with lively brass horns and sparkling chimes, celebratory finale',
		defaultDuration: 3.5,
		defaultInfluence: 0.6
	},
	{
		id: 'streak',
		label: 'Hot Streak Power-Up',
		category: 'moment',
		description: 'Plays when someone hits a 3+ streak.',
		defaultPrompt:
			'Exciting rising synth power-up chime with energetic whoosh, arcade combo streak reward',
		defaultDuration: 1.2,
		defaultInfluence: 0.6
	},
	{
		id: 'lock',
		label: 'Answer Lock-In Pop',
		category: 'moment',
		description: 'Subtle crisp pop when a player locks in on their phone.',
		defaultPrompt:
			'Satisfying crisp tactile pop click like locking in an answer on a glossy game show button',
		defaultDuration: 0.5,
		defaultInfluence: 0.65
	},
	{
		id: 'urgent',
		label: 'Final 5s Countdown',
		category: 'moment',
		description: 'Plays each second during the final 5 seconds.',
		defaultPrompt:
			'Tense studio quiz show countdown woodblock tick with subtle low heartbeat pulse, very short',
		defaultDuration: 0.5,
		defaultInfluence: 0.65
	},
	{
		id: 'react-fire',
		label: 'Reaction: Fire',
		category: 'reaction',
		description: 'Plays when a player reacts with fire.',
		defaultPrompt: 'Short snappy flame sizzle whoosh, energetic comic sound effect',
		defaultDuration: 0.8,
		defaultInfluence: 0.6
	},
	{
		id: 'react-skull',
		label: 'Reaction: Skull',
		category: 'reaction',
		description: 'Plays when a player reacts with skull.',
		defaultPrompt: 'Short comedic cartoon xylophone rattle bonk, funny fail sound effect',
		defaultDuration: 0.9,
		defaultInfluence: 0.6
	},
	{
		id: 'react-clap',
		label: 'Reaction: Clap',
		category: 'reaction',
		description: 'Plays when a player reacts with applause.',
		defaultPrompt: 'Short enthusiastic small studio audience applause burst with bright hand claps',
		defaultDuration: 1.4,
		defaultInfluence: 0.6
	},
	{
		id: 'react-eyeroll',
		label: 'Reaction: Eye Roll',
		category: 'reaction',
		description: 'Plays when a player reacts with eye roll.',
		defaultPrompt: 'Short comedic vinyl record scratch with cheeky slide whistle dip',
		defaultDuration: 0.9,
		defaultInfluence: 0.6
	}
];

export const MUSIC_CATALOG: MusicDefinition[] = [
	{
		id: 'lobby',
		label: 'Lobby Groove',
		description: 'Plays while players scan in and pick avatars.',
		defaultPrompt:
			'Warm upbeat Montreal cafe lounge funk instrumental groove, Rhodes electric piano, light upright bass, crisp brushed drums, welcoming party game lobby vibe, seamless loop feel, no vocals',
		defaultDuration: 30
	},
	{
		id: 'round',
		label: 'Active Round Groove',
		description: 'Plays softly during questions, bluffing, and taboo (auto-ducks on speech).',
		defaultPrompt:
			'Bouncy energetic TV trivia game show background instrumental groove, playful pluck synth, funky bassline, crisp light percussion, steady quiz tension without overpowering speech, no vocals',
		defaultDuration: 30
	},
	{
		id: 'results',
		label: 'Scoreboard Celebration',
		description: 'Plays during the end-of-game results and titles.',
		defaultPrompt:
			'Celebratory upbeat brass and marimba game show scoreboard instrumental groove, joyful party finale atmosphere, no vocals',
		defaultDuration: 20
	}
];

export function isSfxId(value: unknown): value is Sfx {
	return typeof value === 'string' && SFX_CATALOG.some((item) => item.id === value);
}

export function isMusicTrackId(value: unknown): value is MusicTrack {
	return typeof value === 'string' && MUSIC_CATALOG.some((item) => item.id === value);
}

export function sfxModel(): string {
	return serverEnv('ELEVENLABS_SFX_MODEL') ?? DEFAULT_SFX_MODEL;
}

export function musicModel(): string {
	return serverEnv('ELEVENLABS_MUSIC_MODEL') ?? DEFAULT_MUSIC_MODEL;
}

export function buildSfxRequestBody(input: {
	prompt: string;
	durationSeconds?: number;
	promptInfluence?: number;
	model?: string;
}): Record<string, unknown> {
	const duration = Math.min(30, Math.max(0.5, Number(input.durationSeconds ?? 1.0)));
	const influence = Math.min(1, Math.max(0, Number(input.promptInfluence ?? 0.6)));
	return {
		text: input.prompt.trim(),
		model_id: input.model ?? sfxModel(),
		duration_seconds: Math.round(duration * 10) / 10,
		prompt_influence: Math.round(influence * 100) / 100
	};
}

export function buildMusicRequestBody(input: {
	prompt: string;
	durationSeconds?: number;
	model?: string;
}): Record<string, unknown> {
	const seconds = Math.min(60, Math.max(5, Number(input.durationSeconds ?? 25)));
	return {
		prompt: input.prompt.trim(),
		model_id: input.model ?? musicModel(),
		music_length_ms: Math.round(seconds * 1000),
		force_instrumental: true
	};
}

async function extractElevenError(response: Response): Promise<string> {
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
		// Ignore non-JSON body.
	}
	return detail.replace(/sk_[A-Za-z0-9_-]{6,}/g, '[redacted-key]');
}

export async function listAudioCatalog(
	store: AudioStore = getAudioStore()
): Promise<{ sfx: AudioCatalogItem[]; music: AudioCatalogItem[]; apiKeyConfigured: boolean }> {
	const overrides = await listAudioAssetOverrides();
	const sfx = await Promise.all(
		SFX_CATALOG.map(async (item): Promise<AudioCatalogItem> => {
			const override = overrides.get(`sfx:${item.id}`);
			const info = await store.getAssetInfo('sfx', item.id);
			return {
				id: item.id,
				kind: 'sfx',
				label: item.label,
				category: item.category,
				description: item.description,
				prompt: override?.prompt ?? item.defaultPrompt,
				defaultPrompt: item.defaultPrompt,
				durationSeconds: override?.durationSeconds ?? item.defaultDuration,
				promptInfluence: override?.promptInfluence ?? item.defaultInfluence,
				cached: Boolean(info),
				bytes: info?.bytes ?? 0,
				version: info?.mtimeMs ?? 0,
				url: `/api/audio/sfx/${item.id}${info ? `?v=${info.mtimeMs}` : ''}`
			};
		})
	);

	const music = await Promise.all(
		MUSIC_CATALOG.map(async (item): Promise<AudioCatalogItem> => {
			const override = overrides.get(`music:${item.id}`);
			const info = await store.getAssetInfo('music', item.id);
			return {
				id: item.id,
				kind: 'music',
				label: item.label,
				description: item.description,
				prompt: override?.prompt ?? item.defaultPrompt,
				defaultPrompt: item.defaultPrompt,
				durationSeconds: override?.durationSeconds ?? item.defaultDuration,
				promptInfluence: null,
				cached: Boolean(info),
				bytes: info?.bytes ?? 0,
				version: info?.mtimeMs ?? 0,
				url: `/api/audio/music/${item.id}${info ? `?v=${info.mtimeMs}` : ''}`
			};
		})
	);

	return {
		sfx,
		music,
		apiKeyConfigured: Boolean(serverEnv('ELEVENLABS_API_KEY'))
	};
}

export async function generateSfxAsset(
	id: Sfx,
	overrides: { prompt?: string; durationSeconds?: number; promptInfluence?: number } = {},
	options: { signal?: AbortSignal; store?: AudioStore; fetcher?: typeof fetch } = {}
): Promise<{ bytes: number; version: number }> {
	const apiKey = serverEnv('ELEVENLABS_API_KEY');
	if (!apiKey) {
		throw new TtsNotConfiguredError('ELEVENLABS_API_KEY is not configured.');
	}
	const def = SFX_CATALOG.find((item) => item.id === id);
	if (!def) throw new TtsProviderError(`Unknown SFX cue "${id}".`, 400);

	const prompt = overrides.prompt?.trim() || def.defaultPrompt;
	const durationSeconds = overrides.durationSeconds ?? def.defaultDuration;
	const promptInfluence = overrides.promptInfluence ?? def.defaultInfluence;
	const model = sfxModel();
	const body = buildSfxRequestBody({ prompt, durationSeconds, promptInfluence, model });

	const doFetch = options.fetcher ?? fetch;
	const response = await doFetch(
		'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
		{
			method: 'POST',
			headers: {
				'xi-api-key': apiKey,
				'Content-Type': 'application/json',
				Accept: 'audio/mpeg'
			},
			body: JSON.stringify(body),
			signal: options.signal
		}
	);
	if (!response.ok) {
		const detail = await extractElevenError(response);
		throw new TtsProviderError(`ElevenLabs SFX error (${response.status}): ${detail}`, response.status);
	}
	const audio = Buffer.from(await response.arrayBuffer());
	if (audio.byteLength === 0) {
		throw new TtsProviderError('ElevenLabs returned an empty SFX clip.', 502);
	}

	const store = options.store ?? getAudioStore();
	await store.putAsset('sfx', id, audio);
	await upsertAudioAssetOverride({
		assetKey: `sfx:${id}`,
		kind: 'sfx',
		prompt,
		durationSeconds,
		promptInfluence,
		model
	});
	const info = await store.getAssetInfo('sfx', id);
	return { bytes: audio.byteLength, version: info?.mtimeMs ?? Date.now() };
}

export async function generateMusicAsset(
	id: MusicTrack,
	overrides: { prompt?: string; durationSeconds?: number } = {},
	options: { signal?: AbortSignal; store?: AudioStore; fetcher?: typeof fetch } = {}
): Promise<{ bytes: number; version: number }> {
	const apiKey = serverEnv('ELEVENLABS_API_KEY');
	if (!apiKey) {
		throw new TtsNotConfiguredError('ELEVENLABS_API_KEY is not configured.');
	}
	const def = MUSIC_CATALOG.find((item) => item.id === id);
	if (!def) throw new TtsProviderError(`Unknown music track "${id}".`, 400);

	const prompt = overrides.prompt?.trim() || def.defaultPrompt;
	const durationSeconds = overrides.durationSeconds ?? def.defaultDuration;
	const model = musicModel();
	const body = buildMusicRequestBody({ prompt, durationSeconds, model });

	const doFetch = options.fetcher ?? fetch;
	const response = await doFetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
		method: 'POST',
		headers: {
			'xi-api-key': apiKey,
			'Content-Type': 'application/json',
			Accept: 'audio/mpeg'
		},
		body: JSON.stringify(body),
		signal: options.signal
	});
	if (!response.ok) {
		const detail = await extractElevenError(response);
		throw new TtsProviderError(
			`ElevenLabs Music error (${response.status}): ${detail}`,
			response.status
		);
	}
	const audio = Buffer.from(await response.arrayBuffer());
	if (audio.byteLength === 0) {
		throw new TtsProviderError('ElevenLabs returned an empty music clip.', 502);
	}

	const store = options.store ?? getAudioStore();
	await store.putAsset('music', id, audio);
	await upsertAudioAssetOverride({
		assetKey: `music:${id}`,
		kind: 'music',
		prompt,
		durationSeconds,
		promptInfluence: null,
		model
	});
	const info = await store.getAssetInfo('music', id);
	return { bytes: audio.byteLength, version: info?.mtimeMs ?? Date.now() };
}
