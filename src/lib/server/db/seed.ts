import type { Pool } from 'pg';
import { cards as houseDeck } from '../../deck/cards';
import type { Card } from '../../game/types';

export const HOUSE_DECK_SLUG = 'house-deck';

export function payloadFromCard(
	card: Pick<
		Card,
		| 'mode'
		| 'choices'
		| 'tiles'
		| 'distractors'
		| 'realMeaning'
		| 'forbidden'
		| 'imposterHint'
		| 'prompts'
		| 'letters'
	>
): Record<string, unknown> {
	if (card.mode === 'eclair') {
		return { choices: card.choices ?? [] };
	}
	if (card.mode === 'phrase') {
		return {
			tiles: card.tiles ?? [],
			distractors: card.distractors ?? []
		};
	}
	if (card.mode === 'bluff') {
		return { realMeaning: card.realMeaning ?? '' };
	}
	if (card.mode === 'taboo') {
		return { forbidden: card.forbidden ?? [] };
	}
	if (card.mode === 'imposter') {
		return { imposterHint: card.imposterHint ?? '' };
	}
	if (card.mode === 'scattergories') {
		return {
			prompts: card.prompts ?? [],
			...(card.letters && card.letters.length > 0 ? { letters: card.letters } : {})
		};
	}
	return {};
}

export async function ensureHouseDeckId(pool: Pool): Promise<number | null> {
	const res = await pool.query<{ id: string }>(
		`
		INSERT INTO decks (slug, name, description)
		VALUES ($1, 'House Deck', 'Built-in Canadian French starter pack.')
		ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
		RETURNING id
		`,
		[HOUSE_DECK_SLUG]
	);
	return res.rows[0] ? Number(res.rows[0].id) : null;
}

export async function seedHouseCards(pool: Pool): Promise<number> {
	if (houseDeck.length === 0) return 0;
	const houseDeckId = await ensureHouseDeckId(pool);
	const values: unknown[] = [];
	const rowsSql: string[] = [];

	houseDeck.forEach((card, index) => {
		const base = index * 10;
		rowsSql.push(
			`($${base + 1}, $${base + 2}, 'approved', 'house', $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::jsonb, $${base + 9}, $${base + 10}, now())`
		);
		values.push(
			card.id,
			card.mode,
			card.category,
			card.difficulty,
			card.englishPrompt,
			card.frenchTarget,
			card.pronunciationNote ?? null,
			JSON.stringify(payloadFromCard(card)),
			true,
			houseDeckId
		);
	});

	const result = await pool.query(
		`
		INSERT INTO cards (
			external_key,
			mode,
			status,
			source,
			category,
			difficulty,
			english_prompt,
			french_target,
			pronunciation_note,
			payload,
			ai_verified,
			deck_id,
			approved_at
		)
		VALUES ${rowsSql.join(',\n')}
		ON CONFLICT (external_key) DO NOTHING
		`,
		values
	);
	return result.rowCount ?? 0;
}
