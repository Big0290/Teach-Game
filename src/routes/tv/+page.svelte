<script lang="ts">
	import { onMount } from 'svelte';
	import QRCode from 'qrcode';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import ConfettiBurst from '#lib/components/tv/ConfettiBurst.svelte';
	import Leaderboard from '#lib/components/tv/Leaderboard.svelte';
	import {
		armAudio,
		playSfx,
		preloadSfx,
		setAudioMix,
		speakFrench,
		speakHostLine,
		stopMusic,
		stopSpeech,
		syncMusic,
		type KaraokeWord
	} from '#lib/audio/stage.ts';
	import { roundSecondsFor } from '#lib/game/settings.ts';
	import type { GameMode, MusicTrack } from '#lib/game/types.ts';
	import {
		createTvRoom,
		readJson,
		roomAlive,
		RoomClient,
		TV_KEY,
		writeJson,
		type SavedTv
	} from '#lib/room/client.svelte.ts';
	import { WakeLockController } from '#lib/room/wake.ts';

	const client = new RoomClient();
	const wake = new WakeLockController();
	let saved = $state<SavedTv | null>(null);
	let armed = $state(false);
	let showPair = $state(false);
	let showMixer = $state(false);
	let roomOrigin = $state('');
	let playerQr = $state('');
	let pairQr = $state('');
	let copiedPair = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;
	let originNote = $state('');
	let bootError = $state('');
	let now = $state(Date.now());
	let karaokeWords = $state<KaraokeWord[]>([]);
	let activeWordIndex = $state(-1);
	let karaokeText = $state('');
	let heardSfx = 0;
	let heardSpeak = 0;
	let heardHostSpeak = 0;
	let lastUrgentSecond = -1;
	let lastPhaseKey = '';
	let speechEpoch = 0;
	let hostSpeechTimer: ReturnType<typeof setTimeout> | null = null;

	function modeLabel(mode: GameMode | null | undefined): string {
		if (mode === 'mix') return 'Soirée Mix';
		if (mode === 'phrase') return 'La Phrase';
		if (mode === 'bluff') return 'Le Bluff';
		if (mode === 'taboo') return 'Interdit';
		return 'Éclair';
	}

	const snap = $derived(client.snapshot);
	const pairUrl = $derived(
		roomOrigin && saved && snap?.pairCode
			? `${roomOrigin}/remote?room=${saved.code}&pair=${snap.pairCode}`
			: ''
	);
	const left = $derived(snap?.endsAt ? Math.max(0, Math.ceil((snap.endsAt - now) / 1000)) : null);
	const autoAdvanceLeft = $derived(
		snap?.autoAdvanceAt ? Math.max(0, Math.ceil((snap.autoAdvanceAt - now) / 1000)) : null
	);
	const leader = $derived(snap?.players.find((player) => player.id === snap.leaderId) ?? null);
	const clockSeconds = $derived.by(() => {
		if (!snap?.settings) return 15;
		if (snap.phase === 'bluff-vote') return snap.settings.voteSeconds;
		return roundSecondsFor(snap.roundMode, snap.settings);
	});
	const clockRatio = $derived(
		left === null ? 1 : Math.max(0, Math.min(1, left / Math.max(1, clockSeconds)))
	);
	const modeName = $derived(modeLabel(snap?.mode));
	const roundModeName = $derived(modeLabel(snap?.roundMode));
	const visibleOptionBreakdown = $derived(
		(snap?.reveal?.optionBreakdown ?? []).filter((item) => item.correct || item.pickers.length > 0)
	);
	const ranked = $derived([...(snap?.players ?? [])].sort((a, b) => b.score - a.score));
	const inActiveStage = $derived(
		Boolean(
			snap &&
			snap.phase !== 'lobby' &&
			snap.phase !== 'writing' &&
			snap.phase !== 'intro' &&
			snap.phase !== 'results'
		)
	);
	const podium = $derived.by(() => {
		const top = ranked.slice(0, 3);
		if (top.length < 2) return top.map((p, idx) => ({ player: p, rank: idx + 1 }));
		const arranged: { player: (typeof ranked)[number]; rank: number }[] = [];
		if (top[1]) arranged.push({ player: top[1], rank: 2 });
		if (top[0]) arranged.push({ player: top[0], rank: 1 });
		if (top[2]) arranged.push({ player: top[2], rank: 3 });
		return arranged;
	});

	function promptSizeClass(text: string | null | undefined): string {
		const len = (text ?? '').trim().length;
		if (len <= 18) return 'text-[clamp(2.25rem,6.5vh,5rem)] leading-[1.12]';
		if (len <= 38) return 'text-[clamp(1.85rem,5.2vh,4rem)] leading-[1.15]';
		return 'text-[clamp(1.5rem,4.2vh,3.25rem)] leading-[1.18]';
	}

	function revealSizeClass(text: string | null | undefined): string {
		const len = (text ?? '').trim().length;
		if (len <= 18) return 'text-[clamp(1.85rem,5.2vh,4rem)] leading-[1.12]';
		if (len <= 38) return 'text-[clamp(1.55rem,4.2vh,3.25rem)] leading-[1.15]';
		return 'text-[clamp(1.3rem,3.4vh,2.6rem)] leading-[1.18]';
	}

	function musicTrackForPhase(phase: string | undefined): MusicTrack | null {
		if (phase === 'lobby' || phase === 'writing' || phase === 'intro') return 'lobby';
		if (phase === 'results') return 'results';
		if (
			phase === 'question' ||
			phase === 'reveal' ||
			phase === 'bluff-write' ||
			phase === 'bluff-vote' ||
			phase === 'bluff-reveal' ||
			phase === 'taboo'
		) {
			return 'round';
		}
		return null;
	}

	function processSnapshot(current: NonNullable<typeof snap>) {
		if (showPair && current.claimed) {
			showPair = false;
		}
		if (current.endsAt !== null || current.autoAdvanceAt !== null) {
			now = Date.now();
		}
		if (!armed) return;

		if (current.settings) {
			setAudioMix({
				sfx: current.settings.sound ? current.settings.sfxVolume : 0,
				music: current.settings.sound ? current.settings.musicVolume : 0,
				voice: current.settings.sound ? current.settings.voiceVolume : 0
			});
		}

		const musicEnabled = Boolean(
			current.settings?.sound && current.settings?.music && (current.settings?.musicVolume ?? 0) > 0
		);
		syncMusic(musicTrackForPhase(current.phase), musicEnabled);

		const phaseKey = `${current.phase}:${current.round}:${current.roundMode}`;
		if (phaseKey !== lastPhaseKey) {
			lastPhaseKey = phaseKey;
			speechEpoch += 1;
			if (hostSpeechTimer) {
				clearTimeout(hostSpeechTimer);
				hostSpeechTimer = null;
			}
			karaokeWords = [];
			karaokeText = '';
			activeWordIndex = -1;
			lastUrgentSecond = -1;
			if (
				current.phase === 'question' ||
				current.phase === 'bluff-write' ||
				current.phase === 'bluff-vote' ||
				current.phase === 'taboo' ||
				current.phase === 'lobby' ||
				current.phase === 'writing'
			) {
				stopSpeech();
			}
		}

		if (current.sfxNonce !== heardSfx) {
			heardSfx = current.sfxNonce;
			playSfx(current.sfx);
		}

		const hasNewSpeak = current.speakNonce !== heardSpeak;
		const hasNewHost = current.hostSpeakNonce !== heardHostSpeak;
		const auth = { roomCode: saved?.code, tvToken: saved?.tvToken };

		if (hasNewSpeak) {
			heardSpeak = current.speakNonce;
			const queuedHost = hasNewHost ? current.hostSpeak : null;
			if (hasNewHost) heardHostSpeak = current.hostSpeakNonce;
			speechEpoch += 1;
			const epoch = speechEpoch;
			if (hostSpeechTimer) {
				clearTimeout(hostSpeechTimer);
				hostSpeechTimer = null;
			}
			karaokeText = current.speak ?? '';
			karaokeWords = [];
			activeWordIndex = -1;
			void speakFrench(current.speak, current.voice, {
				...auth,
				rate: current.speakRate,
				onWords: (words) => {
					if (epoch !== speechEpoch) return;
					karaokeWords = words;
				},
				onWordIndex: (index) => {
					if (epoch !== speechEpoch) return;
					activeWordIndex = index;
				},
				afterSpeech: queuedHost
					? () => {
							if (epoch !== speechEpoch) return;
							hostSpeechTimer = setTimeout(() => {
								hostSpeechTimer = null;
								if (epoch !== speechEpoch) return;
								void speakHostLine(queuedHost, auth);
							}, 220);
						}
					: undefined
			});
		} else if (hasNewHost) {
			heardHostSpeak = current.hostSpeakNonce;
			if (current.hostSpeak) {
				void speakHostLine(current.hostSpeak, auth);
			}
		}
	}

	onMount(() => {
		client.onSnapshot = processSnapshot;
		const clock = setInterval(() => {
			const current = client.snapshot;
			if (!current) return;
			if (current.endsAt === null && current.autoAdvanceAt === null) {
				lastUrgentSecond = -1;
				return;
			}
			const t = Date.now();
			now = t;
			if (!armed || current.endsAt === null) return;
			const secsLeft = Math.max(0, Math.ceil((current.endsAt - t) / 1000));
			if (secsLeft <= 5 && secsLeft >= 1 && !current.paused && current.settings?.sound) {
				if (secsLeft !== lastUrgentSecond) {
					lastUrgentSecond = secsLeft;
					playSfx('urgent');
				}
			} else if (secsLeft > 5) {
				lastUrgentSecond = -1;
			}
		}, 200);
		void boot();
		return () => {
			clearInterval(clock);
			client.onSnapshot = null;
			if (copiedTimer) clearTimeout(copiedTimer);
			if (hostSpeechTimer) clearTimeout(hostSpeechTimer);
			stopSpeech();
			stopMusic();
			client.stop();
			wake.stop();
		};
	});

	async function boot() {
		bootError = '';
		try {
			const existing = readJson<SavedTv>(TV_KEY);
			const alive = existing ? await roomAlive(existing.code, 'tv', existing.tvToken) : false;
			saved = alive && existing ? existing : await createTvRoom();
			writeJson(TV_KEY, saved);
			client.listen(saved.code, 'tv', saved.tvToken, () => {
				sessionStorage.removeItem(TV_KEY);
				void boot();
			});
			await paintQr();
		} catch (err) {
			bootError = err instanceof Error ? err.message : 'Could not open room.';
		}
	}

	async function paintQr() {
		if (!saved) return;
		const response = await fetch('/api/origin');
		const body = (await response.json()) as { origin: string; tunnel: boolean; lan: boolean };
		roomOrigin = body.origin;
		originNote = body.tunnel
			? ''
			: body.lan
				? 'Phones are on the Wi-Fi address. iPhones may sleep.'
				: 'No phone address yet.';
		playerQr = await QRCode.toDataURL(`${body.origin}/play?room=${saved.code}`, {
			margin: 1,
			width: 280,
			color: { dark: '#140e09', light: '#f6f1e6' }
		});
	}

	async function paintPair() {
		const code = client.snapshot?.pairCode;
		if (!code || !saved) {
			pairQr = '';
			return;
		}
		if (!roomOrigin) {
			const response = await fetch('/api/origin');
			const body = (await response.json()) as { origin: string };
			roomOrigin = body.origin;
		}
		const target = `${roomOrigin}/remote?room=${saved.code}&pair=${code}`;
		pairQr = await QRCode.toDataURL(target, {
			margin: 1,
			width: 320,
			color: { dark: '#140e09', light: '#f6f1e6' }
		});
	}

	function openPairModal() {
		showPair = true;
		void paintPair();
	}

	async function copyPairUrl() {
		const url = pairUrl;
		if (!url) return;
		let ok = false;
		if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
			try {
				await navigator.clipboard.writeText(url);
				ok = true;
			} catch {
				// Fall through to execCommand fallback for non-HTTPS origins.
			}
		}
		if (!ok && typeof document !== 'undefined') {
			try {
				const area = document.createElement('textarea');
				area.value = url;
				area.setAttribute('readonly', '');
				area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
				document.body.appendChild(area);
				area.select();
				ok = document.execCommand('copy');
				document.body.removeChild(area);
			} catch {
				ok = false;
			}
		}
		if (ok) {
			copiedPair = true;
			if (copiedTimer) clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => {
				copiedPair = false;
			}, 2500);
		}
	}

	function openPairWindow() {
		if (!pairUrl || typeof window === 'undefined') return;
		window.open(pairUrl, '_blank', 'noopener,noreferrer');
	}

	function tvAction(type: string, extra: Record<string, unknown> = {}) {
		if (!saved) return;
		void client.send(saved.code, { type, tvToken: saved.tvToken, ...extra });
	}

	function patchTvAudio(patch: Record<string, unknown>) {
		tvAction('settings', { settings: patch });
	}

	function arm() {
		armAudio();
		preloadSfx();
		wake.start();
		armed = true;
		if (client.snapshot) processSnapshot(client.snapshot);
	}
