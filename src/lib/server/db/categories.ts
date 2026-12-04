import { CATEGORY_CATALOG, isCategory, normalizeCategorySlug } from '../../game/settings';
import type { CategoryInfo } from '../../game/types';
import { isDbConfigured, query, withTransaction } from './client';
import { ensureDbReady } from './index';

type CategoryRow = {
	slug: string;
	label: string;
	built_in: boolean;
	card_count: string;
};

export async function listCategories(): Promise<CategoryInfo[]> {
	if (!isDbConfigured()) {
		return CATEGORY_CATALOG.map((item) => ({ ...item, cardCount: 0 }));
	}
	await ensureDbReady();
	const { rows } = await query<CategoryRow>(
		`
		SELECT
			c.slug,
			c.label,
			c.built_in,
			COALESCE(cnt.total, 0)::text AS card_count
		FROM categories c
		LEFT JOIN (
			SELECT category, count(*)::bigint AS total
			FROM cards
			GROUP BY category
		) cnt ON cnt.category = c.slug
		ORDER BY c.sort_order ASC, c.label ASC
		`
	);
	return rows.map((row) => ({
		slug: row.slug,
		label: row.label,
		builtIn: row.built_in,
		cardCount: Number(row.card_count)
	}));
}

export async function createCategory(rawLabel: string): Promise<CategoryInfo> {
	await ensureDbReady();
	const label = rawLabel.trim().slice(0, 48);
	const slug = normalizeCategorySlug(label);
	if (!label || !isCategory(slug)) {
		throw new Error('Category name must include letters or numbers.');
	}
	const { rows } = await query<{ slug: string; label: string; built_in: boolean }>(
		`
		INSERT INTO categories (slug, label, built_in, sort_order)
		VALUES ($1, $2, false, 200)
		ON CONFLICT (slug) DO UPDATE SET label = EXCLUDED.label
		RETURNING slug, label, built_in
		`,
		[slug, label]
	);
	const row = rows[0];
	return {
		slug: row.slug,
		label: row.label,
		builtIn: row.built_in,
		cardCount: 0
	};
}

export async function deleteCategory(slug: string): Promise<boolean> {
	await ensureDbReady();
	if (!isCategory(slug)) return false;
	return withTransaction(async (client) => {
		const check = await client.query<{ built_in: boolean }>(
			`SELECT built_in FROM categories WHERE slug = $1`,
			[slug]
		);
		const row = check.rows[0];
		if (!row) return false;
		if (row.built_in) {
			throw new Error('Built-in categories cannot be deleted.');
		}
		await client.query(`UPDATE cards SET category = 'plans', updated_at = now() WHERE category = $1`, [
			slug
		]);
		const del = await client.query(`DELETE FROM categories WHERE slug = $1`, [slug]);
		return (del.rowCount ?? 0) > 0;
	});
}
