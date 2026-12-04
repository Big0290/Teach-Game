import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAudioStore } from '#lib/server/audio-store.ts';
import { isSfxId } from '#lib/server/sound-assets.ts';

export const GET: RequestHandler = async ({ params }) => {
	const id = params.id ?? '';
	if (!isSfxId(id)) error(404, 'Unknown sound effect');
	const store = getAudioStore();
	const data = await store.getAsset('sfx', id);
	if (!data) error(404, 'Sound effect not generated yet');
	return new Response(new Uint8Array(data), {
		status: 200,
		headers: {
			'Content-Type': 'audio/mpeg',
			'Content-Length': String(data.byteLength),
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
