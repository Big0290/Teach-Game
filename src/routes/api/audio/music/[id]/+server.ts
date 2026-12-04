import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAudioStore } from '#lib/server/audio-store.ts';
import { isMusicTrackId } from '#lib/server/sound-assets.ts';

export const GET: RequestHandler = async ({ params }) => {
	const id = params.id ?? '';
	if (!isMusicTrackId(id)) error(404, 'Unknown music track');
	const store = getAudioStore();
	const data = await store.getAsset('music', id);
	if (!data) error(404, 'Music track not generated yet');
	return new Response(new Uint8Array(data), {
		status: 200,
		headers: {
			'Content-Type': 'audio/mpeg',
			'Content-Length': String(data.byteLength),
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