</script>

<svelte:window
	onkeydown={(event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			showPair = false;
			showMixer = false;
			return;
		}
		if (event.key === 'r' || event.key === 'R') {
			showPair = !showPair;
			if (showPair) void paintPair();
		}
		if (event.key === 'm' || event.key === 'M') {
			if (snap?.settings) patchTvAudio({ sound: !snap.settings.sound });
		}
		if (event.key === ' ') {
			event.preventDefault();
			if (snap?.phase === 'taboo') tvAction('taboo', { verb: 'buzz' });
			else tvAction('next');
		}
	}}
/>

<main class="relative flex h-dvh max-h-dvh w-full flex-col overflow-hidden text-paper">
	<ConfettiBurst nonce={snap?.celebration?.nonce ?? 0} kind={snap?.celebration?.kind} />
	{#if !armed}
		<button
			type="button"
			class="fixed inset-0 z-40 flex items-center justify-center bg-ink text-center"
			onclick={arm}
		>
			<span
				class="max-w-4xl px-10 text-[clamp(2.5rem,7vh,5.5rem)] leading-tight font-black tracking-tight uppercase"
			>
				Click anywhere to arm TV audio
			</span>
		</button>
	{/if}

	{#if showPair && pairUrl}
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Game master remote link"
			class="fixed inset-0 z-40 flex items-center justify-center bg-ink/92 p-6"
		>
			<div
				class="flex w-full max-w-xl flex-col items-center gap-4 rounded-[2rem] border border-white/15 bg-ink p-6 text-center shadow-2xl md:p-7"
			>
				<p class="text-xs font-black tracking-[0.35em] text-lime uppercase">One-time link</p>
				<h2 class="text-3xl leading-none font-black tracking-tight uppercase md:text-4xl">
					Game Master Remote
				</h2>

				{#if pairQr}
					<img
						src={pairQr}
						alt="One-time QR code for the host remote"
						class="h-52 w-52 rounded-3xl bg-paper p-3.5 md:h-60 md:w-60"
					/>
				{/if}

				<div
					class="w-full rounded-2xl border border-white/15 bg-white/8 px-4 py-3 font-mono text-xs break-all text-paper/90 select-all md:text-sm"
				>
					{pairUrl}
				</div>

				<div class="flex w-full flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						class="flex-1 rounded-2xl px-5 py-3 text-base font-black uppercase transition active:scale-[0.98] {copiedPair
							? 'bg-lime text-ink'
							: 'bg-gold text-ink hover:brightness-105'}"
						onclick={() => void copyPairUrl()}
					>
						{copiedPair ? '✓ Link Copied' : 'Copy Host URL'}
					</button>
					<button
						type="button"
						class="rounded-2xl bg-white/15 px-5 py-3 text-base font-black text-paper uppercase transition hover:bg-white/20"
						onclick={openPairWindow}
					>
						Open in Tab
					</button>
					<button
						type="button"
						class="rounded-2xl border border-white/20 px-4 py-3 text-base font-black text-paper/80 uppercase transition hover:text-paper"
						onclick={() => (showPair = false)}
					>
						Close
					</button>
				</div>
				<p class="font-sans text-xs font-bold text-paper/60">
					Scan with your phone, copy the link, or open it in another tab. Closes automatically once
					paired.
				</p>
			</div>
		</div>
	{/if}

	{#if snap}
		<header
			class="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-ink/88 px-5 py-2.5 lg:px-7"
		>
			<div class="flex flex-wrap items-center gap-3">
				<span class="text-sm font-black tracking-[0.3em] text-lime uppercase md:text-base">
					{#if inActiveStage}
						{snap.mode === 'mix' ? `${modeName} · ${roundModeName}` : modeName} · Round {snap.round}/{snap.rounds}
					{:else}
						Chasse aux Mots
					{/if}
				</span>
				{#if snap.isFinalRound}
					<span
						class="rounded-full bg-gold px-3.5 py-1 text-xs font-black tracking-widest text-ink uppercase md:text-sm"
					>
						2X Finale
					</span>
				{/if}
				{#if leader && snap.phase !== 'lobby'}
					<span
						class="flex items-center gap-2 rounded-full bg-lime py-1 pr-4 pl-1.5 font-sans text-sm font-extrabold text-ink md:text-base"
					>
						<PlayerAvatar
							avatar={leader.avatar}
							avatarColor={leader.avatarColor}
							avatarUrl={leader.avatarUrl}
							name={leader.name}
							size="xs"
						/>
						Lead: {leader.name}
					</span>
				{/if}
			</div>

			<div class="relative flex flex-wrap items-center gap-2.5">
				{#if !snap.claimed && pairUrl}
					<button
						type="button"
						class="rounded-full border px-4 py-1.5 text-xs font-black tracking-widest uppercase transition md:text-sm {copiedPair
							? 'border-lime bg-lime text-ink'
							: 'border-gold/55 bg-gold/15 text-gold hover:bg-gold hover:text-ink'}"
						onclick={() => void copyPairUrl()}
					>
						{copiedPair ? '✓ Host URL Copied' : 'Copy Host URL'}
					</button>
					<button
						type="button"
						class="rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-black tracking-widest text-paper uppercase transition hover:border-lime md:text-sm"
						onclick={openPairModal}
					>
						Host QR
					</button>
				{/if}

				{#if snap.phase !== 'lobby'}
					<span
						class="rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-black tracking-[0.25em] uppercase md:text-base"
					>
						Room {snap.code}
					</span>
				{/if}

				{#if armed && snap.settings}
					<button
						type="button"
						class="rounded-full border border-white/20 bg-ink/90 px-4 py-1.5 text-sm font-black tracking-widest uppercase transition hover:border-lime {snap
							.settings.sound
							? 'text-paper'
							: 'text-hot'}"
						onclick={() => (showMixer = !showMixer)}
					>
						{snap.settings.sound ? 'Volume' : 'Muted'}
					</button>

					{#if showMixer}
						<div
							class="absolute top-full right-0 z-40 mt-2 w-72 rounded-3xl border border-white/20 bg-ink/95 p-5 text-left font-sans shadow-2xl"
						>
							<div class="flex items-center justify-between">
								<p class="text-xs font-extrabold tracking-widest text-lime uppercase">
									TV Audio Mixer
								</p>
								<button
									type="button"
									class="text-xs font-bold text-paper/65 hover:text-paper"
									onclick={() => (showMixer = false)}
								>
									Close
								</button>
							</div>

							<div class="mt-4 grid gap-3.5 text-sm font-bold">
								<label class="grid gap-1">
									<span class="flex justify-between">
										<span>Voice &amp; Host</span>
										<span class="text-lime">{snap.settings.voiceVolume}%</span>
									</span>
									<input
										type="range"
										min="0"
										max="100"
										step="5"
										class="accent-lime"
										value={snap.settings.voiceVolume}
										oninput={(event) =>
											patchTvAudio({ voiceVolume: Number(event.currentTarget.value) })}
									/>
								</label>

								<label class="grid gap-1">
									<span class="flex justify-between">
										<span>Sound Effects</span>
										<span class="text-lime">{snap.settings.sfxVolume}%</span>
									</span>
									<input
										type="range"
										min="0"
										max="100"
										step="5"
										class="accent-lime"
										value={snap.settings.sfxVolume}
										oninput={(event) =>
											patchTvAudio({ sfxVolume: Number(event.currentTarget.value) })}
									/>
								</label>

								<label class="grid gap-1">
									<span class="flex justify-between">
										<span>Background Music</span>
										<span class="text-lime">{snap.settings.musicVolume}%</span>
									</span>
									<input
										type="range"
										min="0"
										max="100"
										step="5"
										class="accent-lime"
										value={snap.settings.musicVolume}
										oninput={(event) =>
											patchTvAudio({ musicVolume: Number(event.currentTarget.value) })}
									/>
								</label>

								<div class="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
									<button
										type="button"
										class="flex-1 rounded-xl py-2 text-xs font-extrabold uppercase {snap.settings
											.music
											? 'bg-lime/20 text-lime'
											: 'bg-white/10 text-paper/65'}"
										onclick={() => patchTvAudio({ music: !snap.settings?.music })}
									>
										Music: {snap.settings.music ? 'On' : 'Off'}
									</button>
									<button
										type="button"
										class="flex-1 rounded-xl py-2 text-xs font-extrabold uppercase {snap.settings
											.sound
											? 'bg-white/10 text-paper'
											: 'bg-hot text-white'}"
										onclick={() => patchTvAudio({ sound: !snap.settings?.sound })}
									>
										{snap.settings.sound ? 'Mute All' : 'Unmute'}
									</button>
								</div>
							</div>
						</div>
					{/if}
				{/if}
			</div>
		</header>
	{/if}

	{#if !snap}
		<section class="grid flex-1 place-items-center gap-6 px-8 text-center">
			{#if bootError}
				<p class="text-4xl font-black tracking-tight text-hot uppercase">{bootError}</p>
				<button
					type="button"
					class="rounded-full bg-lime px-8 py-4 text-2xl font-black text-ink"
					onclick={() => void boot()}
				>
					Retry
				</button>
			{:else}
				<p class="text-5xl font-black tracking-tight uppercase">Opening the room</p>
			{/if}
		</section>
	{:else if snap.phase === 'writing'}
		<section
			class="grid min-h-0 flex-1 place-items-center gap-6 overflow-hidden px-8 py-6 text-center"
		>
			<div class="grid gap-5">
				<p class="text-base font-black tracking-[0.4em] text-lime uppercase">Hold on</p>
				<p
					class="text-[clamp(2.5rem,7vh,5.5rem)] leading-tight font-black tracking-tight uppercase"
				>
					Writing a fresh game
				</p>
				<div>
					<button
						type="button"
						class="rounded-full bg-paper px-8 py-3.5 text-2xl font-black text-ink"
						onclick={() => tvAction('skip-writing')}
					>
						Play the house deck
					</button>
				</div>
			</div>
		</section>
	{:else if snap.phase === 'intro' && snap.rules}
		<section
			class="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-center gap-4 overflow-hidden px-6 py-4 lg:gap-5 lg:px-10"
		>
			<div class="flex shrink-0 flex-wrap items-end justify-between gap-4">
				<div class="min-w-0 flex-1">
					<p class="text-sm font-black tracking-[0.35em] text-lime uppercase md:text-base">
						How to play · {snap.rounds}
						{snap.mode === 'taboo' ? 'seats' : 'rounds'}{snap.deckNote ? ` · ${snap.deckNote}` : ''}
					</p>
					<h1
						class="mt-1 text-[clamp(2.5rem,7vh,5rem)] leading-none font-black tracking-tight uppercase"
					>
						{snap.rules.title}
					</h1>
					<p
						class="mt-2 font-sans text-[clamp(1.1rem,2.4vh,1.75rem)] leading-snug font-extrabold text-gold"
					>
						{snap.rules.tagline}
					</p>
				</div>

				{#if playerQr}
					<div
						class="hidden shrink-0 items-center gap-3 rounded-2xl bg-paper p-2.5 text-ink md:flex"
					>
						<img src={playerQr} alt="QR code to join the room" class="h-20 w-20 rounded-lg" />
						<div>
							<p class="text-[11px] font-black tracking-widest uppercase opacity-65">Late join</p>
							<p class="text-3xl leading-none font-black">{snap.code}</p>
						</div>
					</div>
				{/if}
			</div>

			<ol class="grid min-h-0 gap-4 md:grid-cols-3">
				{#each snap.rules.steps as step, idx (`rule-step-${idx}`)}
					<li class="flex flex-col rounded-3xl border border-white/15 bg-white/10 p-4 lg:p-5">
						<span
							class="inline-grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime text-xl font-black text-ink"
						>
							{idx + 1}
						</span>
						<h2 class="mt-3 text-[clamp(1.35rem,3vh,2.15rem)] leading-tight font-black uppercase">
							{step.title}
						</h2>
						<p
							class="mt-2 font-sans text-[clamp(0.95rem,2.1vh,1.35rem)] leading-snug font-bold text-paper/90"
						>
							{step.detail}
						</p>
					</li>
				{/each}
			</ol>

			<div
				class="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-3xl border border-lime/35 bg-ink/75 px-6 py-3.5"
			>
				<p class="font-sans text-[clamp(0.95rem,2vh,1.25rem)] font-extrabold text-paper/95">
					<span class="mr-2 text-lime uppercase">Scoring:</span>{snap.rules.scoring}
				</p>
				<button
					type="button"
					class="rounded-full bg-lime px-7 py-2.5 text-xl font-black text-ink uppercase transition hover:brightness-105"
					onclick={() => tvAction('next')}
				>
					Start Round 1
				</button>
			</div>
			<p class="shrink-0 text-center font-sans text-sm font-bold text-paper/70">
				Host taps Start Round 1 on remote — or press Space on the TV when everyone is ready.
			</p>
		</section>
	{:else if snap.phase === 'lobby' && snap.poster}
		<section
			class="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-center gap-6 overflow-hidden px-6 py-5 lg:px-10"
		>
			<div class="flex shrink-0 flex-wrap items-center justify-between gap-6">
				<div class="min-w-0 flex-1">
					<p class="text-base font-black tracking-[0.45em] text-lime uppercase">Up next</p>
					<h1
						class="mt-1 text-[clamp(3rem,9vh,6.75rem)] leading-none font-black tracking-tight uppercase"
					>
						{modeLabel(snap.poster)}
					</h1>
					<p class="mt-2 font-sans text-[clamp(1.1rem,2.4vh,1.75rem)] font-extrabold text-paper/85">
						{snap.players.length === 0
							? 'Scan the QR code to jump in before we start'
							: `${snap.players.length} in the room · Scan to join`}
					</p>
					{#if originNote}
						<p class="mt-2 max-w-xl font-sans text-base font-bold text-gold">{originNote}</p>
					{/if}
				</div>

				{#if playerQr}
					<div class="shrink-0 rounded-3xl bg-paper p-3.5 text-ink shadow-2xl">
						<img
							src={playerQr}
							alt="QR code to join the room"
							class="h-36 w-36 md:h-44 md:w-44 xl:h-48 xl:w-48"
						/>
						<p class="mt-1 text-center text-xs font-black tracking-widest uppercase opacity-65">
							Scan to join
						</p>
						<p class="text-center text-3xl leading-tight font-black tracking-[0.2em]">
							{snap.code}
						</p>
					</div>
				{/if}
			</div>

			{#if ranked.length > 0}
				<div class="flex min-h-0 flex-wrap content-start gap-3 overflow-y-auto py-1">
					{#each ranked as player (player.id)}
						<span
							class="flex items-center gap-2.5 rounded-full border border-white/15 bg-white/10 py-2 pr-6 pl-2.5 font-sans text-xl font-extrabold md:text-2xl"
						>
							<PlayerAvatar
								avatar={player.avatar}
								avatarColor={player.avatarColor}
								avatarUrl={player.avatarUrl}
								name={player.name}
								size="sm"
							/>
							{player.name}
						</span>
					{/each}
				</div>
			{/if}
		</section>
	{:else if snap.phase === 'results'}
		<section
			class="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-center gap-4 overflow-hidden px-6 py-4 lg:gap-5 lg:px-10"
		>
			<div class="shrink-0 text-center">
				<p class="text-sm font-black tracking-[0.45em] text-lime uppercase">Final Standings</p>
				{#if snap.hostLine}
					<h1
						class="mx-auto mt-1 max-w-4xl font-sans text-[clamp(1.5rem,4vh,3.25rem)] leading-tight font-extrabold tracking-tight"
					>
						{snap.hostLine}
					</h1>
				{/if}
			</div>

			{#if podium.length > 0}
				<div class="mx-auto grid w-full max-w-5xl shrink-0 items-end gap-4 sm:grid-cols-3">
					{#each podium as slot (slot.player.id)}
						<div
							class="flex min-w-0 flex-col items-center rounded-3xl border px-5 py-4 text-center {slot.rank ===
							1
								? 'border-lime bg-lime text-ink shadow-2xl sm:py-6'
								: slot.rank === 2
									? 'border-paper/40 bg-white/15 text-paper sm:py-5'
									: 'border-gold/40 bg-white/10 text-paper'}"
						>
							<span
								class="rounded-full px-3.5 py-0.5 text-xs font-black tracking-widest uppercase {slot.rank ===
								1
									? 'bg-ink text-lime'
									: slot.rank === 2
										? 'bg-paper text-ink'
										: 'bg-gold text-ink'}"
							>
								#{slot.rank}
							</span>
							<div class="mt-2.5">
								<PlayerAvatar
									avatar={slot.player.avatar}
									avatarColor={slot.player.avatarColor}
									avatarUrl={slot.player.avatarUrl}
									name={slot.player.name}
									size={slot.rank === 1 ? 'lg' : 'md'}
									ring={slot.rank === 1}
								/>
							</div>
							<p
								class="mt-2.5 w-full truncate font-sans text-[clamp(1.25rem,2.8vh,2rem)] leading-tight font-extrabold"
							>
								{slot.player.name}
							</p>
							<p class="mt-0.5 text-[clamp(1.75rem,4vh,3rem)] leading-none font-black tabular-nums">
								{slot.player.score}
							</p>
							{#if slot.player.title}
								<p
									class="mt-2 rounded-full px-3 py-0.5 font-sans text-xs font-extrabold tracking-wide uppercase {slot.rank ===
									1
										? 'bg-ink/15 text-ink'
										: 'bg-white/10 text-gold'}"
								>
									{slot.player.title}
								</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}

			{#if ranked.length > 3}
				<ol class="mx-auto grid max-h-[22vh] min-h-0 w-full max-w-5xl gap-2 overflow-y-auto">
					{#each ranked.slice(3) as player, idx (player.id)}
						<li class="flex items-center justify-between gap-4 rounded-2xl bg-white/10 px-5 py-2.5">
							<span class="flex min-w-0 items-center gap-3 font-sans text-xl font-extrabold">
								<span class="w-8 shrink-0 text-paper/65">#{idx + 4}</span>
								<PlayerAvatar
									avatar={player.avatar}
									avatarColor={player.avatarColor}
									avatarUrl={player.avatarUrl}
									name={player.name}
									size="sm"
								/>
								<span class="truncate">{player.name}</span>
							</span>
							<span class="flex shrink-0 items-center gap-3">
								{#if player.title}
									<span
										class="rounded-full bg-white/10 px-3 py-0.5 font-sans text-xs font-bold text-gold uppercase"
									>
										{player.title}
									</span>
								{/if}
								<span class="text-2xl font-black tabular-nums">{player.score}</span>
							</span>
						</li>
					{/each}
				</ol>
			{/if}

			{#if playerQr}
				<div
					class="mx-auto flex shrink-0 items-center gap-3.5 rounded-2xl bg-paper/95 px-3.5 py-2.5 text-ink shadow-xl"
				>
					<img
						src={playerQr}
						alt="QR code to join the room"
						class="h-16 w-16 shrink-0 rounded-lg"
					/>
					<div>
						<p class="text-[11px] font-black tracking-widest uppercase opacity-65">
							Join next game
						</p>
						<p class="text-2xl leading-none font-black tracking-wider">{snap.code}</p>
					</div>
				</div>
			{/if}
		</section>
	{:else if snap.phase === 'lobby'}
		<section
			class="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-center gap-6 overflow-hidden px-6 py-5 lg:px-10"
		>
			<div class="flex shrink-0 flex-wrap items-center justify-between gap-6">
				<div>
					<p class="text-base font-black tracking-[0.45em] text-lime uppercase">Scan to join</p>
					<h1 class="mt-1 text-[clamp(3.5rem,11vh,7.5rem)] leading-none font-black tracking-tight">
						{snap.code}
					</h1>
					{#if snap.players.length === 0}
						<p
							class="mt-2 font-sans text-[clamp(1.1rem,2.4vh,1.75rem)] font-extrabold text-paper/85"
						>
							Point a phone camera at the QR code to jump in
						</p>
					{/if}
					{#if originNote}
						<p class="mt-2 max-w-xl font-sans text-base font-bold text-gold">{originNote}</p>
					{/if}
				</div>

				{#if playerQr}
					<div class="shrink-0 rounded-3xl bg-paper p-3.5 text-ink shadow-2xl">
						<img
							src={playerQr}
							alt="QR code to join the room"
							class="h-36 w-36 md:h-44 md:w-44 xl:h-48 xl:w-48"
						/>
						<p class="mt-1.5 text-center text-2xl font-black tracking-[0.2em]">{snap.code}</p>
					</div>
				{/if}
			</div>

			{#if snap.players.length > 0}
				<div
					class="grid min-h-0 gap-3 overflow-y-auto py-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
				>
					{#each ranked as player, idx (player.id)}
						<div
							class="relative flex min-w-0 flex-col items-center rounded-3xl border px-4 py-4 text-center {idx ===
								0 && player.score > 0
								? 'border-lime/60 bg-lime/15'
								: 'border-white/10 bg-white/10'}"
						>
							{#if player.score > 0}
								<span
									class="absolute top-3 left-3 rounded-full bg-ink/85 px-2.5 py-0.5 text-xs font-black text-lime"
								>
									#{idx + 1}
								</span>
							{/if}
							<PlayerAvatar
								avatar={player.avatar}
								avatarColor={player.avatarColor}
								avatarUrl={player.avatarUrl}
								name={player.name}
								size="md"
								ring={idx === 0 && player.score > 0}
							/>
							<p class="mt-2 w-full truncate font-sans text-xl font-extrabold md:text-2xl">
								{player.name}
							</p>
							<p class="mt-0.5 text-2xl font-black text-lime tabular-nums">{player.score}</p>
							{#if player.title}
								<p
									class="mt-0.5 font-sans text-xs font-extrabold tracking-wide text-gold uppercase"
								>
									{player.title}
								</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{:else}
		<div
			class="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]"
		>
			<section
				class="flex h-full min-h-0 min-w-0 flex-col justify-between gap-3 overflow-hidden px-6 py-4 lg:px-10 lg:py-5"
			>
				<div class="shrink-0">
					{#if left !== null}
						<div class="flex items-center justify-between gap-5">
							<div class="h-3.5 flex-1 overflow-hidden rounded-full bg-white/10">
								<div
									class="h-full w-full origin-left rounded-full transition-transform duration-200 will-change-transform {left <=
									5
										? 'bg-hot'
										: 'bg-lime'}"
									style="transform: scaleX({clockRatio})"
								></div>
							</div>
							<p
								class="min-w-16 text-right text-[clamp(2.25rem,6vh,4.25rem)] leading-none font-black tabular-nums {left <=
								5
									? 'text-hot'
									: 'text-paper'} {left <= 5 && !snap.paused ? 'tick' : ''}"
							>
								{snap.paused ? 'II' : left}
							</p>
						</div>
					{/if}
				</div>

				<div class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 overflow-y-auto py-1 text-center">
					<div class="my-auto flex w-full flex-col items-center gap-3 md:gap-3.5">
						{#if snap.taboo?.rule}
							<div class="flex shrink-0 flex-wrap items-center justify-center gap-2.5">
								<span
									class="rounded-full border border-gold/50 bg-gold/15 px-4 py-1 text-lg font-black tracking-[0.2em] text-gold uppercase md:text-xl"
								>
									{snap.taboo.rule}
								</span>
								<p class="font-sans text-lg font-extrabold text-paper/90 md:text-xl">
									{snap.taboo.seatLabel}
								</p>
							</div>
						{/if}

						{#if snap.stamp || snap.celebration || snap.reveal?.fastest}
							<div class="flex shrink-0 flex-wrap items-center justify-center gap-2.5">
								{#key `${snap.phase}-${snap.stamp}-${snap.speakNonce}`}
									{#if snap.stamp}
										<span
											class="stamp inline-block rounded-xl border-3 px-4 py-1 text-xl font-black tracking-widest uppercase md:text-2xl {snap.stamp ===
											'CLEAN'
												? 'border-lime bg-lime/15 text-lime'
												: 'border-hot bg-hot/15 text-hot'}"
										>
											{snap.stamp}
										</span>
									{/if}
								{/key}

								{#if snap.celebration}
									<span
										class="flex flex-wrap items-center justify-center gap-1.5 rounded-full border px-4 py-1 font-sans text-sm font-extrabold md:text-base {snap
											.celebration.kind === 'finale'
											? 'border-gold bg-gold/20 text-gold'
											: 'border-lime/60 bg-lime/15 text-lime'}"
									>
										<span class="tracking-widest uppercase">{snap.celebration.headline}</span>
										{#if snap.celebration.subline}
											<span class="text-paper/90">· {snap.celebration.subline}</span>
										{/if}
									</span>
								{/if}

								{#if snap.reveal?.fastest}
									<span
										class="flex items-center gap-2 rounded-full border border-gold/45 bg-gold/15 py-1 pr-3.5 pl-1.5 font-sans text-sm font-extrabold text-gold md:text-base"
									>
										<PlayerAvatar
											avatar={snap.reveal.fastest.avatar}
											avatarColor={snap.reveal.fastest.avatarColor}
											avatarUrl={snap.reveal.fastest.avatarUrl}
											name={snap.reveal.fastest.playerName}
											size="xs"
										/>
										Fastest: {snap.reveal.fastest.playerName} · {(
											snap.reveal.fastest.ms / 1000
										).toFixed(1)}s
									</span>
								{/if}
							</div>
						{/if}

						{#if snap.phase === 'bluff-reveal'}
							{#if snap.prompt}
								{#if karaokeWords.length > 0 && karaokeText === snap.prompt}
									<h1
										class="flex shrink-0 flex-wrap justify-center gap-x-2.5 gap-y-2 font-sans font-extrabold tracking-tight {revealSizeClass(
											snap.prompt
										)}"
									>
										{#each karaokeWords as item, idx (`bkw-${idx}`)}
											<span
												class="inline-block rounded-xl px-2.5 py-0.5 transition-all duration-100 {activeWordIndex ===
												idx
													? 'scale-105 bg-lime text-ink shadow-lg'
													: activeWordIndex >= 0
														? 'text-lime/45'
														: 'text-lime'}"
											>
												{item.word}
											</span>
										{/each}
									</h1>
								{:else}
									<h1
										class="shrink-0 font-sans font-extrabold tracking-tight text-lime {revealSizeClass(
											snap.prompt
										)}"
									>
										{snap.prompt}
									</h1>
								{/if}
							{/if}

							{#if snap.reveal?.bluffBreakdown && snap.reveal.bluffBreakdown.length > 0}
								<div
									class="grid max-h-[48vh] min-h-0 w-full max-w-5xl gap-2.5 overflow-y-auto pr-1 text-left {snap
										.reveal.bluffBreakdown.length >= 5
										? 'md:grid-cols-2 xl:grid-cols-3'
										: 'md:grid-cols-2'}"
								>
									{#each snap.reveal.bluffBreakdown as card (card.id)}
										<div
											class="flex flex-col justify-between gap-2 rounded-2xl border-2 p-3 md:p-3.5 {card.isTruth
												? 'border-lime bg-lime/15 shadow-lg'
												: card.fooled.length > 0
													? 'border-gold/50 bg-white/10'
													: 'border-white/15 bg-white/6'}"
										>
											<div class="flex items-start justify-between gap-2.5">
												<p
													class="font-sans text-[clamp(1rem,2.2vh,1.35rem)] leading-snug font-extrabold {card.isTruth
														? 'text-lime'
														: 'text-paper'}"
												>
													{card.text}
												</p>
												<span
													class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-black tracking-widest uppercase {card.isTruth
														? 'bg-lime text-ink'
														: card.fooled.length > 0
															? 'bg-gold text-ink'
															: 'bg-white/10 text-paper/65'}"
												>
													{card.isTruth
														? 'Truth'
														: card.fooled.length > 0
															? `+${card.pointsEarned}`
															: 'Lie'}
												</span>
											</div>

											<div
												class="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2"
											>
												{#if card.author}
													<span
														class="flex items-center gap-1.5 font-sans text-xs font-extrabold text-paper/85 md:text-sm"
													>
														<PlayerAvatar
															avatar={card.author.avatar}
															avatarColor={card.author.avatarColor}
															avatarUrl={card.author.avatarUrl}
															name={card.author.name}
															size="xs"
														/>
														By {card.author.name}
													</span>
												{:else}
													<span class="font-sans text-xs font-extrabold text-lime uppercase">
														Real meaning
													</span>
												{/if}

												{#if card.fooled.length > 0}
													<div class="flex flex-wrap items-center gap-1.5">
														<span
															class="font-sans text-[11px] font-bold tracking-wider text-paper/70 uppercase"
														>
															{card.isTruth ? 'Spotted:' : 'Fooled:'}
														</span>
														{#each card.fooled as voter (voter.playerId)}
															<span
																class="flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 font-sans text-xs font-extrabold {card.isTruth
																	? 'bg-lime text-ink'
																	: 'bg-hot/25 text-paper'}"
															>
																<PlayerAvatar
																	avatar={voter.avatar}
																	avatarColor={voter.avatarColor}
																	avatarUrl={voter.avatarUrl}
																	name={voter.name}
																	size="xs"
																/>
																{voter.name}{voter.wagered ? ' 2X' : ''}
															</span>
														{/each}
													</div>
												{:else}
													<span class="font-sans text-xs font-bold text-paper/50 uppercase">
														{card.isTruth ? 'Nobody spotted it' : 'No takers'}
													</span>
												{/if}
											</div>
										</div>
									{/each}
								</div>
							{:else if snap.reveal?.correctText}
								<p
									class="max-w-3xl font-sans text-[clamp(1.25rem,3vh,2rem)] font-extrabold text-paper"
								>
									{snap.reveal.correctText}
								</p>
							{/if}

							{#if snap.speakRate === 0.75}
								<p
									class="shrink-0 rounded-full bg-gold/15 px-3.5 py-0.5 text-xs font-black tracking-[0.3em] text-gold uppercase"
								>
									Slow Mode · 0.75x
								</p>
							{/if}

							{#if snap.pronunciations.length > 0}
								<div class="flex shrink-0 flex-wrap justify-center gap-2">
									{#each snap.pronunciations as attempt (attempt.playerId)}
										<span
											class="flex items-center gap-2 rounded-full py-1 pr-3.5 pl-1.5 font-sans text-sm font-extrabold md:text-base {attempt.passed
												? 'bg-lime text-ink'
												: 'bg-white/15 text-paper'}"
										>
											<PlayerAvatar
												avatar={attempt.avatar}
												avatarColor={attempt.avatarColor}
												avatarUrl={attempt.avatarUrl}
												name={attempt.playerName}
												size="xs"
											/>
											{attempt.playerName} · {attempt.scorePct}%{attempt.bonus > 0
												? ` +${attempt.bonus}`
												: ''}
										</span>
									{/each}
								</div>
							{/if}
						{:else if snap.phase === 'reveal'}
							{#if karaokeWords.length > 0 && karaokeText === snap.reveal?.correctText}
								<h1
									class="flex shrink-0 flex-wrap justify-center gap-x-2.5 gap-y-2 font-sans font-extrabold tracking-tight {revealSizeClass(
										snap.reveal?.correctText
									)}"
								>
									{#each karaokeWords as item, idx (`kw-${idx}`)}
										<span
											class="inline-block rounded-xl px-2.5 py-0.5 transition-all duration-100 {activeWordIndex ===
											idx
												? 'scale-105 bg-lime text-ink shadow-lg'
												: activeWordIndex >= 0
													? 'text-lime/45'
													: 'text-lime'}"
										>
											{item.word}
										</span>
									{/each}
								</h1>
							{:else}
								<h1
									class="shrink-0 font-sans font-extrabold tracking-tight text-lime {revealSizeClass(
										snap.reveal?.correctText
									)}"
								>
									{snap.reveal?.correctText}
								</h1>
							{/if}

							{#if snap.prompt}
								<p
									class="max-w-3xl shrink-0 font-sans text-[clamp(1.05rem,2.4vh,1.65rem)] leading-snug font-bold text-paper/85"
								>
									{snap.prompt}
								</p>
							{/if}

							{#if snap.roundMode === 'eclair' && visibleOptionBreakdown.length > 0}
								<div
									class="grid max-h-[30vh] min-h-0 w-full max-w-4xl gap-2 overflow-y-auto pr-1 text-left sm:grid-cols-2"
								>
									{#each visibleOptionBreakdown as item, idx (`opt-${idx}`)}
										<div
											class="flex flex-col gap-1.5 rounded-2xl border px-3.5 py-2.5 {item.correct
												? 'border-lime/70 bg-lime/15'
												: 'border-white/15 bg-white/8'}"
										>
											<p
												class="font-sans text-[clamp(0.95rem,2vh,1.25rem)] leading-snug font-extrabold {item.correct
													? 'text-lime'
													: 'text-paper/90'}"
											>
												{item.correct ? '✓ ' : ''}{item.text}
											</p>
											{#if item.pickers.length > 0}
												<div class="flex flex-wrap gap-1.5">
													{#each item.pickers as picker (picker.playerId)}
														<span
															class="flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 font-sans text-xs font-extrabold {item.correct
																? 'bg-lime text-ink'
																: 'bg-hot/25 text-paper'}"
														>
															<PlayerAvatar
																avatar={picker.avatar}
																avatarColor={picker.avatarColor}
																avatarUrl={picker.avatarUrl}
																name={picker.name}
																size="xs"
															/>
															{picker.name}{picker.wagered ? ' 2X' : ''}
														</span>
													{/each}
												</div>
											{:else}
												<p class="font-sans text-[11px] font-bold text-paper/55 uppercase">
													No picks
												</p>
											{/if}
										</div>
									{/each}
								</div>
							{/if}

							{#if snap.speakRate === 0.75}
								<p
									class="shrink-0 rounded-full bg-gold/15 px-3.5 py-0.5 text-xs font-black tracking-[0.3em] text-gold uppercase"
								>
									Slow Mode · 0.75x
								</p>
							{/if}

							{#if snap.pronunciations.length > 0}
								<div class="flex shrink-0 flex-wrap justify-center gap-2">
									{#each snap.pronunciations as attempt (attempt.playerId)}
										<span
											class="flex items-center gap-2 rounded-full py-1 pr-3.5 pl-1.5 font-sans text-sm font-extrabold md:text-base {attempt.passed
												? 'bg-lime text-ink'
												: 'bg-white/15 text-paper'}"
										>
											<PlayerAvatar
												avatar={attempt.avatar}
												avatarColor={attempt.avatarColor}
												avatarUrl={attempt.avatarUrl}
												name={attempt.playerName}
												size="xs"
											/>
											{attempt.playerName} · {attempt.scorePct}%{attempt.bonus > 0
												? ` +${attempt.bonus}`
												: ''}
										</span>
									{/each}
								</div>
							{/if}
						{:else if snap.taboo && snap.phase === 'taboo'}
							{#if snap.taboo.french}
								<h1
									class="shrink-0 font-sans font-extrabold tracking-tight {promptSizeClass(
										snap.taboo.french
									)}"
								>
									{snap.taboo.french}
								</h1>
								<p
									class="shrink-0 font-sans text-[clamp(1.25rem,3vh,2.25rem)] font-extrabold text-gold"
								>
									{snap.taboo.english}
								</p>
								<div class="flex shrink-0 flex-wrap justify-center gap-2.5 pt-1">
									{#each snap.taboo.forbidden ?? [] as word, idx (`forb-${idx}`)}
										<span
											class="rounded-2xl border-2 border-hot/60 bg-hot/15 px-4 py-1.5 font-sans text-[clamp(1.1rem,2.4vh,1.75rem)] font-extrabold text-hot"
										>
											{word}
										</span>
									{/each}
								</div>
							{:else}
								<h1
									class="text-[clamp(2.25rem,6.5vh,4.5rem)] leading-tight font-black tracking-tight uppercase"
								>
									Eyes on the phone
								</h1>
							{/if}
						{:else if snap.prompt}
							<h1
								class="shrink-0 font-sans font-extrabold tracking-tight {promptSizeClass(
									snap.prompt
								)}"
							>
								{snap.prompt}
							</h1>
						{/if}

						{#if snap.hostLine}
							<p
								class="max-w-3xl shrink-0 font-sans text-[clamp(1.05rem,2.4vh,1.65rem)] leading-snug font-extrabold text-paper/95"
							>
								{snap.hostLine}
							</p>
						{/if}

						{#if snap.pronunciation && (snap.phase === 'reveal' || snap.phase === 'bluff-reveal')}
							<p
								class="max-w-3xl shrink-0 rounded-2xl border border-gold/30 bg-gold/10 px-4 py-2 font-sans text-[clamp(0.95rem,2vh,1.3rem)] leading-snug font-bold text-gold"
							>
								{snap.pronunciation}
							</p>
						{/if}
					</div>
				</div>

				<div class="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-3">
					<div class="flex flex-1 flex-wrap items-center justify-center gap-2.5">
						{#each snap.reactions as reaction (reaction.id)}
							<span class="float text-4xl md:text-5xl">{reaction.emoji}</span>
						{/each}
					</div>
					{#if snap.phase === 'reveal' || snap.phase === 'bluff-reveal'}
						{#if snap.autoAdvancePaused}
							<span
								class="shrink-0 rounded-full border border-gold/50 bg-gold/15 px-4 py-1.5 font-sans text-sm font-extrabold text-gold uppercase"
							>
								{snap.paused ? 'Paused' : 'Waiting for mic…'}
							</span>
						{:else if autoAdvanceLeft !== null}
							<button
								type="button"
								class="shrink-0 rounded-full border border-lime/45 bg-lime/15 px-4 py-1.5 font-sans text-sm font-extrabold text-lime uppercase transition hover:bg-lime hover:text-ink"
								onclick={() => tvAction('next')}
							>
								Next round in {autoAdvanceLeft}s
							</button>
						{/if}
					{/if}
				</div>
			</section>

			<Leaderboard
				players={snap.players}
				mode={snap.mode}
				roundMode={snap.roundMode}
				phase={snap.phase}
				leaderId={snap.leaderId}
				{playerQr}
				roomCode={snap.code}
			/>
		</div>
	{/if}
</main>

<style>
	.stamp {
		animation: slam 0.35s cubic-bezier(0.15, 1.4, 0.4, 1) both;
	}

	.tick {
		animation: throb 0.6s ease-in-out infinite;
	}

	.float {
		animation: rise 1.6s ease-out both;
	}

	@keyframes slam {
		from {
			transform: scale(2) rotate(-6deg);
			opacity: 0;
		}
		to {
			transform: scale(1) rotate(-2deg);
			opacity: 1;
		}
	}

	@keyframes throb {
		50% {
			transform: scale(1.08);
		}
	}

	@keyframes rise {
		from {
			transform: translateY(24px) scale(0.6);
			opacity: 0;
		}
		to {
			transform: translateY(0) scale(1);
			opacity: 1;
		}
	}
</style>
