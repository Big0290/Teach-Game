import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { validateCard } from '#lib/game/validation.ts';
import { deleteCards, getCard, getStudioCounts, updateCard } from '#lib/server/db/cards.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { isCardStatus, type CardDraftInput } from '#lib/studio/types.ts';

function parseId(raw: string | undefined): number | null {
	if (!raw || !/^\d+$/.test(raw)) return null;
	const num = Number(raw);
	return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export const GET: RequestHandler = async ({ params }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const id = parseId(params.id);
	if (!id) return json({ error: 'Invalid card ID.' }, { status: 400 });
	const card = await getCard(id);
	if (!card) return json({ error: 'Card not found.' }, { status: 404 });
	return json({ card });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const id = parseId(params.id);
	if (!id) return json({ error: 'Invalid card ID.' }, { status: 400 });
	const existing = await getCard(id);
	if (!existing) return json({ error: 'Card not found.' }, { status: 404 });

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) return json({ error: 'Invalid JSON body.' }, { status: 400 });

	const merged = {
		mode: body.mode ?? existing.mode,
		category: body.category ?? existing.category,
		difficulty: body.difficulty ?? existing.difficulty,
		englishPrompt: body.englishPrompt ?? existing.englishPrompt,
		frenchTarget: body.frenchTarget ?? existing.frenchTarget,
		pronunciationNote:
			body.pronunciationNote !== undefined ? body.pronunciationNote : existing.pronunciationNote,
		choices: body.choices !== undefined ? body.choices : existing.choices,
		tiles: body.tiles !== undefined ? body.tiles : existing.tiles,
		distractors: body.distractors !== undefined ? body.distractors : existing.distractors,
		realMeaning: body.realMeaning !== undefined ? body.realMeaning : existing.realMeaning,
		forbidden: body.forbidden !== undefined ? body.forbidden : existing.forbidden,
		imposterHint: body.imposterHint !== undefined ? body.imposterHint : existing.imposterHint,
		prompts: body.prompts !== undefined ? body.prompts : existing.prompts,
		letters: body.letters !== undefined ? body.letters : existing.letters
	};

	const nextStatus = isCardStatus(body.status) ? body.status : existing.status;
	const validated = validateCard(merged);
	if (!validated.ok || !validated.card) {
		return json(
			{ error: validated.errors[0] ?? 'Invalid card.', errors: validated.errors },
			{ status: 400 }
		);
	}

	const cardData = validated.card;
	const patch: Partial<CardDraftInput> = {
		mode: cardData.mode,
		category: cardData.category,
		difficulty: cardData.difficulty,
		status: nextStatus,
		englishPrompt: cardData.englishPrompt,
		frenchTarget: cardData.frenchTarget,
		pronunciationNote: cardData.pronunciationNote ?? null,
		choices: cardData.choices,
		tiles: cardData.tiles,
		distractors: cardData.distractors,
		realMeaning: cardData.realMeaning,
		forbidden: cardData.forbidden,
		imposterHint: cardData.imposterHint,
		prompts: cardData.prompts,
		letters: cardData.letters
	};
	if (body.deckId !== undefined) {
		if (body.deckId === null || body.deckId === '') {
			patch.deckId = null;
		} else {
			const n = Number(body.deckId);
			if (Number.isSafeInteger(n) && n > 0) patch.deckId = n;
		}
	}
	if (body.editorNotes !== undefined) {
		patch.editorNotes =
			typeof body.editorNotes === 'string' ? body.editorNotes.trim() || null : null;
	}
	if (typeof body.aiVerified === 'boolean') {
		patch.aiVerified = body.aiVerified;
	}

	const updated = await updateCard(id, patch);
	const counts = await getStudioCounts();
	return json({ card: updated, counts });
};

export const DELETE: RequestHandler = async ({ params }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const id = parseId(params.id);
	if (!id) return json({ error: 'Invalid card ID.' }, { status: 400 });
	const removed = await deleteCards([id]);
	if (removed === 0) return json({ error: 'Card not found.' }, { status: 404 });
	const counts = await getStudioCounts();
	return json({ ok: true, counts });
};
