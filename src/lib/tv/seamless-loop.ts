export type LoopWindow = {
	loopStart: number;
	loopEnd: number;
	fadeStart: number;
	crossfadeSec: number;
	canCrossfade: boolean;
};

/**
 * Computes a safe dual-deck crossfade window for an ambient looping video.
 * Skipping a dim intro ramp (`trimStart`) and ending slightly before `duration`
 * (`tailMargin`) avoids both brightness jumps and browser end-of-stream stalls.
 */
export function computeLoopWindow(
	duration: number,
	options: {
		trimStart?: number;
		tailMargin?: number;
		crossfadeSec?: number;
	} = {}
): LoopWindow {
	if (!Number.isFinite(duration) || duration <= 0.6) {
		return {
			loopStart: 0,
			loopEnd: Math.max(0, duration || 0),
			fadeStart: 0,
			crossfadeSec: 0,
			canCrossfade: false
		};
	}

	const tailMargin = Math.min(options.tailMargin ?? 0.24, duration * 0.1);
	const maxStart = Math.max(0, duration - tailMargin - 1.5);
	const loopStart = Math.min(Math.max(0, options.trimStart ?? 1.8), maxStart);
	const loopEnd = Math.max(loopStart + 0.5, duration - tailMargin);
	const playableSpan = loopEnd - loopStart;

	if (playableSpan < 1.2) {
		return {
			loopStart: 0,
			loopEnd: Math.max(0.5, duration - tailMargin),
			fadeStart: 0,
			crossfadeSec: 0,
			canCrossfade: false
		};
	}

	const desiredFade = options.crossfadeSec ?? 1.5;
	// Never exceed 42% of the playable span so incoming deck finishes fading before it must fade out.
	const crossfadeSec = Math.max(0.35, Math.min(desiredFade, playableSpan * 0.42));
	const fadeStart = loopEnd - crossfadeSec;

	return {
		loopStart,
		loopEnd,
		fadeStart,
		crossfadeSec,
		canCrossfade: true
	};
}

/** Cosine S-curve (0 -> 1) for imperceptible ambient crossfade transitions. */
export function cosineEase(progress: number): number {
	const t = Math.max(0, Math.min(1, progress));
	return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/** Normalized 0..1 progress inside the crossfade region. */
export function crossfadeProgress(currentTime: number, win: LoopWindow): number {
	if (!win.canCrossfade || win.crossfadeSec <= 0) return 0;
	if (currentTime <= win.fadeStart) return 0;
	if (currentTime >= win.loopEnd) return 1;
	return (currentTime - win.fadeStart) / win.crossfadeSec;
}
