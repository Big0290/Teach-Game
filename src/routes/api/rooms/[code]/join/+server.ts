import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';
import { isLevel } from '#lib/game/settings.ts';

export const POST: RequestHandler = async ({ params, request }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	const body = (await request.json()) as {
		name?: string;
		avatar?: string;
		avatarColor?: string;
		avatarDataUrl?: string;
		level?: string;
	};
	const level = isLevel(body.level) ? body.level : 'chill';
	const joined = room.join(body.name ?? '', body.avatar ?? '🦊', level, {
		avatarColor: body.avatarColor,
		avatarDataUrl: body.avatarDataUrl
	});
	return json(joined);
};
