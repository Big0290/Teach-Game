import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isCategory, isMode } from '#lib/game/settings.ts';
import { generateStudioBatch, getAiStatus } from '#lib/server/author.ts';
import {
	createCardsBatch,
	getRecentFrenchTargets,
	getStudioCounts,
	listGenerationRuns,
	recordGenerationRun
} from '#lib/server/db/cards.ts';
import { createCategory, listCategories } from '#lib/server/db/categories.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { createDeck, listDecks } from '#lib/server/db/decks.ts';

export const GET: RequestHandler = async ({ url }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const modeParam = url.searchParams.get('mode');
	const mode = isMode(modeParam) ? modeParam : undefined;
	const runs = await listGenerationRuns(mode, 20);
	return json({ runs, ai: getAiStatus() });
};

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const ai = getAiStatus();
	if (!ai.configured) {
		return json(
			{ error: 'AI_API_KEY is not configured. Set AI_API_KEY in .env to generate cards.' },
			{ status: 503 }
		);
	}
	const body = (await request.json().catch(() => null)) as {
		mode?: unknown;
		category?: unknown;
		difficulty?: unknown;
		count?: unknown;
		topic?: unknown;
		instructions?: unknown;
		avoidExisting?: unknown;
		deckId?: unknown;
		newDeckName?: unknown;
		newCategoryLabel?: unknown;
	} | null;
	if (!body || !isMode(body.mode)) {
		return json({ error: 'Valid game mode is required.' }, { status: 400 });
	}
	const mode = body.mode;
	const newCategoryLabel =
		typeof body.newCategoryLabel === 'string' ? body.newCategoryLabel.trim().slice(0, 48) : '';
	let category = isCategory(body.category) ? body.category : mode === 'bluff' ? 'idioms' : 'plans';
	if (newCategoryLabel) {
		const createdCat = await createCategory(newCategoryLabel);
		category = createdCat.slug;
	}
	const diffNum = Number(body.difficulty);
	const difficulty: 1 | 2 | 3 = diffNum === 1 || diffNum === 2 || diffNum === 3 ? diffNum : 2;
	const count = Math.min(20, Math.max(1, Number(body.count) || 5));
	const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 200) : '';
	const instructions =
		typeof body.instructions === 'string' ? body.instructions.trim().slice(0, 400) : '';
	const avoidExisting = body.avoidExisting !== false;
	const newDeckName =
		typeof body.newDeckName === 'string' ? body.newDeckName.trim().slice(0, 80) : '';
	let targetDeckId =
		typeof body.deckId === 'number' && Number.isSafeInteger(body.deckId) && body.deckId > 0
			? body.deckId
			: typeof body.deckId === 'string' && /^\d+$/.test(body.deckId)
				? Number(body.deckId)
				: null;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 90_000);
	try {
		const avoidTargets = avoidExisting ? await getRecentFrenchTargets(mode, 120) : [];
		const result = await generateStudioBatch(
			{ mode, category, difficulty, count, topic, instructions, avoidTargets },
			controller.signal
		);

		let createdDeck = null;
		if (newDeckName) {
			createdDeck = await createDeck({
				name: newDeckName,
				description: topic || `AI-generated ${mode} set`
			});
			targetDeckId = createdDeck.id;
		}

		const run = await recordGenerationRun({
			mode,
			topic,
			instructions,
			category,
			difficulty,
			model: result.model,
			requestedCount: count,
			draftedCount: result.draftedCount,
			acceptedCount: result.drafts.length
		});

		const created = await createCardsBatch(
			result.drafts.map((item) => ({
				...item.draft,
				category,
				deckId: targetDeckId,
				generationRunId: run.id
			}))
		);

		const [counts, decks, categories] = await Promise.all([
			getStudioCounts(),
			listDecks(),
			listCategories()
		]);
		return json(
			{
				run,
				deck: createdDeck,
				deckId: targetDeckId,
				category,
				cards: created,
				requestedCount: result.requestedCount,
				draftedCount: result.draftedCount,
				rejectedCount: result.rejectedCount,
				skippedDuplicates: result.skippedDuplicates,
				rejectedReasons: result.rejectedReasons,
				waves: result.waves,
				counts,
				decks,
				categories
			},
			{ status: 201 }
		);
	} catch (err) {
		const isAbort =
			(err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
		const message = isAbort
			? 'AI generation timed out before completing. Try a smaller batch size or retry.'
			: err instanceof Error
				? err.message
				: 'Failed to generate cards from AI provider.';
		return json({ error: message }, { status: 422 });
	} finally {
		clearTimeout(timer);
	}
};
