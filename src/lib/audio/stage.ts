import type { MusicTrack } from '../game/types';

export type KaraokeWord = {
	word: string;
	start: number;
	end: number;
};

export type SpeakOptions = {
	roomCode?: string;
	tvToken?: string;
	playerToken?: string;
	rate?: 1 | 0.75;
	onWords?: (words: KaraokeWord[]) => void;
	onWordIndex?: (index: number) => void;
	afterSpeech?: () => void;
};

type CachedBundle = {
	blobUrl: string;
	words: KaraokeWord[];
};

let context: AudioContext | null = null;
let musicGain: GainNode | null = null;
let musicSource: AudioBufferSourceNode | null = null;
let currentMusicTrack: MusicTrack | null = null;
let musicGen = 0;
let musicDucked = false;

let activeAudio: HTMLAudioElement | null = null;
let activeAbort: AbortController | null = null;
let activeRaf: number | null = null;
let speechGen = 0;

const MUSIC_MAX_GAIN = 0.55;
const MUSIC_DUCK_RATIO = 0.22;
const MAX_BUNDLE_CACHE = 32;

let sfxLevel = 0.8;
let musicLevel = 0.35;
let voiceLevel = 1.0;

const bundleCache = new Map<string, CachedBundle>();
const sfxCache = new Map<string, AudioBuffer | 'missing'>();
const sfxInFlight = new Map<string, Promise<AudioBuffer | 'missing'>>();
const musicCache = new Map<string, AudioBuffer | 'missing'>();

const CORE_SFX = ['tick', 'lock', 'win', 'wrong', 'urgent', 'streak', 'buzz', 'fanfare'] as const;

function clampUnit(percent: number): number {
	if (!Number.isFinite(percent)) return 1;
	return Math.min(1, Math.max(0, percent / 100));
}

function targetMusicGain(): number {
	const base = musicLevel * MUSIC_MAX_GAIN;
	return musicDucked ? base * MUSIC_DUCK_RATIO : base;
}

function rampMusicGain(seconds: number): void {
	if (!context || !musicGain) return;
	const target = targetMusicGain();
	const now = context.currentTime;
	try {
		musicGain.gain.cancelScheduledValues(now);
		musicGain.gain.setValueAtTime(musicGain.gain.value, now);
		musicGain.gain.linearRampToValueAtTime(target, now + seconds);
	} catch {
		musicGain.gain.value = target;
	}
}

export function setAudioMix(mix: { sfx?: number; music?: number; voice?: number }): void {
	if (mix.sfx !== undefined) {
		sfxLevel = clampUnit(mix.sfx);
	}
	if (mix.music !== undefined) {
		const next = clampUnit(mix.music);
		if (next !== musicLevel) {
			musicLevel = next;
			rampMusicGain(0.12);
		}
	}
	if (mix.voice !== undefined) {
		const next = clampUnit(mix.voice);
		if (next !== voiceLevel) {
			voiceLevel = next;
			if (activeAudio) activeAudio.volume = voiceLevel;
		}
	}
}

function ensureContext(): AudioContext | null {
	if (typeof window === 'undefined' || !window.AudioContext) return null;
	context ??= new window.AudioContext();
	if (context.state === 'suspended') {
		void context.resume();
	}
	if (!musicGain) {
		musicGain = context.createGain();
		musicGain.gain.value = targetMusicGain();
		musicGain.connect(context.destination);
	}
	return context;
}

export function armAudio(): void {
	ensureContext();
}

export function invalidateMediaCache(): void {
	sfxCache.clear();
	sfxInFlight.clear();
	musicCache.clear();
}

function duckMusic(duck: boolean): void {
	musicDucked = duck;
	rampMusicGain(duck ? 0.15 : 0.45);
}

function tone(
	frequency: number,
	start: number,
	duration: number,
	type: OscillatorType,
	gain = 0.08
): void {
	const ctx = ensureContext();
	const scaled = gain * sfxLevel;
	if (!ctx || scaled <= 0.0005) return;
	const osc = ctx.createOscillator();
	const amp = ctx.createGain();
	osc.type = type;
	osc.frequency.value = frequency;
	amp.gain.setValueAtTime(scaled, ctx.currentTime + start);
	amp.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + start + duration);
	osc.connect(amp);
	amp.connect(ctx.destination);
	osc.start(ctx.currentTime + start);
	osc.stop(ctx.currentTime + start + duration);
}

