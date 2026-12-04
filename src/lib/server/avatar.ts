import { AVATAR_COLORS } from '../game/types';
import { serverEnv } from './env';

export const MAX_AVATAR_BYTES = 96 * 1024;
export const MAX_AI_AVATAR_INPUT_BYTES = 400 * 1024;
export const DEFAULT_IMAGE_MODEL = 'gpt-image-2.6-flare';

export type AvatarImageType = 'image/png' | 'image/jpeg' | 'image/webp';

export type ParsedAvatarImage = {
	data: Buffer;
	contentType: AvatarImageType;
};

export type StylizeStyle = 'comic' | 'mascot' | 'retro';

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/;

function hasValidMagicBytes(data: Buffer, contentType: AvatarImageType): boolean {
	if (contentType === 'image/png') {
		return (
			data.length >= 8 &&
			data[0] === 0x89 &&
			data[1] === 0x50 &&
			data[2] === 0x4e &&
			data[3] === 0x47 &&
			data[4] === 0x0d &&
			data[5] === 0x0a &&
			data[6] === 0x1a &&
			data[7] === 0x0a
		);
	}
	if (contentType === 'image/jpeg') {
		return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
	}
	return (
		data.length >= 12 &&
		data.subarray(0, 4).toString('ascii') === 'RIFF' &&
		data.subarray(8, 12).toString('ascii') === 'WEBP'
	);
}

export function parseAvatarDataUrl(
	raw: unknown,
	maxBytes = MAX_AVATAR_BYTES
): ParsedAvatarImage | null {
	if (typeof raw !== 'string') return null;
	const match = DATA_URL_RE.exec(raw.trim());
	if (!match) return null;
	const contentType = match[1] as AvatarImageType;
	const b64 = match[2].replace(/\s+/g, '');
	const data = Buffer.from(b64, 'base64');
	if (data.byteLength === 0 || data.byteLength > maxBytes) return null;
	if (!hasValidMagicBytes(data, contentType)) return null;
	return { data, contentType };
}

export function sanitizeAvatarColor(value: unknown, fallbackIndex = 0): string {
	if (
		typeof value === 'string' &&
		(AVATAR_COLORS as readonly string[]).includes(value.toLowerCase())
	) {
		return value.toLowerCase();
	}
	return AVATAR_COLORS[fallbackIndex % AVATAR_COLORS.length];
}

export function aiImageModel(): string {
	return serverEnv('AI_IMAGE_MODEL') ?? DEFAULT_IMAGE_MODEL;
}

export function isAiAvatarConfigured(): boolean {
	return Boolean(serverEnv('AI_API_KEY'));
}

export function buildAvatarGenerateBody(
	userPrompt: string,
	model = aiImageModel()
): Record<string, unknown> {
	const cleaned = userPrompt.trim().slice(0, 120);
	const prompt = [
		`Create a fun, bold, family-friendly game-show player avatar portrait: ${cleaned}.`,
		'Vibrant illustrated mascot character centered cleanly for a circular avatar badge, expressive face, crisp outlines, warm studio lighting, clean solid colorful backdrop, no text or watermarks.'
	].join(' ');
	return {
		model,
		prompt,
		size: '1024x1024',
		quality: 'low',
		output_format: 'webp',
		n: 1
	};
}

export function buildAvatarEditBody(
	imageDataUrl: string,
	kind: 'selfie' | 'doodle',
	style: StylizeStyle = 'comic',
	model = aiImageModel()
): Record<string, unknown> {
	const styleDirection =
		style === 'mascot'
			? 'chunky stylized 3D animated game-show character portrait with glossy studio lighting'
			: style === 'retro'
				? 'bold mid-century Montreal screen-print poster portrait with vibrant flat colors and clean ink lines'
				: 'expressive modern cartoon comic-book party-game avatar with bold outlines and bright colors';

	const prompt =
		kind === 'doodle'
			? `Transform this hand-drawn player sketch into a polished, vibrant ${styleDirection}. Keep the exact character idea, pose, and funny charm from the sketch. Centered for a circular avatar badge, clean solid backdrop, family-friendly, no text.`
			: `Cartoonize this selfie into a fun, flattering, family-friendly ${styleDirection}. Keep the person's recognizable likeness, hair, glasses, and expression while making it playful and bold for a TV party-game leaderboard. Centered circular portrait framing, vibrant backdrop, no text.`;

	return {
		model,
		prompt,
		images: [{ image_url: imageDataUrl }],
		size: '1024x1024',
		quality: 'low',
		output_format: 'webp',
		n: 1
	};
}

async function parseImageApiResponse(response: Response): Promise<string> {
	if (!response.ok) {
		let detail = response.statusText || 'Image API request rejected';
		try {
			const errJson = (await response.json()) as {
				error?: { message?: string };
				message?: string;
			};
			detail = errJson.error?.message || errJson.message || detail;
		} catch {
			// Ignore non-JSON error body.
		}
		const safeDetail = detail.replace(/(?:sk|k)-[A-Za-z0-9_*-]{6,}/g, '[redacted-key]');
		throw new Error(`AI image error (${response.status}): ${safeDetail}`);
	}
	const payload = (await response.json()) as {
		data?: { b64_json?: string; url?: string }[];
	};
	const first = payload.data?.[0];
	if (first?.b64_json) {
		return `data:image/webp;base64,${first.b64_json}`;
	}
	throw new Error('AI image provider returned no image data.');
}

export async function generateAiAvatar(
	prompt: string,
	options: { signal?: AbortSignal; fetcher?: typeof fetch } = {}
): Promise<string> {
	const key = serverEnv('AI_API_KEY');
	if (!key) throw new Error('AI_API_KEY is not configured.');
	const cleaned = prompt.trim();
	if (!cleaned) throw new Error('Describe your avatar first.');
	const baseUrl = (serverEnv('AI_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/$/, '');
	const doFetch = options.fetcher ?? fetch;

	const response = await doFetch(`${baseUrl}/images/generations`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${key}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(buildAvatarGenerateBody(cleaned)),
		signal: options.signal
	});
	return parseImageApiResponse(response);
}

export async function stylizeAiAvatar(
	imageDataUrl: string,
	kind: 'selfie' | 'doodle',
	style: StylizeStyle = 'comic',
	options: { signal?: AbortSignal; fetcher?: typeof fetch } = {}
): Promise<string> {
	const key = serverEnv('AI_API_KEY');
	if (!key) throw new Error('AI_API_KEY is not configured.');
	const parsed = parseAvatarDataUrl(imageDataUrl, MAX_AI_AVATAR_INPUT_BYTES);
	if (!parsed) throw new Error('Invalid source image (PNG, JPEG, or WebP up to 400 KB required).');

	const baseUrl = (serverEnv('AI_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/$/, '');
	const doFetch = options.fetcher ?? fetch;

	const response = await doFetch(`${baseUrl}/images/edits`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${key}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(buildAvatarEditBody(imageDataUrl, kind, style)),
		signal: options.signal
	});
	return parseImageApiResponse(response);
}
