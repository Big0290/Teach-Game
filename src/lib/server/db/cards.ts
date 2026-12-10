import { houseCards } from '../../deck/cards';
import type { Card, Category, Choice, Mode } from '../../game/types';
import {
	emptyStudioCounts,
	type CardDraftInput,
	type CardListFilters,
	type CardSource,
	type CardStatus,
	type GenerationRun,
	type StudioCard,
	type StudioCounts
} from '../../studio/types';
import { getPool, query, withTransaction } from './client';
import { ensureDbReady } from './index';
import { payloadFromCard } from './seed';

type CardRow = {
	id: string;
	external_key: string | null;
	mode: Mode;
	status: CardStatus;
	source: CardSource;
	deck_id: string | null;
	deck_name?: string | null;
	category: Category;
	difficulty: number;
	english_prompt: string;
	french_target: string;
	pronunciation_note: string | null;
	payload: Record<string, unknown> | null;
	editor_notes: string | null;
	ai_verified: boolean;
	generation_run_id: string | null;
	approved_at: Date | null;
	created_at: Date;
	updated_at: Date;
};

type GenerationRunRow = {
	id: string;
	mode: Mode;
	topic: string;
	instructions: string;
	category: Category;
	difficulty: number | null;
	model: string;
	requested_count: number;
	drafted_count: number;
	accepted_count: number;
	created_at: Date;
};

const CARD_SELECT_JOIN = `
	c.id, c.external_key, c.mode, c.status, c.source, c.deck_id, d.name AS deck_name,
	c.category, c.difficulty, c.english_prompt, c.french_target, c.pronunciation_note,
	c.payload, c.editor_notes, c.ai_verified, c.generation_run_id,
	c.approved_at, c.created_at, c.updated_at
`;

function rowToStudioCard(row: CardRow): StudioCard {
	const dbId = Number(row.id);
	const payload = row.payload ?? {};
	const base: StudioCard = {
		id: row.external_key ?? `db-${dbId}`,
		dbId,
		externalKey: row.external_key,
		mode: row.mode,
		status: row.status,
		source: row.source,
		deckId: row.deck_id ? Number(row.deck_id) : null,
		deckName: row.deck_name ?? null,
		category: row.category,
		difficulty: row.difficulty === 2 ? 2 : row.difficulty === 3 ? 3 : 1,
		englishPrompt: row.english_prompt,
		frenchTarget: row.french_target,
		pronunciationNote: row.pronunciation_note ?? undefined,
		editorNotes: row.editor_notes,
		aiVerified: row.ai_verified,
		generationRunId: row.generation_run_id ? Number(row.generation_run_id) : null,
		approvedAt: row.approved_at ? row.approved_at.toISOString() : null,
		createdAt: row.created_at.toISOString(),
		updatedAt: row.updated_at.toISOString()
	};

	if (row.mode === 'eclair' && Array.isArray(payload.choices)) {
		base.choices = payload.choices as Choice[];
	}
	if (row.mode === 'phrase') {
		if (Array.isArray(payload.tiles)) base.tiles = payload.tiles as string[];
		if (Array.isArray(payload.distractors)) base.distractors = payload.distractors as string[];
	}
	if (row.mode === 'bluff' && typeof payload.realMeaning === 'string') {
		base.realMeaning = payload.realMeaning;
	}
	if (row.mode === 'taboo' && Array.isArray(payload.forbidden)) {
		base.forbidden = payload.forbidden as string[];
	}
	if (row.mode === 'imposter' && typeof payload.imposterHint === 'string') {
		base.imposterHint = payload.imposterHint;
	}
	if (row.mode === 'scattergories') {
		if (Array.isArray(payload.prompts)) base.prompts = payload.prompts as string[];
		if (Array.isArray(payload.letters)) base.letters = payload.letters as string[];
	}

	return base;
}

