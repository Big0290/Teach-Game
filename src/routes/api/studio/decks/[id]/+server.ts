import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { deleteDeck, listDecks, updateDeck } from '#lib/server/db/decks.ts';

function parseId(raw: string | undefined): number | null {
	if (!raw || !/^\d+$/.test(raw)) return null;
	const num = Number(raw);
	return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const id = parseId(params.id);
	if (!id) return json({ error: 'Invalid deck ID.' }, { status: 400 });

	const body = (await request.json().catch(() => null)) as {
		name?: string;
		description?: string;
	} | null;
	if (!body) return json({ error: 'Invalid JSON body.' }, { status: 400 });

	try {
		const deck = await updateDeck(id, {
			name: typeof body.name === 'string' ? body.name : undefined,
			description: typeof body.description === 'string' ? body.description : undefined
		});
		if (!deck) return json({ error: 'Card set not found.' }, { status: 404 });
		const decks = await listDecks();
		return json({ deck, decks });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Could not update card set.' },
			{ status: 400 }
		);
	}
};

export const DELETE: RequestHandler = async ({ params }) => {
	if (!isDbConfigured()) return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	const id = parseId(params.id);
	if (!id) return json({ error: 'Invalid deck ID.' }, { status: 400 });
	const deleted = await deleteDeck(id);
	if (!deleted) return json({ error: 'Card set not found.' }, { status: 404 });
	const decks = await listDecks();
	return json({ ok: true, decks });
};
