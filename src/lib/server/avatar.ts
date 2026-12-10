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

export const AVATAR_STYLES = [
	'comic',
	'mascot',
	'retro',
	'clay',
	'pixel',
	'watercolor',
	'origami'
] as const;
export type StylizeStyle = (typeof AVATAR_STYLES)[number];
export type RequestedStyle = StylizeStyle | 'auto';

export function isStylizeStyle(value: unknown): value is StylizeStyle {
	return typeof value === 'string' && (AVATAR_STYLES as readonly string[]).includes(value);
}

export function pickRandomStyle(exclude?: StylizeStyle | null, seed?: number): StylizeStyle {
	const pool = exclude ? AVATAR_STYLES.filter((s) => s !== exclude) : [...AVATAR_STYLES];
	const idx =
		typeof seed === 'number'
			? Math.abs(Math.floor(seed)) % pool.length
			: Math.floor(Math.random() * pool.length);
	return pool[idx] ?? 'comic';
}

const EYEWEAR_MENTION_RE =
	/\b(glasses|sunglasses|shades|goggles|monocle|spectacles|eyewear|lunettes)\b/i;

const COLOR_PALETTES = [
	'warm coral, sunlit butter yellow, and deep ocean teal',
	'vivid cobalt blue, tangerine orange, and crisp cream',
	'forest emerald green, berry magenta, and soft lavender',
	'electric lime, midnight plum, and golden amber',
	'sunset peach, sky cyan, and terracotta red',
	'arctic ice blue, crimson red, and snowy ivory',
	'mint pistachio, marigold gold, and espresso brown'
] as const;

const POSE_CUES = [
	'lively three-quarter angle with a playful grin',
	'energetic tilted head pose with joyful expression',
	'confident heroic slightly-low-angle portrait',
	'cheeky side-glance with raised eyebrow',
	'laughing mid-cheer portrait with dynamic motion',
	'warm welcoming close-up with bright expressive eyes'
] as const;

function styleTemplateFor(
	style: StylizeStyle,
	subject: string,
	palette: string,
	pose: string,
	faceDetail: string
): string {
	switch (style) {
		case 'mascot':
			return `Macro studio photograph of a collectible designer vinyl toy figurine of ${subject}, ${pose}. Smooth molded matte-and-gloss plastic, chunky whimsical proportions, ${faceDetail}, soft studio rim lighting, simple backdrop in ${palette}, no text or logos.`;
		case 'retro':
			return `1960s Montreal Expo vintage screen-print poster portrait of ${subject}, ${pose}. Bold flat mid-century geometric shapes, visible risograph paper grain and subtle ink misregistration, ${faceDetail}, palette of ${palette}, graphic poster art, no words or typography.`;
		case 'clay':
			return `Stop-motion handcrafted polymer clay character portrait of ${subject}, ${pose}. Tactile sculpted plasticine with subtle handmade textures and miniature felt details, ${faceDetail}, cozy miniature movie-set lighting with shallow depth of field, backdrop in ${palette}, no text.`;
		case 'pixel':
			return `Authentic 16-bit SNES retro RPG character portrait of ${subject}, ${pose}. Crisp chunky visible square pixels, classic pixel-art shading and dithering, ${faceDetail}, vibrant arcade colors in ${palette}, clean framed pixel portrait, no text or HUD.`;
		case 'watercolor':
			return `Whimsical hand-painted storybook watercolor and loose fountain-pen ink illustration of ${subject}, ${pose}. Expressive sketchy ink contours, soft bleeding pigment washes on textured cotton paper, ${faceDetail}, airy splashes of ${palette}, no text.`;
		case 'origami':
			return `Layered 3D cut-paper craft diorama portrait of ${subject}, ${pose}. Stacked die-cut textured cardstock layers casting real soft paper shadows, bold handcrafted collage geometry, ${faceDetail}, vibrant paper palette of ${palette}, no text.`;
		case 'comic':
		default:
			return `Expressive Franco-Belgian bande dessinée comic illustration of ${subject}, ${pose}. Crisp dynamic black brush ink outlines, rich cel-shading with subtle comic halftone texture, ${faceDetail}, vibrant backdrop in ${palette}, no speech bubbles or text.`;
	}
}