function rowToGenerationRun(row: GenerationRunRow): GenerationRun {
	return {
		id: Number(row.id),
		mode: row.mode,
		topic: row.topic,
		instructions: row.instructions,
		category: row.category,
		difficulty:
			row.difficulty === 1 || row.difficulty === 2 || row.difficulty === 3 ? row.difficulty : null,
		model: row.model,
		requestedCount: row.requested_count,
		draftedCount: row.drafted_count,
		acceptedCount: row.accepted_count,
		createdAt: row.created_at.toISOString()
	};
}

export function studioCardToCard(card: StudioCard): Card {
	const out: Card = {
		id: card.id,
		mode: card.mode,
		category: card.category,
		difficulty: card.difficulty,
		englishPrompt: card.englishPrompt,
		frenchTarget: card.frenchTarget
	};
	if (card.pronunciationNote) out.pronunciationNote = card.pronunciationNote;
	if (card.choices) out.choices = card.choices;
	if (card.tiles) out.tiles = card.tiles;
	if (card.distractors) out.distractors = card.distractors;
	if (card.realMeaning !== undefined) out.realMeaning = card.realMeaning;
	if (card.forbidden) out.forbidden = card.forbidden;
	if (card.imposterHint !== undefined) out.imposterHint = card.imposterHint;
	if (card.prompts) out.prompts = card.prompts;
	if (card.letters) out.letters = card.letters;
	return out;
}

export async function listCards(
	filters: CardListFilters = {}
): Promise<{ cards: StudioCard[]; total: number }> {
	await ensureDbReady();
	const clauses: string[] = [];
	const params: unknown[] = [];

	if (filters.mode) {
		params.push(filters.mode);
		clauses.push(`c.mode = $${params.length}`);
	}
	if (filters.status && filters.status !== 'all') {
		params.push(filters.status);
		clauses.push(`c.status = $${params.length}`);
	}
	if (filters.category && filters.category !== 'all') {
		params.push(filters.category);
		clauses.push(`c.category = $${params.length}`);
	}
	if (filters.difficulty && filters.difficulty !== 'all') {
		params.push(filters.difficulty);
		clauses.push(`c.difficulty = $${params.length}`);
	}
	if (filters.source && filters.source !== 'all') {
		params.push(filters.source);
		clauses.push(`c.source = $${params.length}`);
	}
	if (filters.deckId === 'none') {
		clauses.push(`c.deck_id IS NULL`);
	} else if (typeof filters.deckId === 'number') {
		params.push(filters.deckId);
		clauses.push(`c.deck_id = $${params.length}`);
	}
	if (filters.generationRunId) {
		params.push(filters.generationRunId);
		clauses.push(`c.generation_run_id = $${params.length}`);
	}
	if (filters.search?.trim()) {
		params.push(`%${filters.search.trim()}%`);
		const p = `$${params.length}`;
		clauses.push(
			`(c.english_prompt ILIKE ${p} OR c.french_target ILIKE ${p} OR COALESCE(c.pronunciation_note, '') ILIKE ${p} OR c.payload::text ILIKE ${p})`
		);
	}

	const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
	const limit = Math.min(200, Math.max(1, filters.limit ?? 100));
	const offset = Math.max(0, filters.offset ?? 0);

	const countResult = await query<{ count: string }>(
		`SELECT count(*)::text AS count FROM cards c ${where}`,
		params
	);
	const total = Number(countResult.rows[0]?.count ?? 0);

	params.push(limit, offset);
	const listResult = await query<CardRow>(
		`
		SELECT ${CARD_SELECT_JOIN}
		FROM cards c
		LEFT JOIN decks d ON d.id = c.deck_id
		${where}
		ORDER BY
			CASE c.status WHEN 'draft' THEN 0 WHEN 'approved' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,
			c.updated_at DESC,
			c.id DESC
		LIMIT $${params.length - 1}
		OFFSET $${params.length}
		`,
		params
	);

	return {
		cards: listResult.rows.map(rowToStudioCard),
		total
	};
}

