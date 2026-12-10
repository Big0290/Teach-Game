import { describe, expect, it, vi } from 'vitest';
import {
	buildJoinUrl,
	buildSharePayload,
	isLocalOrigin,
	resolveShareOrigin,
	shareRoomInvite
} from './share.ts';

describe('isLocalOrigin', () => {
	it('identifies loopback and invalid origins as local-only', () => {
		expect(isLocalOrigin('http://localhost:5173')).toBe(true);
		expect(isLocalOrigin('http://127.0.0.1:3000')).toBe(true);
		expect(isLocalOrigin('http://0.0.0.0:3000')).toBe(true);
		expect(isLocalOrigin('http://[::1]:5173')).toBe(true);
		expect(isLocalOrigin('')).toBe(true);
		expect(isLocalOrigin('http://192.168.1.24:5173')).toBe(false);
		expect(isLocalOrigin('https://party.trycloudflare.com')).toBe(false);
	});
});

describe('resolveShareOrigin', () => {
	it('upgrades localhost browser sessions to the tunnel or LAN origin from /api/origin', () => {
		expect(
			resolveShareOrigin(
				{ origin: 'https://fun-game.trycloudflare.com/', tunnel: true, lan: false },
				'http://localhost:5173'
			)
		).toEqual({
			origin: 'https://fun-game.trycloudflare.com',
			tunnel: true,
			lan: false,
			localOnly: false
		});

		expect(
			resolveShareOrigin(
				{ origin: 'http://192.168.1.42:5173', tunnel: false, lan: true },
				'http://localhost:5173'
			)
		).toEqual({
			origin: 'http://192.168.1.42:5173',
			tunnel: false,
			lan: true,
			localOnly: false
		});
	});

	it('prefers a non-local HTTPS browser origin if /api/origin only reported LAN or localhost', () => {
		expect(
			resolveShareOrigin(
				{ origin: 'http://192.168.1.42:3000', tunnel: false, lan: true },
				'https://play.teachgame.example'
			)
		).toEqual({
			origin: 'https://play.teachgame.example',
			tunnel: true,
			lan: false,
			localOnly: false
		});
	});

	it('falls back cleanly to browserOrigin when /api/origin is unavailable', () => {
		expect(resolveShareOrigin(null, 'https://demo.trycloudflare.com/')).toEqual({
			origin: 'https://demo.trycloudflare.com',
			tunnel: true,
			lan: false,
			localOnly: false
		});

		expect(resolveShareOrigin(null, 'http://localhost:5173')).toEqual({
			origin: 'http://localhost:5173',
			tunnel: false,
			lan: false,
			localOnly: true
		});
	});
});

describe('buildJoinUrl & buildSharePayload', () => {
	it('normalizes the room code and trailing slashes in join URLs', () => {
		expect(buildJoinUrl('https://demo.trycloudflare.com/', ' abcd ')).toBe(
			'https://demo.trycloudflare.com/play?room=ABCD'
		);
		expect(buildJoinUrl('', 'xyzw')).toBe('/play?room=XYZW');
		expect(buildJoinUrl('https://demo.trycloudflare.com', '   ')).toBe('');
	});

	it('builds an inviting share payload with or without the player name', () => {
		expect(buildSharePayload('https://demo.trycloudflare.com', 'qwer', 'Maya')).toEqual({
			title: 'Join Chasse aux Mots (Room QWER)',
			text: 'Maya invited you to Chasse aux Mots! Join Room QWER:',
			url: 'https://demo.trycloudflare.com/play?room=QWER'
		});

		expect(buildSharePayload('https://demo.trycloudflare.com', 'qwer')).toEqual({
			title: 'Join Chasse aux Mots (Room QWER)',
			text: 'Join our Chasse aux Mots game! Room code: QWER',
			url: 'https://demo.trycloudflare.com/play?room=QWER'
		});
	});
});

describe('shareRoomInvite', () => {
	const payload = buildSharePayload('https://demo.trycloudflare.com', 'ABCD', 'Alex');

	it('uses the native Web Share API when available', async () => {
		const shareFn = vi.fn(() => Promise.resolve());
		const copyFn = vi.fn(() => Promise.resolve(true));

		const outcome = await shareRoomInvite(payload, { shareFn, copyFn });

		expect(outcome).toBe('shared');
		expect(shareFn).toHaveBeenCalledWith(payload);
		expect(copyFn).not.toHaveBeenCalled();
	});

	it('returns cancelled without copying when the user dismisses the native share sheet', async () => {
		const abortError = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
		const shareFn = vi.fn(() => Promise.reject(abortError));
		const copyFn = vi.fn(() => Promise.resolve(true));

		const outcome = await shareRoomInvite(payload, { shareFn, copyFn });

		expect(outcome).toBe('cancelled');
		expect(copyFn).not.toHaveBeenCalled();
	});

	it('falls back to copying the join link when native share throws a non-abort error', async () => {
		const shareFn = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
		const copyFn = vi.fn(() => Promise.resolve(true));

		const outcome = await shareRoomInvite(payload, { shareFn, copyFn });

		expect(outcome).toBe('copied');
		expect(copyFn).toHaveBeenCalledWith(payload.url);
	});

	it('reports failed when copying fails without native share', async () => {
		const copyFn = vi.fn(() => Promise.resolve(false));

		const outcome = await shareRoomInvite(payload, { copyFn });

		expect(outcome).toBe('failed');
		expect(copyFn).toHaveBeenCalledWith(payload.url);
	});
});
