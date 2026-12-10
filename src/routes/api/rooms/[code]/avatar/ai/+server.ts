import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	aiImageModel,
	generateAiAvatar,
	isAiAvatarConfigured,
	isStylizeStyle,
	pickRandomStyle,
	stylizeAiAvatar,
	type RequestedStyle,
	type StylizeStyle
} from '#lib/server/avatar.ts';
import { getRoom } from '#lib/server/rooms.ts';

export const GET: RequestHandler = ({ params }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');
	return json({
		configured: isAiAvatarConfigured(),
		model: aiImageModel()
	});
};

export const POST: RequestHandler = async ({ params, request, getClientAddress }) => {
	const room = getRoom(params.code ?? '');
	if (!room) error(404, 'Room not found');

	if (!isAiAvatarConfigured()) {
		return json({ error: 'AI_API_KEY is not configured for AI avatars.' }, { status: 503 });
	}

	const body = (await request.json().catch(() => null)) as {
		mode?: string;
		prompt?: string;
		imageDataUrl?: string;
		style?: string;
		avoidStyle?: string;
		playerToken?: string;
		clientKey?: string;
	} | null;
	if (!body?.mode) {
		return json({ error: 'mode is required (generate, cartoonize, or glowup).' }, { status: 400 });
	}

	const player = body.playerToken ? room.playerByToken(body.playerToken) : undefined;
	const quotaKey =
		player?.id ??
		(typeof body.clientKey === 'string' && body.clientKey.trim()
			? `client:${body.clientKey.trim().slice(0, 48)}`
			: `ip:${getClientAddress()}`);

	const quota = room.consumeAiAvatarQuota(quotaKey);
	if (!quota.ok) {
		return json(
			{ error: quota.error ?? 'AI avatar limit reached for this room.', remaining: 0 },
			{ status: 429 }
		);
	}

	const avoidStyle: StylizeStyle | null = isStylizeStyle(body.avoidStyle) ? body.avoidStyle : null;
	const requestedStyle: RequestedStyle =
		body.style === 'auto' ? 'auto' : isStylizeStyle(body.style) ? body.style : 'auto';
	const resolvedEditStyle: StylizeStyle =
		requestedStyle === 'auto' ? pickRandomStyle(avoidStyle) : requestedStyle;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 45_000);
	try {
		let dataUrl: string;
		let appliedStyle: StylizeStyle = resolvedEditStyle;
		if (body.mode === 'generate') {
			const gen = await generateAiAvatar(body.prompt ?? '', {
				style: requestedStyle,
				avoidStyle,
				signal: controller.signal
			});
			dataUrl = gen.dataUrl;
			appliedStyle = gen.style;
		} else if (body.mode === 'cartoonize') {
			dataUrl = await stylizeAiAvatar(body.imageDataUrl ?? '', 'selfie', resolvedEditStyle, {
				signal: controller.signal
			});
		} else if (body.mode === 'glowup') {
			dataUrl = await stylizeAiAvatar(body.imageDataUrl ?? '', 'doodle', resolvedEditStyle, {
				signal: controller.signal
			});
		} else {
			return json({ error: 'Unknown AI avatar mode.' }, { status: 400 });
		}
		return json({ ok: true, dataUrl, style: appliedStyle, remaining: quota.remaining });
	} catch (err) {
		room.refundAiAvatarQuota(quotaKey);
		const message = err instanceof Error ? err.message : 'Could not generate AI avatar.';
		return json({ error: message, remaining: quota.remaining + 1 }, { status: 422 });
	} finally {
		clearTimeout(timer);
	}
};
