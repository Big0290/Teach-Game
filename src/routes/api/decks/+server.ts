import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { houseCards } from '#lib/deck/cards.ts';
import { CATEGORY_CATALOG } from '#lib/game/settings.ts';
import { getAiStatus } from '#lib/server/author.ts';
import { listCategories } from '#lib/server/db/categories.ts';
import { isDbConfigured } from '#lib/server/db/client.ts';
import { listPublicDecks } from '#lib/server/db/decks.ts';

export const GET: RequestHandler = async () => {
	const aiConfigured = getAiStatus().configured;
	if (!isDbConfigured()) {
		return json({
			decks: [],
			categories: CATEGORY_CATALOG,
			totalApproved: {
				eclair: houseCards('eclair').length,
				phrase: houseCards('phrase').length,
				bluff: houseCards('bluff').length,
				taboo: houseCards('taboo').length,
				imposter: houseCards('imposter').length,
				scattergories: houseCards('scattergories').length
			},
			aiConfigured
		});
	}
	const [{ decks, totalApproved }, categories] = await Promise.all([
		listPublicDecks(),
		listCategories()
	]);
	return json({ decks, categories, totalApproved, aiConfigured });
};
