<script lang="ts">
	import { onMount } from 'svelte';
	import AvatarPicker from '#lib/components/AvatarPicker.svelte';
	import HostPanel from '#lib/components/HostPanel.svelte';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import { AVATAR_COLORS, REACTIONS } from '#lib/game/types.ts';
	import { defaultSettings, roundSecondsFor } from '#lib/game/settings.ts';
	import type { GameSettings, Level, PronunciationWord, RecapItem, Team } from '#lib/game/types.ts';
	import {
		HOST_KEY,
		joinRoom,
		PLAY_KEY,
		readJson,
		roomAlive,
		RoomClient,
		writeJson,
		type SavedHost,
		type SavedPlay
	} from '#lib/room/client.svelte.ts';
	import {
		CountdownHaptics,
		playerNeedsAction,
		tapHaptic,
		URGENT_THRESHOLD_SECONDS
	} from '#lib/room/haptics.ts';
	import { WakeLockController } from '#lib/room/wake.ts';

	const client = new RoomClient();
	const wake = new WakeLockController();
	const countdownHaptics = new CountdownHaptics();
	const PROFILE_KEY = 'chasse-profile';
	let play = $state<SavedPlay | null>(null);
	let host = $state<SavedHost | null>(null);
	let code = $state('');
	let name = $state('');
	let avatar = $state<string>('🦊');
	let avatarColor = $state<string>(AVATAR_COLORS[0]);
	let avatarDataUrl = $state<string | null>(null);
	let editAvatarOpen = $state(false);
	let level = $state<Level>('chill');
	let drawer = $state(false);
	let settings = $state<GameSettings>(defaultSettings());
	let settingsReady = $state(false);
	let lastSettingsJson = '';
	let picked = $state<string[]>([]);
	let bluff = $state('');
	let roundKey = '';
	let lockedChoice = $state<string | null>(null);
	let lockedVote = $state<string | null>(null);
	let lockedReaction = $state<string | null>(null);
	let tilesLocked = $state(false);
	let wager = $state(false);
	let submitError = $state('');
	let lieSent = $state('');
	let roomEnded = $state(false);
	let recording = $state(false);
	let grading = $state(false);
	let pronounceError = $state('');
	let pronounceResult = $state<{
		scorePct: number;
		passed: boolean;
		bonus: number;
		transcript: string;
		feedback: string;
		words: PronunciationWord[];
	} | null>(null);
	let mediaRecorder: MediaRecorder | null = null;
	let recordStream: MediaStream | null = null;
	let recordStopTimer: ReturnType<typeof setTimeout> | null = null;
	let recordStartedAt = $state(0);
	let playingRecapId = $state<string | null>(null);
	let recapAudio: HTMLAudioElement | null = null;
	let draftTimer: ReturnType<typeof setTimeout> | null = null;
	let awake = $state(false);
	let now = $state(Date.now());

	const snap = $derived(client.snapshot);
	const left = $derived(snap?.endsAt ? Math.max(0, Math.ceil((snap.endsAt - now) / 1000)) : null);
	const mePlayer = $derived(snap?.players.find((player) => player.id === play?.playerId) ?? null);
	const needsAction = $derived(
		snap
			? playerNeedsAction({
					phase: snap.phase,
					paused: snap.paused,
					lockedChoice: lockedChoice !== null,
					tilesLocked,
					lieSent: Boolean(lieSent),
					lockedVote: lockedVote !== null,
					serverLockedIn: Boolean(mePlayer?.lockedIn),
					tabooLookAway: Boolean(snap.taboo?.lookAway)
				})
			: false
	);
	const urgentClock = $derived(
		left !== null && left <= URGENT_THRESHOLD_SECONDS && left >= 1 && needsAction
	);
	const clockTotal = $derived.by(() => {
		if (!snap?.settings) return 15;
		if (snap.phase === 'bluff-vote') return snap.settings.voteSeconds;
		return roundSecondsFor(snap.roundMode, snap.settings);
	});
	const clockRatio = $derived(
		left === null ? 1 : Math.max(0, Math.min(1, left / Math.max(1, clockTotal)))
	);
	const myRank = $derived.by(() => {
		if (!snap || !play) return null;
		const ordered = [...snap.players].sort((a, b) => b.score - a.score);
		const idx = ordered.findIndex((p) => p.id === play?.playerId);
		return idx >= 0 ? idx + 1 : null;
	});
	const missedRecapCount = $derived((snap?.recap ?? []).filter((item) => item.missed).length);
	const roundModeBadge = $derived(
		snap?.roundMode === 'phrase'
			? 'La Phrase'
			: snap?.roundMode === 'bluff'
				? 'Le Bluff'
				: snap?.roundMode === 'taboo'
					? 'Interdit'
					: 'Éclair'
	);
	const recordSeconds = $derived(
		recording && recordStartedAt ? Math.max(1, Math.ceil((now - recordStartedAt) / 1000)) : 0
	);
	const pickedWords = $derived(
		picked
			.map((id) => {
				const found = snap?.tiles?.find((tile) => tile.id === id);
				return found ? { id, text: found.text } : null;
			})
			.filter((item): item is { id: string; text: string } => Boolean(item))
	);

	function handleSnapshot(current: NonNullable<typeof snap>) {
		if (current.settings) {
			const serialized = JSON.stringify(current.settings);
			if (!settingsReady || serialized !== lastSettingsJson) {
				lastSettingsJson = serialized;
				settings = current.settings;
				settingsReady = true;
			}
		}
		if (current.endsAt !== null) {
			now = Date.now();
		}
		const key = `${current.phase}:${current.round}`;
		if (key !== roundKey) {
			roundKey = key;
			clearDraftTimer();
			picked = [];
			bluff = '';
			lockedChoice = null;
			lockedVote = null;
			lockedReaction = null;
			tilesLocked = false;
			wager = false;
			submitError = '';
			lieSent = '';
			pronounceError = '';
			pronounceResult = null;
			stopRecording(true);
			if (current.phase !== 'results') stopRecapAudio();
		}
	}

	function saveProfile() {
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(
				PROFILE_KEY,
				JSON.stringify({ name, avatar, avatarColor, avatarDataUrl })
			);
		} catch {
			// Ignore storage quota errors.
		}
	}

	onMount(() => {
		client.onSnapshot = handleSnapshot;
		if (typeof localStorage !== 'undefined') {
			try {
				const raw = localStorage.getItem(PROFILE_KEY);
				if (raw) {
					const parsed = JSON.parse(raw) as {
						name?: string;
						avatar?: string;
						avatarColor?: string;
						avatarDataUrl?: string | null;
					};
					if (parsed.name) name = parsed.name;
					if (parsed.avatar) avatar = parsed.avatar;
					if (parsed.avatarColor) avatarColor = parsed.avatarColor;
					if (typeof parsed.avatarDataUrl === 'string') avatarDataUrl = parsed.avatarDataUrl;
				}
			} catch {
				// Ignore malformed saved profile.
			}
		}
		const url = new URL(window.location.href);
		code = (url.searchParams.get('room') ?? '').toUpperCase();
		const savedPlay = readJson<SavedPlay>(PLAY_KEY);
		const savedHost = readJson<SavedHost>(HOST_KEY);
		if (savedHost && (!code || savedHost.code === code)) host = savedHost;
		if (savedPlay && (!code || savedPlay.code === code)) {
			void (async () => {
				const alive = await roomAlive(savedPlay.code, 'player', savedPlay.playerToken);
				if (!alive) {
					sessionStorage.removeItem(PLAY_KEY);
					roomEnded = true;
					return;
				}
				play = savedPlay;
				code = savedPlay.code;
				client.listen(savedPlay.code, 'player', savedPlay.playerToken, () => {
					sessionStorage.removeItem(PLAY_KEY);
					play = null;
					roomEnded = true;
				});
				wake.start((active) => {
					awake = active;
				});
			})();
		}
		const clock = setInterval(() => {
			const current = client.snapshot;
			const hasTimer = Boolean(current?.endsAt);
			if (!hasTimer && !recording) return;
			const t = Date.now();
			now = t;
			if (!current || !play || !hasTimer) return;
			const secs = Math.max(0, Math.ceil((current.endsAt! - t) / 1000));
			const serverLockedIn = Boolean(
				current.players.find((player) => player.id === play?.playerId)?.lockedIn
			);
			const waitingOnPlayer = playerNeedsAction({
				phase: current.phase,
				paused: current.paused,
				lockedChoice: lockedChoice !== null,
				tilesLocked,
				lieSent: Boolean(lieSent),
				lockedVote: lockedVote !== null,
				serverLockedIn,
				tabooLookAway: Boolean(current.taboo?.lookAway)
			});
			countdownHaptics.tick(secs, `${current.phase}:${current.round}`, waitingOnPlayer);
		}, 200);
		return () => {
			clearInterval(clock);
			clearDraftTimer();
			client.onSnapshot = null;
			stopRecording(true);
			stopRecapAudio();
			countdownHaptics.reset();
			client.stop();
			wake.stop();
		};
	});

	function releaseMicStream() {
		if (recordStream) {
			recordStream.getTracks().forEach((track) => track.stop());
			recordStream = null;
		}
	}

	function stopRecording(discard = false) {
		if (recordStopTimer) {
			clearTimeout(recordStopTimer);
			recordStopTimer = null;
		}
		const recorder = mediaRecorder;
		if (recorder) {
			if (discard) {
				recorder.ondataavailable = null;
				recorder.onstop = null;
				recorder.onerror = null;
			}
			if (recorder.state !== 'inactive') {
				try {
					if (!discard) recorder.requestData();
				} catch {
					// Not all browsers support requestData right before stop.
				}
				try {
					recorder.stop();
				} catch {
					// Already stopped.
				}
			}
			if (discard || recorder.state === 'inactive') {
				releaseMicStream();
				mediaRecorder = null;
			}
		} else if (discard) {
			releaseMicStream();
		}
		recording = false;
		recordStartedAt = 0;
	}

	async function blobToBase64(blob: Blob): Promise<string> {
		const buffer = await blob.arrayBuffer();
		const bytes = new Uint8Array(buffer);
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}

	function createRecorder(stream: MediaStream): { recorder: MediaRecorder; mimeType: string } {
		const candidates = [
			'audio/webm;codecs=opus',
			'audio/webm',
			'audio/mp4',
			'audio/ogg;codecs=opus'
		];
		const supported =
			typeof MediaRecorder.isTypeSupported === 'function'
				? (candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '')
				: '';

		if (supported) {
			try {
				return {
					recorder: new MediaRecorder(stream, { mimeType: supported, audioBitsPerSecond: 32000 }),
					mimeType: supported
				};
			} catch {
				try {
					return {
						recorder: new MediaRecorder(stream, { mimeType: supported }),
						mimeType: supported
					};
				} catch {
					// Fall back to browser default options.
				}
			}
		}
		const recorder = new MediaRecorder(stream);
		return { recorder, mimeType: recorder.mimeType || supported || 'audio/webm' };
	}

	async function togglePronounceRecord() {
		if (!play) return;
		if (recording) {
			stopRecording(false);
			return;
		}
		pronounceError = '';
		if (
			typeof navigator === 'undefined' ||
			!navigator.mediaDevices?.getUserMedia ||
			typeof MediaRecorder === 'undefined'
		) {
			pronounceError = 'Microphone recording requires HTTPS (use the Cloudflare tunnel link).';
			return;
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: true,
					noiseSuppression: true,
					autoGainControl: true
				}
			});
			recordStream = stream;
			const { recorder, mimeType } = createRecorder(stream);
			const chunks: BlobPart[] = [];
			recorder.ondataavailable = (event) => {
				if (event.data && event.data.size > 0) chunks.push(event.data);
			};
			recorder.onerror = () => {
				releaseMicStream();
				mediaRecorder = null;
				recording = false;
				recordStartedAt = 0;
				void sendPlayer({ type: 'pronounce-hold', active: false });
				pronounceError = 'Microphone recording error. Please try again.';
			};
			recorder.onstop = () => {
				releaseMicStream();
				mediaRecorder = null;
				recording = false;
				recordStartedAt = 0;
				if (recordStopTimer) {
					clearTimeout(recordStopTimer);
					recordStopTimer = null;
				}
				const finalMime = recorder.mimeType || mimeType || 'audio/webm';
				const blob = new Blob(chunks, { type: finalMime });
				if (blob.size < 250) {
					void sendPlayer({ type: 'pronounce-hold', active: false });
					pronounceError = 'Recording was too short. Hold/speak a bit longer and try again!';
					return;
				}
				void submitPronunciation(blob, finalMime);
			};
			mediaRecorder = recorder;
			recording = true;
			recordStartedAt = Date.now();
			tapHaptic('light');
			void sendPlayer({ type: 'pronounce-hold', active: true });
			recorder.start(250);
			recordStopTimer = setTimeout(() => {
				if (recording) stopRecording(false);
			}, 6000);
		} catch (err) {
			releaseMicStream();
			recording = false;
			recordStartedAt = 0;
			void sendPlayer({ type: 'pronounce-hold', active: false });
			const name = (err as DOMException)?.name;
			if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
				pronounceError = 'Microphone permission denied. Allow mic access in browser settings.';
			} else if (name === 'NotFoundError') {
				pronounceError = 'No microphone found on this device.';
			} else {
				pronounceError = `Could not start microphone (${name || 'check HTTPS & browser permissions'}).`;
			}
		}
	}

	async function submitPronunciation(blob: Blob, mimeType: string) {
		if (!play) return;
		grading = true;
		pronounceError = '';
		try {
			const audioBase64 = await blobToBase64(blob);
			const res = await fetch(`/api/rooms/${play.code}/pronounce`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					playerToken: play.playerToken,
					audioBase64,
					mimeType
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				grade?: {
					scorePct: number;
					passed: boolean;
					bonus: number;
					transcript: string;
					feedback: string;
					words: PronunciationWord[];
				};
				error?: string;
			};
			if (!res.ok || !data.grade) {
				pronounceError = data.error || `Could not grade pronunciation (HTTP ${res.status}).`;
				return;
			}
			pronounceResult = data.grade;
			tapHaptic(data.grade.passed ? 'success' : 'medium');
		} catch {
			pronounceError = 'Network error checking pronunciation.';
		} finally {
			grading = false;
			void sendPlayer({ type: 'pronounce-hold', active: false });
		}
	}

	function stopRecapAudio() {
		if (recapAudio) {
			recapAudio.pause();
			recapAudio.src = '';
			recapAudio = null;
		}
		if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
			try {
				window.speechSynthesis.cancel();
			} catch {
				// Ignore speechSynthesis cancel errors.
			}
		}
		playingRecapId = null;
	}

	function speakRecapFallback(item: RecapItem, slow: boolean) {
		if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
			playingRecapId = null;
			return;
		}
		try {
			const utterance = new SpeechSynthesisUtterance(item.frenchTarget);
			utterance.lang = snap?.voice === 'fr-FR' ? 'fr-FR' : 'fr-CA';
			utterance.rate = slow ? 0.75 : 0.95;
			utterance.onend = () => {
				if (playingRecapId === item.id) playingRecapId = null;
			};
			utterance.onerror = () => {
				if (playingRecapId === item.id) playingRecapId = null;
			};
			window.speechSynthesis.speak(utterance);
		} catch {
			playingRecapId = null;
		}
	}

	function playRecapAudio(item: RecapItem, slow = false) {
		tapHaptic('light');
		stopRecapAudio();
		if (!play) return;
		playingRecapId = item.id;
		const voice = snap?.voice === 'fr-FR' ? 'fr-FR' : 'fr-CA';
		const url = `/api/tts?room=${encodeURIComponent(play.code)}&playerToken=${encodeURIComponent(play.playerToken)}&voice=${encodeURIComponent(voice)}&text=${encodeURIComponent(item.frenchTarget)}`;
		const audio = new Audio(url);
		audio.playbackRate = slow ? 0.75 : 1;
		recapAudio = audio;
		audio.onended = () => {
			if (playingRecapId === item.id) playingRecapId = null;
		};
		audio.onerror = () => {
			if (recapAudio === audio) recapAudio = null;
			speakRecapFallback(item, slow);
		};
		void audio.play().catch(() => {
			if (recapAudio === audio) recapAudio = null;
			speakRecapFallback(item, slow);
		});
	}

	function toggleWager() {
		wager = !wager;
		tapHaptic(wager ? 'warn' : 'light');
	}

	async function join(event: SubmitEvent) {
		event.preventDefault();
		if (!code || !name.trim()) return;
		saveProfile();
		play = await joinRoom(code, name, avatar, level, { avatarColor, avatarDataUrl });
		writeJson(PLAY_KEY, play);
		client.listen(play.code, 'player', play.playerToken);
		wake.start((active) => {
			awake = active;
		});
	}

	function applyAvatar(next: {
		avatar: string;
		avatarColor: string;
		avatarDataUrl: string | null;
	}) {
		avatar = next.avatar;
		avatarColor = next.avatarColor;
		avatarDataUrl = next.avatarDataUrl;
	}

	async function saveLobbyAvatar() {
		saveProfile();
		await sendPlayer({
			type: 'avatar',
			avatar,
			avatarColor,
			avatarDataUrl
		});
		editAvatarOpen = false;
	}

	async function sendPlayer(body: Record<string, unknown>): Promise<boolean> {
		if (!play) return false;
		return client.send(play.code, { ...body, playerToken: play.playerToken });
	}

	function sendHost(type: string, extra: Record<string, string> = {}) {
		if (!host) return;
		if (type === 'teams') {
			const teams: Record<string, Team> = {};
			for (const player of snap?.players ?? []) {
				if (player.team) teams[player.id] = player.team;
			}
			teams[extra.playerId] = extra.team as Team;
			void client.send(host.code, { type: 'teams', teams, hostToken: host.hostToken });
			return;
		}
		if (type === 'taboo') {
			void client.send(host.code, { type: 'taboo', verb: 'buzz', hostToken: host.hostToken });
			return;
		}
		void client.send(host.code, { type, hostToken: host.hostToken, ...extra });
	}

	function clearDraftTimer() {
		if (draftTimer) {
			clearTimeout(draftTimer);
			draftTimer = null;
		}
	}

	function scheduleDraftSync(tileIds: string[]) {
		clearDraftTimer();
		const snapshotIds = [...tileIds];
		draftTimer = setTimeout(() => {
			draftTimer = null;
			if (!tilesLocked) {
				void sendPlayer({ type: 'draft', tileIds: snapshotIds });
			}
		}, 300);
	}

	function tapTile(id: string) {
		if (tilesLocked) return;
		submitError = '';
		tapHaptic('light');
		const next = picked.includes(id) ? picked.filter((item) => item !== id) : [...picked, id];
		picked = next;
		scheduleDraftSync(next);
	}

	function clearTiles() {
		if (tilesLocked || picked.length === 0) return;
		submitError = '';
		tapHaptic('light');
		picked = [];
		scheduleDraftSync([]);
	}

	async function choose(id: string) {
		if (lockedChoice) return;
		submitError = '';
		tapHaptic('medium');
		lockedChoice = id;
		const ok = await sendPlayer({ type: 'answer', choiceId: id, wager });
		if (!ok) {
			lockedChoice = null;
			submitError = 'Connection hiccup — tap again to lock in.';
		}
	}

	function castVote(id: string) {
		if (lockedVote) return;
		tapHaptic('medium');
		lockedVote = id;
		void sendPlayer({ type: 'vote', choiceId: id, wager });
	}

	function react(emoji: string) {
		if (lockedReaction) return;
		tapHaptic('light');
		lockedReaction = emoji;
		void sendPlayer({ type: 'reaction', emoji });
	}

	async function lockTiles() {
		if (tilesLocked || picked.length === 0) return;
		submitError = '';
		clearDraftTimer();
		tapHaptic('medium');
		tilesLocked = true;
		const ok = await sendPlayer({ type: 'answer', tileIds: [...picked], wager });
		if (!ok) {
			tilesLocked = false;
			submitError = 'Could not submit — tap Lock it again.';
		}
	}
