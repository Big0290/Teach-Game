import { json, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { STUDIO_COOKIE, verifySessionToken } from '#lib/server/auth.ts';
import { closePool, isDbConfigured } from '#lib/server/db/client.ts';
import { ensureDbReady } from '#lib/server/db/index.ts';
import { disposeAllRooms } from '#lib/server/rooms.ts';

if (isDbConfigured()) {
	void ensureDbReady().catch((err) => {
		console.error(
			'[db] startup migration/seed deferred:',
			err instanceof Error ? err.message : err
		);
	});
}

const SHUTDOWN_HOOK_KEY = '__chasseShutdownRegistered';
const g = globalThis as Record<string, unknown>;
if (typeof process !== 'undefined' && !g[SHUTDOWN_HOOK_KEY]) {
	g[SHUTDOWN_HOOK_KEY] = true;
	const onShutdown = () => {
		disposeAllRooms();
		void closePool().catch(() => undefined);
	};
	process.once('SIGTERM', onShutdown);
	process.once('SIGINT', onShutdown);
}

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	const isStudioPage = pathname === '/studio' || pathname.startsWith('/studio/');
	const isStudioLogin = pathname === '/studio/login';
	const isStudioApi = pathname.startsWith('/api/studio/');
	const isStudioAuthApi = pathname === '/api/studio/auth';

	if (isStudioPage || isStudioApi) {
		const authed = verifySessionToken(event.cookies.get(STUDIO_COOKIE));

		if (isStudioLogin && authed) {
			redirect(303, '/studio');
		}

		if (isStudioApi && !isStudioAuthApi && !authed) {
			return json({ error: 'Unauthorized' }, { status: 401 });
		}

		if (isStudioPage && !isStudioLogin && !authed) {
			redirect(303, '/studio/login');
		}
	}

	return resolve(event);
};
