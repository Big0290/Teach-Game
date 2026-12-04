import { verifySessionToken } from './auth';
import { getRoom } from './rooms';

export function isTtsAuthorized(input: {
	sessionCookie?: string;
	roomCode?: string | null;
	tvToken?: string | null;
	playerToken?: string | null;
	lookupRoom?: (
		code: string
	) => { tvToken: string; playerByToken?: (token: string) => unknown } | undefined;
}): boolean {
	if (verifySessionToken(input.sessionCookie)) return true;
	const code = input.roomCode?.trim();
	if (!code) return false;
	const room = (input.lookupRoom ?? getRoom)(code);
	if (!room) return false;
	const tvToken = input.tvToken?.trim();
	if (tvToken && room.tvToken === tvToken) return true;
	const playerToken = input.playerToken?.trim();
	if (playerToken && room.playerByToken?.(playerToken)) return true;
	return false;
}
