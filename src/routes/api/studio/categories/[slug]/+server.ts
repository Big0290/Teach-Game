import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteCategory, listCategories } from '#lib/server/db/categories.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';

export const DELETE: RequestHandler = async ({ params }) => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const slug = params.slug ?? '';
	try {
		const removed = await deleteCategory(slug);
		if (!removed) return json({ error: 'Category not found.' }, { status: 404 });
		const categories = await listCategories();
		return json({ ok: true, categories });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Could not delete category.' },
			{ status: 400 }
		);
	}
};
