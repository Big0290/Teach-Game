import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { validateCard } from '#lib/game/validation.ts';
import {
	deleteCards,
	getCard,
	getStudioCounts,
	setCardsStatus
} from '#lib/server/db/cards.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { assignCardsToDeck, listDecks } from '#lib/server/db/decks.ts';
import { isCardStatus, type CardStatus } from '#lib/studio/types.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const body = (await request.json().catch(() => null)) as {
		ids?: unknown;
		action?: string;
		deckId?: unknown;
	} | null;
	if (!body || !Array.isArray(body.ids)) {
		return json({ error: 'ids array is required.' }, { status: 400 });
	}
	const ids = body.ids
		.map((item) => Number(item))
		.filter((num) => Number.isSafeInteger(num) && num > 0);
	if (ids.length === 0) {
		return json({ error: 'No valid card IDs provided.' }, { status: 400 });
	}

	if (body.action === 'assign-deck') {
		const deckId =
			body.deckId === null || body.deckId === '' || body.deckId === 'none'
				? null
				: Number.isSafeInteger(Number(body.deckId)) && Number(body.deckId) > 0
					? Number(body.deckId)
					: null;
		const affected = await assignCardsToDeck(ids, deckId);
		const [counts, decks] = await Promise.all([getStudioCounts(), listDecks()]);
		return json({ affected, skipped: [], counts, decks });
	}

	if (body.action === 'delete') {
		const affected = await deleteCards(ids);
		const counts = await getStudioCounts();
		return json({ affected, skipped: [], counts });
	}

	const targetStatus: CardStatus | null =
		body.action === 'approve'
			? 'approved'
			: isCardStatus(body.action)
				? body.action
				: null;

	if (!targetStatus) {
		return json({ error: 'Unknown bulk action.' }, { status: 400 });
	}

	if (targetStatus === 'approved') {
		const validIds: number[] = [];
		const skipped: { id: number; errors: string[] }[] = [];
		for (const id of ids) {
			const card = await getCard(id);
			if (!card) continue;
			const result = validateCard(card);
			if (result.ok) validIds.push(id);
			else skipped.push({ id, errors: result.errors });
		}
		const affected = await setCardsStatus(validIds, 'approved');
		const counts = await getStudioCounts();
		return json({ affected, skipped, counts });
	}

	const affected = await setCardsStatus(ids, targetStatus);
	const counts = await getStudioCounts();
	return json({ affected, skipped: [], counts });
};