function playSynthSfx(name: string): void {
	if (name === 'tick') tone(880, 0, 0.08, 'square', 0.05);
	else if (name === 'urgent') tone(1040, 0, 0.06, 'triangle', 0.06);
	else if (name === 'lock') tone(620, 0, 0.05, 'sine', 0.06);
	else if (name === 'wrong') tone(140, 0, 0.3, 'sawtooth', 0.06);
	else if (name === 'buzz') {
		tone(90, 0, 0.18, 'sawtooth', 0.08);
		tone(70, 0.12, 0.2, 'square', 0.06);
	} else if (name === 'win') {
		tone(523, 0, 0.12, 'triangle');
		tone(784, 0.1, 0.16, 'triangle');
	} else if (name === 'streak') {
		tone(523, 0, 0.09, 'triangle', 0.07);
		tone(659, 0.08, 0.09, 'triangle', 0.07);
		tone(784, 0.16, 0.09, 'triangle', 0.08);
		tone(1046, 0.24, 0.2, 'triangle', 0.09);
	} else if (name === 'fanfare') {
		tone(523, 0, 0.14, 'triangle');
		tone(659, 0.12, 0.14, 'triangle');
		tone(784, 0.24, 0.22, 'triangle');
	} else if (name === 'react-fire') {
		tone(440, 0, 0.08, 'sawtooth', 0.04);
		tone(660, 0.06, 0.1, 'triangle', 0.05);
	} else if (name === 'react-skull') {
		tone(240, 0, 0.1, 'square', 0.04);
		tone(160, 0.08, 0.14, 'square', 0.04);
	} else if (name === 'react-clap') {
		tone(720, 0, 0.05, 'triangle', 0.05);
		tone(820, 0.07, 0.05, 'triangle', 0.05);
	} else if (name === 'react-eyeroll') {
		tone(480, 0, 0.08, 'sine', 0.05);
		tone(310, 0.08, 0.14, 'sine', 0.05);
	}
}

function playBuffer(ctx: AudioContext, buffer: AudioBuffer, gainValue = 0.85): void {
	const source = ctx.createBufferSource();
	const gain = ctx.createGain();
	gain.gain.value = gainValue;
	source.buffer = buffer;
	source.connect(gain);
	gain.connect(ctx.destination);
	source.start(0);
}

function loadSfxBuffer(ctx: AudioContext, name: string): Promise<AudioBuffer | 'missing'> {
	const cached = sfxCache.get(name);
	if (cached) return Promise.resolve(cached);
	const existing = sfxInFlight.get(name);
	if (existing) return existing;

	const pending = (async (): Promise<AudioBuffer | 'missing'> => {
		try {
			const res = await fetch(`/api/audio/sfx/${encodeURIComponent(name)}`, {
				credentials: 'same-origin'
			});
			if (!res.ok) {
				sfxCache.set(name, 'missing');
				return 'missing';
			}
			const bytes = await res.arrayBuffer();
			const decoded = await ctx.decodeAudioData(bytes);
			sfxCache.set(name, decoded);
			return decoded;
		} catch {
			sfxCache.set(name, 'missing');
			return 'missing';
		} finally {
			sfxInFlight.delete(name);
		}
	})();

	sfxInFlight.set(name, pending);
	return pending;
}

export function preloadSfx(names: readonly string[] = CORE_SFX): void {
	if (typeof window === 'undefined') return;
	const ctx = ensureContext();
	if (!ctx) return;
	for (const name of names) {
		if (!sfxCache.has(name) && !sfxInFlight.has(name)) {
			void loadSfxBuffer(ctx, name);
		}
	}
}

export function playSfx(name: string | null): void {
	if (!name || typeof window === 'undefined' || sfxLevel <= 0) return;
	const ctx = ensureContext();
	if (!ctx) return;

	const cached = sfxCache.get(name);
	if (cached && cached !== 'missing') {
		playBuffer(ctx, cached, sfxLevel);
		return;
	}
	if (cached === 'missing') {
		playSynthSfx(name);
		return;
	}

	void loadSfxBuffer(ctx, name).then((result) => {
		if (sfxLevel <= 0) return;
		if (result !== 'missing') playBuffer(ctx, result, sfxLevel);
		else playSynthSfx(name);
	});
}

export function stopMusic(): void {
	musicGen += 1;
	currentMusicTrack = null;
	if (musicSource) {
		try {
			musicSource.stop();
		} catch {
			// Already stopped.
		}
		musicSource.disconnect();
		musicSource = null;
	}
}

