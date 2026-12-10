import type { GameSettings, Snapshot } from '../game/types';

export type SavedTv = { code: string; tvToken: string };
export type SavedPlay = { code: string; playerToken: string; playerId: string };
export type SavedHost = { code: string; hostToken: string };

export const TV_KEY = 'chasse-tv';
export const PLAY_KEY = 'chasse-play';
export const HOST_KEY = 'chasse-host';
export const CLIENT_KEY = 'chasse-client-key';

let fallbackClientKey = '';

export function getClientKey(): string {
	if (fallbackClientKey) return fallbackClientKey;
	let stored: string | null = null;
	try {
		if (typeof localStorage !== 'undefined') stored = localStorage.getItem(CLIENT_KEY);
	} catch {
		// Ignore storage access errors.
	}
	if (!stored) {
		try {
			if (typeof sessionStorage !== 'undefined') stored = sessionStorage.getItem(CLIENT_KEY);
		} catch {
			// Ignore storage access errors.
		}
	}
	if (!stored) {
		stored = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
	}
	fallbackClientKey = stored;
	try {
		if (typeof localStorage !== 'undefined') localStorage.setItem(CLIENT_KEY, stored);
	} catch {
		// Ignore storage quota errors.
	}
	try {
		if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(CLIENT_KEY, stored);
	} catch {
		// Ignore storage quota errors.
	}
	return stored;
}

/** Long-poll hold time: server wakes instantly on broadcast via waitForChange. */
const LONG_POLL_WAIT_MS = 12_000;
const POLL_RETRY_MS = 280;

export function readJson<T>(key: string): T | null {
	if (typeof sessionStorage === 'undefined') return null;
	try {
		const raw = sessionStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : null;
	} catch {
		return null;
	}
}

export function writeJson(key: string, value: unknown): void {
	sessionStorage.setItem(key, JSON.stringify(value));
}

export class RoomClient {
	// Shallow reactivity: snapshots are replaced immutably from JSON, avoiding deep Proxy wrapping.
	snapshot = $state.raw<Snapshot | null>(null);
	onSnapshot: ((snapshot: Snapshot) => void) | null = null;
	#abort: AbortController | null = null;
	#pollLoopAbort: AbortController | null = null;
	#pollRequestAbort: AbortController | null = null;
	#reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	#onWake: (() => void) | null = null;
	#nudgePoll: (() => void) | null = null;
	#lastRevision = 0;
	#gen = 0;

	stop(): void {
		this.#gen += 1;
		this.#abort?.abort();
		this.#abort = null;
		this.#pollRequestAbort?.abort();
		this.#pollRequestAbort = null;
		this.#pollLoopAbort?.abort();
		this.#pollLoopAbort = null;
		this.#lastRevision = 0;
		this.#nudgePoll = null;
		this.#clearTimers();
		this.#detachWake();
	}

	#detachWake(): void {
		if (!this.#onWake) return;
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', this.#onWake);
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('online', this.#onWake);
		}
		this.#onWake = null;
	}

	#clearTimers(): void {
		if (this.#reconnectTimer) {
			clearTimeout(this.#reconnectTimer);
			this.#reconnectTimer = null;
		}
	}

	#applySnapshot(next: Snapshot): void {
		if (typeof next.revision === 'number' && next.revision > 0) {
			// Ignore stale frames when SSE and long-poll race.
			if (next.revision < this.#lastRevision) return;
			this.#lastRevision = next.revision;
		}
		this.onSnapshot?.(next);
		this.snapshot = next;
	}

