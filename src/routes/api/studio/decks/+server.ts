import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { createDeck, listDecks } from '#lib/server/db/decks.ts';

export const GET: RequestHandler = async () => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const decks = await listDecks();
	return json({ decks });
};

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const body = (await request.json().catch(() => null)) as {
		name?: string;
		description?: string;
	} | null;
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	if (!name) {
		return json({ error: 'Card set name is required.' }, { status: 400 });
	}
	const deck = await createDeck({
		name,
		description: typeof body?.description === 'string' ? body.description : ''
	});
	const decks = await listDecks();
	return json({ deck, decks }, { status: 201 });
};