export function syncMusic(track: MusicTrack | null, enabled: boolean): void {
	if (typeof window === 'undefined') return;
	if (!enabled || !track) {
		if (currentMusicTrack !== null) stopMusic();
		return;
	}
	if (currentMusicTrack === track && musicSource) return;

	const ctx = ensureContext();
	if (!ctx || !musicGain) return;

	const cached = musicCache.get(track);
	if (cached === 'missing') {
		stopMusic();
		return;
	}

	stopMusic();
	currentMusicTrack = track;
	const gen = musicGen;

	const startLoop = (buffer: AudioBuffer) => {
		if (gen !== musicGen || !context || !musicGain) return;
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.loop = true;
		source.connect(musicGain);
		musicSource = source;
		source.start(0);
	};

	if (cached) {
		startLoop(cached);
		return;
	}

	void (async () => {
		try {
			const res = await fetch(`/api/audio/music/${encodeURIComponent(track)}`, {
				credentials: 'same-origin'
			});
			if (!res.ok) {
				musicCache.set(track, 'missing');
				if (gen === musicGen) currentMusicTrack = null;
				return;
			}
			const bytes = await res.arrayBuffer();
			const decoded = await ctx.decodeAudioData(bytes);
			musicCache.set(track, decoded);
			startLoop(decoded);
		} catch {
			musicCache.set(track, 'missing');
			if (gen === musicGen) currentMusicTrack = null;
		}
	})();
}

export function stopSpeech(): void {
	activeAbort?.abort();
	activeAbort = null;
	if (activeRaf !== null && typeof cancelAnimationFrame === 'function') {
		cancelAnimationFrame(activeRaf);
		activeRaf = null;
	}
	if (activeAudio) {
		activeAudio.onended = null;
		activeAudio.onerror = null;
		activeAudio.pause();
		activeAudio = null;
	}
	duckMusic(false);
	if (typeof window !== 'undefined' && window.speechSynthesis) {
		window.speechSynthesis.cancel();
	}
}

function base64ToBlobUrl(base64: string, contentType: string): string {
	const type = contentType || 'audio/mpeg';
	const ctor = Uint8Array as Uint8ArrayConstructor & {
		fromBase64?: (value: string) => Uint8Array<ArrayBuffer>;
	};
	if (typeof ctor.fromBase64 === 'function') {
		try {
			return URL.createObjectURL(new Blob([ctor.fromBase64(base64)], { type }));
		} catch {
			// Fall back to atob if input has whitespace/non-standard padding.
		}
	}
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return URL.createObjectURL(new Blob([bytes], { type }));
}

function cacheBundle(key: string, bundle: CachedBundle): void {
	if (bundleCache.has(key)) {
		bundleCache.delete(key);
	} else if (bundleCache.size >= MAX_BUNDLE_CACHE) {
		const oldest = bundleCache.keys().next().value;
		if (oldest !== undefined) {
			const prev = bundleCache.get(oldest);
			if (prev) URL.revokeObjectURL(prev.blobUrl);
			bundleCache.delete(oldest);
		}
	}
	bundleCache.set(key, bundle);
}

function speakBrowser(
	text: string,
	lang: 'fr-CA' | 'fr-FR' | 'en-CA',
	rate: 1 | 0.75,
	afterSpeech?: () => void
): void {
	if (typeof window === 'undefined' || !window.speechSynthesis) {
		afterSpeech?.();
		return;
	}
	window.speechSynthesis.cancel();
	duckMusic(true);
	const utterance = new SpeechSynthesisUtterance(text);
	utterance.lang = lang;
	utterance.rate = rate === 0.75 ? 0.68 : 0.92;
	utterance.volume = voiceLevel;
	utterance.onend = () => {
		duckMusic(false);
		afterSpeech?.();
	};
	utterance.onerror = () => {
		duckMusic(false);
		afterSpeech?.();
	};
	window.speechSynthesis.speak(utterance);
}

function playBundleAudio(
	bundle: CachedBundle,
	gen: number,
	rate: 1 | 0.75,
	onWords?: (words: KaraokeWord[]) => void,
	onWordIndex?: (index: number) => void,
	afterSpeech?: () => void
): Promise<boolean> {
	return new Promise((resolvePlay) => {
		if (gen !== speechGen) {
			resolvePlay(false);
			return;
		}
		onWords?.(bundle.words);
		const audio = new Audio(bundle.blobUrl);
		audio.preload = 'auto';
		audio.volume = voiceLevel;
		audio.playbackRate = rate;
		const pitchAware = audio as HTMLAudioElement & {
			preservesPitch?: boolean;
			webkitPreservesPitch?: boolean;
		};
		pitchAware.preservesPitch = true;
		pitchAware.webkitPreservesPitch = true;
		activeAudio = audio;
		duckMusic(true);

		let lastIdx = -1;
		const tick = () => {
			if (gen !== speechGen || activeAudio !== audio) return;
			if (bundle.words.length > 0 && !audio.paused) {
				const t = audio.currentTime;
				let found = -1;
				for (let i = 0; i < bundle.words.length; i += 1) {
					const w = bundle.words[i];
					if (t >= w.start - 0.03 && t <= w.end + 0.08) {
						found = i;
						break;
					}
					if (t > w.end) found = i;
				}
				if (found !== lastIdx) {
					lastIdx = found;
					onWordIndex?.(found);
				}
			}
			activeRaf = requestAnimationFrame(tick);
		};

		audio.onended = () => {
			if (activeRaf !== null) {
				cancelAnimationFrame(activeRaf);
				activeRaf = null;
			}
			if (activeAudio === audio) activeAudio = null;
			onWordIndex?.(-1);
			duckMusic(false);
			if (gen === speechGen) afterSpeech?.();
		};

		audio.onerror = () => {
			if (activeRaf !== null) {
				cancelAnimationFrame(activeRaf);
				activeRaf = null;
			}
			if (activeAudio === audio) activeAudio = null;
			onWordIndex?.(-1);
			duckMusic(false);
			resolvePlay(false);
		};

		audio
			.play()
			.then(() => {
				if (bundle.words.length > 0 && typeof requestAnimationFrame === 'function') {
					activeRaf = requestAnimationFrame(tick);
				}
				resolvePlay(true);
			})
			.catch(() => {
				if (activeAudio === audio) activeAudio = null;
				onWordIndex?.(-1);
				duckMusic(false);
				resolvePlay(false);
			});
	});
}

