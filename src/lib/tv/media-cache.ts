const VIDEO_CACHE_NAME = 'chasse-tv-media-v1';

const memoryBlobUrls = new Map<string, string>();
const inFlight = new Map<string, Promise<CachedMediaResult>>();

export type CachedMediaResult = {
	url: string;
	source: 'memory' | 'cache-storage' | 'network' | 'direct';
};

async function openMediaCache(): Promise<Cache | null> {
	if (typeof window === 'undefined' || !('caches' in window)) return null;
	try {
		return await window.caches.open(VIDEO_CACHE_NAME);
	} catch {
		return null;
	}
}

async function pruneStaleEntries(cache: Cache, keepUrl: string): Promise<void> {
	try {
		const keys = await cache.keys();
		const keepAbs = new URL(keepUrl, window.location.href).href;
		await Promise.all(
			keys.filter((req) => req.url !== keepAbs).map((req) => cache.delete(req).catch(() => false))
		);
	} catch {
		// Non-fatal cache maintenance failure.
	}
}

/**
 * Loads a hashed animation/video asset through:
 * 1. In-memory Blob URL (0ms hit on toggles / re-renders)
 * 2. Persistent browser Cache Storage (0 network requests across reloads & game nights)
 * 3. Single immutable HTTP fetch (`cache: 'force-cache'`) stored into both caches
 *
 * Playing from a Blob URL also prevents Safari/Chrome from issuing repeated HTTP 206
 * Range requests over LAN/Cloudflare Tunnel on every `<video loop>` wrap.
 */
export function loadCachedMediaUrl(
	assetUrl: string,
	options: { fetcher?: typeof fetch } = {}
): Promise<CachedMediaResult> {
	const existing = memoryBlobUrls.get(assetUrl);
	if (existing) {
		return Promise.resolve({ url: existing, source: 'memory' });
	}
	const pending = inFlight.get(assetUrl);
	if (pending) return pending;

	const work = (async (): Promise<CachedMediaResult> => {
		if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') {
			return { url: assetUrl, source: 'direct' };
		}

		const cache = await openMediaCache();
		if (cache) {
			try {
				const cached = await cache.match(assetUrl);
				if (cached && cached.ok) {
					const blob = await cached.blob();
					const blobUrl = URL.createObjectURL(blob);
					memoryBlobUrls.set(assetUrl, blobUrl);
					return { url: blobUrl, source: 'cache-storage' };
				}
			} catch {
				// Fall through to network fetch.
			}
		}

		try {
			const doFetch = options.fetcher ?? fetch;
			const response = await doFetch(assetUrl, { cache: 'force-cache' });
			if (!response.ok) {
				return { url: assetUrl, source: 'direct' };
			}
			if (cache) {
				try {
					await cache.put(assetUrl, response.clone());
					void pruneStaleEntries(cache, assetUrl);
				} catch {
					// Ignore storage quota errors; in-memory Blob URL still caches this session.
				}
			}
			const blob = await response.blob();
			const blobUrl = URL.createObjectURL(blob);
			memoryBlobUrls.set(assetUrl, blobUrl);
			return { url: blobUrl, source: 'network' };
		} catch {
			return { url: assetUrl, source: 'direct' };
		}
	})().finally(() => {
		inFlight.delete(assetUrl);
	});

	inFlight.set(assetUrl, work);
	return work;
}

export function clearMediaMemoryCache(): void {
	for (const url of memoryBlobUrls.values()) {
		try {
			URL.revokeObjectURL(url);
		} catch {
			// Ignore revoke failures.
		}
	}
	memoryBlobUrls.clear();
	inFlight.clear();
}
