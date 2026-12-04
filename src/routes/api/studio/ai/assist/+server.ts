import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isMode } from '#lib/game/settings.ts';
import { completeCardFields, getAiStatus, polishCard } from '#lib/server/author.ts';
import type { CardDraftInput } from '#lib/studio/types.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!getAiStatus().configured) {
		return json(
			{ error: 'AI_API_KEY is not configured. Set AI_API_KEY in .env to use AI assist.' },
			{ status: 503 }
		);
	}
	const body = (await request.json().catch(() => null)) as {
		action?: string;
		card?: Partial<CardDraftInput>;
		topicHint?: string;
	} | null;
	if (!body || !body.card || !isMode(body.card.mode)) {
		return json({ error: 'Valid action and card mode are required.' }, { status: 400 });
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 30_000);
	try {
		const mode = body.card.mode;
		const result =
			body.action === 'polish'
				? await polishCard({ ...body.card, mode }, controller.signal)
				: await completeCardFields(
						{ ...body.card, mode, topicHint: body.topicHint },
						controller.signal
					);
		return json({
			suggestion: result.card,
			notes: result.notes,
			sure: result.sure
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'AI assist failed.';
		return json({ error: message }, { status: 422 });
	} finally {
		clearTimeout(timer);
	}
};
