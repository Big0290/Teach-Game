import { normFrench } from '../game/machine';
import type { PronunciationWord } from '../game/types';
import { serverEnv } from './env';
import { TtsNotConfiguredError, TtsProviderError } from './tts';

export const DEFAULT_STT_MODEL = 'scribe_v2';
export const PRONOUNCE_BONUS_POINTS = 250;
export const PRONOUNCE_PASS_THRESHOLD = 75;
export const MAX_PRONOUNCE_AUDIO_BYTES = 1_500_000;

export type PronunciationGrade = {
	scorePct: number;
	passed: boolean;
	bonus: number;
	transcript: string;
	words: PronunciationWord[];
	feedback: string;
};

export function sttModel(): string {
	return serverEnv('ELEVENLABS_STT_MODEL') ?? DEFAULT_STT_MODEL;
}

export function isPronounceConfigured(): boolean {
	return Boolean(serverEnv('ELEVENLABS_API_KEY'));
}

function foldToken(value: string): string {
	return normFrench(value)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/['’-]/g, '')
		.replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (!a.length) return b.length;
	if (!b.length) return a.length;
	const prev = new Array<number>(b.length + 1);
	const curr = new Array<number>(b.length + 1);
	for (let j = 0; j <= b.length; j += 1) prev[j] = j;
	for (let i = 1; i <= a.length; i += 1) {
		curr[0] = i;
		for (let j = 1; j <= b.length; j += 1) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}
		for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
	}
	return prev[b.length];
}

function wordsClose(targetFolded: string, spokenFolded: string): boolean {
	if (!targetFolded || !spokenFolded) return false;
	if (targetFolded === spokenFolded) return true;
	const maxLen = Math.max(targetFolded.length, spokenFolded.length);
	const dist = levenshtein(targetFolded, spokenFolded);
	if (maxLen >= 7) return dist <= 2;
	if (maxLen >= 4) return dist <= 1;
	return false;
}

export function gradePronunciation(target: string, transcript: string): PronunciationGrade {
	const targetDisplay = target
		.trim()
		.split(/\s+/)
		.map((token) => token.replace(/^[.,!?;:«»"()]+|[.,!?;:«»"()]+$/g, '').trim())
		.filter(Boolean);

	if (targetDisplay.length === 0) {
		return {
			scorePct: 0,
			passed: false,
			bonus: 0,
			transcript: transcript.trim(),
			words: [],
			feedback: 'No target phrase to grade.'
		};
	}

	const rawSpoken = transcript
		.trim()
		.split(/\s+/)
		.map((token) => foldToken(token))
		.filter(Boolean);

	// Also allow adjacent spoken words merged (e.g. "l'" + "école" -> "lecole")
	const spokenPool: string[] = [...rawSpoken];
	for (let i = 0; i < rawSpoken.length - 1; i += 1) {
		spokenPool.push(`${rawSpoken[i]}${rawSpoken[i + 1]}`);
	}

	const used = new Set<number>();
	const words: PronunciationWord[] = targetDisplay.map((display) => {
		const folded = foldToken(display);
		if (!folded) return { word: display, hit: true };
		let matchedIdx = -1;
		for (let i = 0; i < spokenPool.length; i += 1) {
			if (used.has(i)) continue;
			if (wordsClose(folded, spokenPool[i])) {
				matchedIdx = i;
				break;
			}
		}
		if (matchedIdx >= 0) {
			used.add(matchedIdx);
			return { word: display, hit: true };
		}
		return { word: display, hit: false };
	});

	const hits = words.filter((w) => w.hit).length;
	const scorePct = Math.round((hits / words.length) * 100);
	const passed = scorePct >= PRONOUNCE_PASS_THRESHOLD;
	const bonus = passed ? PRONOUNCE_BONUS_POINTS : 0;

	let feedback = 'Tricky one — listen again and try Say it slowly.';
	if (scorePct === 100) feedback = 'Spot on! Crisp French pronunciation.';
	else if (passed) feedback = 'Nice flow! Pronunciation bonus unlocked.';
	else if (scorePct >= 45) feedback = 'Close! Watch the highlighted words on the TV.';

	return {
		scorePct,
		passed,
		bonus,
		transcript: transcript.trim(),
		words,
		feedback
	};
}

function extensionForMime(mimeType: string): string {
	const lower = mimeType.toLowerCase();
	if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
	if (lower.includes('ogg') || lower.includes('opus')) return 'ogg';
	if (lower.includes('wav')) return 'wav';
	if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
	return 'webm';
}

export async function transcribeFrenchAudio(
	audio: Uint8Array,
	mimeType = 'audio/webm',
	options: { signal?: AbortSignal; fetcher?: typeof fetch } = {}
): Promise<string> {
	const apiKey = serverEnv('ELEVENLABS_API_KEY');
	if (!apiKey) {
		throw new TtsNotConfiguredError('ELEVENLABS_API_KEY is not configured for pronunciation checks.');
	}
	if (audio.byteLength === 0) {
		throw new TtsProviderError('Recorded audio clip was empty.', 400);
	}
	if (audio.byteLength > MAX_PRONOUNCE_AUDIO_BYTES) {
		throw new TtsProviderError('Audio clip is too large (max 1.5 MB).', 413);
	}

	const form = new FormData();
	const ext = extensionForMime(mimeType);
	const copy = new Uint8Array(audio.byteLength);
	copy.set(audio);
	const blob = new Blob([copy], { type: mimeType || 'audio/webm' });
	form.append('file', blob, `pronounce.${ext}`);
	form.append('model_id', sttModel());
	form.append('language_code', 'fr');
	form.append('timestamps_granularity', 'word');

	const doFetch = options.fetcher ?? fetch;
	const response = await doFetch('https://api.elevenlabs.io/v1/speech-to-text', {
		method: 'POST',
		headers: {
			'xi-api-key': apiKey
		},
		body: form,
		signal: options.signal
	});

	if (!response.ok) {
		let detail = response.statusText || 'ElevenLabs Scribe request rejected';
		try {
			const errJson = (await response.json()) as {
				detail?: { message?: string } | string;
				message?: string;
			};
			if (typeof errJson.detail === 'string') detail = errJson.detail;
			else if (errJson.detail?.message) detail = errJson.detail.message;
			else if (errJson.message) detail = errJson.message;
		} catch {
			// Ignore non-JSON body.
		}
		const safeDetail = detail.replace(/sk_[A-Za-z0-9_-]{6,}/g, '[redacted-key]');
		throw new TtsProviderError(`ElevenLabs Scribe error (${response.status}): ${safeDetail}`, response.status);
	}

	const payload = (await response.json()) as { text?: string };
	return (payload.text ?? '').trim();
}
