import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { STATIC_HOST_LINES } from '#lib/game/host.ts';
import { STATIC_RULES_SCRIPTS } from '#lib/game/rules.ts';
import {
	generateMusicAsset,
	generateSfxAsset,
	isMusicTrackId,
	isSfxId,
	listAudioCatalog
} from '#lib/server/sound-assets.ts';
import {
	prewarmCardsAudio,
	TtsNotConfiguredError,
	TtsProviderError
} from '#lib/server/tts.ts';

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as {
		kind?: string;
		id?: string;
		prompt?: string;
		durationSeconds?: number;
		promptInfluence?: number;
	} | null;

	if (!body?.kind) {
		return json({ error: 'kind is required.' }, { status: 400 });
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 180_000);

	try {
		if (body.kind === 'sfx') {
			if (!isSfxId(body.id)) return json({ error: 'Unknown SFX ID.' }, { status: 400 });
			const result = await generateSfxAsset(
				body.id,
				{
					prompt: body.prompt,
					durationSeconds: body.durationSeconds,
					promptInfluence: body.promptInfluence
				},
				{ signal: controller.signal }
			);
			return json({ ok: true, id: body.id, ...result });
		}

		if (body.kind === 'music') {
			if (!isMusicTrackId(body.id)) return json({ error: 'Unknown music track ID.' }, { status: 400 });
			const result = await generateMusicAsset(
				body.id,
				{
					prompt: body.prompt,
					durationSeconds: body.durationSeconds
				},
				{ signal: controller.signal }
			);
			return json({ ok: true, id: body.id, ...result });
		}

		if (body.kind === 'sfx-pack') {
			const catalog = await listAudioCatalog();
			const missing = catalog.sfx.filter((item) => !item.cached);
			let generated = 0;
			let failed = 0;
			const errors: string[] = [];
			for (const item of missing) {
				if (controller.signal.aborted) break;
				if (!isSfxId(item.id)) continue;
				try {
					await generateSfxAsset(
						item.id,
						{
							prompt: item.prompt,
							durationSeconds: item.durationSeconds,
							promptInfluence: item.promptInfluence ?? undefined
						},
						{ signal: controller.signal }
					);
					generated += 1;
				} catch (err) {
					failed += 1;
					errors.push(`${item.id}: ${err instanceof Error ? err.message : 'failed'}`);
				}
			}
			return json({
				ok: true,
				generated,
				skipped: catalog.sfx.length - missing.length,
				failed,
				errors
			});
		}

		if (body.kind === 'music-pack') {
			const catalog = await listAudioCatalog();
			const missing = catalog.music.filter((item) => !item.cached);
			let generated = 0;
			let failed = 0;
			const errors: string[] = [];
			for (const item of missing) {
				if (controller.signal.aborted) break;
				if (!isMusicTrackId(item.id)) continue;
				try {
					await generateMusicAsset(
						item.id,
						{
							prompt: item.prompt,
							durationSeconds: item.durationSeconds
						},
						{ signal: controller.signal }
					);
					generated += 1;
				} catch (err) {
					failed += 1;
					errors.push(`${item.id}: ${err instanceof Error ? err.message : 'failed'}`);
				}
			}
			return json({
				ok: true,
				generated,
				skipped: catalog.music.length - missing.length,
				failed,
				errors
			});
		}

		if (body.kind === 'rules-intros') {
			const summary = await prewarmCardsAudio(
				STATIC_RULES_SCRIPTS.map((item) => item.text),
				['host'],
				{
					concurrency: 2,
					signal: controller.signal
				}
			);
			return json({ ok: true, ...summary });
		}

		if (body.kind === 'host-banter') {
			const summary = await prewarmCardsAudio([...STATIC_HOST_LINES], ['host'], {
				concurrency: 2,
				signal: controller.signal
			});
			return json({ ok: true, ...summary });
		}

		return json({ error: `Unknown audio generation kind "${body.kind}".` }, { status: 400 });
	} catch (err) {
		if (err instanceof TtsNotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		if (err instanceof TtsProviderError) {
			return json({ error: err.message }, { status: 422 });
		}
		return json(
			{ error: err instanceof Error ? err.message : 'Audio generation failed.' },
			{ status: 422 }
		);
	} finally {
		clearTimeout(timer);
	}
};
