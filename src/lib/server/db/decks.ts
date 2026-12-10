import type { Mode, PublicDeck } from '../../game/types';
import type { CardStatus, DeckSummary } from '../../studio/types';
import { isDbConfigured, query } from './client';
import { ensureDbReady } from './index';

type DeckRow = {
	id: string;
	slug: string | null;
	name: string;
	description: string;
	created_at: Date;
	updated_at: Date;
};

type DeckCountRow = {
	deck_id: string;
	mode: Mode;
	status: CardStatus;
	count: string;
};

function blankByMode(): Record<Mode, number> {
	return { eclair: 0, phrase: 0, bluff: 0, taboo: 0, imposter: 0, scattergories: 0 };
}

export async function listDecks(): Promise<DeckSummary[]> {
	if (!isDbConfigured()) return [];
	await ensureDbReady();
	const [decksRes, countsRes] = await Promise.all([
		query<DeckRow>(
			`
			SELECT id, slug, name, description, created_at, updated_at
			FROM decks
			ORDER BY CASE WHEN slug = 'house-deck' THEN 0 ELSE 1 END, updated_at DESC, id DESC
			`
		),
		query<DeckCountRow>(
			`
			SELECT deck_id::text, mode, status, count(*)::text AS count
			FROM cards
			WHERE deck_id IS NOT NULL
			GROUP BY deck_id, mode, status
			`
		)
	]);

	const map = new Map<number, DeckSummary>();
	for (const row of decksRes.rows) {
		const id = Number(row.id);
		map.set(id, {
			id,
			slug: row.slug,
			name: row.name,
			description: row.description,
			totalCards: 0,
			approvedCards: 0,
			approvedByMode: blankByMode(),
			totalByMode: blankByMode(),
			createdAt: row.created_at.toISOString(),
			updatedAt: row.updated_at.toISOString()
		});
	}

	for (const row of countsRes.rows) {
		const deck = map.get(Number(row.deck_id));
		if (!deck) continue;
		const n = Number(row.count);
		deck.totalCards += n;
		deck.totalByMode[row.mode] += n;
		if (row.status === 'approved') {
			deck.approvedCards += n;
			deck.approvedByMode[row.mode] += n;
		}
	}

	return [...map.values()];
}

export async function listPublicDecks(): Promise<{
	decks: PublicDeck[];
	totalApproved: Record<Mode, number>;
}> {
	const totalApproved = blankByMode();
	if (!isDbConfigured()) return { decks: [], totalApproved };
	await ensureDbReady();
	const [allDecks, approvedTotals] = await Promise.all([
		listDecks(),
		query<{ mode: Mode; count: string }>(
			`SELECT mode, count(*)::text AS count FROM cards WHERE status = 'approved' GROUP BY mode`
		)
	]);
	for (const row of approvedTotals.rows) {
		totalApproved[row.mode] = Number(row.count);
	}
	return {
		decks: allDecks.map((deck) => ({
			id: deck.id,
			name: deck.name,
			description: deck.description,
			counts: deck.approvedByMode
		})),
		totalApproved
	};
}

export async function getDeck(id: number): Promise<DeckSummary | null> {
	const all = await listDecks();
	return all.find((deck) => deck.id === id) ?? null;
}

export async function createDeck(input: {
	name: string;
	description?: string;
}): Promise<DeckSummary> {
	await ensureDbReady();
	const name = input.name.trim().slice(0, 80);
	const description = (input.description ?? '').trim().slice(0, 240);
	if (!name) throw new Error('Deck name is required.');
	const res = await query<DeckRow>(
		`
		INSERT INTO decks (name, description)
		VALUES ($1, $2)
		RETURNING id, slug, name, description, created_at, updated_at
		`,
		[name, description]
	);
	const row = res.rows[0];
	return {
		id: Number(row.id),
		slug: row.slug,
		name: row.name,
		description: row.description,
		totalCards: 0,
		approvedCards: 0,
		approvedByMode: blankByMode(),
		totalByMode: blankByMode(),
		createdAt: row.created_at.toISOString(),
		updatedAt: row.updated_at.toISOString()
	};
}

export async function updateDeck(
	id: number,
	patch: { name?: string; description?: string }
): Promise<DeckSummary | null> {
	await ensureDbReady();
	const existing = await getDeck(id);
	if (!existing) return null;
	const name = (patch.name !== undefined ? patch.name : existing.name).trim().slice(0, 80);
	const description = (patch.description !== undefined ? patch.description : existing.description)
		.trim()
		.slice(0, 240);
	if (!name) throw new Error('Deck name cannot be empty.');
	await query(`UPDATE decks SET name = $2, description = $3, updated_at = now() WHERE id = $1`, [
		id,
		name,
		description
	]);
	return getDeck(id);
}

export async function deleteDeck(id: number): Promise<boolean> {
	await ensureDbReady();
	const res = await query(`DELETE FROM decks WHERE id = $1`, [id]);
	return (res.rowCount ?? 0) > 0;
}

export async function assignCardsToDeck(cardIds: number[], deckId: number | null): Promise<number> {
	if (cardIds.length === 0) return 0;
	await ensureDbReady();
	const res = await query(
		`UPDATE cards SET deck_id = $2, updated_at = now() WHERE id = ANY($1::bigint[])`,
		[cardIds, deckId]
	);
	if (deckId !== null) {
		await query(`UPDATE decks SET updated_at = now() WHERE id = $1`, [deckId]);
	}
	return res.rowCount ?? 0;
}
