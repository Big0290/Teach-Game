import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	const as = url.searchParams.get('as');
	const token = url.searchParams.get('token') ?? '';
	let kind: 'tv' | 'player' | 'host' = 'tv';
	let playerId: string | undefined;
	if (as === 'host') {
		if (token !== room.hostToken) error(401, 'Host only');
		kind = 'host';
	} else if (as === 'player') {
		const player = room.playerByToken(token);
		if (!player) error(401, 'Player only');
		kind = 'player';
		playerId = player.id;
	} else if (token !== room.tvToken) {
		error(401, 'TV only');
	}

	const sinceParam = url.searchParams.get('since');
	if (sinceParam !== null) {
		const since = Number(sinceParam);
		if (Number.isSafeInteger(since) && since > 0) {
			if (since === room.revision) {
				const waitRaw = Number(url.searchParams.get('wait') ?? '0');
				const waitMs = Number.isFinite(waitRaw) ? waitRaw : 0;
				if (waitMs > 0) {
					const changed = await room.waitForChange(since, waitMs, request.signal);
					if (!changed || since === room.revision) {
						return json({ ok: true, unchanged: true, revision: room.revision });
					}
				} else {
					return json({ ok: true, unchanged: true, revision: room.revision });
				}
			}
		}
	}

	room.touchPlayer(playerId);
	return json({ ok: true, revision: room.revision, snapshot: room.snapshot(kind, playerId) });
};
