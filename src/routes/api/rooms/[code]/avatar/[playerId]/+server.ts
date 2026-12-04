import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';

export const GET: RequestHandler = ({ params }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	const blob = room.getAvatarBlob(params.playerId ?? '');
	if (!blob) error(404, 'Avatar not found');
	return new Response(new Uint8Array(blob.data), {
		status: 200,
		headers: {
			'Content-Type': blob.contentType,
			'Content-Length': String(blob.data.byteLength),
			'Cache-Control': 'public, max-age=31536000, immutable'
		}
	});
};
