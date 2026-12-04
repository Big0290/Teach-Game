<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { CelebrationKind } from '#lib/game/types.ts';

	let {
		nonce = 0,
		kind = 'sweep'
	}: {
		nonce?: number;
		kind?: CelebrationKind;
	} = $props();

	const COLORS = ['#dff25a', '#ff4d1c', '#ffc14d', '#f6f1e6', '#38bdf8', '#c084fc'];
	let lastPlayed = 0;

	function burstAttachment(
		currentNonce: number,
		currentKind: CelebrationKind
	): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			if (currentNonce <= 0 || currentNonce === lastPlayed) return;
			lastPlayed = currentNonce;
			if (currentKind === 'finale') return;
			if (typeof window === 'undefined') return;
			if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

			const ctx = canvas.getContext('2d');
			if (!ctx) return;

			// Render at 1x CSS pixels: crisp for confetti rectangles and 4x fewer pixels on Retina/4K TVs.
			const width = Math.max(1, Math.floor(window.innerWidth));
			const height = Math.max(1, Math.floor(window.innerHeight));
			canvas.width = width;
			canvas.height = height;

			const total = currentKind === 'podium' ? 88 : 52;
			const pieces = Array.from({ length: total }, (_, idx) => {
				const fromLeft = idx % 2 === 0;
				const spread = Math.random() * 11 + 5;
				return {
					x: fromLeft
						? width * (0.12 + Math.random() * 0.25)
						: width * (0.63 + Math.random() * 0.25),
					y: height * (0.15 + Math.random() * 0.2),
					vx: (fromLeft ? 1 : -1) * (Math.random() * 6 + 2) + (Math.random() - 0.5) * 4,
					vy: -(Math.random() * spread + 4),
					w: Math.random() * 9 + 6,
					h: Math.random() * 5 + 4,
					rot: Math.random() * Math.PI * 2,
					vr: (Math.random() - 0.5) * 0.28,
					color: COLORS[idx % COLORS.length]
				};
			});

			let rafId = 0;
			let startTime = 0;
			const durationMs = currentKind === 'podium' ? 2600 : 1900;

			const frame = (ts: number) => {
				if (!startTime) startTime = ts;
				const elapsed = ts - startTime;
				const alpha = Math.min(1, Math.max(0, 1 - elapsed / durationMs) * 1.4);
				ctx.clearRect(0, 0, width, height);
				ctx.globalAlpha = alpha;

				for (const p of pieces) {
					p.x += p.vx;
					p.y += p.vy;
					p.vy += 0.34;
					p.vx *= 0.99;
					p.rot += p.vr;

					ctx.setTransform(
						Math.cos(p.rot),
						Math.sin(p.rot),
						-Math.sin(p.rot),
						Math.cos(p.rot),
						p.x,
						p.y
					);
					ctx.fillStyle = p.color;
					ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
				}
				ctx.setTransform(1, 0, 0, 1, 0, 0);

				if (elapsed < durationMs) {
					rafId = requestAnimationFrame(frame);
				} else {
					ctx.clearRect(0, 0, width, height);
				}
			};

			rafId = requestAnimationFrame(frame);
			return () => {
				cancelAnimationFrame(rafId);
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				ctx.clearRect(0, 0, width, height);
			};
		};
	}
</script>

<canvas
	{@attach burstAttachment(nonce, kind)}
	aria-hidden="true"
	class="pointer-events-none fixed inset-0 z-50 h-dvh w-full"
></canvas>