export async function getCard(id: number): Promise<StudioCard | null> {
	await ensureDbReady();
	const result = await query<CardRow>(
		`
		SELECT ${CARD_SELECT_JOIN}
		FROM cards c
		LEFT JOIN decks d ON d.id = c.deck_id
		WHERE c.id = $1
		`,
		[id]
	);
	return result.rows[0] ? rowToStudioCard(result.rows[0]) : null;
}

export async function getStudioCounts(deckId?: number | 'none' | 'all'): Promise<StudioCounts> {
	await ensureDbReady();
	const counts = emptyStudioCounts();
	const where =
		deckId === 'none'
			? 'WHERE deck_id IS NULL'
			: typeof deckId === 'number'
				? 'WHERE deck_id = $1'
				: '';
	const params = typeof deckId === 'number' ? [deckId] : [];
	const result = await query<{ mode: Mode; status: CardStatus; count: string }>(
		`SELECT mode, status, count(*)::text AS count FROM cards ${where} GROUP BY mode, status`,
		params
	);
	for (const row of result.rows) {
		const bucket = counts[row.mode];
		if (!bucket) continue;
		const n = Number(row.count);
		bucket[row.status] = n;
		bucket.total += n;
	}
	return counts;
}

export async function createCard(input: CardDraftInput): Promise<StudioCard> {
	const created = await createCardsBatch([input]);
	return created[0];
}

export async function createCardsBatch(inputs: CardDraftInput[]): Promise<StudioCard[]> {
	if (inputs.length === 0) return [];
	await ensureDbReady();
	return withTransaction(async (client) => {
		const values: unknown[] = [];
		const rowsSql: string[] = [];

		inputs.forEach((input, index) => {
			const base = index * 14;
			const status = input.status ?? 'draft';
			const approvedExpr = status === 'approved' ? 'now()' : 'NULL';
			rowsSql.push(
				`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}::jsonb, $${base + 12}, $${base + 13}, $${base + 14}, ${approvedExpr})`
			);
			values.push(
				input.externalKey ?? null,
				input.mode,
				status,
				input.source ?? 'manual',
				input.deckId ?? null,
				input.category,
				input.difficulty,
				input.englishPrompt,
				input.frenchTarget,
				input.pronunciationNote ?? null,
				JSON.stringify(payloadFromCard(input)),
				input.editorNotes ?? null,
				Boolean(input.aiVerified),
				input.generationRunId ?? null
			);
		});

		const result = await client.query<CardRow>(
			`
			WITH inserted AS (
				INSERT INTO cards (
					external_key,
					mode,
					status,
					source,
					deck_id,
					category,
					difficulty,
					english_prompt,
					french_target,
					pronunciation_note,
					payload,
					editor_notes,
					ai_verified,
					generation_run_id,
					approved_at
				)
				VALUES ${rowsSql.join(',\n')}
				RETURNING *
			)
			SELECT
				c.id, c.external_key, c.mode, c.status, c.source, c.deck_id, d.name AS deck_name,
				c.category, c.difficulty, c.english_prompt, c.french_target, c.pronunciation_note,
				c.payload, c.editor_notes, c.ai_verified, c.generation_run_id,
				c.approved_at, c.created_at, c.updated_at
			FROM inserted c
			LEFT JOIN decks d ON d.id = c.deck_id
			`,
			values
		);
		return result.rows.map(rowToStudioCard);
	});
}

