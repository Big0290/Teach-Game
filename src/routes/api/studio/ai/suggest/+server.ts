import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isCategory, isMode } from '#lib/game/settings.ts';
import { brainstormStudioTopics, getAiStatus } from '#lib/server/author.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!getAiStatus().configured) {
		return json(
			{ error: 'AI_API_KEY is not configured. Set AI_API_KEY in .env to brainstorm topics.' },
			{ status: 503 }
		);
	}
	const body = (await request.json().catch(() => null)) as {
		mode?: unknown;
		category?: unknown;
		categoryLabel?: unknown;
		difficulty?: unknown;
		avoidTopics?: unknown;
	} | null;
	if (!body || !isMode(body.mode)) {
		return json({ error: 'Valid game mode is required.' }, { status: 400 });
	}
	const category = isCategory(body.category)
		? body.category
		: body.mode === 'bluff'
			? 'idioms'
			: 'plans';
	const diffNum = Number(body.difficulty);
	const difficulty: 1 | 2 | 3 = diffNum === 1 || diffNum === 2 || diffNum === 3 ? diffNum : 2;
	const avoidTopics = Array.isArray(body.avoidTopics)
		? body.avoidTopics.filter((item): item is string => typeof item === 'string').slice(0, 20)
		: [];

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 20_000);
	try {
		const result = await brainstormStudioTopics(
			{
				mode: body.mode,
				category,
				categoryLabel: typeof body.categoryLabel === 'string' ? body.categoryLabel : undefined,
				difficulty,
				avoidTopics
			},
			controller.signal
		);
		return json(result);
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Could not brainstorm topics.';
		return json({ error: message }, { status: 422 });
	} finally {
		clearTimeout(timer);
	}
};
