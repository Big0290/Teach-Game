import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createCategory, listCategories } from '#lib/server/db/categories.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';

export const GET: RequestHandler = async () => {
	const categories = await listCategories();
	return json({ categories });
};

export const POST: RequestHandler = async ({ request }) => {
	if (!isDbConfigured()) {
		return json({ error: 'DATABASE_URL is not configured.' }, { status: 503 });
	}
	const body = (await request.json().catch(() => null)) as { label?: string } | null;
	const label = typeof body?.label === 'string' ? body.label.trim() : '';
	if (!label) {
		return json({ error: 'Category label is required.' }, { status: 400 });
	}
	try {
		const category = await createCategory(label);
		const categories = await listCategories();
		return json({ category, categories }, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Could not create category.' },
			{ status: 400 }
		);
	}
};