export async function updateCard(
	id: number,
	patch: Partial<CardDraftInput>
): Promise<StudioCard | null> {
	await ensureDbReady();
	const current = await getCard(id);
	if (!current) return null;

	const nextMode = patch.mode ?? current.mode;
	const nextStatus = patch.status ?? current.status;
	const nextDeckId = patch.deckId !== undefined ? patch.deckId : current.deckId;
	const nextCategory = patch.category ?? current.category;
	const nextDifficulty = patch.difficulty ?? current.difficulty;
	const nextEnglish = patch.englishPrompt ?? current.englishPrompt;
	const nextFrench = patch.frenchTarget ?? current.frenchTarget;
	const nextPron =
		patch.pronunciationNote !== undefined
			? patch.pronunciationNote
			: (current.pronunciationNote ?? null);
	const nextNotes = patch.editorNotes !== undefined ? patch.editorNotes : current.editorNotes;
	const nextVerified = patch.aiVerified !== undefined ? patch.aiVerified : current.aiVerified;
	const nextPayload = payloadFromCard({
		mode: nextMode,
		choices: patch.choices ?? current.choices,
		tiles: patch.tiles ?? current.tiles,
		distractors: patch.distractors ?? current.distractors,
		realMeaning: patch.realMeaning !== undefined ? patch.realMeaning : current.realMeaning,
		forbidden: patch.forbidden ?? current.forbidden,
		imposterHint: patch.imposterHint !== undefined ? patch.imposterHint : current.imposterHint,
		prompts: patch.prompts ?? current.prompts,
		letters: patch.letters ?? current.letters
	});

	const approvedSql = nextStatus === 'approved' ? 'COALESCE(approved_at, now())' : 'NULL';

	const result = await query<CardRow>(
		`
		WITH updated AS (
			UPDATE cards
			SET
				mode = $2,
				status = $3,
				deck_id = $4,
				category = $5,
				difficulty = $6,
				english_prompt = $7,
				french_target = $8,
				pronunciation_note = $9,
				payload = $10::jsonb,
				editor_notes = $11,
				ai_verified = $12,
				approved_at = ${approvedSql},
				updated_at = now()
			WHERE id = $1
			RETURNING *
		)
		SELECT
			c.id, c.external_key, c.mode, c.status, c.source, c.deck_id, d.name AS deck_name,
			c.category, c.difficulty, c.english_prompt, c.french_target, c.pronunciation_note,
			c.payload, c.editor_notes, c.ai_verified, c.generation_run_id,
			c.approved_at, c.created_at, c.updated_at
		FROM updated c
		LEFT JOIN decks d ON d.id = c.deck_id
		`,
		[
			id,
			nextMode,
			nextStatus,
			nextDeckId,
			nextCategory,
			nextDifficulty,
			nextEnglish,
			nextFrench,
			nextPron,
			JSON.stringify(nextPayload),
			nextNotes,
			nextVerified
		]
	);
	return result.rows[0] ? rowToStudioCard(result.rows[0]) : null;
}

export async function setCardsStatus(ids: number[], status: CardStatus): Promise<number> {
	if (ids.length === 0) return 0;
	await ensureDbReady();
	const approvedSql = status === 'approved' ? 'COALESCE(approved_at, now())' : 'NULL';
	const result = await query(
		`
		UPDATE cards
		SET status = $2, approved_at = ${approvedSql}, updated_at = now()
		WHERE id = ANY($1::bigint[])
		`,
		[ids, status]
	);
	return result.rowCount ?? 0;
}

export async function deleteCards(ids: number[]): Promise<number> {
	if (ids.length === 0) return 0;
	await ensureDbReady();
	const result = await query(`DELETE FROM cards WHERE id = ANY($1::bigint[])`, [ids]);
	return result.rowCount ?? 0;
}

