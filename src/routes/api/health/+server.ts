import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAiStatus } from '#lib/server/author.ts';
import { checkDbHealth } from '#lib/server/db/client.ts';
import { getTtsStatus } from '#lib/server/tts.ts';

export const GET: RequestHandler = async () => {
	const [db, tts] = await Promise.all([checkDbHealth(), getTtsStatus()]);
	const ai = getAiStatus();
	const ok = !db.configured || db.connected;
	return json(
		{
			ok,
			db,
			aiConfigured: ai.configured,
			aiModel: ai.model,
			ttsConfigured: tts.configured,
			ttsModel: tts.model,
			ttsCachedFiles: tts.cache.files
		},
		{ status: ok ? 200 : 503 }
	);
};
