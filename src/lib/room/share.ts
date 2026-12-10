export type OriginInfo = {
	origin: string;
	tunnel: boolean;
	lan: boolean;
};

export type ResolvedShareOrigin = OriginInfo & {
	localOnly: boolean;
};

export type RoomSharePayload = {
	title: string;
	text: string;
	url: string;
};

export type ShareInviteOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

function trimOrigin(value: string | undefined | null): string {
	return (value ?? '').trim().replace(/\/+$/, '');
}

export function isLocalOrigin(origin: string): boolean {
	const cleaned = trimOrigin(origin);
	if (!cleaned) return true;
	try {
		const host = new URL(cleaned).hostname.toLowerCase();
		return (
			host === 'localhost' ||
			host === '127.0.0.1' ||
			host === '0.0.0.0' ||
			host === '::1' ||
			host === '[::1]'
		);
	} catch {
		return true;
	}
}

export function resolveShareOrigin(
	api: OriginInfo | null,
	browserOrigin?: string
): ResolvedShareOrigin {
	const browser = trimOrigin(browserOrigin);
	const browserLocal = isLocalOrigin(browser);
	const browserHttps = !browserLocal && browser.startsWith('https://');

	const apiOrigin = trimOrigin(api?.origin);
	if (api && apiOrigin) {
		const apiLocal = isLocalOrigin(apiOrigin);
		if (!api.tunnel && browserHttps) {
			return { origin: browser, tunnel: true, lan: false, localOnly: false };
		}
		if (apiLocal && browser && !browserLocal) {
			return {
				origin: browser,
				tunnel: browser.startsWith('https://'),
				lan: browser.startsWith('http://'),
				localOnly: false
			};
		}
		return {
			origin: apiOrigin,
			tunnel: Boolean(api.tunnel) && !apiLocal,
			lan: Boolean(api.lan) && !apiLocal,
			localOnly: apiLocal
		};
	}

	if (browser) {
		return {
			origin: browser,
			tunnel: browserHttps,
			lan: !browserLocal && browser.startsWith('http://'),
			localOnly: browserLocal
		};
	}

	return { origin: '', tunnel: false, lan: false, localOnly: true };
}

export function buildJoinUrl(origin: string, roomCode: string): string {
	const code = roomCode.trim().toUpperCase();
	if (!code) return '';
	const base = trimOrigin(origin);
	const path = `/play?room=${encodeURIComponent(code)}`;
	return base ? `${base}${path}` : path;
}

export function buildSharePayload(
	origin: string,
	roomCode: string,
	playerName?: string
): RoomSharePayload {
	const code = roomCode.trim().toUpperCase();
	const url = buildJoinUrl(origin, code);
	const cleanName = (playerName ?? '').trim();
	return {
		title: `Join Chasse aux Mots (Room ${code})`,
		text: cleanName
			? `${cleanName} invited you to Chasse aux Mots! Join Room ${code}:`
			: `Join our Chasse aux Mots game! Room code: ${code}`,
		url
	};
}

export function canUseWebShare(): boolean {
	return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function copyToClipboard(text: string): Promise<boolean> {
	if (!text) return false;
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to execCommand fallback for HTTP/LAN origins.
		}
	}
	if (typeof document !== 'undefined') {
		try {
			const area = document.createElement('textarea');
			area.value = text;
			area.setAttribute('readonly', '');
			area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
			document.body.appendChild(area);
			area.focus();
			area.select();
			area.setSelectionRange?.(0, text.length);
			const ok = document.execCommand('copy');
			document.body.removeChild(area);
			return ok;
		} catch {
			return false;
		}
	}
	return false;
}

export async function shareRoomInvite(
	payload: RoomSharePayload,
	deps: {
		shareFn?: (data: ShareData) => Promise<void>;
		copyFn?: (text: string) => Promise<boolean>;
	} = {}
): Promise<ShareInviteOutcome> {
	if (!payload.url) return 'failed';
	const shareFn =
		deps.shareFn ?? (canUseWebShare() ? (data: ShareData) => navigator.share(data) : undefined);
	const copyFn = deps.copyFn ?? copyToClipboard;

	if (shareFn) {
		try {
			await shareFn({
				title: payload.title,
				text: payload.text,
				url: payload.url
			});
			return 'shared';
		} catch (err) {
			if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
				return 'cancelled';
			}
			// Fall back to copying the join URL when native sharing fails.
		}
	}

	const copied = await copyFn(payload.url);
	return copied ? 'copied' : 'failed';
}

let cachedOrigin: OriginInfo | null = null;
let pendingOrigin: Promise<OriginInfo | null> | null = null;

export async function fetchShareOrigin(
	browserOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): Promise<ResolvedShareOrigin> {
	if (cachedOrigin) {
		return resolveShareOrigin(cachedOrigin, browserOrigin);
	}
	if (!pendingOrigin) {
		pendingOrigin = fetch('/api/origin')
			.then(async (res) => {
				if (!res.ok) return null;
				const body = (await res.json()) as Partial<OriginInfo>;
				if (typeof body.origin !== 'string' || !body.origin.trim()) return null;
				const parsed: OriginInfo = {
					origin: body.origin,
					tunnel: Boolean(body.tunnel),
					lan: Boolean(body.lan)
				};
				cachedOrigin = parsed;
				return parsed;
			})
			.catch(() => null)
			.finally(() => {
				pendingOrigin = null;
			});
	}
	const apiOrigin = await pendingOrigin;
	return resolveShareOrigin(apiOrigin, browserOrigin);
}