function editDirectionFor(style: StylizeStyle): string {
	switch (style) {
		case 'mascot':
			return 'a collectible 3D sculpted designer vinyl toy figurine with glossy rim lighting';
		case 'retro':
			return 'a 1960s Montreal screen-print poster with bold flat geometric shapes and paper grain';
		case 'clay':
			return 'a handcrafted stop-motion polymer clay miniature figurine with tactile sculpted textures';
		case 'pixel':
			return 'an authentic 16-bit SNES RPG character portrait with crisp visible square pixels';
		case 'watercolor':
			return 'a hand-painted storybook watercolor and loose fountain-pen ink illustration on cotton paper';
		case 'origami':
			return 'a layered 3D cut-paper craft diorama made of stacked textured cardstock';
		case 'comic':
		default:
			return 'an expressive Franco-Belgian bande dessinée comic-book illustration with crisp brush ink lines';
	}
}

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
	optionsOrModel?:
		| string
		| {
				style?: RequestedStyle;
				avoidStyle?: StylizeStyle | null;
				model?: string;
				variantSeed?: number;
		  }
): Record<string, unknown> & { resolvedStyle?: StylizeStyle } {
	const opts =
		typeof optionsOrModel === 'string' ? { model: optionsOrModel } : (optionsOrModel ?? {});
	const model = opts.model ?? aiImageModel();
	const style: StylizeStyle =
		opts.style && opts.style !== 'auto'
			? opts.style
			: pickRandomStyle(opts.avoidStyle, opts.variantSeed);
	const cleaned = userPrompt.trim().slice(0, 120);
	const asksForEyewear = EYEWEAR_MENTION_RE.test(cleaned);

	const paletteIndex =
		typeof opts.variantSeed === 'number'
			? Math.abs(Math.floor(opts.variantSeed)) % COLOR_PALETTES.length
			: Math.floor(Math.random() * COLOR_PALETTES.length);
	const poseIndex =
		typeof opts.variantSeed === 'number'
			? Math.abs(Math.floor(opts.variantSeed * 3 + 1)) % POSE_CUES.length
			: Math.floor(Math.random() * POSE_CUES.length);

	const palette = COLOR_PALETTES[paletteIndex];
	const pose = POSE_CUES[poseIndex];
	// Avoid naming eyewear tokens when unwanted (prevents diffusion "pink elephant" eyewear hallucination).
	const faceDetail = asksForEyewear
		? 'faithful to every requested accessory and expression'
		: 'clear bare eyes, completely unobstructed face with natural expression';

	const prompt = styleTemplateFor(style, cleaned, palette, pose, faceDetail);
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
	const styleDirection = editDirectionFor(style);

	// Keep wording strictly positive about source fidelity without mentioning eyewear words.
	const prompt =
		kind === 'doodle'
			? `Transform this hand-drawn sketch into ${styleDirection}. Stay faithful to the exact character, colors, pose, and funny charm drawn in the sketch without adding unrequested face accessories. Centered portrait framing, clean colorful backdrop, family-friendly, no text.`
			: `Reimagine this selfie as ${styleDirection}. Keep the person's exact recognizable facial features, hairstyle, skin tone, and expression, preserving only the items actually present in the photo without inventing extra face accessories. Centered portrait framing, vibrant backdrop, family-friendly, no text.`;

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
	options: {
		style?: RequestedStyle;
		avoidStyle?: StylizeStyle | null;
		signal?: AbortSignal;
		fetcher?: typeof fetch;
	} = {}
): Promise<{ dataUrl: string; style: StylizeStyle }> {
	const key = serverEnv('AI_API_KEY');
	if (!key) throw new Error('AI_API_KEY is not configured.');
	const cleaned = prompt.trim();
	if (!cleaned) throw new Error('Describe your avatar first.');
	const baseUrl = (serverEnv('AI_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/$/, '');
	const doFetch = options.fetcher ?? fetch;
	const resolvedStyle: StylizeStyle =
		options.style && options.style !== 'auto' ? options.style : pickRandomStyle(options.avoidStyle);

	const response = await doFetch(`${baseUrl}/images/generations`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${key}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(buildAvatarGenerateBody(cleaned, { style: resolvedStyle })),
		signal: options.signal
	});
	const dataUrl = await parseImageApiResponse(response);
	return { dataUrl, style: resolvedStyle };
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
