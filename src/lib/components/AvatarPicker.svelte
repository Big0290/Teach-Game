<script lang="ts">
	import { AVATAR_COLORS, AVATARS } from '#lib/game/types.ts';
	import { getClientKey } from '#lib/room/client.svelte.ts';
	import PlayerAvatar from './PlayerAvatar.svelte';

	type Tab = 'presets' | 'draw' | 'selfie' | 'ai';
	type StyleId =
		'auto' | 'comic' | 'mascot' | 'retro' | 'clay' | 'pixel' | 'watercolor' | 'origami';
	type Stroke = { color: string; width: number; points: { x: number; y: number }[] };

	let {
		roomCode = '',
		playerToken = null,
		avatar = '🦊',
		avatarColor = '#dff25a',
		avatarDataUrl = undefined,
		existingAvatarUrl = null,
		onChange
	}: {
		roomCode?: string;
		playerToken?: string | null;
		avatar?: string;
		avatarColor?: string;
		avatarDataUrl?: string | null | undefined;
		existingAvatarUrl?: string | null;
		onChange: (next: {
			avatar: string;
			avatarColor: string;
			avatarDataUrl?: string | null;
		}) => void;
	} = $props();

	let tab = $state<Tab>('presets');
	let canvasEl: HTMLCanvasElement | null = null;
	let strokes = $state<Stroke[]>([]);
	let drawing = false;
	let activePointerId: number | null = null;
	let activeStroke: Stroke | null = null;
	let brushColor = $state('#140e09');
	let brushWidth = $state(10);

	let aiPrompt = $state('');
	let stylizeStyle = $state<StyleId>('auto');
	let lastGeneratedStyle = $state<string>('');
	let lastSurpriseIndex = -1;
	let aiBusy = $state(false);
	let aiError = $state('');
	let aiRemaining = $state<number | null>(null);
	let aiConfigured = $state<boolean | null>(null);
	let lastCheckedRoom = '';

	const DOT_MOVE_THRESHOLD = 2.5;
	const INK_COLORS = ['#140e09', '#ff4d1c', '#dff25a', '#38bdf8', '#a78bfa', '#f6f1e6'] as const;
	const BRUSH_SIZES = [
		{ size: 6, label: 'Dot' },
		{ size: 10, label: 'Med' },
		{ size: 18, label: 'Bold' }
	] as const;

	const STYLE_OPTIONS: readonly { id: StyleId; label: string }[] = [
		{ id: 'auto', label: 'Auto Mix' },
		{ id: 'comic', label: 'Comic' },
		{ id: 'mascot', label: '3D Toy' },
		{ id: 'clay', label: 'Clay' },
		{ id: 'pixel', label: 'Pixel' },
		{ id: 'watercolor', label: 'Water' },
		{ id: 'origami', label: 'Paper' },
		{ id: 'retro', label: 'Retro' }
	];

	const SURPRISE_PROMPTS = [
		'Hockey beaver wearing a red tuque',
		'Royal poutine knight holding a golden fork',
		'Disco moose under glowing northern lights',
		'Chef raccoon proudly holding a croissant',
		'Skateboarding snowy owl in a cozy scarf',
		'Jazz-playing polar bear with a brass trumpet',
		'Astronaut red fox floating past crescent moons',
		'Surfing narwhal riding a bright wave',
		'Pirate frog captain with a tiny wooden map',
		'Firefighter husky puppy in a yellow helmet'
	] as const;

	function pickSurprisePrompt(): string {
		let idx = Math.floor(Math.random() * SURPRISE_PROMPTS.length);
		if (idx === lastSurpriseIndex) idx = (idx + 1) % SURPRISE_PROMPTS.length;
		lastSurpriseIndex = idx;
		return SURPRISE_PROMPTS[idx];
	}

	const previewUrl = $derived(
		avatarDataUrl === null ? null : (avatarDataUrl ?? existingAvatarUrl ?? null)
	);

	async function checkAiRoom(code: string) {
		const normalized = code.trim().toUpperCase();
		if (normalized.length !== 4) {
			aiConfigured = null;
			return;
		}
		if (normalized === lastCheckedRoom && aiConfigured !== null) return;
		lastCheckedRoom = normalized;
		try {
			const res = await fetch(`/api/rooms/${normalized}/avatar/ai`);
			if (!res.ok) {
				aiConfigured = false;
				return;
			}
			const data = (await res.json()) as { configured?: boolean };
			aiConfigured = Boolean(data.configured);
		} catch {
			aiConfigured = false;
		}
	}

	function emit(patch: { avatar?: string; avatarColor?: string; avatarDataUrl?: string | null }) {
		onChange({
			avatar: patch.avatar ?? avatar,
			avatarColor: patch.avatarColor ?? avatarColor,
			avatarDataUrl: 'avatarDataUrl' in patch ? patch.avatarDataUrl : avatarDataUrl
		});
	}

	async function compressDataUrl(src: string, size = 160): Promise<string> {
		return new Promise((resolveUrl, reject) => {
			const img = new Image();
			img.onload = () => {
				const canvas = document.createElement('canvas');
				canvas.width = size;
				canvas.height = size;
				const ctx = canvas.getContext('2d');
				if (!ctx) {
					reject(new Error('Canvas unavailable'));
					return;
				}
				const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
				const sx = Math.max(0, ((img.naturalWidth || img.width) - minSide) / 2);
				const sy = Math.max(0, ((img.naturalHeight || img.height) - minSide) / 2);
				ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
				const webp = canvas.toDataURL('image/webp', 0.82);
				if (webp.startsWith('data:image/webp') && webp.length < 110_000) {
					resolveUrl(webp);
					return;
				}
				resolveUrl(canvas.toDataURL('image/jpeg', 0.82));
			};
			img.onerror = () => reject(new Error('Could not decode image.'));
			img.src = src;
		});
	}

	function isDotStroke(stroke: Stroke): boolean {
		if (stroke.points.length <= 1) return true;
		const first = stroke.points[0];
		for (let i = 1; i < stroke.points.length; i += 1) {
			if (Math.hypot(stroke.points[i].x - first.x, stroke.points[i].y - first.y) >= 1.5) {
				return false;
			}
		}
		return true;
	}

	function repaintCanvas(list: Stroke[] = strokes) {
		const canvas = canvasEl;
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.fillStyle = avatarColor;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		for (const stroke of list) {
			if (stroke.points.length === 0) continue;
			ctx.strokeStyle = stroke.color;
			ctx.fillStyle = stroke.color;
			ctx.lineWidth = stroke.width;
			if (isDotStroke(stroke)) {
				ctx.beginPath();
				ctx.arc(
					stroke.points[0].x,
					stroke.points[0].y,
					Math.max(2, stroke.width / 2),
					0,
					Math.PI * 2
				);
				ctx.fill();
				continue;
			}
			ctx.beginPath();
			ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
			for (let i = 1; i < stroke.points.length; i += 1) {
				ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
			}
			ctx.stroke();
		}
	}

	function exportCanvas() {
		const canvas = canvasEl;
		if (!canvas || strokes.length === 0) return;
		const out = document.createElement('canvas');
		out.width = 160;
		out.height = 160;
		const ctx = out.getContext('2d');
		if (!ctx) return;
		ctx.drawImage(canvas, 0, 0, 160, 160);
		const webp = out.toDataURL('image/webp', 0.86);
		if (webp.startsWith('data:image/webp') && webp.length < 110_000) {
			emit({ avatarDataUrl: webp });
			return;
		}
		emit({ avatarDataUrl: out.toDataURL('image/jpeg', 0.84) });
	}

	function canvasPoint(event: PointerEvent): { x: number; y: number } | null {
		const canvas = canvasEl;
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return null;
		return {
			x: Math.max(
				0,
				Math.min(canvas.width, ((event.clientX - rect.left) / rect.width) * canvas.width)
			),
			y: Math.max(
				0,
				Math.min(canvas.height, ((event.clientY - rect.top) / rect.height) * canvas.height)
			)
		};
	}

	function onPointerDown(event: PointerEvent) {
		if (!event.isPrimary) return;
		event.preventDefault();
		const pt = canvasPoint(event);
		if (!pt || !canvasEl) return;
		activePointerId = event.pointerId;
		try {
			canvasEl.setPointerCapture(event.pointerId);
		} catch {
			// Some mobile browsers throw if pointer capture is unavailable.
		}
		drawing = true;
		activeStroke = { color: brushColor, width: brushWidth, points: [pt] };
		strokes = [...strokes, activeStroke];
		repaintCanvas();
	}

	function onPointerMove(event: PointerEvent) {
		if (!drawing || !activeStroke || event.pointerId !== activePointerId) return;
		event.preventDefault();
		const pt = canvasPoint(event);
		if (!pt) return;
		const last = activeStroke.points[activeStroke.points.length - 1];
		if (Math.hypot(pt.x - last.x, pt.y - last.y) < DOT_MOVE_THRESHOLD) return;
		activeStroke.points.push(pt);
		repaintCanvas();
	}

	function finishStroke(event?: PointerEvent) {
		if (!drawing) return;
		if (event && activePointerId !== null && event.pointerId !== activePointerId) return;
		drawing = false;
		activeStroke = null;
		activePointerId = null;
		exportCanvas();
	}

	function undoStroke() {
		if (strokes.length === 0) return;
		strokes = strokes.slice(0, -1);
		repaintCanvas();
		if (strokes.length === 0) emit({ avatarDataUrl: null });
		else exportCanvas();
	}

	function clearCanvas() {
		strokes = [];
		repaintCanvas();
		emit({ avatarDataUrl: null });
	}

	async function handleSelfieFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		aiError = '';
		try {
			const reader = new FileReader();
			const raw = await new Promise<string>((resolveFile, reject) => {
				reader.onload = () => resolveFile(typeof reader.result === 'string' ? reader.result : '');
				reader.onerror = () => reject(new Error('Could not read photo.'));
				reader.readAsDataURL(file);
			});
			const compact = await compressDataUrl(raw, 160);
			emit({ avatarDataUrl: compact });
		} catch (err) {
			aiError = err instanceof Error ? err.message : 'Could not process photo.';
		} finally {
			input.value = '';
		}
	}

	async function runAiAvatar(mode: 'generate' | 'cartoonize' | 'glowup') {
		const code = roomCode.trim().toUpperCase();
		if (code.length !== 4) {
			aiError = 'Enter the 4-letter Room code above first to use AI avatars.';
			return;
		}
		if (mode === 'generate' && !aiPrompt.trim()) {
			aiPrompt = pickSurprisePrompt();
		}
		if ((mode === 'cartoonize' || mode === 'glowup') && !avatarDataUrl) {
			aiError =
				mode === 'cartoonize'
					? 'Take or pick a selfie first.'
					: 'Sketch something on the pad first.';
			return;
		}
		aiBusy = true;
		aiError = '';
		try {
			const res = await fetch(`/api/rooms/${code}/avatar/ai`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode,
					prompt: aiPrompt.trim(),
					imageDataUrl: avatarDataUrl ?? undefined,
					style: stylizeStyle,
					avoidStyle: lastGeneratedStyle || undefined,
					playerToken: playerToken ?? undefined,
					clientKey: getClientKey()
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				dataUrl?: string;
				style?: string;
				remaining?: number;
				error?: string;
			};
			if (typeof data.remaining === 'number') aiRemaining = data.remaining;
			if (!res.ok || !data.dataUrl) {
				aiError = data.error || `AI avatar failed (HTTP ${res.status}).`;
				return;
			}
			if (data.style) lastGeneratedStyle = data.style;
			const compact = await compressDataUrl(data.dataUrl, 160);
			emit({ avatarDataUrl: compact });
		} catch {
			aiError = 'Network error generating AI avatar.';
		} finally {
			aiBusy = false;
		}
	}

	function attachCanvas(node: HTMLCanvasElement) {
		canvasEl = node;
		repaintCanvas();
		return () => {
			if (canvasEl === node) canvasEl = null;
		};
	}

	function selectTab(next: Tab) {
		tab = next;
		aiError = '';
		if (next !== 'presets') void checkAiRoom(roomCode);
	}

	function setBgColor(color: string) {
		emit({ avatarColor: color });
		if (tab === 'draw') {
			queueMicrotask(() => {
				repaintCanvas();
				if (strokes.length > 0) exportCanvas();
			});
		}
	}
