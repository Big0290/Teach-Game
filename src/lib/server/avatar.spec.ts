import { describe, expect, it } from 'vitest';
import {
	buildAvatarEditBody,
	buildAvatarGenerateBody,
	parseAvatarDataUrl,
	sanitizeAvatarColor
} from './avatar';
import { GameRoom } from './rooms';

const TINY_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const TINY_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const TINY_WEBP = Buffer.from('52494646120000005745425056503820', 'hex');

describe('avatar validation and OpenAI request builders', () => {
	it('accepts valid PNG, JPEG, and WebP data URLs and rejects SVG, spoofs, and oversized blobs', () => {
		const pngUrl = `data:image/png;base64,${TINY_PNG.toString('base64')}`;
		const jpgUrl = `data:image/jpeg;base64,${TINY_JPEG.toString('base64')}`;
		const webpUrl = `data:image/webp;base64,${TINY_WEBP.toString('base64')}`;

		expect(parseAvatarDataUrl(pngUrl)?.contentType).toBe('image/png');
		expect(parseAvatarDataUrl(jpgUrl)?.contentType).toBe('image/jpeg');
		expect(parseAvatarDataUrl(webpUrl)?.contentType).toBe('image/webp');

		// Spoofed PNG header containing SVG text must fail magic-byte validation
		const svgSpoof = `data:image/png;base64,${Buffer.from('<svg></svg>').toString('base64')}`;
		expect(parseAvatarDataUrl(svgSpoof)).toBeNull();
		expect(parseAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull();

		// Oversized PNG must be rejected
		const huge = Buffer.concat([TINY_PNG, Buffer.alloc(100 * 1024)]);
		expect(parseAvatarDataUrl(`data:image/png;base64,${huge.toString('base64')}`)).toBeNull();

		expect(sanitizeAvatarColor('#ff4d1c')).toBe('#ff4d1c');
		expect(sanitizeAvatarColor('javascript:alert(1)')).toBe('#dff25a');
	});

	it('builds gpt-image-2.6-flare payloads with distinct mediums and zero pink-elephant eyewear tokens', () => {
		const gen = buildAvatarGenerateBody('hockey beaver', {
			model: 'gpt-image-2.6-flare',
			style: 'clay',
			variantSeed: 1
		});
		expect(gen.model).toBe('gpt-image-2.6-flare');
		expect(gen.output_format).toBe('webp');
		expect(gen.quality).toBe('low');
		expect('response_format' in gen).toBe(false);
		expect(String(gen.prompt)).toContain('polymer clay');
		expect(String(gen.prompt)).toContain('clear bare eyes');
		// Never mention glasses/sunglasses/eyewear when not requested (avoids pink-elephant bias)
		expect(String(gen.prompt).toLowerCase()).not.toMatch(/glasses|sunglasses|goggles|eyewear/);

		const water = buildAvatarGenerateBody('hockey beaver', {
			style: 'watercolor',
			variantSeed: 2
		});
		expect(String(water.prompt)).toContain('watercolor');
		expect(String(water.prompt)).not.toEqual(String(gen.prompt));

		// Explicit eyewear request keeps the user's eyewear without overriding
		const withGlasses = buildAvatarGenerateBody('owl wearing round glasses', {
			style: 'pixel',
			variantSeed: 2
		});
		expect(String(withGlasses.prompt)).toContain('16-bit');
		expect(String(withGlasses.prompt)).toContain('owl wearing round glasses');
		expect(String(withGlasses.prompt)).toContain('faithful to every requested accessory');

		// Backwards-compatible string second argument still sets model
		const legacy = buildAvatarGenerateBody('disco moose', 'gpt-image-2.6-flare');
		expect(legacy.model).toBe('gpt-image-2.6-flare');

		const webpUrl = `data:image/webp;base64,${TINY_WEBP.toString('base64')}`;
		const edit = buildAvatarEditBody(webpUrl, 'selfie', 'origami', 'gpt-image-2.6-flare');
		expect(edit.model).toBe('gpt-image-2.6-flare');
		expect(edit.images).toEqual([{ image_url: webpUrl }]);
		expect(String(edit.prompt)).toContain('cut-paper');
		expect(String(edit.prompt).toLowerCase()).not.toContain('glasses');
	});
});

describe('GameRoom avatars, AI quota, and leaderboard lead-change tracking', () => {
	it('stores custom avatar blobs with versioned URLs and enforces per-player AI quota', () => {
		const room = new GameRoom('AVAT', false);
		const pngUrl = `data:image/png;base64,${TINY_PNG.toString('base64')}`;
		const joined = room.join('Alex', '🦊', 'chill', {
			avatarColor: '#38bdf8',
			avatarDataUrl: pngUrl
		});

		const snap1 = room.snapshot('tv');
		const p1 = snap1.players.find((p) => p.id === joined.playerId);
		expect(p1?.avatarColor).toBe('#38bdf8');
		expect(p1?.avatarUrl).toBe(`/api/rooms/AVAT/avatar/${joined.playerId}?v=1`);
		expect(room.getAvatarBlob(joined.playerId)?.contentType).toBe('image/png');

		const jpgUrl = `data:image/jpeg;base64,${TINY_JPEG.toString('base64')}`;
		expect(room.updateAvatar(joined.playerId, { avatarDataUrl: jpgUrl })).toBe(true);
		expect(room.snapshot('tv').players[0]?.avatarUrl).toBe(
			`/api/rooms/AVAT/avatar/${joined.playerId}?v=2`
		);

		// Changing color without passing avatarDataUrl preserves the existing custom image
		expect(room.updateAvatar(joined.playerId, { avatarColor: '#ff4d1c' })).toBe(true);
		expect(room.snapshot('tv').players[0]?.avatarUrl).toBe(
			`/api/rooms/AVAT/avatar/${joined.playerId}?v=2`
		);
		expect(room.snapshot('tv').players[0]?.avatarColor).toBe('#ff4d1c');

		// Players can switch difficulty in lobby/intro/results, not mid-round
		expect(room.updateLevel(joined.playerId, 'spicy')).toBe(true);
		expect(room.snapshot('tv').players[0]?.level).toBe('spicy');

		expect(room.updateAvatar(joined.playerId, { avatarDataUrl: null, avatar: '🦉' })).toBe(true);
		expect(room.snapshot('tv').players[0]?.avatarUrl).toBeNull();
		expect(room.snapshot('tv').players[0]?.avatar).toBe('🦉');

		room.updateSettings({ mode: 'eclair', rounds: 1, ai: false, showRules: false });
		room.start();
		expect(room.updateAvatar(joined.playerId, { avatar: '🐻' })).toBe(false);
		expect(room.updateLevel(joined.playerId, 'chill')).toBe(false);

		expect(room.consumeAiAvatarQuota(joined.playerId).remaining).toBe(2);
		expect(room.consumeAiAvatarQuota(joined.playerId).remaining).toBe(1);
		expect(room.consumeAiAvatarQuota(joined.playerId).remaining).toBe(0);
		expect(room.consumeAiAvatarQuota(joined.playerId).ok).toBe(false);
		room.refundAiAvatarQuota(joined.playerId);
		expect(room.consumeAiAvatarQuota(joined.playerId).ok).toBe(true);
	});

	it('tracks lastDelta, rankDelta, and announces #1 lead takeovers via HostDirector', () => {
		const room = new GameRoom('LEAD', false);
		const p1 = room.join('Alex', '🦊', 'spicy');
		const p2 = room.join('Sam', '🐻', 'spicy');
		room.updateSettings({
			mode: 'eclair',
			rounds: 3,
			ai: false,
			showRules: false,
			basePoints: 1000,
			speedBonus: false,
			spicyBonus: false,
			streaks: false,
			finalDouble: false,
			hostVoice: true
		});
		room.start();

		// Round 1: Alex answers right, Sam answers wrong -> Alex leads 1000 - 0
		const v1a = room.snapshot('player', p1.playerId);
		const v1b = room.snapshot('player', p2.playerId);
		const r1Target = 'Tu veux qu’on se voie après l’école ?';
		const r1Right = v1a.choices?.find((c) => c.text === r1Target);
		const r1Wrong = v1b.choices?.find((c) => c.text !== r1Target);
		room.answer(p1.playerId, { choiceId: r1Right?.id });
		room.answer(p2.playerId, { choiceId: r1Wrong?.id });

		const rev1 = room.snapshot('tv');
		expect(rev1.leaderId).toBe(p1.playerId);
		expect(rev1.players.find((p) => p.id === p1.playerId)?.lastDelta).toBe(1000);

		// Round 2: Sam answers right (+1000, tied 1000-1000), Alex misses
		room.next();
		const v2a = room.snapshot('player', p1.playerId);
		const v2b = room.snapshot('player', p2.playerId);
		const r2Target = 'Je vais prendre une poutine, s’il vous plaît.';
		const r2Right = v2b.choices?.find((c) => c.text === r2Target);
		const r2Wrong = v2a.choices?.find((c) => c.text !== r2Target);
		room.answer(p1.playerId, { choiceId: r2Wrong?.id });
		room.answer(p2.playerId, { choiceId: r2Right?.id });

		// Round 3: Sam answers right again -> overtakes Alex into sole #1 (2000 vs 1000)!
		room.next();
		const v3a = room.snapshot('player', p1.playerId);
		const v3b = room.snapshot('player', p2.playerId);
		const r3Target = 'J’ai oublié mes devoirs.';
		const r3Right = v3b.choices?.find((c) => c.text === r3Target);
		const r3Wrong = v3a.choices?.find((c) => c.text !== r3Target);
		room.answer(p1.playerId, { choiceId: r3Wrong?.id });
		room.answer(p2.playerId, { choiceId: r3Right?.id });

		const rev3 = room.snapshot('tv');
		expect(rev3.leaderId).toBe(p2.playerId);
		expect(rev3.hostLine).toContain('Sam');
		expect(rev3.hostSpeak).toContain('Sam');
		const sam = rev3.players.find((p) => p.id === p2.playerId);
		expect(sam?.lastDelta).toBe(1000);
		expect(sam?.rankDelta).toBeGreaterThanOrEqual(0);
	});
});