export async function getApprovedCards(
	mode: Mode,
	categories?: Category[],
	deckId?: number | null
): Promise<Card[]> {
	const pool = getPool();
	if (!pool) return houseCards(mode, categories);
	try {
		await ensureDbReady();
		const hasCat = Boolean(categories && categories.length > 0);
		const hasDeck = typeof deckId === 'number' && Number.isSafeInteger(deckId) && deckId > 0;

		const runQuery = async (useDeck: boolean, useCat: boolean): Promise<CardRow[]> => {
			const clauses = [`c.status = 'approved'`, `c.mode = $1`];
			const params: unknown[] = [mode];
			if (useDeck) {
				params.push(deckId);
				clauses.push(`c.deck_id = $${params.length}`);
			}
			if (useCat) {
				params.push(categories);
				clauses.push(`c.category = ANY($${params.length}::text[])`);
			}
			const res = await query<CardRow>(
				`
				SELECT ${CARD_SELECT_JOIN}
				FROM cards c
				LEFT JOIN decks d ON d.id = c.deck_id
				WHERE ${clauses.join(' AND ')}
				`,
				params
			);
			return res.rows;
		};

		// 1. Selected deck + selected categories
		if (hasDeck) {
			const exact = await runQuery(true, hasCat);
			if (exact.length > 0) return exact.map((row) => studioCardToCard(rowToStudioCard(row)));
			// 2. Selected deck (any category)
			if (hasCat) {
				const deckAll = await runQuery(true, false);
				if (deckAll.length > 0) return deckAll.map((row) => studioCardToCard(rowToStudioCard(row)));
			}
		}

		// 3. All approved + selected categories
		const filtered = await runQuery(false, hasCat);
		if (filtered.length > 0) return filtered.map((row) => studioCardToCard(rowToStudioCard(row)));

		// 4. All approved in mode
		if (hasCat) {
			const fallbackAll = await runQuery(false, false);
			if (fallbackAll.length > 0) {
				return fallbackAll.map((row) => studioCardToCard(rowToStudioCard(row)));
			}
		}
	} catch (err) {
		console.error('[db] failed loading approved cards, falling back to house deck:', err);
	}
	return houseCards(mode, categories);
}

export async function getRecentFrenchTargets(mode: Mode, limit = 40): Promise<string[]> {
	if (!getPool())
		return houseCards(mode)
			.slice(0, limit)
			.map((card) => card.frenchTarget);
	await ensureDbReady();
	const result = await query<{ french_target: string }>(
		`
		SELECT french_target
		FROM cards
		WHERE mode = $1 AND status IN ('approved', 'draft')
		ORDER BY updated_at DESC
		LIMIT $2
		`,
		[mode, Math.min(200, Math.max(1, limit))]
	);
	return result.rows.map((row) => row.french_target);
}

export async function recordGenerationRun(input: {
	mode: Mode;
	topic: string;
	instructions: string;
	category: Category;
	difficulty: 1 | 2 | 3 | null;
	model: string;
	requestedCount: number;
	draftedCount: number;
	acceptedCount: number;
}): Promise<GenerationRun> {
	await ensureDbReady();
	const result = await query<GenerationRunRow>(
		`
		INSERT INTO generation_runs (
			mode, topic, instructions, category, difficulty, model,
			requested_count, drafted_count, accepted_count
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		RETURNING
			id, mode, topic, instructions, category, difficulty, model,
			requested_count, drafted_count, accepted_count, created_at
		`,
		[
			input.mode,
			input.topic,
			input.instructions,
			input.category,
			input.difficulty,
			input.model,
			input.requestedCount,
			input.draftedCount,
			input.acceptedCount
		]
	);
	return rowToGenerationRun(result.rows[0]);
}

export async function listGenerationRuns(mode?: Mode, limit = 15): Promise<GenerationRun[]> {
	await ensureDbReady();
	const result = await query<GenerationRunRow>(
		mode
			? `
				SELECT
					id, mode, topic, instructions, category, difficulty, model,
					requested_count, drafted_count, accepted_count, created_at
				FROM generation_runs
				WHERE mode = $1
				ORDER BY created_at DESC
				LIMIT $2
			`
			: `
				SELECT
					id, mode, topic, instructions, category, difficulty, model,
					requested_count, drafted_count, accepted_count, created_at
				FROM generation_runs
				ORDER BY created_at DESC
				LIMIT $1
			`,
		mode ? [mode, limit] : [limit]
	);
	return result.rows.map(rowToGenerationRun);
}
