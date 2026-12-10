import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';
import { isLevel } from '#lib/game/settings.ts';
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
		answers?: string[];
		text?: string;
		wager?: boolean;
		skipBluff?: boolean;
		active?: boolean;
		emoji?: string;
		verb?: 'got' | 'pass' | 'buzz';
		playerId?: string;
		categoryIndex?: number;
		valid?: boolean;
		teams?: Record<string, Team>;
		avatar?: string;
		avatarColor?: string;
		avatarDataUrl?: string | null;
		level?: string;
		seconds?: number;
		delta?: number;
		scope?: 'both' | 'game' | 'room';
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
			if (!player) error(403, 'Player only');
			if (Array.isArray(body.answers)) room.draftScatter(player.id, body.answers);
			else if (Array.isArray(body.tileIds)) room.draftTiles(player.id, body.tileIds);
			else error(400, 'Draft payload required');
			break;
		case 'answer': {
			if (!player) error(403, 'Player only');
			if (room.phase === 'imposter-clue') {
				const res = room.submitImposterClue(player.id, body.text ?? '');
				if (!res.ok) {
					return json({ ok: false, error: res.error ?? 'Invalid clue.' }, { status: 422 });
				}
				break;
			}
			const accepted = room.answer(player.id, {
				choiceId: body.choiceId,
				tileIds: body.tileIds,
				answers: body.answers,
				text: body.text,
				wager: body.wager === true,
				skipBluff: body.skipBluff === true
			});
			if (!accepted) {
				return json(
					{
						ok: false,
						error: 'Answer was not accepted — check your tiles and lock in again.'
					},
					{ status: 409 }
				);
			}
			break;
		}
		case 'scatter-override': {
			if (
				!host ||
				!body.playerId ||
				typeof body.categoryIndex !== 'number' ||
				typeof body.valid !== 'boolean'
			) {
				error(403, 'Host only');
			}
			room.overrideScatterAnswer(body.playerId, body.categoryIndex, body.valid);
			break;
		}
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
		case 'extend-timer':
			if (!host) error(403, 'Host only');
			room.extendTimer(typeof body.seconds === 'number' ? body.seconds : 15);
			break;
		case 'adjust-score':
			if (!host || !body.playerId || typeof body.delta !== 'number') error(403, 'Host only');
			room.adjustScore(
				body.playerId,
				body.delta,
				body.scope === 'game' || body.scope === 'room' ? body.scope : 'both'
			);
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
		case 'avatar': {
			if (!player) error(403, 'Player only');
			if (!room.canEditProfile()) {
				return json(
					{ ok: false, error: 'Avatar can only be updated in the lobby, intro, or results.' },
					{ status: 409 }
				);
			}
			const saved = room.updateAvatar(player.id, {
				avatar: body.avatar,
				avatarColor: body.avatarColor,
				avatarDataUrl: body.avatarDataUrl
			});
			if (!saved) {
				return json(
					{ ok: false, error: 'Could not save avatar image. Try a preset or smaller photo.' },
					{ status: 422 }
				);
			}
			break;
		}
		case 'level': {
			if (!player) error(403, 'Player only');
			if (!isLevel(body.level)) error(400, 'Valid difficulty level required');
			if (!room.canEditProfile()) {
				return json(
					{ ok: false, error: 'Difficulty can only be changed between games.' },
					{ status: 409 }
				);
			}
			if (!room.updateLevel(player.id, body.level)) {
				return json({ ok: false, error: 'Could not update difficulty.' }, { status: 422 });
			}
			break;
		}
		default:
			error(400, 'Unknown action');
	}
	return json({ ok: true });
};
