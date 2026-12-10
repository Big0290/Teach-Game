<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import QRCode from 'qrcode';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import AvatarStageFeedback from '#lib/components/tv/AvatarStageFeedback.svelte';
	import ConfettiBurst from '#lib/components/tv/ConfettiBurst.svelte';
	import Leaderboard from '#lib/components/tv/Leaderboard.svelte';
	import SeamlessStageVideo from '#lib/components/tv/SeamlessStageVideo.svelte';
	import TvCutscene from '#lib/components/tv/TvCutscene.svelte';
	import stageVideoAsset from '#lib/assets/tv-stage-loop.mp4';
	import { loadCachedMediaUrl } from '#lib/tv/media-cache.ts';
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
	import type { CutsceneKind, CutscenePayload, MusicTrack } from '#lib/game/types.ts';
	import {
		createDirectorState,
		directSnapshot,
		isAwaitingPhase,
		isRevealPhase,
		modeDisplayLabel,
		phraseRevealTiles,
		PRESENTATION_DURATION_MS,
		shouldReplaceCutscene
	} from '#lib/tv/presentation.ts';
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
	let showAllBluffLies = $state(false);
	let lastBluffRevealKey = '';
	let stageVideoOn = $state(true);
	let stageVideoSrc = $state<string | null>(null);
	let stageVideoCached = $state(false);
	let activeCutscene = $state<CutscenePayload | null>(null);
	let revealSlamNonce = $state(0);
	let newlyLockedIds = $state<string[]>([]);
	let newlyJoinedIds = $state<string[]>([]);
	let directorState = createDirectorState();
	let previewIndex = 0;
	let newlyJoinedTimer: ReturnType<typeof setTimeout> | null = null;
	let heardSfx = 0;
	let heardSpeak = 0;
	let heardHostSpeak = 0;
	let lastUrgentSecond = -1;
	let lastPhaseKey = '';
	let speechEpoch = 0;
	let hostSpeechTimer: ReturnType<typeof setTimeout> | null = null;

	const modeLabel = modeDisplayLabel;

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
		if (snap.phase === 'bluff-vote' || snap.phase === 'imposter-vote')
			return snap.settings.voteSeconds;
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
	const tabooCastPlayers = $derived.by(() => {
		if (!snap?.cast) return null;
		const byId = new Map(snap.players.map((p) => [p.id, p]));
		const guesser = byId.get(snap.cast.guesserId) ?? null;
		const clues = snap.cast.clueIds
			.map((id) => byId.get(id))
			.filter((p): p is NonNullable<typeof p> => Boolean(p));
		const referee = byId.get(snap.cast.refereeId) ?? null;
		return { guesser, clues, referee };
	});
	const bluffStepInfo = $derived.by(() => {
		if (!snap) return null;
		if (snap.phase === 'bluff-write') {
			return {
				step: 'Step 1 of 3 · Write a Fake Meaning',
				hint: 'Invent a believable English meaning on your phone to fool the room.'
			};
		}
		if (snap.phase === 'bluff-vote') {
			return {
				step: 'Step 2 of 3 · Spot the Real Meaning',
				hint: 'Pick the true meaning on your phone — watch out for clever bluffs!'
			};
		}
		if (snap.phase === 'bluff-reveal') {
			return {
				step: 'Step 3 of 3 · The Truth',
				hint: ''
			};
		}
		return null;
	});
	const bluffHeadlineCards = $derived.by(() => {
		const list = snap?.reveal?.bluffBreakdown ?? [];
		if (list.length === 0) return { primary: [], extra: [] };
		if (showAllBluffLies || list.length <= 2) return { primary: list, extra: [] };
		const truth = list.find((c) => c.isTruth);
		const topLie =
			list.find((c) => !c.isTruth && c.fooled.length > 0) ?? list.find((c) => !c.isTruth);
		const primary = [truth, topLie].filter((c): c is NonNullable<typeof c> => Boolean(c));
		const primaryIds = new Set(primary.map((c) => c.id));
		return { primary, extra: list.filter((c) => !primaryIds.has(c.id)) };
	});
	const playerById = $derived(new Map((snap?.players ?? []).map((p) => [p.id, p])));
	const awaitingStageAnswers = $derived(Boolean(snap && isAwaitingPhase(snap.phase)));
	const inRevealStage = $derived(Boolean(snap && isRevealPhase(snap.phase)));
	const newlyJoinedSet = $derived(new Set(newlyJoinedIds));
	const latestReactionByPlayer = $derived(
		new Map((snap?.reactions ?? []).map((reaction) => [reaction.playerId, reaction]))
	);
	const phraseTiles = $derived(
		snap?.phase === 'reveal' && snap.roundMode === 'phrase'
			? phraseRevealTiles(snap.reveal?.correctText)
			: []
	);
	const reactionLanes = [10, 24, 38, 54, 68, 82] as const;

	function reactionLeftPct(id: string, index: number): number {
		let hash = index * 7;
		for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) % 997;
		return reactionLanes[Math.abs(hash) % reactionLanes.length];
	}
	const ranked = $derived(
		[...(snap?.players ?? [])].sort((a, b) =>
			snap?.phase === 'lobby' ? b.score - a.score : b.gameScore - a.gameScore || b.score - a.score
		)
	);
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
	const anchoredPlayerIds = $derived.by(() => {
		if (!snap) return new Set<string>();
		if (snap.phase === 'lobby') {
			return new Set(snap.players.map((p) => p.id));
		}
		if (snap.phase === 'results' && activeCutscene?.kind !== 'podium') {
			return new Set(podium.map((slot) => slot.player.id));
		}
		if (awaitingStageAnswers || (inRevealStage && snap.roundMode !== 'taboo')) {
			return new Set(snap.players.map((p) => p.id));
		}
		return new Set<string>();
	});
	const unanchoredReactions = $derived(
		(snap?.reactions ?? []).filter((reaction) => !anchoredPlayerIds.has(reaction.playerId))
	);

	function podiumDelayMs(rank: number): number {
		if (podium.length <= 1) return 120;
		if (podium.length === 2) return rank === 2 ? 150 : 900;
		if (rank === 3) return 150;
		if (rank === 2) return 850;
		return 1550;
	}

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
			phase === 'imposter-clue' ||
			phase === 'imposter-vote' ||
			phase === 'imposter-reveal' ||
			phase === 'scatter-write' ||
			phase === 'scatter-judging' ||
			phase === 'scatter-reveal' ||
			phase === 'taboo'
		) {
			return 'round';
		}
		return null;
	}

	async function ensureStageVideoLoaded() {
		if (stageVideoSrc) return;
		const resolved = await loadCachedMediaUrl(stageVideoAsset);
		stageVideoSrc = resolved.url;
		stageVideoCached = resolved.source !== 'direct';
	}

	function toggleStageVideo() {
		stageVideoOn = !stageVideoOn;
		if (stageVideoOn) void ensureStageVideoLoaded();
		try {
			localStorage.setItem('chasse-tv-video', stageVideoOn ? '1' : '0');
		} catch {
			// Ignore storage errors.
		}
	}

	function triggerCutscene(payload: Omit<CutscenePayload, 'nonce'>) {
		directorState = { ...directorState, cutsceneSeq: directorState.cutsceneSeq + 1 };
		activeCutscene = { ...payload, nonce: directorState.cutsceneSeq };
	}

	const PREVIEW_KINDS: CutsceneKind[] = [
		'showtime',
		'round-intro',
		'streak',
		'lead-change',
		'sweep',
		'finale',
		'podium'
	];

	function previewCutscene() {
		const samplePlayers = snap?.players ?? [];
		const top = ranked[0] ?? samplePlayers[0] ?? null;
		const kind = PREVIEW_KINDS[previewIndex % PREVIEW_KINDS.length];
		previewIndex += 1;

		if (kind === 'round-intro') {
			triggerCutscene({
				kind: 'round-intro',
				kicker: `ROUND ${Math.max(2, snap?.round ?? 2)} OF ${Math.max(3, snap?.rounds ?? 5)}`,
				headline: roundModeName,
				subline: 'Get Ready!',
				durationMs: PRESENTATION_DURATION_MS['round-intro']
			});
		} else if (kind === 'streak') {
			triggerCutscene({
				kind: 'streak',
				headline: '3 IN A ROW',
				subline: top ? `${top.name} is on fire!` : 'Hot streak!',
				durationMs: PRESENTATION_DURATION_MS.streak,
				featuredPlayer: top
			});
		} else if (kind === 'lead-change') {
			triggerCutscene({
				kind: 'lead-change',
				headline: 'NEW LEADER',
				subline: top ? `${top.name} takes #1!` : 'Throne taken!',
				durationMs: PRESENTATION_DURATION_MS['lead-change'],
				featuredPlayer: top
			});
		} else if (kind === 'sweep') {
			triggerCutscene({
				kind: 'sweep',
				headline: 'CLEAN SWEEP',
				subline: 'Everyone nailed it!',
				durationMs: PRESENTATION_DURATION_MS.sweep,
				castPlayers: samplePlayers
			});
		} else if (kind === 'finale') {
			triggerCutscene({
				kind: 'finale',
				headline: 'FINAL ROUND · 2X POINTS',
				subline: 'Every point counts double!',
				durationMs: PRESENTATION_DURATION_MS.finale,
				castPlayers: samplePlayers
			});
		} else if (kind === 'podium') {
			triggerCutscene({
				kind: 'podium',
				headline: top ? `${top.name} WINS!` : 'FINAL PODIUM!',
				subline: 'Tonight’s champion!',
				durationMs: PRESENTATION_DURATION_MS.podium,
				featuredPlayer: top,
				castPlayers: ranked.slice(0, 3)
			});
		} else {
			triggerCutscene({
				kind: 'showtime',
				kicker: 'LIVE ON STAGE',
				headline: `${modeName}!`,
				subline: `Round 1 of ${snap?.rounds ?? 5} · Let’s Play!`,
				durationMs: PRESENTATION_DURATION_MS.showtime,
				castPlayers: samplePlayers
			});
		}
		showMixer = false;
	}

	function processSnapshot(current: NonNullable<typeof snap>) {
		if (showPair && current.claimed) {
			showPair = false;
		}
		if (current.endsAt !== null || current.autoAdvanceAt !== null) {
			now = Date.now();
		}
		const bluffKey = `${current.phase}:${current.round}`;
		if (bluffKey !== lastBluffRevealKey) {
			lastBluffRevealKey = bluffKey;
			showAllBluffLies = false;
		}

		// Centralize TV presentation beats (celebrations, round intros, reveal slam, lock cascade, joins)
		const directed = directSnapshot(directorState, current);
		directorState = directed.state;

		if (directed.revealSlamNonce !== null) {
			revealSlamNonce = directed.revealSlamNonce;
		}
		newlyLockedIds = directed.newlyLockedIds;

		if (directed.newlyJoinedIds.length > 0) {
			newlyJoinedIds = directed.newlyJoinedIds;
			if (newlyJoinedTimer) clearTimeout(newlyJoinedTimer);
			newlyJoinedTimer = setTimeout(() => {
				newlyJoinedTimer = null;
				newlyJoinedIds = [];
			}, 1400);
		}

		if (directed.cutscene) {
			if (
				shouldReplaceCutscene(
					activeCutscene?.kind ?? null,
					directed.cutscene.kind,
					directed.phaseChanged
				)
			) {
				activeCutscene = directed.cutscene;
			}
		} else if (directed.clearCutscene) {
			activeCutscene = null;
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
				current.phase === 'imposter-clue' ||
				current.phase === 'imposter-vote' ||
				current.phase === 'scatter-write' ||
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
		} else if (
			directed.newlyLockedIds.length > 0 &&
			current.settings?.sound &&
			(current.settings.sfxVolume ?? 0) > 0
		) {
			playSfx('lock');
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
		if (typeof window !== 'undefined') {
			const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			const pref = localStorage.getItem('chasse-tv-video');
			if (pref === '0' || (pref === null && reduced)) {
				stageVideoOn = false;
			} else {
				void ensureStageVideoLoaded();
			}
		}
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
			if (newlyJoinedTimer) clearTimeout(newlyJoinedTimer);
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
			activeCutscene = null;
			return;
		}
		if (event.key === 'c' || event.key === 'C') {
			previewCutscene();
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
			if (activeCutscene) {
				activeCutscene = null;
				return;
			}
			if (snap?.phase === 'taboo') tvAction('taboo', { verb: 'buzz' });
			else tvAction('next');
		}
	}}
