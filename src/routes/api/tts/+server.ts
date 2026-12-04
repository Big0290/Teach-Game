import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { STUDIO_COOKIE } from '#lib/server/auth.ts';
import { isTtsAuthorized } from '#lib/server/tts-auth.ts';
import {
	isTtsVoice,
	MAX_TTS_TEXT_LENGTH,
	synthesizeSpeech,
	TtsNotConfiguredError,
	TtsProviderError
} from '#lib/server/tts.ts';

export const GET: RequestHandler = async ({ url, cookies, request }) => {
	const authorized = isTtsAuthorized({
		sessionCookie: cookies.get(STUDIO_COOKIE),
		roomCode: url.searchParams.get('room'),
		tvToken: url.searchParams.get('tvToken'),
		playerToken: url.searchParams.get('playerToken')
	});
	if (!authorized) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	const text = (url.searchParams.get('text') ?? '').trim();
	if (!text) {
		return json({ error: 'Query parameter "text" is required.' }, { status: 400 });
	}
	if (text.length > MAX_TTS_TEXT_LENGTH) {
		return json({ error: `Text exceeds ${MAX_TTS_TEXT_LENGTH} characters.` }, { status: 400 });
	}

	const rawVoice = url.searchParams.get('voice') ?? 'fr-CA';
	if (!isTtsVoice(rawVoice)) {
		return json({ error: 'Voice must be fr-CA, fr-FR, or host.' }, { status: 400 });
	}

	const alignOnly = url.searchParams.get('align') === '1';
	const bundle = url.searchParams.get('bundle') === '1';

	try {
		const result = await synthesizeSpeech(text, rawVoice, { signal: request.signal });
		if (alignOnly) {
			return json(
				{ words: result.words, cache: result.cache, key: result.key },
				{
					headers: {
						'Cache-Control': 'public, max-age=31536000, immutable',
						'X-TTS-Cache': result.cache
					}
				}
			);
		}
		if (bundle) {
			return json(
				{
					audioBase64: result.audio.toString('base64'),
					contentType: result.contentType,
					words: result.words,
					cache: result.cache
				},
				{
					headers: {
						'Cache-Control': 'public, max-age=31536000, immutable',
						'X-TTS-Cache': result.cache
					}
				}
			);
		}
		return new Response(new Uint8Array(result.audio), {
			status: 200,
			headers: {
				'Content-Type': result.contentType,
				'Content-Length': String(result.audio.byteLength),
				'Cache-Control': 'public, max-age=31536000, immutable',
				'X-TTS-Cache': result.cache
			}
		});
	} catch (err) {
		if (err instanceof TtsNotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		if (err instanceof TtsProviderError) {
			return json({ error: err.message }, { status: 422 });
		}
		const message = err instanceof Error ? err.message : 'TTS synthesis failed.';
		return json({ error: message }, { status: 422 });
	}
};
