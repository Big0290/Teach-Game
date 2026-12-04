import { afterEach, describe, expect, it } from 'vitest';
import {
	createSessionToken,
	isAdminPasswordConfigured,
	verifyAdminPassword,
	verifySessionToken
} from './auth';
import { playerOrigin } from './origin';

const ORIGINAL_ENV = {
	ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
	SESSION_SECRET: process.env.SESSION_SECRET,
	PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN
};

afterEach(() => {
	for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

describe('studio auth', () => {
	it('verifies passwords safely and fails closed when unset', () => {
		process.env.ADMIN_PASSWORD = '';
		expect(isAdminPasswordConfigured()).toBe(false);
		expect(verifyAdminPassword('')).toBe(false);
		expect(verifyAdminPassword('anything')).toBe(false);

		process.env.ADMIN_PASSWORD = 'super-secret-pass';
		expect(isAdminPasswordConfigured()).toBe(true);
		expect(verifyAdminPassword('super-secret-pass')).toBe(true);
		expect(verifyAdminPassword('wrong')).toBe(false);
	});

	it('signs, validates, and expires session tokens', () => {
		process.env.ADMIN_PASSWORD = 'studio-pass';
		process.env.SESSION_SECRET = 'signing-key-123';
		const now = 1_700_000_000_000;
		const token = createSessionToken(now);
		expect(token).toBeTruthy();
		expect(verifySessionToken(token ?? undefined, now + 1000)).toBe(true);
		expect(verifySessionToken(token ?? undefined, now + 8 * 86_400_000)).toBe(false);
		expect(verifySessionToken(`${token}0`, now + 1000)).toBe(false);

		process.env.SESSION_SECRET = 'rotated-key';
		expect(verifySessionToken(token ?? undefined, now + 1000)).toBe(false);
	});
});

describe('docker player origin', () => {
	it('prefers PUBLIC_ORIGIN when configured and respects non-localhost hosts', () => {
		process.env.PUBLIC_ORIGIN = 'https://party.example.com/';
		expect(playerOrigin(new URL('http://localhost:3000/tv'))).toEqual({
			origin: 'https://party.example.com',
			tunnel: true,
			lan: false
		});

		process.env.PUBLIC_ORIGIN = '';
		expect(playerOrigin(new URL('https://room.example.org/tv'))).toEqual({
			origin: 'https://room.example.org',
			tunnel: true,
			lan: false
		});
	});
});