</script>

{#snippet stylePicker()}
	<div class="grid grid-cols-4 gap-1">
		{#each STYLE_OPTIONS as s (s.id)}
			<button
				type="button"
				aria-pressed={stylizeStyle === s.id}
				disabled={aiBusy}
				class="rounded-xl py-2 text-[11px] font-black transition {stylizeStyle === s.id
					? 'bg-lime text-ink'
					: 'bg-white/10 text-paper/80 hover:bg-white/15'}"
				onclick={() => (stylizeStyle = s.id)}
			>
				{s.label}
			</button>
		{/each}
	</div>
	{#if lastGeneratedStyle}
		<p class="font-sans text-[11px] font-semibold text-paper/65">
			Last style used: <span class="text-lime uppercase">{lastGeneratedStyle}</span>
		</p>
	{/if}
{/snippet}

<div class="grid gap-3 rounded-3xl border border-white/15 bg-white/5 p-3.5">
	<div class="flex items-center gap-3">
		<PlayerAvatar {avatar} {avatarColor} avatarUrl={previewUrl} name="Preview" size="lg" ring />
		<div class="min-w-0 flex-1">
			<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">Your Avatar</p>
			<p class="mt-0.5 font-sans text-xs text-paper/75">
				{previewUrl
					? 'Custom portrait active'
					: 'Pick a preset, sketch, snap a selfie, or generate with AI'}
			</p>
			{#if previewUrl}
				<button
					type="button"
					class="mt-1 text-xs font-bold text-gold underline"
					onclick={() => emit({ avatarDataUrl: null })}
				>
					Use preset icon instead
				</button>
			{/if}
		</div>
	</div>

	<div class="grid grid-cols-4 gap-1.5 rounded-2xl bg-ink/70 p-1">
		{#each [{ id: 'presets', label: 'Presets' }, { id: 'draw', label: 'Draw' }, { id: 'selfie', label: 'Selfie' }, { id: 'ai', label: 'AI Magic' }] as item (item.id)}
			<button
				type="button"
				aria-pressed={tab === item.id}
				class="rounded-xl py-2 text-xs font-black uppercase transition {tab === item.id
					? 'bg-lime text-ink'
					: 'text-paper/75 hover:bg-white/10'}"
				onclick={() => selectTab(item.id as Tab)}
			>
				{item.label}
			</button>
		{/each}
	</div>

	{#if tab === 'presets'}
		<div class="grid grid-cols-4 gap-2 sm:grid-cols-8">
			{#each AVATARS as item (item)}
				<button
					type="button"
					aria-pressed={!previewUrl && avatar === item}
					class="relative rounded-2xl border-3 py-2.5 text-2xl transition active:scale-95 {!previewUrl &&
					avatar === item
						? 'border-ink bg-lime shadow-[0_0_0_2px_#dff25a]'
						: 'border-transparent bg-white/10 opacity-80'}"
					onclick={() => emit({ avatar: item, avatarDataUrl: null })}
				>
					{item}
				</button>
			{/each}
		</div>
		<div class="flex flex-wrap items-center gap-2 pt-1">
			<span class="text-[11px] font-black tracking-widest text-paper/65 uppercase">Color</span>
			{#each AVATAR_COLORS as color (color)}
				<button
					type="button"
					aria-label="Avatar color {color}"
					aria-pressed={avatarColor === color}
					class="h-7 w-7 rounded-full border-2 transition active:scale-90 {avatarColor === color
						? 'scale-110 border-white ring-2 ring-lime'
						: 'border-ink/60'}"
					style="background-color: {color};"
					onclick={() => setBgColor(color)}
				></button>
			{/each}
		</div>
	{:else if tab === 'draw'}
		<div class="grid gap-2.5">
			<div class="flex justify-center">
				<canvas
					{@attach attachCanvas}
					width="240"
					height="240"
					class="h-52 w-52 cursor-crosshair touch-none rounded-3xl border-4 border-lime/60 shadow-lg select-none"
					onpointerdown={onPointerDown}
					onpointermove={onPointerMove}
					onpointerup={finishStroke}
					onpointercancel={finishStroke}
					onlostpointercapture={finishStroke}
				></canvas>
			</div>
			<p class="text-center font-sans text-[11px] text-paper/60">
				Tap to place dots or drag to sketch
			</p>

			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-1.5">
					{#each INK_COLORS as ink (ink)}
						<button
							type="button"
							aria-label="Ink {ink}"
							class="h-7 w-7 rounded-full border-2 {brushColor === ink
								? 'scale-110 border-lime'
								: 'border-white/30'}"
							style="background-color: {ink};"
							onclick={() => (brushColor = ink)}
						></button>
					{/each}
				</div>
				<div class="flex items-center gap-1.5">
					{#each BRUSH_SIZES as brush (brush.size)}
						<button
							type="button"
							aria-pressed={brushWidth === brush.size}
							class="rounded-xl px-2.5 py-1.5 text-xs font-black {brushWidth === brush.size
								? 'bg-lime text-ink'
								: 'bg-white/10 text-paper/80'}"
							onclick={() => (brushWidth = brush.size)}
						>
							{brush.label}
						</button>
					{/each}
					<button
						type="button"
						class="rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-black disabled:opacity-40"
						disabled={strokes.length === 0}
						onclick={undoStroke}
					>
						Undo
					</button>
					<button
						type="button"
						class="rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-black disabled:opacity-40"
						disabled={strokes.length === 0}
						onclick={clearCanvas}
					>
						Clear
					</button>
				</div>
			</div>

			{#if aiConfigured !== false}
				<div class="grid gap-2">
					{@render stylePicker()}
					<button
						type="button"
						disabled={aiBusy || !avatarDataUrl}
						class="rounded-2xl border border-lime/50 bg-lime/15 px-4 py-3 text-sm font-black text-lime uppercase transition active:scale-[0.98] disabled:opacity-40"
						onclick={() => void runAiAvatar('glowup')}
					>
						{aiBusy
							? 'Polishing doodle with AI...'
							: `AI Glow-Up My Sketch${aiRemaining !== null ? ` (${aiRemaining} left)` : ''}`}
					</button>
				</div>
			{/if}
		</div>
	{:else if tab === 'selfie'}
		<div class="grid gap-3">
			<label
				class="block cursor-pointer rounded-2xl border-2 border-dashed border-lime/50 bg-white/10 px-4 py-5 text-center transition active:scale-[0.98]"
			>
				<span class="block text-lg font-black text-lime uppercase">
					{previewUrl ? 'Retake / Choose Photo' : 'Take Selfie or Pick Photo'}
				</span>
				<span class="mt-1 block font-sans text-xs text-paper/70">
					Cropped automatically to a circular TV portrait
				</span>
				<input
					type="file"
					accept="image/*"
					capture="user"
					class="sr-only"
					onchange={(event) => void handleSelfieFile(event)}
				/>
			</label>

			{#if avatarDataUrl && aiConfigured !== false}
				<div class="grid gap-2 rounded-2xl bg-ink/60 p-3">
					<p class="text-[11px] font-black tracking-widest text-gold uppercase">
						Optional AI Stylize
					</p>
					{@render stylePicker()}
					<button
						type="button"
						disabled={aiBusy}
						class="rounded-xl bg-lime py-3 text-sm font-black text-ink uppercase transition active:scale-[0.98] disabled:opacity-40"
						onclick={() => void runAiAvatar('cartoonize')}
					>
						{aiBusy
							? 'Cartoonizing selfie...'
							: `Cartoonize with AI${aiRemaining !== null ? ` (${aiRemaining} left)` : ''}`}
					</button>
				</div>
			{/if}
		</div>
	{:else}
		<div class="grid gap-2.5">
			{#if aiConfigured === false}
				<p class="rounded-2xl bg-white/10 px-3.5 py-3 font-sans text-xs text-gold">
					AI avatars need <code class="rounded bg-ink px-1">AI_API_KEY</code> on the server. Use Presets,
					Draw, or Selfie instead!
				</p>
			{:else}
				<input
					type="text"
					class="rounded-2xl bg-white/10 px-3.5 py-3 font-sans text-sm text-paper placeholder:text-paper/45 focus:ring-2 focus:ring-lime focus:outline-none"
					placeholder="Describe your vibe (e.g. hockey beaver in a red tuque)"
					maxlength="100"
					bind:value={aiPrompt}
					disabled={aiBusy}
				/>
				<div class="grid gap-1">
					<span class="text-[11px] font-black tracking-widest text-paper/65 uppercase">Style</span>
					{@render stylePicker()}
				</div>
				<div class="flex flex-wrap gap-1.5">
					{#each SURPRISE_PROMPTS.slice(0, 4) as idea (idea)}
						<button
							type="button"
							class="rounded-full bg-white/10 px-2.5 py-1 font-sans text-[11px] font-semibold text-paper/85 hover:bg-white/20"
							disabled={aiBusy}
							onclick={() => (aiPrompt = idea)}
						>
							{idea}
						</button>
					{/each}
				</div>
				<div class="flex gap-2">
					<button
						type="button"
						disabled={aiBusy}
						class="rounded-2xl bg-white/15 px-3.5 py-3 text-xs font-black uppercase transition active:scale-95 disabled:opacity-40"
						onclick={() => {
							aiPrompt = pickSurprisePrompt();
							void runAiAvatar('generate');
						}}
					>
						Surprise Me
					</button>
					<button
						type="button"
						disabled={aiBusy}
						class="flex-1 rounded-2xl bg-lime py-3 text-sm font-black text-ink uppercase transition active:scale-[0.98] disabled:opacity-40"
						onclick={() => void runAiAvatar('generate')}
					>
						{aiBusy
							? 'Creating avatar...'
							: `Generate${aiRemaining !== null ? ` (${aiRemaining} left)` : ''}`}
					</button>
				</div>
			{/if}
		</div>
	{/if}

	{#if aiError}
		<p class="rounded-xl bg-hot/20 px-3 py-2 font-sans text-xs font-bold text-hot">{aiError}</p>
	{/if}
</div>
