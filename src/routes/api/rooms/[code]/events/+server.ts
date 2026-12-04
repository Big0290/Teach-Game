import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRoom } from '#lib/server/rooms.ts';

/** Comment padding so Cloudflare/Safari flush each event instead of buffering ~1–2s. */
const SSE_FLUSH_PAD = `:${' '.repeat(2048)}\n\n`;

const handleEvents: RequestHandler = ({ params, url, request }) => {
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
	} else if (token !== room.tvToken) error(401, 'TV only');

	const encoder = new TextEncoder();
	let stop = () => {};
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let closed = false;

	const cleanup = () => {
		if (closed) return;
		closed = true;
		if (heartbeat) {
			clearInterval(heartbeat);
			heartbeat = undefined;
		}
		stop();
	};

	const stream = new ReadableStream({
		start(controller) {
			const push = (chunk: string) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					cleanup();
				}
			};
			const send = (snapshot: unknown) => {
				push(`data: ${JSON.stringify(snapshot)}\n\n`);
				push(SSE_FLUSH_PAD);
			};
			stop = room.subscribe(kind, playerId, send);
			heartbeat = setInterval(() => {
				push(`: ping\n\n`);
				push(SSE_FLUSH_PAD);
			}, 10000);
			request.signal.addEventListener(
				'abort',
				() => {
					cleanup();
					try {
						controller.close();
					} catch {
						// Stream already closed.
					}
				},
				{ once: true }
			);
		},
		cancel() {
			cleanup();
		}
	});
	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};

export const GET: RequestHandler = handleEvents;
export const POST: RequestHandler = handleEvents;
