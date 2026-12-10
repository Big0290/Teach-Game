<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { CutscenePayload, PublicPlayer } from '#lib/game/types.ts';

	let {
		cutscene = null,
		onDone
	}: {
		cutscene: CutscenePayload | null;
		onDone: () => void;
	} = $props();

	let activeNonce = 0;

	const theme = $derived.by(() => {
		switch (cutscene?.kind) {
			case 'round-intro':
				return {
					kicker: 'NEXT ROUND',
					accentText: 'text-lime',
					ringClass: 'border-lime bg-lime/20',
					colors: ['#dff25a', '#ffc14d', '#f6f1e6', '#38bdf8'],
					durationMs: 1550
				};
			case 'finale':
				return {
					kicker: 'DOUBLE STAKES',
					accentText: 'text-gold',
					ringClass: 'border-gold bg-gold/25',
					colors: ['#ffc14d', '#ff4d1c', '#fff3c4', '#dff25a'],
					durationMs: 2500
				};
			case 'lead-change':
				return {
					kicker: 'THRONE TAKEN',
					accentText: 'text-gold',
					ringClass: 'border-gold bg-gold/25',
					colors: ['#ffc14d', '#ffe08a', '#fff3c4', '#dff25a'],
					durationMs: 2600
				};
			case 'streak':
				return {
					kicker: 'UNSTOPPABLE',
					accentText: 'text-hot',
					ringClass: 'border-hot bg-hot/25',
					colors: ['#ff4d1c', '#ff8a1c', '#ffc14d', '#fb7185', '#fff3c4'],
					durationMs: 2300
				};
			case 'sweep':
				return {
					kicker: 'PERFECT ROUND',
					accentText: 'text-lime',
					ringClass: 'border-lime bg-lime/25',
					colors: ['#dff25a', '#34d399', '#ffc14d', '#f6f1e6'],
					durationMs: 2300
				};
			case 'podium':
				return {
					kicker: 'TONIGHT’S CHAMPION',
					accentText: 'text-gold',
					ringClass: 'border-gold bg-gold/25',
					colors: ['#ffc14d', '#dff25a', '#ff4d1c', '#f6f1e6', '#c084fc'],
					durationMs: 2200
				};
			case 'showtime':
			default:
				return {
					kicker: 'LIVE ON STAGE',
					accentText: 'text-lime',
					ringClass: 'border-lime bg-lime/20',
					colors: ['#dff25a', '#ffc14d', '#ff4d1c', '#38bdf8'],
					durationMs: 2100
				};
		}
	});

	const resolvedKicker = $derived(cutscene?.kicker || theme.kicker);
	const resolvedDurationMs = $derived(cutscene?.durationMs ?? theme.durationMs);

	const podiumTrio = $derived.by(() => {
		if (cutscene?.kind !== 'podium') return null;
		const list = cutscene.castPlayers ?? [];
		if (list.length < 2) return null;
		const slots: { player: PublicPlayer; rank: 1 | 2 | 3 }[] = [];
		if (list[1]) slots.push({ player: list[1], rank: 2 });
		if (list[0]) slots.push({ player: list[0], rank: 1 });
		if (list[2]) slots.push({ player: list[2], rank: 3 });
		return slots;
	});

	function canvasFx(
		payload: CutscenePayload | null,
		durationMs: number,
		colors: string[]
	): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			if (!payload || payload.nonce <= 0 || payload.nonce === activeNonce) return;
			activeNonce = payload.nonce;

			const reducedMotion =
				typeof window !== 'undefined' &&
				window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

			const reducedMs = payload.kind === 'round-intro' ? 900 : 1100;
			const endTimer = setTimeout(
				() => {
					onDone();
				},
				reducedMotion ? reducedMs : durationMs
			);

			if (reducedMotion || typeof window === 'undefined') {
				return () => clearTimeout(endTimer);
			}

			const ctx = canvas.getContext('2d');
			if (!ctx) return () => clearTimeout(endTimer);

			const width = Math.max(1, Math.floor(window.innerWidth));
			const height = Math.max(1, Math.floor(window.innerHeight));
			canvas.width = width;
			canvas.height = height;

			const cx = width / 2;
			const cy = height / 2;

			type Spark = {
				x: number;
				y: number;
				vx: number;
				vy: number;
				size: number;
				color: string;
				life: number;
				maxLife: number;
				gravity: number;
				shape: 'dot' | 'diamond' | 'ribbon';
				rot: number;
				vr: number;
			};

			const sparks: Spark[] = [];

			const spawnBurst = (
				bx: number,
				by: number,
				count: number,
				speed = 11,
				shape: Spark['shape'] = 'dot',
				gravity = 0.22
			) => {
				for (let i = 0; i < count; i += 1) {
					const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
					const mag = speed * (0.35 + Math.random() * 0.85);
					sparks.push({
						x: bx,
						y: by,
						vx: Math.cos(angle) * mag,
						vy: Math.sin(angle) * mag - (payload.kind === 'streak' ? 4.5 : 1.5),
						size: shape === 'ribbon' ? 6 + Math.random() * 6 : 4 + Math.random() * 6,
						color: colors[i % colors.length],
						life: 0,
						maxLife: 42 + Math.random() * 44,
						gravity,
						shape,
						rot: Math.random() * Math.PI * 2,
						vr: (Math.random() - 0.5) * 0.24
					});
				}
			};

			const spawnSideVolley = (fromLeft: boolean, count: number) => {
				const ox = fromLeft ? width * 0.08 : width * 0.92;
				const oy = height * 0.78;
				for (let i = 0; i < count; i += 1) {
					const baseAngle = fromLeft ? -Math.PI * 0.34 : -Math.PI * 0.66;
					const angle = baseAngle + (Math.random() - 0.5) * 0.45;
					const mag = 11 + Math.random() * 9;
					sparks.push({
						x: ox,
						y: oy,
						vx: Math.cos(angle) * mag,
						vy: Math.sin(angle) * mag,
						size: 5 + Math.random() * 5,
						color: colors[i % colors.length],
						life: 0,
						maxLife: 48 + Math.random() * 38,
						gravity: 0.24,
						shape: i % 3 === 0 ? 'ribbon' : 'dot',
						rot: Math.random() * Math.PI * 2,
						vr: (Math.random() - 0.5) * 0.28
					});
				}
			};

			// Initial bursts tailored to cutscene kind
			if (payload.kind === 'round-intro') {
				spawnBurst(cx, cy, 26, 9.5, 'ribbon', 0.08);
			} else if (payload.kind === 'streak') {
				spawnBurst(cx, cy * 1.05, 58, 12, 'dot', -0.2);
			} else if (payload.kind === 'lead-change') {
				spawnBurst(cx, cy * 0.78, 56, 12, 'diamond', 0.16);
			} else if (payload.kind === 'sweep') {
				spawnSideVolley(true, 34);
				spawnSideVolley(false, 34);
			} else if (payload.kind === 'podium') {
				spawnBurst(cx, cy, 76, 13, 'diamond', 0.22);
				spawnBurst(width * 0.24, height * 0.32, 34, 10, 'ribbon', 0.22);
				spawnBurst(width * 0.76, height * 0.32, 34, 10, 'ribbon', 0.22);
			} else {
				spawnBurst(cx, cy, 52, 13, 'dot', 0.22);
			}

			let rafId = 0;
			let start = 0;
			let waveOneFired = false;
			let waveTwoFired = false;

			const drawLightning = (x1: number, y1: number, x2: number, y2: number, alpha: number) => {
				ctx.save();
				ctx.strokeStyle = `rgba(255, 218, 92, ${alpha})`;
				ctx.lineWidth = 4;
				ctx.beginPath();
				ctx.moveTo(x1, y1);
				const steps = 8;
				for (let s = 1; s < steps; s += 1) {
					const t = s / steps;
					const jx = (Math.random() - 0.5) * 70;
					const jy = (Math.random() - 0.5) * 45;
					ctx.lineTo(x1 + (x2 - x1) * t + jx, y1 + (y2 - y1) * t + jy);
				}
				ctx.lineTo(x2, y2);
				ctx.stroke();
				ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.85})`;
				ctx.lineWidth = 1.6;
				ctx.stroke();
				ctx.restore();
			};

			const render = (ts: number) => {
				if (!start) start = ts;
				const elapsed = ts - start;
				const progress = Math.min(1, elapsed / durationMs);
				const fadeOut = progress > 0.82 ? Math.max(0, 1 - (progress - 0.82) / 0.18) : 1;

				ctx.clearRect(0, 0, width, height);
				ctx.save();
				ctx.globalAlpha = fadeOut;

				// 1. Stage lighting tailored by cutscene kind
				if (payload.kind === 'round-intro') {
					// Snappy diagonal studio wipe beam + kinetic speed streaks
					const sweepX = -width * 0.3 + progress * width * 1.6;
					const grad = ctx.createLinearGradient(sweepX - 180, 0, sweepX + 180, height * 0.4);
					grad.addColorStop(0, 'rgba(223, 242, 90, 0)');
					grad.addColorStop(0.5, 'rgba(223, 242, 90, 0.22)');
					grad.addColorStop(1, 'rgba(255, 193, 77, 0)');
					ctx.fillStyle = grad;
					ctx.fillRect(0, 0, width, height);

					ctx.strokeStyle = 'rgba(223, 242, 90, 0.28)';
					ctx.lineWidth = 2.5;
					for (let line = 0; line < 5; line += 1) {
						const ly = height * (0.22 + line * 0.14);
						const lx = ((elapsed * (0.9 + line * 0.18)) % (width + 400)) - 200;
						ctx.beginPath();
						ctx.moveTo(lx, ly);
						ctx.lineTo(lx + 180, ly);
						ctx.stroke();
					}
				} else if (payload.kind === 'streak') {
					// Rising thermal glow + upward heat ribbons
					const heatGrad = ctx.createLinearGradient(0, height, 0, height * 0.18);
					heatGrad.addColorStop(0, 'rgba(255, 77, 28, 0.38)');
					heatGrad.addColorStop(0.5, 'rgba(255, 193, 77, 0.14)');
					heatGrad.addColorStop(1, 'rgba(255, 77, 28, 0)');
					ctx.fillStyle = heatGrad;
					ctx.fillRect(0, 0, width, height);

					// Continuously feed rising flame embers
					if (elapsed < durationMs * 0.72) {
						for (let e = 0; e < 3; e += 1) {
							sparks.push({
								x: width * (0.12 + Math.random() * 0.76),
								y: height + 10,
								vx: (Math.random() - 0.5) * 2.2,
								vy: -(6 + Math.random() * 8),
								size: 3.5 + Math.random() * 5.5,
								color: colors[Math.floor(Math.random() * colors.length)],
								life: 0,
								maxLife: 45 + Math.random() * 35,
								gravity: -0.18,
								shape: 'dot',
								rot: 0,
								vr: 0
							});
						}
					}
				} else if (payload.kind === 'lead-change') {
					// Overhead golden throne spotlight locking onto center
					const spotGrad = ctx.createLinearGradient(cx, 0, cx, height * 0.9);
					spotGrad.addColorStop(0, 'rgba(255, 210, 96, 0.36)');
					spotGrad.addColorStop(0.65, 'rgba(255, 193, 77, 0.12)');
					spotGrad.addColorStop(1, 'rgba(255, 193, 77, 0)');
					ctx.fillStyle = spotGrad;
					ctx.beginPath();
					ctx.moveTo(cx - width * 0.08, 0);
					ctx.lineTo(cx + width * 0.08, 0);
					ctx.lineTo(cx + width * 0.34, height);
					ctx.lineTo(cx - width * 0.34, height);
					ctx.closePath();
					ctx.fill();
				} else {
					// Sweeping broadcast studio spotlight cones from bottom corners
					const beamAngleL = -0.75 + Math.sin(elapsed * 0.0028) * 0.38;
					const beamAngleR = Math.PI + 0.75 - Math.sin(elapsed * 0.0025 + 1.1) * 0.38;
					const beamLen = Math.hypot(width, height);
					const drawBeam = (ox: number, oy: number, angle: number, color: string) => {
						ctx.save();
						ctx.translate(ox, oy);
						ctx.rotate(angle);
						const grad = ctx.createLinearGradient(0, 0, beamLen, 0);
						grad.addColorStop(0, color);
						grad.addColorStop(1, 'rgba(0,0,0,0)');
						ctx.fillStyle = grad;
						ctx.beginPath();
						ctx.moveTo(0, 0);
						ctx.lineTo(beamLen, -170);
						ctx.lineTo(beamLen, 170);
						ctx.closePath();
						ctx.fill();
						ctx.restore();
					};
					drawBeam(width * 0.05, height * 1.05, beamAngleL, 'rgba(223, 242, 90, 0.19)');
					drawBeam(width * 0.95, height * 1.05, beamAngleR, 'rgba(255, 193, 77, 0.2)');
				}

				// 2. Rotating kinetic sunburst rays behind center hero (skip on quick round-intro)
				if (payload.kind !== 'round-intro') {
					ctx.save();
					ctx.translate(cx, cy);
					ctx.rotate(elapsed * (payload.kind === 'streak' ? 0.0014 : 0.0009));
					const rayCount = payload.kind === 'lead-change' ? 16 : 14;
					for (let r = 0; r < rayCount; r += 1) {
						const a0 = (r / rayCount) * Math.PI * 2;
						const a1 = a0 + Math.PI / (rayCount * 1.9);
						ctx.fillStyle =
							payload.kind === 'streak'
								? r % 2 === 0
									? 'rgba(255, 77, 28, 0.1)'
									: 'rgba(255, 193, 77, 0.07)'
								: payload.kind === 'lead-change' || payload.kind === 'finale'
									? r % 2 === 0
										? 'rgba(255, 193, 77, 0.1)'
										: 'rgba(255, 243, 196, 0.06)'
									: r % 2 === 0
										? 'rgba(223, 242, 90, 0.08)'
										: 'rgba(255, 193, 77, 0.06)';
						ctx.beginPath();
						ctx.moveTo(0, 0);
						ctx.arc(0, 0, Math.max(width, height) * 0.72, a0, a1);
						ctx.closePath();
						ctx.fill();
					}
					ctx.restore();
				}

				// 3. Expanding shockwave rings
				const ringCount = payload.kind === 'round-intro' ? 1 : 2;
				for (let ring = 0; ring < ringCount; ring += 1) {
					const rp = (elapsed / (payload.kind === 'round-intro' ? 750 : 900) + ring * 0.5) % 1;
					ctx.strokeStyle =
						payload.kind === 'finale' || payload.kind === 'lead-change'
							? `rgba(255, 193, 77, ${(1 - rp) * 0.58})`
							: payload.kind === 'streak'
								? `rgba(255, 77, 28, ${(1 - rp) * 0.58})`
								: `rgba(223, 242, 90, ${(1 - rp) * 0.48})`;
					ctx.lineWidth = Math.max(1.5, 7 * (1 - rp));
					ctx.beginPath();
					ctx.arc(cx, cy, 40 + rp * Math.min(width, height) * 0.52, 0, Math.PI * 2);
					ctx.stroke();
				}

				// 4. Lightning arcs for 2X Finale
				if (payload.kind === 'finale' && elapsed < durationMs * 0.78 && Math.random() < 0.35) {
					drawLightning(0, height * (0.2 + Math.random() * 0.6), cx, cy, 0.75);
					drawLightning(width, height * (0.2 + Math.random() * 0.6), cx, cy, 0.75);
				}

				// 5. Secondary staggered waves tailored to kind
				if (!waveOneFired && elapsed > 420) {
					waveOneFired = true;
					if (payload.kind === 'sweep') {
						spawnSideVolley(true, 26);
						spawnSideVolley(false, 26);
					}
				}
				if (!waveTwoFired && elapsed > 820) {
					waveTwoFired = true;
					if (payload.kind === 'podium') {
						spawnBurst(width * 0.22, height * 0.28, 38, 11, 'diamond', 0.22);
						spawnBurst(width * 0.78, height * 0.28, 38, 11, 'diamond', 0.22);
						spawnBurst(cx, height * 0.22, 44, 12, 'ribbon', 0.2);
					} else if (payload.kind === 'lead-change') {
						spawnBurst(cx, cy * 0.68, 42, 11, 'diamond', 0.14);
					} else if (payload.kind === 'sweep') {
						spawnBurst(cx, cy * 0.72, 44, 11.5, 'ribbon', 0.2);
					}
				}

				// 6. Embers / diamonds / ribbons particles
				for (let i = sparks.length - 1; i >= 0; i -= 1) {
					const s = sparks[i];
					s.life += 1;
					s.x += s.vx;
					s.y += s.vy;
					s.vy += s.gravity;
					s.vx *= 0.985;
					s.rot += s.vr;
					const alpha = Math.max(0, 1 - s.life / s.maxLife);
					if (alpha <= 0) {
						sparks.splice(i, 1);
						continue;
					}
					ctx.save();
					ctx.fillStyle = s.color;
					ctx.globalAlpha = alpha * fadeOut;
					const rad = s.size * (0.4 + alpha * 0.6);
					if (s.shape === 'diamond') {
						ctx.translate(s.x, s.y);
						ctx.rotate(s.rot);
						ctx.beginPath();
						ctx.moveTo(0, -rad * 1.25);
						ctx.lineTo(rad * 0.85, 0);
						ctx.lineTo(0, rad * 1.25);
						ctx.lineTo(-rad * 0.85, 0);
						ctx.closePath();
						ctx.fill();
					} else if (s.shape === 'ribbon') {
						ctx.translate(s.x, s.y);
						ctx.rotate(s.rot);
						ctx.fillRect(-rad * 1.1, -rad * 0.45, rad * 2.2, rad * 0.9);
					} else {
						ctx.beginPath();
						ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
						ctx.fill();
					}
					ctx.restore();
				}

				ctx.restore();

				if (elapsed < durationMs) {
					rafId = requestAnimationFrame(render);
				}
			};

			rafId = requestAnimationFrame(render);
			return () => {
				clearTimeout(endTimer);
				cancelAnimationFrame(rafId);
			};
		};
	}
</script>

{#if cutscene}
	{#key cutscene.nonce}
		<div
			role="presentation"
			class="fixed inset-0 z-45 grid place-items-center overflow-hidden backdrop-blur-xs {cutscene.kind ===
			'round-intro'
				? 'cutscene-wipe bg-ink/74'
				: 'cutscene-shell bg-ink/84'}"
			style="--cut-dur: {resolvedDurationMs}ms;"
			onclick={onDone}
		>
			{#if cutscene.kind === 'finale'}
				<div aria-hidden="true" class="finale-vignette pointer-events-none absolute inset-0"></div>
			{/if}

			<canvas
				{@attach canvasFx(cutscene, resolvedDurationMs, theme.colors)}
				aria-hidden="true"
				class="pointer-events-none absolute inset-0 h-full w-full"
			></canvas>

			<div class="relative z-10 flex max-w-5xl flex-col items-center gap-4 px-6 text-center">
				<span
					class="kicker-slam rounded-full border-2 px-5 py-1 text-sm font-black tracking-[0.38em] uppercase shadow-xl md:text-base {theme.ringClass} {theme.accentText}"
				>
					{resolvedKicker}
				</span>

				{#if podiumTrio}
					<div class="mt-1 flex items-end justify-center gap-4 md:gap-7">
						{#each podiumTrio as slot (slot.player.id)}
							<div
								class="cast-fly flex flex-col items-center gap-1.5 {slot.rank === 1
									? '-translate-y-3'
									: ''}"
								style="animation-delay: {slot.rank === 1 ? 180 : slot.rank === 2 ? 90 : 30}ms;"
							>
								{#if slot.rank === 1}
									<span
										aria-hidden="true"
										class="crown-drop -mb-2 text-5xl leading-none select-none md:text-6xl"
									>
										👑
									</span>
								{/if}
								<div
									class="rounded-full border-4 p-1 shadow-2xl {slot.rank === 1
										? 'border-gold bg-gold/20'
										: slot.rank === 2
											? 'border-paper/65 bg-white/10'
											: 'border-gold/55 bg-gold/10'}"
								>
									<PlayerAvatar
										avatar={slot.player.avatar}
										avatarColor={slot.player.avatarColor}
										avatarUrl={slot.player.avatarUrl}
										name={slot.player.name}
										size={slot.rank === 1 ? 'xl' : 'lg'}
										ring={slot.rank === 1}
									/>
								</div>
								<span
									class="rounded-full px-2.5 py-0.5 text-xs font-black uppercase {slot.rank === 1
										? 'bg-gold text-ink'
										: 'bg-white/15 text-paper'}"
								>
									#{slot.rank} · {slot.player.name}
								</span>
							</div>
						{/each}
					</div>
				{:else if cutscene.featuredPlayer}
					<div class="hero-avatar relative mt-1 flex flex-col items-center">
						{#if cutscene.kind === 'podium' || cutscene.kind === 'lead-change'}
							<span
								aria-hidden="true"
								class="crown-drop -mb-2 text-5xl leading-none select-none md:text-6xl"
							>
								👑
							</span>
						{:else if cutscene.kind === 'streak'}
							<span
								aria-hidden="true"
								class="crown-drop -mb-2 text-5xl leading-none select-none md:text-6xl"
							>
								🔥
							</span>
						{/if}
						<div
							class="relative rounded-full border-4 p-1.5 shadow-2xl {cutscene.kind === 'streak'
								? 'streak-halo border-hot bg-hot/20'
								: cutscene.kind === 'lead-change'
									? 'throne-halo border-gold bg-gold/20'
									: 'border-lime/80'}"
						>
							<PlayerAvatar
								avatar={cutscene.featuredPlayer.avatar}
								avatarColor={cutscene.featuredPlayer.avatarColor}
								avatarUrl={cutscene.featuredPlayer.avatarUrl}
								name={cutscene.featuredPlayer.name}
								size="xl"
								ring
							/>
						</div>
					</div>
				{:else if cutscene.castPlayers && cutscene.castPlayers.length > 0 && cutscene.kind !== 'round-intro'}
					<div class="flex flex-wrap items-center justify-center gap-3 md:gap-4">
						{#each cutscene.castPlayers.slice(0, 8) as player, idx (player.id)}
							<div
								class="cast-fly flex flex-col items-center gap-1"
								style="animation-delay: {idx * 65}ms;"
							>
								<PlayerAvatar
									avatar={player.avatar}
									avatarColor={player.avatarColor}
									avatarUrl={player.avatarUrl}
									name={player.name}
									size={cutscene.castPlayers.length > 5 ? 'md' : 'lg'}
									ring
								/>
								<span class="max-w-24 truncate font-sans text-xs font-black text-paper md:text-sm">
									{player.name}
								</span>
							</div>
						{/each}
					</div>
				{/if}

				<div class="relative flex items-center justify-center">
					{#if cutscene.kind === 'finale'}
						<span
							aria-hidden="true"
							class="finale-orbit-a pointer-events-none absolute -top-6 -left-14 hidden rounded-full border-2 border-gold bg-gold px-3.5 py-1 text-xl font-black text-ink shadow-xl md:inline-block"
						>
							2X
						</span>
						<span
							aria-hidden="true"
							class="finale-orbit-b pointer-events-none absolute -right-14 -bottom-5 hidden rounded-full border-2 border-lime bg-ink px-3.5 py-1 text-xl font-black text-lime shadow-xl md:inline-block"
						>
							2X
						</span>
					{/if}
					<h2
						class="{cutscene.kind === 'round-intro'
							? 'wipe-headline'
							: 'headline-slam'} text-[clamp(2.75rem,9vh,6.5rem)] leading-none font-black tracking-tight uppercase drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)] {theme.accentText}"
					>
						{cutscene.headline}
					</h2>
				</div>

				{#if cutscene.kind === 'streak'}
					<div
						aria-hidden="true"
						class="h-2.5 w-64 overflow-hidden rounded-full border border-hot/50 bg-ink/80"
					>
						<div
							class="heat-meter-fill h-full rounded-full bg-linear-to-r from-gold via-hot to-lime"
						></div>
					</div>
				{/if}

				{#if cutscene.subline}
					<p
						class="subline-rise max-w-2xl font-sans text-[clamp(1.2rem,3vh,2.25rem)] font-extrabold text-paper"
					>
						{cutscene.subline}
					</p>
				{/if}
			</div>
		</div>
	{/key}
{/if}

<style>
	.cutscene-shell {
		animation: shell-in-out var(--cut-dur, 2400ms) ease-in-out forwards;
	}

	.cutscene-wipe {
		animation: wipe-shell var(--cut-dur, 1550ms) cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	.finale-vignette {
		background: radial-gradient(
			ellipse at center,
			rgba(255, 193, 77, 0) 42%,
			rgba(255, 193, 77, 0.28) 82%,
			rgba(255, 77, 28, 0.35) 100%
		);
		animation: vignette-pulse 1.1s ease-in-out infinite alternate;
	}

	.finale-orbit-a {
		animation: orbit-a 1.8s ease-in-out infinite alternate;
	}

	.finale-orbit-b {
		animation: orbit-b 1.8s ease-in-out infinite alternate;
	}

	.streak-halo {
		box-shadow: 0 0 38px rgba(255, 77, 28, 0.65);
		animation: halo-heat 0.7s ease-in-out infinite alternate;
	}

	.throne-halo {
		box-shadow: 0 0 42px rgba(255, 193, 77, 0.7);
		animation: halo-gold 0.8s ease-in-out infinite alternate;
	}

	.heat-meter-fill {
		animation: heat-fill 0.75s cubic-bezier(0.18, 1.35, 0.35, 1) 0.18s both;
		transform-origin: left center;
	}

	.kicker-slam {
		animation: kicker-pop 0.42s cubic-bezier(0.16, 1.5, 0.35, 1) both;
	}

	.hero-avatar {
		animation: hero-zoom 0.62s cubic-bezier(0.16, 1.55, 0.3, 1) 0.08s both;
	}

	.crown-drop {
		animation: crown-slam 0.58s cubic-bezier(0.2, 1.6, 0.35, 1) 0.24s both;
	}

	.cast-fly {
		animation: cast-in 0.52s cubic-bezier(0.16, 1.45, 0.32, 1) both;
	}

	.headline-slam {
		animation: title-zoom 0.52s cubic-bezier(0.14, 1.5, 0.32, 1) 0.12s both;
	}

	.wipe-headline {
		animation: title-wipe 0.45s cubic-bezier(0.16, 1.3, 0.32, 1) 0.08s both;
	}

	.subline-rise {
		animation: sub-up 0.45s ease-out 0.22s both;
	}

	@keyframes shell-in-out {
		0% {
			opacity: 0;
		}
		10% {
			opacity: 1;
		}
		85% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}

	@keyframes wipe-shell {
		0% {
			opacity: 0;
			clip-path: inset(0 100% 0 0);
		}
		16% {
			opacity: 1;
			clip-path: inset(0 0 0 0);
		}
		82% {
			opacity: 1;
			clip-path: inset(0 0 0 0);
		}
		100% {
			opacity: 0;
			clip-path: inset(0 0 0 100%);
		}
	}

	@keyframes vignette-pulse {
		from {
			opacity: 0.72;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes orbit-a {
		0% {
			transform: translate(0, 0) rotate(-10deg) scale(0.95);
		}
		100% {
			transform: translate(16px, -14px) rotate(10deg) scale(1.14);
		}
	}

	@keyframes orbit-b {
		0% {
			transform: translate(0, 0) rotate(10deg) scale(0.95);
		}
		100% {
			transform: translate(-16px, 14px) rotate(-10deg) scale(1.14);
		}
	}

	@keyframes halo-heat {
		from {
			transform: scale(1);
			box-shadow: 0 0 28px rgba(255, 77, 28, 0.55);
		}
		to {
			transform: scale(1.05);
			box-shadow: 0 0 54px rgba(255, 193, 77, 0.85);
		}
	}

	@keyframes halo-gold {
		from {
			transform: scale(1);
			box-shadow: 0 0 28px rgba(255, 193, 77, 0.55);
		}
		to {
			transform: scale(1.05);
			box-shadow: 0 0 56px rgba(255, 224, 138, 0.9);
		}
	}

	@keyframes heat-fill {
		0% {
			transform: scaleX(0.08);
		}
		100% {
			transform: scaleX(1);
		}
	}

	@keyframes kicker-pop {
		0% {
			opacity: 0;
			transform: translateY(-28px) scale(0.7);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes hero-zoom {
		0% {
			opacity: 0;
			transform: scale(0.25) rotate(-14deg);
		}
		65% {
			opacity: 1;
			transform: scale(1.14) rotate(4deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) rotate(0deg);
		}
	}

	@keyframes crown-slam {
		0% {
			opacity: 0;
			transform: translateY(-48px) scale(1.5) rotate(-18deg);
		}
		70% {
			opacity: 1;
			transform: translateY(4px) scale(0.92) rotate(6deg);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1) rotate(0deg);
		}
	}

	@keyframes cast-in {
		0% {
			opacity: 0;
			transform: translateY(45px) scale(0.45) rotate(-8deg);
		}
		70% {
			opacity: 1;
			transform: translateY(-8px) scale(1.1) rotate(2deg);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1) rotate(0deg);
		}
	}

	@keyframes title-zoom {
		0% {
			opacity: 0;
			transform: scale(2.1) skewX(-6deg);
		}
		65% {
			opacity: 1;
			transform: scale(0.95) skewX(1deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) skewX(0deg);
		}
	}

	@keyframes title-wipe {
		0% {
			opacity: 0;
			transform: translateX(-64px) skewX(-8deg);
		}
		70% {
			opacity: 1;
			transform: translateX(8px) skewX(2deg);
		}
		100% {
			opacity: 1;
			transform: translateX(0) skewX(0deg);
		}
	}

	@keyframes sub-up {
		0% {
			opacity: 0;
			transform: translateY(20px);
		}
		100% {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cutscene-shell,
		.cutscene-wipe,
		.finale-vignette,
		.finale-orbit-a,
		.finale-orbit-b,
		.streak-halo,
		.throne-halo,
		.heat-meter-fill,
		.kicker-slam,
		.hero-avatar,
		.crown-drop,
		.cast-fly,
		.headline-slam,
		.wipe-headline,
		.subline-rise {
			animation: none;
		}
	}
</style>
