import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { serverEnv } from './env';

export const STUDIO_COOKIE = 'studio_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function sha256(value: string): Buffer {
	return createHash('sha256').update(value, 'utf8').digest();
}

export function isAdminPasswordConfigured(): boolean {
	return Boolean(serverEnv('ADMIN_PASSWORD'));
}

export function verifyAdminPassword(candidate: string): boolean {
	const expected = serverEnv('ADMIN_PASSWORD');
	if (!expected || typeof candidate !== 'string' || candidate.length === 0) return false;
	return timingSafeEqual(sha256(candidate), sha256(expected));
}

function signingKey(): string | null {
	const explicit = serverEnv('SESSION_SECRET');
	if (explicit) return explicit;
	const password = serverEnv('ADMIN_PASSWORD');
	if (!password) return null;
	return createHmac('sha256', 'chasse-aux-mots-studio-session-v1').update(password).digest('hex');
}

export function createSessionToken(now = Date.now()): string | null {
	const key = signingKey();
	if (!key) return null;
	const exp = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
	const sig = createHmac('sha256', key).update(String(exp)).digest('hex');
	return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
	if (!token) return false;
	const key = signingKey();
	if (!key) return false;
	const dot = token.indexOf('.');
	if (dot <= 0) return false;
	const expStr = token.slice(0, dot);
	const sig = token.slice(dot + 1);
	if (!/^\d+$/.test(expStr) || !/^[a-f0-9]{64}$/i.test(sig)) return false;
	const exp = Number(expStr);
	if (!Number.isFinite(exp) || exp <= Math.floor(now / 1000)) return false;
	const expectedSig = createHmac('sha256', key).update(expStr).digest('hex');
	const left = Buffer.from(sig, 'hex');
	const right = Buffer.from(expectedSig, 'hex');
	if (left.length !== right.length) return false;
	return timingSafeEqual(left, right);
}

export function isSecureRequest(request: Request, url: URL): boolean {
	return url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
}

export function setSessionCookie(cookies: Cookies, request: Request, url: URL): boolean {
	const token = createSessionToken();
	if (!token) return false;
	cookies.set(STUDIO_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureRequest(request, url),
		maxAge: SESSION_TTL_SECONDS
	});
	return true;
}

export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(STUDIO_COOKIE, { path: '/' });
}
