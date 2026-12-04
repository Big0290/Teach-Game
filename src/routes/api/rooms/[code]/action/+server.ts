import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';
import type { GameSettings, Team } from '#lib/game/types.ts';

export const POST: RequestHandler = async ({ params, request }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	const body = (await request.json()) as {
		type?: string;
		tvToken?: string;
		hostToken?: string;
		playerToken?: string;
		settings?: Partial<GameSettings>;
		choiceId?: string;
		tileIds?: string[];
		text?: string;
		wager?: boolean;
		active?: boolean;
		emoji?: string;
		verb?: 'got' | 'pass' | 'buzz';
		playerId?: string;
		teams?: Record<string, Team>;
		avatar?: string;
		avatarColor?: string;
		avatarDataUrl?: string | null;
	};
	const player = body.playerToken ? room.playerByToken(body.playerToken) : undefined;
	const host = body.hostToken && body.hostToken === room.hostToken;
	const tv = body.tvToken && body.tvToken === room.tvToken;
	if (!host && !tv && !player) error(401, 'Not in this room');

	switch (body.type) {
		case 'settings':
			if (!body.settings) error(400, 'Settings required');
			if (host) room.updateSettings(body.settings);
			else if (tv) room.updateAudioSettings(body.settings);
			else error(403, 'Host only');
			break;
		case 'teams':
			if (!host || !body.teams) error(403, 'Host only');
			room.assignTeams(body.teams);
			break;
		case 'start':
			if (!host) error(403, 'Host only');
			room.start();
			break;
		case 'skip-writing':
			if (!host && !tv) error(403, 'Host only');
			room.skipWriting();
			break;
		case 'draft':
			if (!player || !Array.isArray(body.tileIds)) error(403, 'Player only');
			room.draftTiles(player.id, body.tileIds);
			break;
		case 'answer':
			if (!player) error(403, 'Player only');
			room.answer(player.id, {
				choiceId: body.choiceId,
				tileIds: body.tileIds,
				text: body.text,
				wager: body.wager === true
			});
			break;
		case 'vote':
			if (!player || !body.choiceId) error(403, 'Player only');
			room.vote(player.id, body.choiceId, body.wager === true);
			break;
		case 'pronounce-hold':
			if (!player) error(403, 'Player only');
			room.setPronounceHold(player.id, body.active === true);
			break;
		case 'reaction':
			if (!player || !body.emoji) error(403, 'Player only');
			room.react(player.id, body.emoji);
			break;
		case 'taboo':
			if (body.verb === 'buzz' && host) room.taboo(player?.id ?? null, 'buzz', true);
			else if (player && body.verb) room.taboo(player.id, body.verb, false);
			else error(403, 'Not allowed');
			break;
		case 'next':
			if (!host && !tv) error(403, 'Host only');
			room.next();
			break;
		case 'replay':
			if (!host && !tv) error(403, 'Host only');
			room.replay(1);
			break;
		case 'replay-slow':
			if (!host && !tv) error(403, 'Host only');
			room.replay(0.75);
			break;
		case 'pause':
			if (!host) error(403, 'Host only');
			room.pause();
			break;
		case 'end':
			if (!host) error(403, 'Host only');
			room.endRound();
			break;
		case 'reset':
			if (!host) error(403, 'Host only');
			room.resetScores();
			break;
		case 'remove':
			if (!host || !body.playerId) error(403, 'Host only');
			room.remove(body.playerId);
			break;
		case 'avatar':
			if (!player) error(403, 'Player only');
			room.updateAvatar(player.id, {
				avatar: body.avatar,
				avatarColor: body.avatarColor,
				avatarDataUrl: body.avatarDataUrl
			});
			break;
		default:
			error(400, 'Unknown action');
	}
	return json({ ok: true });
};
