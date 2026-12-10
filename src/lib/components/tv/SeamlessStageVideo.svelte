<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import {
		computeLoopWindow,
		cosineEase,
		crossfadeProgress,
		type LoopWindow
	} from '#lib/tv/seamless-loop.ts';

	let {
		src,
		opacityClass = 'opacity-75',
		trimStart = 1.8,
		tailMargin = 0.24,
		crossfadeSec = 1.5
	}: {
		src: string;
		opacityClass?: string;
		trimStart?: number;
		tailMargin?: number;
		crossfadeSec?: number;
	} = $props();

	function seamlessLoop(
		mediaSrc: string,
		startSec: number,
		tailSec: number,
		fadeSec: number
	): Attachment<HTMLDivElement> {
		return (container) => {
			if (!mediaSrc || typeof window === 'undefined') return;
			const nodes = container.querySelectorAll('video');
			const v0 = nodes[0];
			const v1 = nodes[1];
			if (!v0 || !v1) return;

			const decks: [HTMLVideoElement, HTMLVideoElement] = [v0, v1];
			let baseIdx: 0 | 1 = 0;
			let win: LoopWindow | null = null;
			let fading = false;
			let rafId = 0;
			let disposed = false;

			const setDeckStack = (activeIndex: 0 | 1, topOpacity: number) => {
				const topIndex: 0 | 1 = activeIndex === 0 ? 1 : 0;
				decks[activeIndex].style.zIndex = '1';
				decks[activeIndex].style.opacity = '1';
				decks[topIndex].style.zIndex = '2';
				decks[topIndex].style.opacity = String(topOpacity);
			};

			const safeSeek = (video: HTMLVideoElement, timeSec: number) => {
				try {
					if (video.readyState >= 1) {
						video.currentTime = timeSec;
					}
				} catch {
					// Ignore seek errors while media is still initializing.
				}
			};

			const preCue = (video: HTMLVideoElement, targetSec: number) => {
				video.pause();
				if (video.readyState >= 1) {
					safeSeek(video, targetSec);
				} else {
					video.addEventListener(
						'loadedmetadata',
						() => {
							if (!disposed) safeSeek(video, targetSec);
						},
						{ once: true }
					);
				}
			};

			const completeHandoff = () => {
				if (!win) return;
				const prevBase = baseIdx;
				const nextBase: 0 | 1 = prevBase === 0 ? 1 : 0;
				// Atomic same-frame z-index/opacity swap: nextBase is already opaque at 1.0,
				// so hiding prevBase on top produces bit-for-bit identical output with zero flash.
				setDeckStack(nextBase, 0);
				preCue(decks[prevBase], win.loopStart);
				baseIdx = nextBase;
				fading = false;
			};

			const init = () => {
				if (disposed || win) return;
				const duration = decks[0].duration;
				if (!Number.isFinite(duration) || duration <= 0) return;

				win = computeLoopWindow(duration, {
					trimStart: startSec,
					tailMargin: tailSec,
					crossfadeSec: fadeSec
				});

				if (!win.canCrossfade) {
					decks[0].loop = true;
					setDeckStack(0, 0);
					void decks[0].play().catch(() => {});
					return;
				}

				decks[0].loop = false;
				decks[1].loop = false;
				setDeckStack(0, 0);
				safeSeek(decks[0], win.loopStart);
				preCue(decks[1], win.loopStart);
				void decks[0].play().catch(() => {});
			};

			const onEnded0 = () => {
				if (disposed || !win || !win.canCrossfade) return;
				if (baseIdx !== 0) return;
				if (fading && decks[1].readyState >= 2 && !decks[1].paused) {
					completeHandoff();
				} else {
					fading = false;
					setDeckStack(0, 0);
					safeSeek(decks[0], win.loopStart);
					preCue(decks[1], win.loopStart);
					void decks[0].play().catch(() => {});
				}
			};

			const onEnded1 = () => {
				if (disposed || !win || !win.canCrossfade) return;
				if (baseIdx !== 1) return;
				if (fading && decks[0].readyState >= 2 && !decks[0].paused) {
					completeHandoff();
				} else {
					fading = false;
					setDeckStack(1, 0);
					safeSeek(decks[1], win.loopStart);
					preCue(decks[0], win.loopStart);
					void decks[1].play().catch(() => {});
				}
			};

			const onVisibilityChange = () => {
				if (disposed || document.visibilityState !== 'visible' || !win) return;
				const active = decks[baseIdx];
				const hidden = decks[baseIdx === 0 ? 1 : 0];
				if (!win.canCrossfade) {
					if (active.paused) void active.play().catch(() => {});
					return;
				}
				if (active.ended || active.currentTime >= win.loopEnd) {
					fading = false;
					setDeckStack(baseIdx, 0);
					safeSeek(active, win.loopStart);
					preCue(hidden, win.loopStart);
				}
				if (active.paused) {
					void active.play().catch(() => {});
				}
			};

			const tick = () => {
				if (disposed) return;
				if (!win && decks[0].readyState >= 1) {
					init();
				}
				if (win && win.canCrossfade && document.visibilityState === 'visible') {
					const active = decks[baseIdx];
					const incoming = decks[baseIdx === 0 ? 1 : 0];

					if (!fading) {
						if (active.currentTime >= win.fadeStart) {
							fading = true;
							if (Math.abs(incoming.currentTime - win.loopStart) > 0.18) {
								safeSeek(incoming, win.loopStart);
							}
							incoming.style.opacity = '0';
							void incoming.play().catch(() => {});
						}
					} else if (incoming.readyState >= 2 && !incoming.paused) {
						const pFromActive = crossfadeProgress(active.currentTime, win);
						const pFromIncoming = Math.max(
							0,
							Math.min(1, (incoming.currentTime - win.loopStart) / win.crossfadeSec)
						);
						const progress = active.ended ? 1 : Math.max(pFromActive, pFromIncoming);
						incoming.style.opacity = String(cosineEase(progress));
						if (progress >= 1) {
							completeHandoff();
						}
					}
				}
				rafId = requestAnimationFrame(tick);
			};

			decks[0].addEventListener('loadedmetadata', init);
			decks[0].addEventListener('ended', onEnded0);
			decks[1].addEventListener('ended', onEnded1);
			document.addEventListener('visibilitychange', onVisibilityChange);

			setDeckStack(0, 0);
			if (decks[0].readyState >= 1) {
				init();
			} else {
				void decks[0].play().catch(() => {});
			}
			rafId = requestAnimationFrame(tick);

			return () => {
				disposed = true;
				cancelAnimationFrame(rafId);
				decks[0].removeEventListener('loadedmetadata', init);
				decks[0].removeEventListener('ended', onEnded0);
				decks[1].removeEventListener('ended', onEnded1);
				document.removeEventListener('visibilitychange', onVisibilityChange);
				decks[0].pause();
				decks[1].pause();
			};
		};
	}
</script>

<div
	{@attach seamlessLoop(src, trimStart, tailMargin, crossfadeSec)}
	class="relative isolate h-full w-full transition-opacity duration-700 {opacityClass}"
>
	<video
		{src}
		muted
		playsinline
		preload="auto"
		disablepictureinpicture
		aria-hidden="true"
		class="absolute inset-0 h-full w-full object-cover will-change-[opacity]"
	></video>
	<video
		{src}
		muted
		playsinline
		preload="auto"
		disablepictureinpicture
		aria-hidden="true"
		class="absolute inset-0 h-full w-full object-cover opacity-0 will-change-[opacity]"
	></video>
</div>
