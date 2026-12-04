import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	clearSessionCookie,
	isAdminPasswordConfigured,
	setSessionCookie,
	STUDIO_COOKIE,
	verifyAdminPassword,
	verifySessionToken
} from '#lib/server/auth.ts';

export const GET: RequestHandler = ({ cookies }) => {
	return json({
		authenticated: verifySessionToken(cookies.get(STUDIO_COOKIE)),
		configured: isAdminPasswordConfigured()
	});
};

export const POST: RequestHandler = async ({ request, cookies, url }) => {
	if (!isAdminPasswordConfigured()) {
		return json(
			{ error: 'ADMIN_PASSWORD is not configured on the server.' },
			{ status: 503 }
		);
	}
	const body = (await request.json().catch(() => ({}))) as { password?: string };
	const password = typeof body.password === 'string' ? body.password : '';
	if (!verifyAdminPassword(password)) {
		return json({ error: 'Incorrect admin password.' }, { status: 401 });
	}
	setSessionCookie(cookies, request, url);
	return json({ ok: true });
};

export const DELETE: RequestHandler = ({ cookies }) => {
	clearSessionCookie(cookies);
	return json({ ok: true });
};