</script>

<main
	class="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-3.5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-paper sm:px-5"
>
	{#if !play}
		<form class="grid flex-1 content-center gap-4" onsubmit={join}>
			<p class="text-sm font-black tracking-[0.35em] text-lime uppercase">Join the room</p>
			{#if roomEnded}
				<p class="rounded-2xl bg-hot/20 px-4 py-3 font-black">
					That room ended. Scan the TV again.
				</p>
			{/if}
			<label class="grid gap-1 text-xs font-black tracking-widest uppercase">
				Room
				<input
					class="rounded-2xl bg-white/10 px-4 py-4 text-base uppercase"
					bind:value={code}
					maxlength="4"
					required
				/>
			</label>
			<label class="grid gap-1 text-xs font-black tracking-widest uppercase">
				Name
				<input
					class="rounded-2xl bg-white/10 px-4 py-4 text-base"
					bind:value={name}
					maxlength="12"
					required
				/>
			</label>
			<AvatarPicker roomCode={code} {avatar} {avatarColor} {avatarDataUrl} onChange={applyAvatar} />
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					aria-pressed={level === 'chill'}
					class="rounded-2xl border-4 py-4 font-black {level === 'chill'
						? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
						: 'border-transparent bg-white/10 opacity-70'}"
					onclick={() => (level = 'chill')}
				>
					{level === 'chill' ? '✓ Chill' : 'Chill'}
					<span class="block text-xs font-bold">2 choices, fewer traps</span>
				</button>
				<button
					type="button"
					aria-pressed={level === 'spicy'}
					class="rounded-2xl border-4 py-4 font-black {level === 'spicy'
						? 'border-ink bg-hot text-white shadow-[0_0_0_3px_#ff4d1c]'
						: 'border-transparent bg-white/10 opacity-70'}"
					onclick={() => (level = 'spicy')}
				>
					{level === 'spicy' ? '✓ Spicy' : 'Spicy'}
					<span class="block text-xs font-bold">4 choices, no mercy</span>
				</button>
			</div>
			<button type="submit" class="rounded-2xl bg-lime py-4 text-xl font-black text-ink uppercase">
				I'm in
			</button>
		</form>
	{:else if !snap}
		<p class="grid flex-1 place-items-center text-3xl font-black">Connecting…</p>
	{:else}
		{#if urgentClock}
			<div aria-hidden="true" class="urgent-edge pointer-events-none fixed inset-0 z-30"></div>
		{/if}
		<header class="mb-2 flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<PlayerAvatar
					avatar={mePlayer?.avatar ?? avatar}
					avatarColor={mePlayer?.avatarColor ?? avatarColor}
					avatarUrl={mePlayer?.avatarUrl ?? null}
					name={mePlayer?.name ?? name}
					size="sm"
				/>
				<div>
					<p class="leading-tight font-black">{mePlayer?.name ?? name}</p>
					<p class="text-[11px] font-black tracking-widest text-paper/65 uppercase">
						{snap.code}{wake.supported && awake ? ' · ● Awake' : ''}
					</p>
				</div>
			</div>
			<div class="flex items-center gap-2">
				{#if snap.phase === 'lobby' || snap.phase === 'intro' || snap.phase === 'results'}
					<button
						type="button"
						class="rounded-full bg-white/10 px-3 py-1.5 text-xs font-black uppercase"
						onclick={() => (editAvatarOpen = !editAvatarOpen)}
					>
						{editAvatarOpen ? 'Done' : 'Avatar'}
					</button>
				{/if}
				<p
					class="rounded-full font-black tabular-nums transition-colors {urgentClock
						? 'urgent-tick bg-hot px-3.5 py-1 text-lg text-white shadow-[0_0_20px_rgba(255,77,28,0.65)]'
						: 'text-lime'}"
				>
					{left !== null ? (snap.paused ? 'II' : `${left}s`) : snap.phase}
				</p>
			</div>
		</header>
		{#if left !== null}
			<div class="mb-3 h-2 overflow-hidden rounded-full bg-white/10">
				<div
					class="h-full w-full origin-left rounded-full transition-transform duration-200 will-change-transform {urgentClock
						? 'bg-hot'
						: 'bg-lime'}"
					style="transform: scaleX({clockRatio})"
				></div>
			</div>
		{/if}

		{#if editAvatarOpen && (snap.phase === 'lobby' || snap.phase === 'intro' || snap.phase === 'results')}
			<div class="mb-4 grid gap-3">
				<AvatarPicker
					roomCode={snap.code}
					playerToken={play.playerToken}
					{avatar}
					{avatarColor}
					{avatarDataUrl}
					onChange={applyAvatar}
				/>
				<button
					type="button"
					class="rounded-2xl bg-lime py-3.5 text-lg font-black text-ink uppercase"
					onclick={() => void saveLobbyAvatar()}
				>
					Update Avatar on TV
				</button>
			</div>
		{/if}
		{#if snap.you}
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
				<p class="text-sm font-black tracking-widest text-gold uppercase">
					Streak {mePlayer?.streak ?? 0}
				</p>
				<div class="flex items-center gap-1.5">
					{#if snap.mode === 'mix' && snap.phase !== 'lobby' && snap.phase !== 'intro' && snap.phase !== 'results'}
						<span
							class="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-black tracking-wider text-lime uppercase"
						>
							{roundModeBadge}
						</span>
					{/if}
					{#if snap.isFinalRound}
						<span
							class="rounded-full bg-gold px-2.5 py-0.5 text-[11px] font-black tracking-wider text-ink uppercase"
						>
							2X Finale
						</span>
					{/if}
				</div>
			</div>
		{/if}

		{#if snap.phase === 'intro' && snap.rules}
			{@const me = snap.players.find((player) => player.id === play?.playerId)}
			<section class="grid flex-1 content-center gap-4 text-center">
				<p class="text-xs font-black tracking-[0.35em] text-lime uppercase">How to play</p>
				<h1 class="text-5xl leading-none font-black uppercase">{snap.rules.title}</h1>
				<p class="text-lg font-bold text-gold">{snap.rules.tagline}</p>
				<div class="rounded-3xl border border-white/15 bg-white/10 p-5 text-left font-sans">
					<p class="text-xs font-extrabold tracking-widest text-lime uppercase">Your Phone</p>
					<p class="mt-2 text-base leading-snug font-semibold text-paper/90">
						{snap.rules.phoneTip}
					</p>
					{#if me}
						<p class="mt-3 text-xs font-bold text-paper/70 uppercase">
							{snap.mode === 'taboo' && me.team
								? `Team ${me.team.toUpperCase()}`
								: `Difficulty: ${me.level}`}
						</p>
					{/if}
				</div>
				<p class="text-sm font-black tracking-widest text-paper/65 uppercase">
					Round 1 starts as soon as the host taps Go
				</p>
			</section>
		{:else if snap.phase === 'lobby' || snap.phase === 'writing'}
			<section class="grid flex-1 content-center gap-4 text-center">
				<p class="text-4xl font-black uppercase">
					{snap.phase === 'writing' ? 'Writing a fresh game' : 'Eyes on the TV'}
				</p>
			</section>
		{:else if snap.phase === 'results'}
			{@const myTitle = snap.titles?.find((t) => t.playerId === play?.playerId)?.title ?? null}
			<section class="flex flex-1 flex-col gap-4 py-2">
				<div class="rounded-3xl border border-lime/40 bg-lime/10 p-5 text-center">
					<p class="text-xs font-black tracking-[0.35em] text-lime uppercase">
						{myRank ? `Finished #${myRank}` : 'Game Over'}
					</p>
					<p class="mt-1 text-5xl leading-none font-black tabular-nums">
						{mePlayer?.score ?? 0} pts
					</p>
					{#if myTitle}
						<p
							class="mt-2 inline-block rounded-full bg-lime px-4 py-1 text-sm font-black tracking-widest text-ink uppercase"
						>
							{myTitle}
						</p>
					{/if}
				</div>

				{#if snap.recap && snap.recap.length > 0}
					<div class="grid gap-2.5">
						<div class="flex items-baseline justify-between gap-2 px-1">
							<p class="text-sm font-black tracking-[0.25em] text-lime uppercase">
								Tonight’s Phrases
							</p>
							<p class="font-sans text-xs font-bold text-paper/70">
								{missedRecapCount > 0
									? `${missedRecapCount} to review · ${snap.recap.length} total`
									: `All ${snap.recap.length} nailed`}
							</p>
						</div>

						<div class="grid gap-2.5">
							{#each snap.recap as item (item.id)}
								<article
									class="rounded-3xl border p-4 text-left {item.missed
										? 'border-gold/50 bg-gold/10'
										: 'border-white/15 bg-white/8'}"
								>
									<div class="flex items-start justify-between gap-2">
										<p class="font-sans text-lg leading-snug font-extrabold text-paper">
											{item.frenchTarget}
										</p>
										<span
											class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-black tracking-wider uppercase {item.missed
												? 'bg-hot text-white'
												: 'bg-lime/20 text-lime'}"
										>
											{item.missed ? 'Review' : 'Nailed'}
										</span>
									</div>
									<p class="mt-1 font-sans text-sm font-semibold text-paper/80">
										{item.englishPrompt}
									</p>
									{#if item.pronunciationNote}
										<p class="mt-1 font-sans text-xs font-bold text-gold">
											{item.pronunciationNote}
										</p>
									{/if}
									<div class="mt-3 flex items-center gap-2">
										<button
											type="button"
											class="rounded-xl px-3.5 py-2 text-xs font-black tracking-wider uppercase transition active:scale-95 {playingRecapId ===
											item.id
												? 'bg-lime text-ink'
												: 'bg-white/15 text-paper'}"
											onclick={() => playRecapAudio(item, false)}
										>
											{playingRecapId === item.id ? 'Playing…' : '▶ Hear'}
										</button>
										<button
											type="button"
											class="rounded-xl bg-white/10 px-3 py-2 text-xs font-black tracking-wider text-gold uppercase transition active:scale-95"
											onclick={() => playRecapAudio(item, true)}
										>
											0.75x Slow
										</button>
									</div>
								</article>
							{/each}
						</div>
					</div>
				{:else}
					<p class="py-8 text-center text-3xl font-black uppercase">Eyes on the TV</p>
				{/if}
			</section>
		{:else if snap.choices}
			<div class="grid flex-1 content-center gap-3">
				{#if lockedChoice}
					<p class="rounded-2xl bg-lime px-4 py-3 text-center text-2xl font-black text-ink">
						Locked in{wager ? ' · 2X ALL IN' : ''}
					</p>
				{:else if snap.settings?.allowWager}
					<button
						type="button"
						aria-pressed={wager}
						class="rounded-2xl border-3 px-4 py-3 font-sans text-sm font-extrabold tracking-wide uppercase transition active:scale-[0.98] {wager
							? 'border-ink bg-gold text-ink shadow-[0_0_0_3px_#ffc14d]'
							: 'border-gold/45 bg-gold/10 text-gold'}"
						onclick={toggleWager}
					>
						{wager
							? '✓ 2X ALL IN ARMED! (−500 if wrong)'
							: '2X All-In Wager (+2x on hit · −500 on miss)'}
					</button>
				{/if}
				{#each snap.choices as choice (choice.id)}
					<button
						type="button"
						aria-pressed={lockedChoice === choice.id}
						disabled={lockedChoice !== null}
						class="rounded-3xl border-4 px-4 py-5 text-xl font-black break-words transition active:scale-[0.98] sm:py-6 sm:text-2xl {lockedChoice ===
						choice.id
							? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
							: lockedChoice
								? 'border-transparent bg-white/10 opacity-35'
								: 'border-white/15 bg-white/10'}"
						onclick={() => choose(choice.id)}
					>
						{lockedChoice === choice.id ? '✓ ' : ''}{choice.text}
					</button>
				{/each}
			</div>
		{:else if snap.tiles}
			<div class="grid flex-1 content-center gap-4">
				{#if snap.prompt}
					<p class="text-center text-lg font-black text-gold">{snap.prompt}</p>
				{/if}
				<div class="min-h-20 rounded-3xl border-2 border-lime/60 bg-ink/80 p-3">
					{#if pickedWords.length === 0}
						<p class="px-2 py-3 text-center text-lg font-black text-paper/50">
							Tap the French words below in order
						</p>
					{:else}
						<div class="flex flex-wrap gap-1.5">
							{#each pickedWords as item, idx (`picked-${item.id}`)}
								<button
									type="button"
									disabled={tilesLocked}
									class="rounded-xl bg-lime px-3 py-2 text-lg font-black text-ink disabled:opacity-80"
									onclick={() => tapTile(item.id)}
								>
									<span class="mr-1 text-xs opacity-65">{idx + 1}.</span>{item.text}
								</button>
							{/each}
						</div>
					{/if}
				</div>
				<div class="flex flex-wrap gap-2">
					{#each snap.tiles as tile (tile.id)}
						{@const order = picked.indexOf(tile.id)}
						<button
							type="button"
							aria-pressed={order >= 0}
							disabled={tilesLocked}
							class="rounded-2xl border-4 px-3.5 py-3 text-lg font-black transition active:scale-95 sm:px-4 sm:py-4 sm:text-xl {order >=
							0
								? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
								: tilesLocked
									? 'border-transparent bg-white/10 opacity-35'
									: 'border-white/15 bg-white/10'}"
							onclick={() => tapTile(tile.id)}
						>
							{#if order >= 0}<span
									class="mr-2 inline-grid h-8 w-8 place-items-center rounded-full bg-ink text-base text-lime"
								>
									{order + 1}
								</span>{/if}
							{tile.text}
						</button>
					{/each}
				</div>
				{#if submitError}
					<p class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot">
						{submitError}
					</p>
				{/if}
				{#if !tilesLocked && snap.settings?.allowWager}
					<button
						type="button"
						aria-pressed={wager}
						class="rounded-2xl border-3 px-4 py-2.5 font-sans text-sm font-extrabold tracking-wide uppercase transition active:scale-[0.98] {wager
							? 'border-ink bg-gold text-ink shadow-[0_0_0_3px_#ffc14d]'
							: 'border-gold/45 bg-gold/10 text-gold'}"
						onclick={toggleWager}
					>
						{wager
							? '✓ 2X ALL IN ARMED! (−500 if wrong)'
							: '2X All-In Wager (+2x on hit · −500 on miss)'}
					</button>
				{/if}
				<div class="flex gap-2">
					{#if !tilesLocked && picked.length > 0}
						<button
							type="button"
							class="rounded-2xl bg-white/15 px-5 py-4 text-lg font-black"
							onclick={clearTiles}
						>
							Clear
						</button>
					{/if}
					<button
						type="button"
						class="flex-1 rounded-2xl py-4 text-xl font-black {tilesLocked
							? 'bg-lime text-ink'
							: 'bg-hot text-white'}"
						disabled={tilesLocked || picked.length === 0}
						onclick={() => void lockTiles()}
					>
						{tilesLocked
							? `✓ Locked in${wager ? ' · 2X' : ''}`
							: wager
								? 'Lock 2X All-In'
								: 'Lock it'}
					</button>
				</div>
			</div>
		{:else if snap.phase === 'bluff-write'}
			{#if lieSent}
				<section class="grid flex-1 content-center gap-4 text-center">
					<p class="rounded-3xl bg-lime px-4 py-6 text-4xl font-black text-ink">✓ Lie sent</p>
					<p class="text-2xl font-black">{lieSent}</p>
				</section>
			{:else}
				<form
					class="grid flex-1 content-center gap-4"
					onsubmit={(event) => {
						event.preventDefault();
						lieSent = bluff.trim();
						tapHaptic('medium');
						void sendPlayer({ type: 'answer', text: bluff });
					}}
				>
					<label class="grid gap-2 text-sm font-black tracking-widest uppercase">
						Fake meaning
						<input
							class="rounded-2xl bg-white/10 px-4 py-4 text-base"
							bind:value={bluff}
							maxlength="140"
							required
						/>
					</label>
					<button type="submit" class="rounded-2xl bg-lime py-4 text-xl font-black text-ink">
						Send the lie
					</button>
				</form>
			{/if}
		{:else if snap.votes}
			<div class="grid flex-1 content-center gap-3">
				{#if lockedVote}
					<p class="rounded-2xl bg-lime px-4 py-3 text-center text-2xl font-black text-ink">
						Locked in{wager ? ' · 2X ALL IN' : ''}
					</p>
				{:else if snap.settings?.allowWager}
					<button
						type="button"
						aria-pressed={wager}
						class="rounded-2xl border-3 px-4 py-3 font-sans text-sm font-extrabold tracking-wide uppercase transition active:scale-[0.98] {wager
							? 'border-ink bg-gold text-ink shadow-[0_0_0_3px_#ffc14d]'
							: 'border-gold/45 bg-gold/10 text-gold'}"
						onclick={toggleWager}
					>
						{wager
							? '✓ 2X ALL IN ARMED! (−500 if wrong)'
							: '2X All-In on Truth (+2x on hit · −500 on miss)'}
					</button>
				{/if}
				{#each snap.votes as vote (vote.id)}
					<button
						type="button"
						aria-pressed={lockedVote === vote.id}
						disabled={lockedVote !== null}
						class="rounded-3xl border-4 px-4 py-5 text-left text-xl font-black {lockedVote ===
						vote.id
							? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
							: lockedVote
								? 'border-transparent bg-white/10 opacity-35'
								: 'border-white/15 bg-white/10'}"
						onclick={() => castVote(vote.id)}
					>
						{lockedVote === vote.id ? '✓ ' : ''}{vote.text}
					</button>
				{/each}
			</div>
		{:else if snap.taboo && snap.phase === 'taboo'}
			<section class="grid flex-1 content-center gap-4 text-center">
				{#if snap.taboo.lookAway}
					<p class="text-6xl font-black uppercase">Look away</p>
				{:else if snap.taboo.french}
					<p class="text-6xl leading-none font-black">{snap.taboo.french}</p>
					<p class="text-2xl text-gold">{snap.taboo.english}</p>
					<p class="text-xl">{snap.taboo.forbidden?.join(' · ')}</p>
				{:else}
					<p class="text-4xl font-black uppercase">Listen</p>
				{/if}
				{#if snap.taboo.canGot}
					<button
						type="button"
						class="rounded-3xl bg-lime py-6 text-3xl font-black text-ink"
						onclick={() => {
							tapHaptic('success');
							void sendPlayer({ type: 'taboo', verb: 'got' });
						}}
					>
						Got it
					</button>
					<button
						type="button"
						class="rounded-3xl bg-white/10 py-5 text-2xl font-black"
						onclick={() => {
							tapHaptic('light');
							void sendPlayer({ type: 'taboo', verb: 'pass' });
						}}
					>
						Pass
					</button>
				{/if}
				{#if snap.taboo.canBuzz}
					<button
						type="button"
						class="rounded-3xl bg-hot py-6 text-3xl font-black"
						onclick={() => {
							tapHaptic('warn');
							void sendPlayer({ type: 'taboo', verb: 'buzz' });
						}}
					>
						Buzz
					</button>
				{/if}
			</section>
		{:else}
			<section class="grid flex-1 content-center gap-4 text-center">
				{#if snap.reveal?.yourResult}
					{@const mine = snap.reveal.yourResult}
					<div
						class="rounded-3xl border p-4 {mine.correct
							? 'border-lime/50 bg-lime/15'
							: 'border-hot/40 bg-hot/15'}"
					>
						<p class="text-4xl font-black uppercase {mine.correct ? 'text-lime' : 'text-hot'}">
							{#if mine.correct}
								✓ {mine.wagered ? '2X All-In Hit' : 'Correct'} · +{mine.delta}
							{:else if mine.wagered}
								✗ All-In Bust{mine.delta !== 0 ? ` · ${mine.delta}` : ''}
							{:else if mine.timedOut}
								Time’s up{mine.delta > 0 ? ` · +${mine.delta}` : ''}
							{:else}
								✗ Not quite{mine.delta > 0 ? ` · +${mine.delta}` : ''}
							{/if}
						</p>
						{#if !mine.correct && mine.submitted}
							<p class="mt-2 font-sans text-sm font-semibold text-paper/80">
								You sent: <span class="text-paper">{mine.submitted}</span>
							</p>
						{/if}
						<p class="mt-1 font-sans text-base font-bold text-lime">
							{snap.reveal.correctText}
						</p>
					</div>
				{:else if snap.stamp}
					<p class="text-6xl font-black text-hot">{snap.stamp}</p>
				{/if}
				{#if snap.hostLine}<p class="text-2xl font-black">{snap.hostLine}</p>{/if}
				{#if snap.pronounceTarget && !pronounceResult}
					<div class="rounded-3xl border border-lime/40 bg-lime/10 p-4 text-center">
						<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">
							Bonus Mic Challenge · +250 pts
						</p>
						<p class="mt-1.5 text-xl font-black text-paper">{snap.pronounceTarget}</p>
						<button
							type="button"
							disabled={grading}
							class="mt-3 w-full rounded-2xl py-4 text-xl font-black uppercase transition {recording
								? 'bg-hot text-white'
								: 'bg-lime text-ink'} disabled:opacity-50"
							onclick={() => void togglePronounceRecord()}
						>
							{grading
								? 'Listening with Scribe...'
								: recording
									? `Recording ${recordSeconds}s — Tap to Send`
									: 'Tap & Say It in French'}
						</button>
						{#if pronounceError}
							<p class="mt-2 text-sm font-bold text-hot">{pronounceError}</p>
						{/if}
					</div>
				{:else if pronounceResult}
					<div
						class="rounded-3xl border p-4 text-center {pronounceResult.passed
							? 'border-lime/50 bg-lime/15'
							: 'border-white/20 bg-white/10'}"
					>
						<p class="text-2xl font-black {pronounceResult.passed ? 'text-lime' : 'text-gold'}">
							{pronounceResult.scorePct}%{pronounceResult.bonus > 0
								? ` · +${pronounceResult.bonus} pts!`
								: ''}
						</p>
						<p class="mt-1 text-sm font-bold text-paper/85">{pronounceResult.feedback}</p>
						<div class="mt-3 flex flex-wrap justify-center gap-1.5">
							{#each pronounceResult.words as item, idx (`pw-${idx}`)}
								<span
									class="rounded-xl px-2.5 py-1 text-sm font-black {item.hit
										? 'bg-lime text-ink'
										: 'bg-hot/25 text-hot'}"
								>
									{item.hit ? '✓ ' : ''}{item.word}
								</span>
							{/each}
						</div>
						{#if pronounceResult.transcript}
							<p class="mt-2 text-xs text-paper/65">Heard: “{pronounceResult.transcript}”</p>
						{/if}
					</div>
				{/if}

				<div class="grid grid-cols-4 gap-2">
					{#each REACTIONS as emoji (emoji)}
						<button
							type="button"
							aria-pressed={lockedReaction === emoji}
							disabled={lockedReaction !== null}
							class="rounded-2xl border-4 py-4 text-3xl {lockedReaction === emoji
								? 'border-ink bg-lime shadow-[0_0_0_3px_#dff25a]'
								: lockedReaction
									? 'border-transparent bg-white/10 opacity-35'
									: 'border-white/15 bg-white/10'}"
							onclick={() => react(emoji)}
						>
							{emoji}
						</button>
					{/each}
				</div>
			</section>
		{/if}

		{#if host}
			<button
				type="button"
				class="mt-4 rounded-full bg-white/10 px-4 py-3 font-black"
				onclick={() => (drawer = !drawer)}
			>
				{drawer ? 'Close host' : 'Host drawer'}
			</button>
			{#if drawer}
				<div class="mt-3 rounded-3xl bg-white/5 p-3">
					<HostPanel
						{settings}
						players={snap.players}
						phase={snap.phase}
						startBlock={snap.startBlock}
						endsAt={snap.endsAt}
						autoAdvanceAt={snap.autoAdvanceAt}
						autoAdvancePaused={snap.autoAdvancePaused}
						paused={snap.paused}
						round={snap.round}
						rounds={snap.rounds}
						roundMode={snap.roundMode}
						isFinalRound={snap.isFinalRound}
						onchange={(next: GameSettings) => {
							settings = next;
							void client.send(host!.code, {
								type: 'settings',
								settings: next,
								hostToken: host!.hostToken
							});
						}}
						onaction={sendHost}
					/>
				</div>
			{/if}
		{/if}
	{/if}
</main>

<style>
	.urgent-edge {
		box-shadow:
			inset 0 0 0 6px rgba(255, 77, 28, 0.7),
			inset 0 0 44px rgba(255, 77, 28, 0.45);
		will-change: opacity;
		transform: translateZ(0);
		animation: urgent-pulse 0.7s ease-in-out infinite;
	}

	.urgent-tick {
		animation: urgent-throb 0.6s ease-in-out infinite;
	}

	@keyframes urgent-pulse {
		0%,
		100% {
			opacity: 0.45;
		}
		50% {
			opacity: 1;
		}
	}

	@keyframes urgent-throb {
		50% {
			transform: scale(1.1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.urgent-edge,
		.urgent-tick {
			animation: none;
		}
	}
</style>