	listen(code: string, as: 'tv' | 'player' | 'host', token: string, onGone?: () => void): void {
		this.stop();
		const gen = this.#gen;
		const query = `as=${as}&token=${encodeURIComponent(token)}`;
		const eventsUrl = `/api/rooms/${code}/events?${query}`;
		const pollUrl = `/api/rooms/${code}?${query}`;
		const pollLoop = new AbortController();
		this.#pollLoopAbort = pollLoop;

		const fetchOnce = async (
			force = false,
			signal?: AbortSignal
		): Promise<'ok' | 'gone' | 'error' | 'aborted'> => {
			try {
				let url = pollUrl;
				if (!force && this.#lastRevision > 0) {
					url = `${pollUrl}&since=${this.#lastRevision}&wait=${LONG_POLL_WAIT_MS}`;
				}
				const res = await fetch(url, { cache: 'no-store', signal });
				if (gen !== this.#gen) return 'aborted';
				if (res.status === 401 || res.status === 404) {
					this.stop();
					onGone?.();
					return 'gone';
				}
				if (!res.ok) return 'error';
				const body = (await res.json()) as {
					ok?: boolean;
					unchanged?: boolean;
					snapshot?: Snapshot;
				};
				if (gen === this.#gen && !body.unchanged && body.snapshot) {
					this.#applySnapshot(body.snapshot);
				}
				return 'ok';
			} catch (err) {
				if (gen !== this.#gen) return 'aborted';
				if (err instanceof DOMException && err.name === 'AbortError') return 'aborted';
				return 'error';
			}
		};

		this.#nudgePoll = () => {
			if (gen !== this.#gen) return;
			this.#pollRequestAbort?.abort();
		};

		const sleep = (ms: number, signal?: AbortSignal) =>
			new Promise<void>((resolve) => {
				if (signal?.aborted) {
					resolve();
					return;
				}
				const timer = setTimeout(resolve, ms);
				signal?.addEventListener(
					'abort',
					() => {
						clearTimeout(timer);
						resolve();
					},
					{ once: true }
				);
			});

		// Long-poll always runs beside SSE. Host round advances wake waiters instantly,
		// so iPads don't wait on Cloudflare/Safari SSE buffering.
		const runPollLoop = async () => {
			while (gen === this.#gen && !pollLoop.signal.aborted) {
				const req = new AbortController();
				this.#pollRequestAbort = req;
				const onLoopAbort = () => req.abort();
				pollLoop.signal.addEventListener('abort', onLoopAbort, { once: true });
				const state = await fetchOnce(false, req.signal);
				pollLoop.signal.removeEventListener('abort', onLoopAbort);
				if (gen !== this.#gen || state === 'gone') return;
				if (state === 'error') {
					await sleep(POLL_RETRY_MS, pollLoop.signal);
				}
				// 'ok' or nudge 'aborted' → loop immediately for the next hold.
			}
		};

		const connect = async () => {
			if (gen !== this.#gen) return;
			const controller = new AbortController();
			this.#abort = controller;

			try {
				// Use POST SSE with JSON Content-Type:
				// - POST bypasses Cloudflare Quick Tunnel GET SSE buffering (cloudflared#1449)
				// - application/json prevents false CSRF blocks on plain HTTP localhost/LAN in adapter-node
				const response = await fetch(eventsUrl, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Accept: 'text/event-stream'
					},
					body: '{}',
					cache: 'no-store',
					signal: controller.signal
				});
				if (gen !== this.#gen) return;
				if (response.status === 401 || response.status === 404) {
					this.stop();
					onGone?.();
					return;
				}
				if (!response.ok || !response.body) {
					throw new Error(`Stream status ${response.status}`);
				}

				const reader = response.body.getReader();
				const decoder = new TextDecoder();
				let buffer = '';

				while (gen === this.#gen) {
					const { done, value } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
					let boundary = buffer.indexOf('\n\n');
					while (boundary !== -1) {
						const frame = buffer.slice(0, boundary);
						buffer = buffer.slice(boundary + 2);
						const dataLines = frame
							.split('\n')
							.filter((line) => line.startsWith('data:'))
							.map((line) => line.slice(5).trimStart());
						if (dataLines.length > 0) {
							try {
								this.#applySnapshot(JSON.parse(dataLines.join('\n')) as Snapshot);
							} catch {
								// Ignore malformed partial frame.
							}
						}
						boundary = buffer.indexOf('\n\n');
					}
				}
			} catch {
				if (gen !== this.#gen) return;
			}

			if (gen !== this.#gen) return;
			this.#reconnectTimer = setTimeout(() => {
				this.#reconnectTimer = null;
				void connect();
			}, 750);
		};

		if (typeof document !== 'undefined' && typeof window !== 'undefined') {
			const wakeHandler = () => {
				if (gen !== this.#gen) return;
				if (document.visibilityState !== 'visible') return;
				this.#nudgePoll?.();
				void fetchOnce(true);
				// If a sleep/network drop stalled the stream, nudge reconnect cleanly.
				if (this.#reconnectTimer) {
					clearTimeout(this.#reconnectTimer);
					this.#reconnectTimer = null;
					void connect();
				}
			};
			this.#onWake = wakeHandler;
			document.addEventListener('visibilitychange', wakeHandler);
			window.addEventListener('online', wakeHandler);
		}

		void runPollLoop();
		void connect();
	}

	async sendWithResult(
		code: string,
		body: Record<string, unknown>
	): Promise<{ ok: boolean; error?: string }> {
		try {
			const res = await fetch(`/api/rooms/${code}/action`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (res.ok) {
				this.#nudgePoll?.();
				return { ok: true };
			}
			const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
			return { ok: false, error: data.error || data.message || `Action failed (${res.status})` };
		} catch {
			return { ok: false, error: 'Network error. Please try again.' };
		}
	}

	async send(code: string, body: Record<string, unknown>): Promise<boolean> {
		const result = await this.sendWithResult(code, body);
		return result.ok;
	}
}

export async function roomAlive(
	code: string,
	as: 'tv' | 'player' | 'host',
	token: string
): Promise<boolean> {
	const response = await fetch(`/api/rooms/${code}?as=${as}&token=${encodeURIComponent(token)}`);
	return response.ok;
}

export async function createTvRoom(): Promise<SavedTv> {
	const response = await fetch('/api/rooms', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});
	if (!response.ok) {
		throw new Error(`Could not create room (${response.status})`);
	}
	return (await response.json()) as SavedTv;
}

export async function claimHost(code: string, pair: string): Promise<string | null> {
	const response = await fetch(`/api/rooms/${code}/claim`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ pair })
	});
	if (!response.ok) return null;
	const body = (await response.json()) as { hostToken: string };
	return body.hostToken;
}

export async function joinRoom(
	code: string,
	name: string,
	avatar: string,
	level: string,
	extra: { avatarColor?: string; avatarDataUrl?: string | null; clientKey?: string } = {}
): Promise<SavedPlay & { reclaimed?: boolean }> {
	const normalizedCode = code.trim().toUpperCase();
	const response = await fetch(`/api/rooms/${normalizedCode}/join`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			name,
			avatar,
			level,
			avatarColor: extra.avatarColor,
			avatarDataUrl: extra.avatarDataUrl ?? undefined,
			clientKey: extra.clientKey ?? getClientKey()
		})
	});
	const body = (await response.json().catch(() => ({}))) as {
		playerId?: string;
		playerToken?: string;
		reclaimed?: boolean;
		error?: string;
		message?: string;
	};
	if (!response.ok || !body.playerId || !body.playerToken) {
		throw new Error(
			body.error ||
				body.message ||
				(response.status === 404
					? 'Room not found. Check the 4-letter code.'
					: `Could not join room (${response.status}).`)
		);
	}
	return {
		code: normalizedCode,
		playerId: body.playerId,
		playerToken: body.playerToken,
		reclaimed: body.reclaimed
	};
}

export function patchSettings(current: GameSettings, patch: Partial<GameSettings>): GameSettings {
	return { ...current, ...patch };
}
