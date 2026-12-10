import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isCategory, isMode } from '#lib/game/settings.ts';
import { validateCard } from '#lib/game/validation.ts';
import { getAiStatus } from '#lib/server/author.ts';
import {
	createCard,
	createCardsBatch,
	getStudioCounts,
	listCards,
	listGenerationRuns
} from '#lib/server/db/cards.ts';
import { listCategories } from '#lib/server/db/categories.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { listDecks } from '#lib/server/db/decks.ts';
import { getTtsStatus, hasCachedSpeech } from '#lib/server/tts.ts';
import {
	isCardSource,
	isCardStatus,
	type CardDraftInput,
	type CardStatus
} from '#lib/studio/types.ts';

export const GET: RequestHandler = async ({ url }) => {
	if (!isDbConfigured()) {
		return json(
			{
				error: 'DATABASE_URL is not configured. Start with Docker Compose or configure PostgreSQL.'
			},
			{ status: 503 }
		);
	}
	const modeParam = url.searchParams.get('mode');
	const statusParam = url.searchParams.get('status');
	const categoryParam = url.searchParams.get('category');
	const diffParam = url.searchParams.get('difficulty');
	const sourceParam = url.searchParams.get('source');
	const deckParam = url.searchParams.get('deckId');
	const runParam = url.searchParams.get('generationRunId');
	const search = url.searchParams.get('search') ?? undefined;
	const limit = Number(url.searchParams.get('limit') ?? 100);
	const offset = Number(url.searchParams.get('offset') ?? 0);

	const mode = isMode(modeParam) ? modeParam : undefined;
	const status = isCardStatus(statusParam) ? statusParam : 'all';
	const category = isCategory(categoryParam) ? categoryParam : 'all';
	const diffNum = Number(diffParam);
	const difficulty = diffNum === 1 || diffNum === 2 || diffNum === 3 ? diffNum : 'all';
	const source = isCardSource(sourceParam) ? sourceParam : 'all';
	const deckId: number | 'none' | 'all' =
		deckParam === 'none'
			? 'none'
			: deckParam && /^\d+$/.test(deckParam)
				? Number(deckParam)
				: 'all';
	const generationRunId = runParam && /^\d+$/.test(runParam) ? Number(runParam) : undefined;

	const [{ cards, total }, counts, decks, categories, runs, tts] = await Promise.all([
		listCards({
			mode,
			status,
			category,
			difficulty,
			source,
			deckId,
			generationRunId,
			search,
			limit: Number.isFinite(limit) ? limit : 100,
			offset: Number.isFinite(offset) ? offset : 0
		}),
		getStudioCounts(deckId),
		listDecks(),
		listCategories(),
		listGenerationRuns(mode, 12),
		getTtsStatus()
	]);

	const enrichedCards = tts.configured
		? await Promise.all(
				cards.map(async (card) => ({
					...card,
					audioCached: {
						frCA: await hasCachedSpeech(card.frenchTarget, 'fr-CA'),
						frFR: await hasCachedSpeech(card.frenchTarget, 'fr-FR')
					}
				}))
			)
		: cards;

	return json({
		cards: enrichedCards,
		total,
		counts,
		decks,
		categories,
		runs,
		ai: getAiStatus(),
		tts
	});
};

function parseDeckId(value: unknown): number | null {
	if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
	if (typeof value === 'string' && /^\d+$/.test(value)) {
		const n = Number(value);
		return Number.isSafeInteger(n) && n > 0 ? n : null;
	}
	return null;
}

function toDraftInput(
	raw: Record<string, unknown>,
	fallbackStatus: CardStatus,
	fallbackDeckId: number | null = null
): {
	ok: boolean;
	errors: string[];
	draft?: CardDraftInput;
} {
	const validated = validateCard(raw);
	if (!validated.ok || !validated.card) {
		return { ok: false, errors: validated.errors };
	}
	const card = validated.card;
	const status: CardStatus = isCardStatus(raw.status) ? raw.status : fallbackStatus;
	const source = isCardSource(raw.source) ? raw.source : 'manual';
	const deckId = raw.deckId !== undefined ? parseDeckId(raw.deckId) : fallbackDeckId;
	return {
		ok: true,
		errors: [],
		draft: {
			mode: card.mode,
			category: card.category,
			difficulty: card.difficulty,
			status,
			source,
			deckId,
			englishPrompt: card.englishPrompt,
			frenchTarget: card.frenchTarget,
			pronunciationNote: card.pronunciationNote ?? null,
			choices: card.choices,
			tiles: card.tiles,
			distractors: card.distractors,
			realMeaning: card.realMeaning,
			forbidden: card.forbidden,
			imposterHint: card.imposterHint,
			prompts: card.prompts,
			letters: card.letters,
			editorNotes: typeof raw.editorNotes === 'string' ? raw.editorNotes.trim() || null : null,
			aiVerified: raw.aiVerified === true
		}
	};
}

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) {
		return json({ error: 'Invalid JSON body.' }, { status: 400 });
	}

	// Bulk JSON import support: { cards: [...] }
	if (Array.isArray(body.cards)) {
		const validDrafts: CardDraftInput[] = [];
		const rejected: { index: number; errors: string[] }[] = [];
		const defaultStatus: CardStatus = isCardStatus(body.defaultStatus)
			? body.defaultStatus
			: 'draft';
		const defaultDeckId = parseDeckId(body.defaultDeckId);

		body.cards.forEach((item, index) => {
			if (!item || typeof item !== 'object' || Array.isArray(item)) {
				rejected.push({ index, errors: ['Card entry must be an object.'] });
				return;
			}
			const parsed = toDraftInput(item as Record<string, unknown>, defaultStatus, defaultDeckId);
			if (parsed.ok && parsed.draft) {
				validDrafts.push(parsed.draft);
			} else {
				rejected.push({ index, errors: parsed.errors });
			}
		});

		const created = await createCardsBatch(validDrafts);
		const [counts, decks] = await Promise.all([getStudioCounts(), listDecks()]);
		return json({ created, rejected, counts, decks }, { status: 201 });
	}

	const parsed = toDraftInput(body, 'draft', null);
	if (!parsed.ok || !parsed.draft) {
		return json(
			{ error: parsed.errors[0] ?? 'Invalid card.', errors: parsed.errors },
			{ status: 400 }
		);
	}
	const card = await createCard(parsed.draft);
	const [counts, decks] = await Promise.all([getStudioCounts(), listDecks()]);
	return json({ card, counts, decks }, { status: 201 });
};
