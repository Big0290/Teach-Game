import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isMode } from '#lib/game/settings.ts';
import { listCards } from '#lib/server/db/cards.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import {
	getTtsStatus,
	isTtsVoice,
	prewarmCardsAudio,
	TtsNotConfiguredError,
	type TtsVoice
} from '#lib/server/tts.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const body = (await request.json().catch(() => ({}))) as {
		mode?: unknown;
		voices?: unknown;
		includeDrafts?: unknown;
	};

	const mode = isMode(body.mode) ? body.mode : undefined;
	const includeDrafts = body.includeDrafts === true;
	const requestedVoices = Array.isArray(body.voices)
		? body.voices.filter((v): v is TtsVoice => isTtsVoice(v))
		: (['fr-CA'] as TtsVoice[]);
	const voices: TtsVoice[] = requestedVoices.length > 0 ? requestedVoices : ['fr-CA'];

	const { cards } = await listCards({
		mode,
		status: includeDrafts ? 'all' : 'approved',
		limit: 200,
		offset: 0
	});

	const texts = cards
		.filter((card) => includeDrafts || card.status === 'approved')
		.map((card) => card.frenchTarget);

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 120_000);
	try {
		const summary = await prewarmCardsAudio(texts, voices, {
			concurrency: 2,
			signal: controller.signal
		});
		const tts = await getTtsStatus();
		return json({ ...summary, tts });
	} catch (err) {
		if (err instanceof TtsNotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		const message = err instanceof Error ? err.message : 'Failed to pre-generate audio.';
		return json({ error: message }, { status: 422 });
	} finally {
		clearTimeout(timer);
	}
};
