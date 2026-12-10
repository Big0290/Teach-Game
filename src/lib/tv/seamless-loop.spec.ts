import { describe, expect, it } from 'vitest';
import { computeLoopWindow, cosineEase, crossfadeProgress } from './seamless-loop';

describe('seamless stage video loop math', () => {
	it('skips the dim intro and computes a clean 1.5s crossfade window for the 6.04s stage clip', () => {
		const win = computeLoopWindow(6.041667, {
			trimStart: 1.8,
			tailMargin: 0.24,
			crossfadeSec: 1.5
		});

		expect(win.canCrossfade).toBe(true);
		expect(win.loopStart).toBeCloseTo(1.8, 3);
		expect(win.loopEnd).toBeCloseTo(5.801667, 3);
		expect(win.crossfadeSec).toBeCloseTo(1.5, 3);
		expect(win.fadeStart).toBeCloseTo(4.301667, 3);
		expect(win.fadeStart).toBeGreaterThan(win.loopStart);
	});

	it('clamps trimStart and crossfadeSec gracefully for shorter custom videos', () => {
		const win = computeLoopWindow(3.0, {
			trimStart: 1.8,
			tailMargin: 0.24,
			crossfadeSec: 1.5
		});

		expect(win.canCrossfade).toBe(true);
		expect(win.loopStart).toBeLessThan(win.fadeStart);
		expect(win.fadeStart).toBeLessThan(win.loopEnd);
		expect(win.crossfadeSec).toBeLessThanOrEqual((win.loopEnd - win.loopStart) * 0.42 + 0.001);
	});

	it('disables crossfade safely on invalid or ultra-short durations', () => {
		expect(computeLoopWindow(0).canCrossfade).toBe(false);
		expect(computeLoopWindow(Number.NaN).canCrossfade).toBe(false);
		expect(computeLoopWindow(0.4).canCrossfade).toBe(false);
	});

	it('produces monotonic cosine-eased crossfade progress from 0 to 1', () => {
		const win = computeLoopWindow(6.04, { trimStart: 1.8, tailMargin: 0.24, crossfadeSec: 1.5 });
		expect(crossfadeProgress(win.loopStart, win)).toBe(0);
		expect(crossfadeProgress(win.fadeStart, win)).toBe(0);
		expect(crossfadeProgress(win.fadeStart + win.crossfadeSec / 2, win)).toBeCloseTo(0.5, 3);
		expect(crossfadeProgress(win.loopEnd, win)).toBe(1);
		expect(crossfadeProgress(win.loopEnd + 1, win)).toBe(1);

		expect(cosineEase(-0.5)).toBe(0);
		expect(cosineEase(0)).toBe(0);
		expect(cosineEase(0.5)).toBeCloseTo(0.5, 5);
		expect(cosineEase(1)).toBe(1);
		expect(cosineEase(1.5)).toBe(1);
	});
});
