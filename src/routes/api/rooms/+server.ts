import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createRoom } from '#lib/server/rooms.ts';

export const POST: RequestHandler = async ({ url }) => {
	const room = createRoom(url);
	return json({ code: room.code, tvToken: room.tvToken });
};
