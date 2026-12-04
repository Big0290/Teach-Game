import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';

export const POST: RequestHandler = async ({ params, request }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	const body = (await request.json()) as { pair?: string };
	const hostToken = room.claim(body.pair ?? '');
	if (!hostToken) error(403, 'That host link is already used.');
	return json({ hostToken });
};
