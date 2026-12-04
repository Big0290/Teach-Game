import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { playerOrigin } from '#lib/server/origin.ts';

export const GET: RequestHandler = ({ url }) => {
	const origin = playerOrigin(url);
	return json(origin);
};
