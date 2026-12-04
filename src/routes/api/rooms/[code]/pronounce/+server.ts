import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	gradePronunciation,
	MAX_PRONOUNCE_AUDIO_BYTES,
	transcribeFrenchAudio
} from '#lib/server/pronounce.ts';
import { getRoom } from '#lib/server/rooms.ts';
import { TtsNotConfiguredError, TtsProviderError } from '#lib/server/tts.ts';

export const POST: RequestHandler = async ({ params, request }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');

	const body = (await request.json().catch(() => null)) as {
		playerToken?: string;
		audioBase64?: string;
		mimeType?: string;
	} | null;
	if (!body?.playerToken || !body.audioBase64) {
		return json({ error: 'playerToken and audioBase64 are required.' }, { status: 400 });
	}

	const player = room.playerByToken(body.playerToken);
	if (!player) return json({ error: 'Not in this room.' }, { status: 401 });

	const target = room.pronounceTargetFor(player.id);
	if (!target) {
		return json(
			{ error: 'Pronunciation bonus is only available once per round during reveal.' },
			{ status: 409 }
		);
	}

	const bytes = Buffer.from(body.audioBase64, 'base64');
	if (bytes.byteLength === 0) {
		return json({ error: 'Audio recording was empty.' }, { status: 400 });
	}
	if (bytes.byteLength > MAX_PRONOUNCE_AUDIO_BYTES) {
		return json({ error: 'Recording too long. Keep it under 6 seconds.' }, { status: 413 });
	}

	try {
		const transcript = await transcribeFrenchAudio(
			bytes,
			typeof body.mimeType === 'string' ? body.mimeType : 'audio/webm',
			{ signal: request.signal }
		);
		if (!transcript) {
			return json(
				{ error: 'No speech detected — speak clearly near your mic and tap again.' },
				{ status: 422 }
			);
		}
		const grade = gradePronunciation(target, transcript);
		const attempt = room.recordPronunciation(player.id, grade);
		return json({ ok: true, grade, attempt });
	} catch (err) {
		if (err instanceof TtsNotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		if (err instanceof TtsProviderError) {
			return json({ error: err.message }, { status: 422 });
		}
		const message = err instanceof Error ? err.message : 'Pronunciation check failed.';
		return json({ error: message }, { status: 422 });
	}
};