/>

<main class="relative flex h-dvh max-h-dvh w-full flex-col overflow-hidden text-paper">
	<div aria-hidden="true" class="pointer-events-none fixed inset-0 z-0 overflow-hidden">
		{#if stageVideoOn && stageVideoSrc}
			<SeamlessStageVideo
				src={stageVideoSrc}
				opacityClass={inActiveStage ? 'opacity-45' : 'opacity-75'}
			/>
		{/if}
		<div
			class="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(20,14,9,0.22)_0%,rgba(20,14,9,0.74)_100%)]"
		></div>
		<div
			class="stage-ambient-glow absolute inset-0 transition-opacity duration-700 {inActiveStage
				? 'opacity-25'
				: 'opacity-65'}"
		></div>
		<div
			class="stage-idle-sweep absolute inset-y-0 -left-1/3 w-2/3 transition-opacity duration-700 {inActiveStage
				? 'opacity-15'
				: 'opacity-45'}"
		></div>
		{#if snap?.isFinalRound && inActiveStage}
			<div class="finale-stage-vignette absolute inset-0"></div>
		{/if}
		{#if snap?.phase === 'results' && activeCutscene?.kind !== 'podium'}
			<div class="podium-stage-glow absolute inset-0"></div>
		{/if}
	</div>
	<ConfettiBurst nonce={snap?.celebration?.nonce ?? 0} kind={snap?.celebration?.kind} />
	<TvCutscene cutscene={activeCutscene} onDone={() => (activeCutscene = null)} />
	{#if !armed}
		<button
			type="button"
			class="fixed inset-0 z-40 flex items-center justify-center bg-ink/80 text-center backdrop-blur-xs"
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
						class="finale-pill-pulse rounded-full bg-gold px-3.5 py-1 text-xs font-black tracking-widest text-ink uppercase shadow-lg md:text-sm"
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

								<div class="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
									<button
										type="button"
										class="flex-1 rounded-xl py-2 text-xs font-extrabold uppercase {stageVideoOn
											? 'bg-lime/20 text-lime'
											: 'bg-white/10 text-paper/65'}"
										onclick={toggleStageVideo}
									>
										Stage Video: {stageVideoOn ? (stageVideoCached ? 'On · Cached' : 'On') : 'Off'}
									</button>
									<button
										type="button"
										class="flex-1 rounded-xl bg-gold/20 py-2 text-xs font-extrabold text-gold uppercase transition hover:bg-gold hover:text-ink"
										onclick={previewCutscene}
									>
										Test Cutscene
									</button>
								</div>
							</div>
						</div>
					{/if}
				{/if}
			</div>
		</header>
	{/if}

	<div class="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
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
							{snap.mode === 'taboo' ? 'seats' : 'rounds'}{snap.deckNote
								? ` · ${snap.deckNote}`
								: ''}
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
						<p
							class="mt-2 font-sans text-[clamp(1.1rem,2.4vh,1.75rem)] font-extrabold text-paper/85"
						>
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
					<div class="flex min-h-0 flex-wrap content-start gap-3 overflow-y-auto pt-11 pb-1">
						{#each ranked as player (player.id)}
							{@const react = latestReactionByPlayer.get(player.id)}
							{@const isFresh = newlyJoinedSet.has(player.id)}
							<span
								animate:flip={{ duration: 320 }}
								class="avatar-join relative flex items-center gap-2.5 rounded-full border py-2 pr-6 pl-2.5 font-sans text-xl font-extrabold md:text-2xl {isFresh
									? 'join-welcome border-lime bg-lime/20'
									: 'border-white/15 bg-white/10'}"
							>
								{#if react}
									{#key react.id}
										<span
											class="anchored-react pointer-events-none absolute -top-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-lime/80 bg-ink/95 px-2.5 py-0.5 whitespace-nowrap shadow-xl"
										>
											<span class="text-xl leading-none">{react.emoji}</span>
											{#if react.label}
												<span class="font-sans text-[10px] font-black text-lime uppercase">
													{react.label}
												</span>
											{/if}
										</span>
									{/key}
								{/if}
								<PlayerAvatar
									avatar={player.avatar}
									avatarColor={player.avatarColor}
									avatarUrl={player.avatarUrl}
									name={player.name}
									size="sm"
									ring={isFresh}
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
					<p class="text-sm font-black tracking-[0.45em] text-lime uppercase">Final Podium</p>
					{#if snap.hostLine}
						<h1
							class="mx-auto mt-1 max-w-4xl font-sans text-[clamp(1.5rem,4vh,3.25rem)] leading-tight font-extrabold tracking-tight"
						>
							{snap.hostLine}
						</h1>
					{/if}
				</div>

				{#if podium.length > 0 && activeCutscene?.kind !== 'podium'}
					<div
						class="mx-auto grid w-full shrink-0 items-end gap-4 pt-6 {podium.length === 1
							? 'max-w-sm grid-cols-1'
							: podium.length === 2
								? 'max-w-2xl grid-cols-2'
								: 'max-w-5xl grid-cols-3'}"
					>
						{#each podium as slot (slot.player.id)}
							{@const slotDelay = podiumDelayMs(slot.rank)}
							{@const react = latestReactionByPlayer.get(slot.player.id)}
							<div
								class="relative flex min-w-0 flex-col items-center {slot.rank === 1
									? 'podium-rise-1'
									: slot.rank === 2
										? 'podium-rise-2'
										: 'podium-rise-3'}"
								style:--podium-delay="{slotDelay}ms"
							>
								{#if react}
									{#key react.id}
										<span
											class="anchored-react pointer-events-none absolute -top-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-2 border-lime/80 bg-ink/95 px-3 py-1 whitespace-nowrap shadow-2xl"
										>
											<span class="text-2xl leading-none">{react.emoji}</span>
											{#if react.label}
												<span class="font-sans text-xs font-black text-lime uppercase">
													{react.label}
												</span>
											{/if}
										</span>
									{/key}
								{/if}
								{#if slot.rank === 1}
									<span
										aria-hidden="true"
										class="crown-ceremony mb-1 text-4xl leading-none select-none md:text-5xl"
										style:--crown-delay="{slotDelay + 520}ms"
									>
										👑
									</span>
								{/if}
								<div class="relative mb-2.5 {slot.rank === 1 ? 'champ-float' : 'avatar-idle-bob'}">
									{#if slot.rank === 1}
										<span
											aria-hidden="true"
											class="champ-aura pointer-events-none absolute -inset-3 rounded-full border-3 border-gold/75"
										></span>
									{/if}
									<PlayerAvatar
										avatar={slot.player.avatar}
										avatarColor={slot.player.avatarColor}
										avatarUrl={slot.player.avatarUrl}
										name={slot.player.name}
										size={slot.rank === 1 ? 'xl' : 'lg'}
										ring={slot.rank === 1}
									/>
								</div>
								<div
									class="flex w-full flex-col items-center justify-between rounded-t-3xl rounded-b-2xl border-2 px-4 py-4 text-center shadow-2xl {slot.rank ===
									1
										? 'min-h-44 border-lime bg-lime text-ink sm:min-h-52 sm:py-5'
										: slot.rank === 2
											? 'min-h-34 border-paper/45 bg-white/18 text-paper sm:min-h-40'
											: 'min-h-28 border-gold/45 bg-gold/15 text-paper sm:min-h-32'}"
								>
									<span
										class="rounded-full px-3.5 py-0.5 text-sm font-black tracking-widest uppercase {slot.rank ===
										1
											? 'bg-ink text-lime'
											: slot.rank === 2
												? 'bg-paper text-ink'
												: 'bg-gold text-ink'}"
									>
										#{slot.rank}
									</span>
									<p
										class="mt-1.5 w-full truncate font-sans text-[clamp(1.2rem,2.6vh,1.9rem)] leading-tight font-extrabold"
									>
										{slot.player.name}
									</p>
									<p
										class="mt-0.5 text-[clamp(1.75rem,4vh,3rem)] leading-none font-black tabular-nums"
									>
										{slot.player.gameScore}
									</p>
									<p
										class="mt-0.5 font-sans text-xs font-extrabold tracking-wide uppercase tabular-nums {slot.rank ===
										1
											? 'text-ink/75'
											: 'text-paper/75'}"
									>
										Room {slot.player.score}
									</p>
									{#if slot.player.title}
										<p
											class="mt-1.5 rounded-full px-3 py-0.5 font-sans text-xs font-extrabold tracking-wide uppercase {slot.rank ===
											1
												? 'bg-ink/15 text-ink'
												: 'bg-white/10 text-gold'}"
										>
											{slot.player.title}
										</p>
									{/if}
									{#if slot.player.statLine}
										<p
											class="mt-1 font-sans text-[11px] font-bold {slot.rank === 1
												? 'text-ink/80'
												: 'text-paper/75'}"
										>
											{slot.player.statLine}
										</p>
									{/if}
									{#if slot.player.rankTitle}
										<p
											class="mt-0.5 font-sans text-[10px] font-black tracking-widest uppercase {slot.rank ===
											1
												? 'text-ink/70'
												: 'text-lime/90'}"
										>
											{slot.player.rankTitle}
										</p>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}

				{#if ranked.length > 3}
					<ol class="mx-auto grid max-h-[22vh] min-h-0 w-full max-w-5xl gap-2 overflow-y-auto">
						{#each ranked.slice(3) as player, idx (player.id)}
							<li
								class="flex items-center justify-between gap-4 rounded-2xl bg-white/10 px-5 py-2.5"
							>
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
									<span class="text-right tabular-nums">
										<span class="block text-2xl leading-none font-black">{player.gameScore}</span>
										<span class="block font-sans text-[11px] font-bold text-paper/65">
											Room {player.score}
										</span>
									</span>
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
						<h1
							class="mt-1 text-[clamp(3.5rem,11vh,7.5rem)] leading-none font-black tracking-tight"
						>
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
						class="grid min-h-0 gap-3 overflow-y-auto pt-11 pb-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
					>
						{#each ranked as player, idx (player.id)}
							{@const react = latestReactionByPlayer.get(player.id)}
							{@const isFresh = newlyJoinedSet.has(player.id)}
							<div
								animate:flip={{ duration: 320 }}
								class="avatar-join relative flex min-w-0 flex-col items-center rounded-3xl border px-4 py-4 text-center {isFresh
									? 'join-welcome border-lime bg-lime/20'
									: idx === 0 && player.score > 0
										? 'border-lime/60 bg-lime/15'
										: 'border-white/10 bg-white/10'}"
							>
								{#if react}
									{#key react.id}
										<span
											class="anchored-react pointer-events-none absolute -top-8 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-lime/80 bg-ink/95 px-2.5 py-0.5 whitespace-nowrap shadow-xl"
										>
											<span class="text-xl leading-none">{react.emoji}</span>
											{#if react.label}
												<span class="font-sans text-[10px] font-black text-lime uppercase">
													{react.label}
												</span>
											{/if}
										</span>
									{/key}
								{/if}
								{#if player.score > 0}
									<span
										class="absolute top-3 left-3 rounded-full bg-ink/85 px-2.5 py-0.5 text-xs font-black text-lime"
									>
										#{idx + 1}
									</span>
								{/if}
								<div class="avatar-idle-bob" style:animation-delay="{idx * 180}ms">
									<PlayerAvatar
										avatar={player.avatar}
										avatarColor={player.avatarColor}
										avatarUrl={player.avatarUrl}
										name={player.name}
										size="md"
										ring={isFresh || (idx === 0 && player.score > 0)}
									/>
								</div>
								<p class="mt-2 w-full truncate font-sans text-xl font-extrabold md:text-2xl">
									{player.name}
								</p>
								<p class="mt-0.5 text-2xl font-black text-lime tabular-nums">{player.score}</p>
								{#if player.score > 0}
									<p class="font-sans text-[11px] font-bold tracking-wider text-paper/65 uppercase">
										Room total
									</p>
								{/if}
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

					<div
						class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 overflow-y-auto py-1 text-center"
					>
						<div class="my-auto flex w-full flex-col items-center gap-3 md:gap-3.5">
							{#if snap.taboo?.rule}
								<div class="flex shrink-0 flex-wrap items-center justify-center gap-2.5">
									<span
										class="rounded-full border border-gold/50 bg-gold/15 px-4 py-1 text-base font-black tracking-[0.2em] text-gold uppercase md:text-lg"
									>
										{snap.taboo.rule}
									</span>
									{#if tabooCastPlayers}
										{#if tabooCastPlayers.guesser}
											<span
												class="flex items-center gap-1.5 rounded-full border border-lime/60 bg-lime/15 py-1 pr-3 pl-1.5 font-sans text-sm font-extrabold text-lime md:text-base"
											>
												<PlayerAvatar
													avatar={tabooCastPlayers.guesser.avatar}
													avatarColor={tabooCastPlayers.guesser.avatarColor}
													avatarUrl={tabooCastPlayers.guesser.avatarUrl}
													name={tabooCastPlayers.guesser.name}
													size="xs"
												/>
												<span class="uppercase opacity-80">Guesses:</span>
												<span class="text-paper">{tabooCastPlayers.guesser.name}</span>
											</span>
										{/if}
										{#if tabooCastPlayers.clues.length > 0}
											<span
												class="flex items-center gap-1.5 rounded-full border border-gold/50 bg-gold/15 py-1 pr-3 pl-2 font-sans text-sm font-extrabold text-gold md:text-base"
											>
												<span class="uppercase opacity-80">Clues:</span>
												<span class="text-paper">
													{tabooCastPlayers.clues.map((p) => p.name).join(', ')}
												</span>
											</span>
										{/if}
										{#if tabooCastPlayers.referee}
											<span
												class="flex items-center gap-1.5 rounded-full border border-hot/55 bg-hot/15 py-1 pr-3 pl-1.5 font-sans text-sm font-extrabold text-hot md:text-base"
											>
												<PlayerAvatar
													avatar={tabooCastPlayers.referee.avatar}
													avatarColor={tabooCastPlayers.referee.avatarColor}
													avatarUrl={tabooCastPlayers.referee.avatarUrl}
													name={tabooCastPlayers.referee.name}
													size="xs"
												/>
												<span class="uppercase opacity-80">Ref:</span>
												<span class="text-paper">{tabooCastPlayers.referee.name}</span>
											</span>
										{/if}
									{:else}
										<p class="font-sans text-lg font-extrabold text-paper/90 md:text-xl">
											{snap.taboo.seatLabel}
										</p>
									{/if}
								</div>
							{/if}

							{#if bluffStepInfo}
								<div class="flex shrink-0 flex-col items-center gap-1">
									<span
										class="rounded-full border border-gold/50 bg-gold/15 px-4 py-1 text-sm font-black tracking-[0.22em] text-gold uppercase md:text-base"
									>
										{bluffStepInfo.step}
									</span>
									{#if bluffStepInfo.hint}
										<p class="font-sans text-sm font-bold text-paper/80 md:text-base">
											{bluffStepInfo.hint}
										</p>
									{/if}
								</div>
							{/if}

							{#if snap.stamp || snap.celebration || snap.reveal?.fastest}
								<div class="flex shrink-0 flex-wrap items-center justify-center gap-2.5">
									{#key `${snap.phase}-${snap.stamp}-${revealSlamNonce}-${snap.speakNonce}`}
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
										{#key `cel-${snap.celebration.nonce}`}
											<span
												class="celebration-slam flex flex-wrap items-center justify-center gap-2 rounded-full border-2 px-5 py-1.5 font-sans text-base font-black shadow-xl md:text-lg {snap
													.celebration.kind === 'finale'
													? 'border-gold bg-gold/25 text-gold'
													: 'border-lime bg-lime/20 text-lime'}"
											>
												{#if leader && snap.celebration.kind === 'lead-change'}
													<PlayerAvatar
														avatar={leader.avatar}
														avatarColor={leader.avatarColor}
														avatarUrl={leader.avatarUrl}
														name={leader.name}
														size="xs"
														ring
													/>
												{/if}
												<span class="tracking-widest uppercase">{snap.celebration.headline}</span>
												{#if snap.celebration.subline}
													<span class="text-paper">· {snap.celebration.subline}</span>
												{/if}
											</span>
										{/key}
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
										{#key `bluff-h-${revealSlamNonce}`}
											<h1
												class="reveal-slam-headline shrink-0 font-sans font-extrabold tracking-tight text-lime {revealSizeClass(
													snap.prompt
												)}"
											>
												{snap.prompt}
											</h1>
										{/key}
									{/if}
								{/if}

								{#if snap.reveal?.bluffBreakdown && snap.reveal.bluffBreakdown.length > 0}
									<div
										class="bluff-stage-perspective grid max-h-[44vh] min-h-0 w-full max-w-5xl gap-2.5 overflow-y-auto pr-1 text-left {bluffHeadlineCards
											.primary.length >= 5
											? 'md:grid-cols-2 xl:grid-cols-3'
											: 'md:grid-cols-2'}"
									>
										{#each bluffHeadlineCards.primary as card, cardIdx (card.id)}
											<div
												class="flex flex-col justify-between gap-2 rounded-2xl border-2 p-3 md:p-3.5 {card.isTruth
													? 'bluff-truth-flip border-lime bg-lime/15 shadow-lg'
													: card.fooled.length > 0
														? 'chip-pop border-gold/50 bg-white/10'
														: 'chip-pop border-white/15 bg-white/6'}"
												style:animation-delay={card.isTruth ? '0ms' : `${180 + cardIdx * 70}ms`}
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
															: card.fooled.length > 0 && card.pointsEarned > 0
																? 'bg-gold text-ink'
																: 'bg-white/10 text-paper/65'}"
													>
														{card.isTruth
															? 'Truth'
															: card.fooled.length > 0 && card.pointsEarned > 0
																? `+${card.pointsEarned}`
																: card.author
																	? 'Lie'
																	: 'Decoy'}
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
													{:else if card.isTruth}
														<span class="font-sans text-xs font-extrabold text-lime uppercase">
															Real meaning
														</span>
													{:else}
														<span class="font-sans text-xs font-bold text-paper/60 uppercase">
															House decoy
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
																	class="chip-pop flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 font-sans text-xs font-extrabold {card.isTruth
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
									{#if bluffHeadlineCards.extra.length > 0 || (showAllBluffLies && snap.reveal.bluffBreakdown.length > 2)}
										<button
											type="button"
											class="shrink-0 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 font-sans text-xs font-extrabold text-paper/85 uppercase transition hover:bg-white/20"
											onclick={() => (showAllBluffLies = !showAllBluffLies)}
										>
											{showAllBluffLies
												? 'Show headline only'
												: `Show all ${snap.reveal.bluffBreakdown.length} lies & votes (+${bluffHeadlineCards.extra.length})`}
										</button>
									{/if}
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
							{:else if snap.phase === 'imposter-clue'}
								<span
									class="rounded-full border border-gold/50 bg-gold/15 px-4 py-1 text-sm font-black tracking-[0.22em] text-gold uppercase md:text-base"
								>
									Step 1 of 3 · Secret Roles Dealt
								</span>
								<h1
									class="prompt-enter text-[clamp(2rem,6vh,4.5rem)] leading-tight font-black tracking-tight uppercase"
								>
									Check Your Phone &amp; Send a Clue
								</h1>
								<p class="max-w-2xl font-sans text-lg font-bold text-paper/80 md:text-xl">
									One player is the hidden Imposter. Give a subtle 1–3 word clue without naming the
									secret French word!
								</p>
							{:else if snap.phase === 'imposter-vote' && snap.imposter}
								<span
									class="rounded-full border border-hot/55 bg-hot/15 px-4 py-1 text-sm font-black tracking-[0.22em] text-hot uppercase md:text-base"
								>
									Step 2 of 3 · Who Is the Imposter?
								</span>
								<div
									class="grid max-h-[42vh] min-h-0 w-full max-w-5xl gap-2.5 overflow-y-auto pr-1 text-left sm:grid-cols-2 lg:grid-cols-3"
								>
									{#each snap.imposter.clues as item (item.playerId)}
										<div
											class="chip-pop flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3"
										>
											<PlayerAvatar
												avatar={item.avatar}
												avatarColor={item.avatarColor}
												avatarUrl={item.avatarUrl}
												name={item.name}
												size="sm"
											/>
											<div class="min-w-0 flex-1">
												<p
													class="truncate font-sans text-xs font-extrabold tracking-wider text-gold uppercase"
												>
													{item.name}
												</p>
												<p class="font-sans text-lg leading-snug font-black text-paper md:text-xl">
													“{item.clue}”
												</p>
											</div>
										</div>
									{/each}
								</div>
							{:else if snap.phase === 'imposter-reveal' && snap.imposter?.reveal}
								{@const rev = snap.imposter.reveal}
								<span
									class="rounded-full border px-4 py-1 text-sm font-black tracking-[0.22em] uppercase md:text-base {rev.caught
										? 'border-lime/60 bg-lime/15 text-lime'
										: 'border-hot/60 bg-hot/15 text-hot'}"
								>
									Step 3 of 3 · {rev.caught ? 'Imposter Caught!' : 'Imposter Escaped!'}
								</span>
								<div class="flex flex-wrap items-center justify-center gap-4">
									{#key `imp-${revealSlamNonce}`}
										<div
											class="imposter-spotlight relative flex items-center gap-3 overflow-hidden rounded-3xl border-2 border-hot bg-hot/20 px-5 py-3 shadow-2xl"
										>
											<PlayerAvatar
												avatar={rev.imposter.avatar}
												avatarColor={rev.imposter.avatarColor}
												avatarUrl={rev.imposter.avatarUrl}
												name={rev.imposter.name}
												size="md"
												ring
											/>
											<div class="text-left">
												<p class="text-xs font-black tracking-widest text-hot uppercase">
													The Imposter
												</p>
												<p class="font-sans text-2xl font-black text-paper md:text-3xl">
													{rev.imposter.name}
												</p>
											</div>
										</div>
										<div class="imposter-secret-pop text-left">
											<p class="text-xs font-black tracking-widest text-lime uppercase">
												Secret Word
											</p>
											<p class="font-sans text-2xl font-extrabold text-lime md:text-3xl">
												{rev.secretWord}
											</p>
											<p class="font-sans text-sm font-bold text-paper/80">{rev.secretEnglish}</p>
										</div>
									{/key}
								</div>
								<div
									class="grid max-h-[28vh] min-h-0 w-full max-w-5xl gap-2 overflow-y-auto pr-1 text-left sm:grid-cols-2 lg:grid-cols-3"
								>
									{#each rev.suspects as item (item.player.playerId)}
										<div
											class="rounded-2xl border px-3.5 py-2.5 transition-opacity duration-500 {item.isImposter
												? 'border-hot bg-hot/18 shadow-lg'
												: 'border-white/15 bg-white/6 opacity-75'}"
										>
											<div class="flex items-center justify-between gap-2">
												<span
													class="flex min-w-0 items-center gap-1.5 font-sans text-sm font-extrabold"
												>
													<PlayerAvatar
														avatar={item.player.avatar}
														avatarColor={item.player.avatarColor}
														avatarUrl={item.player.avatarUrl}
														name={item.player.name}
														size="xs"
													/>
													<span class="truncate">{item.player.name}</span>
												</span>
												<span class="font-sans text-xs font-bold text-gold">
													{item.voters.length} vote{item.voters.length === 1 ? '' : 's'}
												</span>
											</div>
											<p class="mt-1 font-sans text-xs font-semibold text-paper/80">
												“{item.clue}”
											</p>
											{#if item.voters.length > 0}
												<p class="mt-1 font-sans text-[11px] font-bold text-paper/70">
													Voted by: {item.voters.map((v) => v.name).join(', ')}
												</p>
											{/if}
										</div>
									{/each}
								</div>
							{:else if snap.phase === 'scatter-write' && snap.scatter}
								<div class="flex flex-wrap items-center justify-center gap-4">
									{#key `sw-letter-${snap.round}-${snap.scatter.letter}`}
										<div
											class="scatter-letter-stamp grid h-24 w-24 shrink-0 place-items-center rounded-3xl border-4 border-lime bg-lime text-6xl font-black text-ink shadow-2xl md:h-28 md:w-28 md:text-7xl"
										>
											{snap.scatter.letter}
										</div>
									{/key}
									<div class="text-left">
										<p class="text-xs font-black tracking-[0.28em] text-lime uppercase md:text-sm">
											Le Petit Bac · Letter {snap.scatter.letter}
										</p>
										<h1
											class="font-sans text-[clamp(1.75rem,4.5vh,3.25rem)] leading-tight font-extrabold"
										>
											{snap.scatter.themeFrench}
										</h1>
										<p class="font-sans text-base font-bold text-gold md:text-lg">
											{snap.scatter.themeEnglish}
										</p>
									</div>
								</div>
								<div class="grid w-full max-w-4xl gap-2.5 text-left sm:grid-cols-2">
									{#each snap.scatter.prompts as prompt, idx (`sw-${idx}`)}
										<div
											class="chip-pop flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3"
										>
											<span
												class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lime text-lg font-black text-ink"
											>
												{idx + 1}
											</span>
											<p
												class="font-sans text-base leading-snug font-extrabold text-paper md:text-lg"
											>
												{prompt}
											</p>
										</div>
									{/each}
								</div>
							{:else if snap.phase === 'scatter-judging' && snap.scatter}
								<div
									class="grid h-24 w-24 place-items-center rounded-3xl border-4 border-gold bg-gold/20 text-6xl font-black text-gold shadow-xl"
								>
									{snap.scatter.letter}
								</div>
								<h1 class="text-[clamp(2rem,5.5vh,4rem)] leading-tight font-black uppercase">
									Checking French Answers…
								</h1>
								<p class="font-sans text-lg font-bold text-paper/80">
									Validating vocabulary, starting letter, and catching duplicates!
								</p>
							{:else if snap.phase === 'scatter-reveal' && snap.scatter}
								<div class="flex flex-wrap items-center justify-center gap-3">
									{#key `sr-letter-${revealSlamNonce}`}
										<span
											class="scatter-letter-stamp grid h-12 w-12 place-items-center rounded-2xl bg-lime text-3xl font-black text-ink shadow-lg"
										>
											{snap.scatter.letter}
										</span>
									{/key}
									<h1
										class="reveal-slam-headline font-sans text-[clamp(1.4rem,3.6vh,2.5rem)] font-extrabold text-lime"
									>
										{snap.scatter.themeFrench}
									</h1>
									{#if snap.scatter.judgedBy}
										<span
											class="rounded-full border border-white/20 bg-white/10 px-3 py-0.5 font-sans text-xs font-extrabold text-gold uppercase"
										>
											{snap.scatter.judgedBy === 'ai'
												? 'AI French Judge'
												: snap.scatter.judgedBy === 'host'
													? 'Host Reviewed'
													: 'Auto Check'}
										</span>
									{/if}
								</div>
								{#if snap.scatter.categories && snap.scatter.categories.length > 0}
									<div
										class="grid max-h-[42vh] min-h-0 w-full max-w-5xl gap-2.5 overflow-y-auto pr-1 text-left sm:grid-cols-2"
									>
										{#each snap.scatter.categories as cat (cat.index)}
											<div class="rounded-2xl border border-white/15 bg-white/8 p-3">
												<p class="font-sans text-xs font-black tracking-wider text-lime uppercase">
													{cat.index + 1}. {cat.prompt}
												</p>
												<div class="mt-2 grid gap-1.5">
													{#each cat.answers as ans (ans.playerId)}
														<div
															class="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 font-sans text-xs {ans.status ===
															'unique'
																? 'border-lime/55 bg-lime/15 text-paper'
																: ans.status === 'duplicate'
																	? 'border-gold/45 bg-gold/12 text-paper/90'
																	: 'border-white/10 bg-ink/50 text-paper/60'}"
														>
															<span class="flex min-w-0 items-center gap-1.5">
																<PlayerAvatar
																	avatar={ans.avatar}
																	avatarColor={ans.avatarColor}
																	avatarUrl={ans.avatarUrl}
																	name={ans.playerName}
																	size="xs"
																/>
																<span class="font-extrabold">{ans.playerName}:</span>
																<span class="truncate font-semibold">
																	{ans.raw || '—'}
																	{#if ans.correction && ans.correction.toLowerCase() !== ans.raw.toLowerCase()}
																		<span class="text-lime"> ({ans.correction})</span>
																	{/if}
																</span>
															</span>
															<span
																class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase {ans.status ===
																'unique'
																	? 'bg-lime text-ink'
																	: ans.status === 'duplicate'
																		? 'bg-gold text-ink'
																		: 'bg-hot/25 text-hot'}"
															>
																{ans.status === 'unique'
																	? `+${ans.points}`
																	: ans.status === 'duplicate'
																		? 'Dup · 0'
																		: ans.status === 'empty'
																			? 'Blank'
																			: ans.reason || 'Invalid'}
															</span>
														</div>
													{/each}
												</div>
											</div>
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
									{#key `rev-h-${revealSlamNonce}`}
										<h1
											class="reveal-slam-headline shrink-0 font-sans font-extrabold tracking-tight text-lime {revealSizeClass(
												snap.reveal?.correctText
											)}"
										>
											{snap.reveal?.correctText}
										</h1>
									{/key}
								{/if}

								{#if snap.roundMode === 'phrase' && phraseTiles.length > 0}
									{#key `ptiles-${revealSlamNonce}`}
										<div class="flex shrink-0 flex-wrap items-center justify-center gap-1.5 pt-0.5">
											{#each phraseTiles as tileText, tIdx (`pt-${tIdx}`)}
												<span
													class="phrase-tile-snap rounded-xl border-2 border-lime/80 bg-lime/15 px-3 py-1 font-sans text-base font-black text-lime shadow-md md:text-lg"
													style:animation-delay="{tIdx * 65}ms"
												>
													{tileText}
												</span>
											{/each}
										</div>
									{/key}
								{/if}

								{#if snap.prompt}
									<p
										class="max-w-3xl shrink-0 font-sans text-[clamp(1.05rem,2.4vh,1.65rem)] leading-snug font-bold text-paper/85"
									>
										{snap.prompt}
									</p>
								{/if}

								{#if (snap.roundMode === 'eclair' || snap.roundMode === 'phrase') && visibleOptionBreakdown.length > 0}
									{#if snap.roundMode === 'phrase'}
										<p class="text-xs font-black tracking-[0.28em] text-paper/65 uppercase">
											Everyone’s Answers
										</p>
									{/if}
									<div
										class="grid max-h-[30vh] min-h-0 w-full max-w-4xl gap-2 overflow-y-auto pr-1 text-left sm:grid-cols-2"
									>
										{#each visibleOptionBreakdown as item, idx (`opt-${idx}`)}
											<div
												class="reveal-slam-card flex flex-col gap-1.5 rounded-2xl border px-3.5 py-2.5 {item.correct
													? snap.roundMode === 'eclair'
														? 'eclair-correct-glow border-lime bg-lime/18 shadow-lg'
														: 'border-lime/70 bg-lime/15'
													: 'border-white/15 bg-white/8 opacity-80'}"
												style:animation-delay="{idx * 65}ms"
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
																class="chip-pop flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 font-sans text-xs font-extrabold {item.correct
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
									{#key `taboo-${snap.stamp === 'BUZZ' ? snap.sfxNonce : 0}`}
										<div
											class="flex flex-col items-center gap-2 {snap.stamp === 'BUZZ'
												? 'taboo-buzz-shake'
												: ''}"
										>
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
										</div>
									{/key}
								{:else}
									<h1
										class="text-[clamp(2.25rem,6.5vh,4.5rem)] leading-tight font-black tracking-tight uppercase"
									>
										Eyes on the phone
									</h1>
								{/if}
							{:else if snap.prompt}
								<h1
									class="prompt-enter shrink-0 font-sans font-extrabold tracking-tight {promptSizeClass(
										snap.prompt
									)}"
								>
									{snap.prompt}
								</h1>
							{/if}

							{#if awaitingStageAnswers}
								<AvatarStageFeedback
									players={snap.players}
									mode="waiting"
									{newlyLockedIds}
									reactions={snap.reactions}
								/>
							{:else if inRevealStage && snap.roundMode !== 'taboo'}
								<AvatarStageFeedback
									players={snap.players}
									mode="reveal"
									fastestPlayerId={snap.reveal?.fastest?.playerId ?? null}
									{revealSlamNonce}
									reactions={snap.reactions}
								/>
							{/if}

							{#if snap.hostLine}
								<p
									class="max-w-3xl shrink-0 font-sans text-[clamp(1.05rem,2.4vh,1.65rem)] leading-snug font-extrabold text-paper/95"
								>
									{snap.hostLine}
								</p>
							{/if}

							{#if snap.pronunciation && (snap.phase === 'reveal' || snap.phase === 'bluff-reveal' || snap.phase === 'imposter-reveal')}
								<p
									class="max-w-3xl shrink-0 rounded-2xl border border-gold/30 bg-gold/10 px-4 py-2 font-sans text-[clamp(0.95rem,2vh,1.3rem)] leading-snug font-bold text-gold"
								>
									<span class="mr-1.5 text-xs font-black tracking-widest text-lime uppercase">
										Cheat Code:
									</span>{snap.pronunciation}
								</p>
							{/if}
						</div>
					</div>

					<div class="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-3">
						<div class="flex flex-1 flex-wrap items-center justify-center gap-2.5">
							{#each unanchoredReactions as reaction (reaction.id)}
								{@const who = playerById.get(reaction.playerId)}
								<span
									class="float inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/12 py-1 pr-3 pl-1.5 shadow-lg"
								>
									{#if who}
										<PlayerAvatar
											avatar={who.avatar}
											avatarColor={who.avatarColor}
											avatarUrl={who.avatarUrl}
											name={who.name}
											size="xs"
										/>
									{/if}
									<span class="text-3xl leading-none md:text-4xl">{reaction.emoji}</span>
								</span>
							{/each}
						</div>
						{#if inRevealStage}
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
					{revealSlamNonce}
					{playerQr}
					roomCode={snap.code}
				/>
			</div>
		{/if}
	</div>
	{#if snap && unanchoredReactions.length > 0}
		<div aria-hidden="true" class="pointer-events-none fixed inset-0 z-40 overflow-hidden">
			{#each unanchoredReactions as reaction, idx (reaction.id)}
				{@const who = playerById.get(reaction.playerId)}
				<div
					class="reaction-rocket absolute bottom-8 flex items-center gap-2.5 rounded-full border-2 border-lime/65 bg-ink/90 py-1.5 pr-4 pl-2 shadow-2xl"
					style="left: {reactionLeftPct(reaction.id, idx)}%;"
				>
					{#if who}
						<PlayerAvatar
							avatar={who.avatar}
							avatarColor={who.avatarColor}
							avatarUrl={who.avatarUrl}
							name={who.name}
							size="sm"
							ring
						/>
					{/if}
					<span class="text-3xl leading-none md:text-4xl">{reaction.emoji}</span>
					<div class="text-left leading-tight">
						{#if reaction.label}
							<p
								class="font-sans text-sm font-black tracking-wide text-lime uppercase md:text-base"
							>
								{reaction.label}
							</p>
							<p class="font-sans text-[11px] font-bold text-paper/80">
								{who ? `${who.name} · ` : ''}{reaction.english ?? ''}
							</p>
						{:else if who}
							<p class="font-sans text-sm font-black text-paper">{who.name}</p>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</main>

<style>
	.stage-ambient-glow {
		background:
			radial-gradient(circle at 18% 22%, rgba(223, 242, 90, 0.12), transparent 45%),
			radial-gradient(circle at 82% 76%, rgba(255, 193, 77, 0.14), transparent 48%);
		animation: ambient-drift 11s ease-in-out infinite alternate;
	}

	.stage-idle-sweep {
		background: linear-gradient(
			112deg,
			transparent 22%,
			rgba(223, 242, 90, 0.08) 48%,
			rgba(255, 193, 77, 0.12) 52%,
			transparent 78%
		);
		animation: idle-sweep 9.5s ease-in-out infinite;
	}

	.finale-stage-vignette {
		background: radial-gradient(
			ellipse at center,
			rgba(255, 193, 77, 0) 48%,
			rgba(255, 193, 77, 0.22) 84%,
			rgba(255, 77, 28, 0.3) 100%
		);
		animation: finale-glow 2.2s ease-in-out infinite alternate;
	}

	.podium-stage-glow {
		background: radial-gradient(
			ellipse at 50% 34%,
			rgba(255, 210, 96, 0.28) 0%,
			rgba(223, 242, 90, 0.12) 34%,
			rgba(20, 14, 9, 0.4) 85%
		);
		animation: podium-lights-up 2.2s ease-out forwards;
	}

	.finale-pill-pulse {
		animation: finale-pill 1.6s ease-in-out infinite alternate;
	}

	.stamp {
		animation: slam 0.34s cubic-bezier(0.14, 1.5, 0.35, 1) both;
	}

	.tick {
		animation: throb 0.6s ease-in-out infinite;
	}

	.float {
		animation: rise 1.6s ease-out both;
	}

	.avatar-join {
		animation: join-pop 0.45s cubic-bezier(0.18, 1.45, 0.32, 1) both;
	}

	.join-welcome {
		box-shadow: 0 0 28px rgba(223, 242, 90, 0.38);
	}

	.anchored-react {
		animation: anchored-pop 3.1s cubic-bezier(0.18, 1.45, 0.32, 1) forwards;
	}

	.avatar-idle-bob {
		animation: idle-bob 2.8s ease-in-out infinite;
	}

	.champ-float {
		animation: champ-bob 1.8s ease-in-out infinite;
	}

	.champ-aura {
		animation: champ-aura-pulse 1.5s ease-out infinite;
	}

	.crown-ceremony {
		animation:
			crown-slam-in 0.6s cubic-bezier(0.18, 1.6, 0.35, 1) var(--crown-delay, 1.8s) both,
			crown-bounce 1.2s ease-in-out calc(var(--crown-delay, 1.8s) + 0.6s) infinite;
	}

	.podium-rise-3 {
		animation: podium-up 0.65s cubic-bezier(0.18, 1.35, 0.35, 1) var(--podium-delay, 150ms) both;
	}

	.podium-rise-2 {
		animation: podium-up 0.65s cubic-bezier(0.18, 1.35, 0.35, 1) var(--podium-delay, 850ms) both;
	}

	.podium-rise-1 {
		animation: podium-champ-up 0.85s cubic-bezier(0.16, 1.48, 0.32, 1) var(--podium-delay, 1550ms)
			both;
	}

	.celebration-slam {
		animation: banner-slam 0.55s cubic-bezier(0.15, 1.55, 0.32, 1) both;
	}

	.reveal-slam-headline {
		animation: reveal-headline-slam 0.48s cubic-bezier(0.15, 1.5, 0.32, 1) both;
	}

	.reveal-slam-card {
		animation: chip-in 0.42s cubic-bezier(0.18, 1.4, 0.32, 1) both;
	}

	.phrase-tile-snap {
		animation: tile-snap-in 0.42s cubic-bezier(0.16, 1.55, 0.32, 1) both;
	}

	.bluff-stage-perspective {
		perspective: 1100px;
	}

	.bluff-truth-flip {
		transform-origin: center top;
		animation: truth-card-flip 0.68s cubic-bezier(0.18, 1.35, 0.32, 1) both;
	}

	.imposter-spotlight {
		box-shadow: 0 0 38px rgba(255, 77, 28, 0.45);
		animation: imposter-flare 0.62s cubic-bezier(0.16, 1.45, 0.32, 1) both;
	}

	.imposter-secret-pop {
		animation: chip-in 0.5s cubic-bezier(0.18, 1.45, 0.32, 1) 0.22s both;
	}

	.eclair-correct-glow {
		box-shadow: 0 0 26px rgba(223, 242, 90, 0.32);
	}

	.scatter-letter-stamp {
		animation: letter-stamp 0.52s cubic-bezier(0.16, 1.55, 0.32, 1) both;
	}

	.taboo-buzz-shake {
		animation: buzz-shake 0.45s ease-in-out both;
	}

	.prompt-enter {
		animation: prompt-pop 0.4s cubic-bezier(0.18, 1.3, 0.35, 1) both;
	}

	.chip-pop {
		animation: chip-in 0.38s cubic-bezier(0.18, 1.45, 0.35, 1) both;
	}

	.reaction-rocket {
		animation: rocket-up 3.4s cubic-bezier(0.22, 0.85, 0.32, 1) forwards;
	}

	@keyframes ambient-drift {
		0% {
			transform: scale(1) translate3d(-1.5%, -1%, 0);
		}
		100% {
			transform: scale(1.06) translate3d(1.5%, 1%, 0);
		}
	}

	@keyframes idle-sweep {
		0% {
			transform: translateX(-30%) skewX(-8deg);
		}
		50% {
			transform: translateX(170%) skewX(-8deg);
		}
		100% {
			transform: translateX(-30%) skewX(-8deg);
		}
	}

	@keyframes finale-glow {
		from {
			opacity: 0.7;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes podium-lights-up {
		0% {
			opacity: 0.15;
			transform: scale(0.85);
		}
		60% {
			opacity: 0.65;
			transform: scale(0.98);
		}
		100% {
			opacity: 1;
			transform: scale(1.04);
		}
	}

	@keyframes finale-pill {
		from {
			transform: scale(1);
			box-shadow: 0 0 10px rgba(255, 193, 77, 0.35);
		}
		to {
			transform: scale(1.06);
			box-shadow: 0 0 22px rgba(255, 193, 77, 0.7);
		}
	}

	@keyframes slam {
		0% {
			transform: scale(2.2) rotate(-9deg);
			opacity: 0;
		}
		70% {
			transform: scale(0.94) rotate(2deg);
			opacity: 1;
		}
		100% {
			transform: scale(1) rotate(-2deg);
			opacity: 1;
		}
	}

	@keyframes reveal-headline-slam {
		0% {
			transform: scale(1.32) translateY(-10px);
			opacity: 0;
		}
		65% {
			transform: scale(0.97) translateY(2px);
			opacity: 1;
		}
		100% {
			transform: scale(1) translateY(0);
			opacity: 1;
		}
	}

	@keyframes tile-snap-in {
		0% {
			opacity: 0;
			transform: translateY(22px) scale(0.72) rotate(-4deg);
		}
		68% {
			opacity: 1;
			transform: translateY(-4px) scale(1.08) rotate(1.5deg);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1) rotate(0deg);
		}
	}

	@keyframes truth-card-flip {
		0% {
			opacity: 0;
			transform: rotateX(-72deg) scale(0.92);
		}
		65% {
			opacity: 1;
			transform: rotateX(8deg) scale(1.03);
		}
		100% {
			opacity: 1;
			transform: rotateX(0deg) scale(1);
		}
	}

	@keyframes imposter-flare {
		0% {
			opacity: 0;
			transform: scale(0.65) rotate(-5deg);
		}
		65% {
			opacity: 1;
			transform: scale(1.08) rotate(1.5deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) rotate(0deg);
		}
	}

	@keyframes letter-stamp {
		0% {
			opacity: 0;
			transform: scale(2.1) rotate(-18deg);
		}
		68% {
			opacity: 1;
			transform: scale(0.94) rotate(5deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) rotate(0deg);
		}
	}

	@keyframes buzz-shake {
		0%,
		100% {
			transform: translateX(0);
		}
		18% {
			transform: translateX(-14px) rotate(-1.5deg);
		}
		38% {
			transform: translateX(14px) rotate(1.5deg);
		}
		58% {
			transform: translateX(-9px) rotate(-1deg);
		}
		78% {
			transform: translateX(6px) rotate(0.5deg);
		}
	}

	@keyframes throb {
		50% {
			transform: scale(1.12);
		}
	}

	@keyframes rise {
		from {
			transform: translateY(28px) scale(0.5);
			opacity: 0;
		}
		to {
			transform: translateY(0) scale(1);
			opacity: 1;
		}
	}

	@keyframes join-pop {
		0% {
			transform: translateY(24px) scale(0.62) rotate(-4deg);
			opacity: 0;
		}
		65% {
			transform: translateY(-5px) scale(1.06) rotate(1deg);
			opacity: 1;
		}
		100% {
			transform: translateY(0) scale(1) rotate(0deg);
			opacity: 1;
		}
	}

	@keyframes anchored-pop {
		0% {
			opacity: 0;
			transform: translate(-50%, 14px) scale(0.5) rotate(-8deg);
		}
		14% {
			opacity: 1;
			transform: translate(-50%, -6px) scale(1.12) rotate(4deg);
		}
		24% {
			opacity: 1;
			transform: translate(-50%, -2px) scale(1) rotate(-2deg);
		}
		78% {
			opacity: 1;
			transform: translate(-50%, -10px) scale(1) rotate(1deg);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -22px) scale(0.88) rotate(0deg);
		}
	}

	@keyframes idle-bob {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-6px);
		}
	}

	@keyframes champ-bob {
		0%,
		100% {
			transform: translateY(0) scale(1) rotate(-2deg);
		}
		50% {
			transform: translateY(-10px) scale(1.06) rotate(2deg);
		}
	}

	@keyframes champ-aura-pulse {
		0% {
			opacity: 0.85;
			transform: scale(0.95);
		}
		100% {
			opacity: 0;
			transform: scale(1.35);
		}
	}

	@keyframes crown-slam-in {
		0% {
			opacity: 0;
			transform: translateY(-48px) scale(1.6) rotate(-18deg);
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

	@keyframes crown-bounce {
		0%,
		100% {
			transform: translateY(0) rotate(-6deg);
		}
		50% {
			transform: translateY(-9px) rotate(6deg) scale(1.12);
		}
	}

	@keyframes podium-up {
		0% {
			transform: translateY(80px) scale(0.85);
			opacity: 0;
		}
		70% {
			transform: translateY(-8px) scale(1.03);
			opacity: 1;
		}
		100% {
			transform: translateY(0) scale(1);
			opacity: 1;
		}
	}

	@keyframes podium-champ-up {
		0% {
			transform: translateY(115px) scale(0.72);
			opacity: 0;
		}
		65% {
			transform: translateY(-16px) scale(1.08);
			opacity: 1;
		}
		100% {
			transform: translateY(0) scale(1);
			opacity: 1;
		}
	}

	@keyframes banner-slam {
		0% {
			transform: scale(0.4) translateY(-16px);
			opacity: 0;
		}
		65% {
			transform: scale(1.12) translateY(2px);
			opacity: 1;
		}
		100% {
			transform: scale(1) translateY(0);
			opacity: 1;
		}
	}

	@keyframes prompt-pop {
		from {
			transform: translateY(16px) scale(0.92);
			opacity: 0;
		}
		to {
			transform: translateY(0) scale(1);
			opacity: 1;
		}
	}

	@keyframes chip-in {
		0% {
			transform: scale(0.6) translateY(8px);
			opacity: 0;
		}
		70% {
			transform: scale(1.08) translateY(-2px);
			opacity: 1;
		}
		100% {
			transform: scale(1) translateY(0);
			opacity: 1;
		}
	}

	@keyframes rocket-up {
		0% {
			transform: translate(-50%, 40px) scale(0.55) rotate(-8deg);
			opacity: 0;
		}
		14% {
			transform: translate(-46%, -40px) scale(1.15) rotate(6deg);
			opacity: 1;
		}
		48% {
			transform: translate(-54%, -36vh) scale(1.04) rotate(-5deg);
			opacity: 1;
		}
		80% {
			transform: translate(-47%, -68vh) scale(1) rotate(4deg);
			opacity: 0.9;
		}
		100% {
			transform: translate(-50%, -86vh) scale(0.85) rotate(-3deg);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.stage-ambient-glow,
		.stage-idle-sweep,
		.finale-stage-vignette,
		.podium-stage-glow,
		.finale-pill-pulse,
		.stamp,
		.tick,
		.float,
		.avatar-join,
		.anchored-react,
		.avatar-idle-bob,
		.champ-float,
		.champ-aura,
		.crown-ceremony,
		.podium-rise-1,
		.podium-rise-2,
		.podium-rise-3,
		.celebration-slam,
		.reveal-slam-headline,
		.reveal-slam-card,
		.phrase-tile-snap,
		.bluff-truth-flip,
		.imposter-spotlight,
		.imposter-secret-pop,
		.scatter-letter-stamp,
		.taboo-buzz-shake,
		.prompt-enter,
		.chip-pop,
		.reaction-rocket {
			animation: none;
		}
	}
</style>