async function speakViaTts(
	text: string,
	voice: 'fr-CA' | 'fr-FR' | 'host',
	options: SpeakOptions = {}
): Promise<'elevenlabs' | 'browser' | 'off'> {
	const trimmed = text.trim();
	if (!trimmed || typeof window === 'undefined' || voiceLevel <= 0) {
		options.afterSpeech?.();
		return 'off';
	}

	const rate = options.rate ?? 1;
	const gen = (speechGen += 1);
	stopSpeech();
	ensureContext();

	const cacheKey = `${voice}|${trimmed}`;
	const cached = bundleCache.get(cacheKey);
	if (cached) {
		cacheBundle(cacheKey, cached);
		const played = await playBundleAudio(
			cached,
			gen,
			rate,
			options.onWords,
			options.onWordIndex,
			options.afterSpeech
		);
		if (played) return 'elevenlabs';
	}

	const controller = new AbortController();
	activeAbort = controller;

	const query = [
		`text=${encodeURIComponent(trimmed)}`,
		`voice=${encodeURIComponent(voice)}`,
		'bundle=1',
		...(options.roomCode ? [`room=${encodeURIComponent(options.roomCode)}`] : []),
		...(options.tvToken ? [`tvToken=${encodeURIComponent(options.tvToken)}`] : []),
		...(options.playerToken ? [`playerToken=${encodeURIComponent(options.playerToken)}`] : [])
	].join('&');

	const fallbackLang: 'fr-CA' | 'fr-FR' | 'en-CA' = voice === 'host' ? 'en-CA' : voice;

	try {
		const response = await fetch(`/api/tts?${query}`, {
			signal: controller.signal,
			credentials: 'same-origin'
		});
		if (gen !== speechGen) return 'off';
		if (!response.ok) {
			options.onWords?.([]);
			speakBrowser(trimmed, fallbackLang, rate, options.afterSpeech);
			return 'browser';
		}
		const payload = (await response.json()) as {
			audioBase64?: string;
			contentType?: string;
			words?: KaraokeWord[];
		};
		if (gen !== speechGen || !payload.audioBase64) return 'off';
		const bundle: CachedBundle = {
			blobUrl: base64ToBlobUrl(payload.audioBase64, payload.contentType ?? 'audio/mpeg'),
			words: Array.isArray(payload.words) ? payload.words : []
		};
		cacheBundle(cacheKey, bundle);
		const played = await playBundleAudio(
			bundle,
			gen,
			rate,
			options.onWords,
			options.onWordIndex,
			options.afterSpeech
		);
		if (played) return 'elevenlabs';
		speakBrowser(trimmed, fallbackLang, rate, options.afterSpeech);
		return 'browser';
	} catch (err) {
		if (controller.signal.aborted || gen !== speechGen) return 'off';
		if ((err as DOMException)?.name === 'AbortError') return 'off';
		options.onWords?.([]);
		speakBrowser(trimmed, fallbackLang, rate, options.afterSpeech);
		return 'browser';
	} finally {
		if (activeAbort === controller) activeAbort = null;
	}
}

export async function speakFrench(
	text: string | null,
	lang: 'fr-CA' | 'fr-FR' | 'off',
	options: SpeakOptions = {}
): Promise<'elevenlabs' | 'browser' | 'off'> {
	const trimmed = text?.trim() ?? '';
	if (!trimmed || lang === 'off') {
		options.afterSpeech?.();
		return 'off';
	}
	return speakViaTts(trimmed, lang, options);
}

export async function speakHostLine(
	text: string | null,
	options: Omit<SpeakOptions, 'rate' | 'onWords' | 'onWordIndex'> = {}
): Promise<'elevenlabs' | 'browser' | 'off'> {
	const trimmed = text?.trim() ?? '';
	if (!trimmed) return 'off';
	return speakViaTts(trimmed, 'host', { ...options, rate: 1 });
}
