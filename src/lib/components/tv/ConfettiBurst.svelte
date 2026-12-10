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

	let lastPlayed = 0;

	function paletteFor(currentKind: CelebrationKind): string[] {
		if (currentKind === 'streak') {
			return ['#ff4d1c', '#ff8a1c', '#ffc14d', '#fb7185', '#fff3c4'];
		}
		if (currentKind === 'lead-change') {
			return ['#ffc14d', '#ffe08a', '#fff3c4', '#dff25a', '#f6f1e6'];
		}
		if (currentKind === 'sweep') {
			return ['#dff25a', '#34d399', '#ffc14d', '#f6f1e6'];
		}
		return ['#dff25a', '#ff4d1c', '#ffc14d', '#f6f1e6', '#38bdf8', '#c084fc'];
	}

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

			const colors = paletteFor(currentKind);
			const total =
				currentKind === 'podium'
					? 96
					: currentKind === 'sweep'
						? 72
						: currentKind === 'lead-change'
							? 68
							: 64;

			const isThermal = currentKind === 'streak';
			const pieces = Array.from({ length: total }, (_, idx) => {
				const fromLeft = idx % 2 === 0;
				const isCenter = currentKind === 'lead-change' && idx % 3 === 0;
				const spread = Math.random() * 11 + 5;
				const x = isThermal
					? width * (0.1 + Math.random() * 0.8)
					: isCenter
						? width * (0.38 + Math.random() * 0.24)
						: fromLeft
							? width * (0.1 + Math.random() * 0.24)
							: width * (0.66 + Math.random() * 0.24);
				const y = isThermal
					? height * (0.72 + Math.random() * 0.26)
					: isCenter
						? height * (0.1 + Math.random() * 0.14)
						: height * (0.14 + Math.random() * 0.2);

				return {
					x,
					y,
					vx: isThermal
						? (Math.random() - 0.5) * 6.5
						: isCenter
							? (Math.random() - 0.5) * 9
							: (fromLeft ? 1 : -1) * (Math.random() * 6.5 + 2.4) + (Math.random() - 0.5) * 4,
					vy: isThermal ? -(Math.random() * 12 + 7) : -(Math.random() * spread + 4.5),
					w: Math.random() * 9 + 6,
					h: Math.random() * 5 + 4,
					rot: Math.random() * Math.PI * 2,
					vr: (Math.random() - 0.5) * 0.3,
					gravity: isThermal ? 0.16 : currentKind === 'lead-change' ? 0.3 : 0.34,
					ember: isThermal && idx % 2 === 0,
					color: colors[idx % colors.length]
				};
			});

			let rafId = 0;
			let startTime = 0;
			const durationMs =
				currentKind === 'podium'
					? 2600
					: currentKind === 'lead-change' || currentKind === 'sweep'
						? 2100
						: 1900;

			const frame = (ts: number) => {
				if (!startTime) startTime = ts;
				const elapsed = ts - startTime;
				const alpha = Math.min(1, Math.max(0, 1 - elapsed / durationMs) * 1.4);
				ctx.clearRect(0, 0, width, height);
				ctx.globalAlpha = alpha;

				for (const p of pieces) {
					p.x += p.vx;
					p.y += p.vy;
					p.vy += p.gravity;
					p.vx *= 0.99;
					p.rot += p.vr;

					if (p.ember) {
						ctx.setTransform(1, 0, 0, 1, 0, 0);
						ctx.fillStyle = p.color;
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.w * 0.45, 0, Math.PI * 2);
						ctx.fill();
					} else {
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
