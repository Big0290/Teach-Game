import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearMediaMemoryCache, loadCachedMediaUrl } from './media-cache';

afterEach(() => {
	clearMediaMemoryCache();
	vi.unstubAllGlobals();
});

describe('TV media cache', () => {
	it('caches fetched video once in memory and persistent Cache Storage across lookups', async () => {
		const store = new Map<string, Response>();
		const mockCache = {
			match: vi.fn((key: string) => Promise.resolve(store.get(key)?.clone())),
			put: vi.fn((key: string, res: Response) => {
				store.set(key, res);
				return Promise.resolve();
			}),
			keys: vi.fn(() => Promise.resolve([])),
			delete: vi.fn(() => Promise.resolve(true))
		};
		const createObjectURL = vi.fn(() => 'blob:mock-stage-video');
		const revokeObjectURL = vi.fn();

		vi.stubGlobal('window', {
			location: { href: 'http://localhost:3000/tv' },
			caches: { open: vi.fn(() => Promise.resolve(mockCache)) }
		});
		vi.stubGlobal('URL', {
			...URL,
			createObjectURL,
			revokeObjectURL
		});

		const fetcher = vi.fn(() =>
			Promise.resolve(
				new Response(new Uint8Array([0x00, 0x00, 0x00, 0x18]), {
					status: 200,
					headers: { 'Content-Type': 'video/mp4' }
				})
			)
		);

		const assetUrl = '/_app/immutable/assets/tv-stage-loop.abc123.mp4';

		// First load: network fetch -> saved to Cache Storage + in-memory Blob URL
		const first = await loadCachedMediaUrl(assetUrl, { fetcher });
		expect(first).toEqual({ url: 'blob:mock-stage-video', source: 'network' });
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(mockCache.put).toHaveBeenCalledTimes(1);

		// Second load in same session: 0ms in-memory hit, zero fetch
		const second = await loadCachedMediaUrl(assetUrl, { fetcher });
		expect(second).toEqual({ url: 'blob:mock-stage-video', source: 'memory' });
		expect(fetcher).toHaveBeenCalledTimes(1);

		// Simulate page reload (clear memory map, keep persistent Cache Storage)
		clearMediaMemoryCache();
		const afterReload = await loadCachedMediaUrl(assetUrl, { fetcher });
		expect(afterReload).toEqual({ url: 'blob:mock-stage-video', source: 'cache-storage' });
		expect(fetcher).toHaveBeenCalledTimes(1);
	});
});
