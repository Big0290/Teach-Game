<script lang="ts">
	import { onMount } from 'svelte';
	import AvatarPicker from '#lib/components/AvatarPicker.svelte';
	import HostPanel from '#lib/components/HostPanel.svelte';
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import RoomShareCard from '#lib/components/RoomShareCard.svelte';
	import PhoneCastBar from '#lib/components/play/PhoneCastBar.svelte';
	import PhoneCelebrationBanner from '#lib/components/play/PhoneCelebrationBanner.svelte';
	import PhonePodium from '#lib/components/play/PhonePodium.svelte';
	import PhoneStandingsPanel from '#lib/components/play/PhoneStandingsPanel.svelte';
	import ConfettiBurst from '#lib/components/tv/ConfettiBurst.svelte';
	import {
		armAudio,
		playSfx,
		preloadSfx,
		setAudioMix,
		speakFrench,
		stopSpeech
	} from '#lib/audio/stage.ts';
	import { AVATAR_COLORS, FRENCH_REACTIONS } from '#lib/game/types.ts';
	import { frenchRankFor } from '#lib/game/scoring.ts';
	import { defaultSettings, roundSecondsFor } from '#lib/game/settings.ts';
	import type {
		CutscenePayload,
		GameSettings,
		Level,
		PronunciationWord,
		RecapItem,
		Team
	} from '#lib/game/types.ts';
	import {
		createDirectorState,
		directSnapshot,
		isAwaitingPhase,
		isRevealPhase,
		modeDisplayLabel,
		phraseRevealTiles,
		shouldReplaceCutscene
	} from '#lib/tv/presentation.ts';
	import {
		getClientKey,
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
	const PHONE_BOARD_KEY = 'chasse-phone-board';
	const PHONE_AUDIO_KEY = 'chasse-phone-audio';
	let play = $state<SavedPlay | null>(null);
	let host = $state<SavedHost | null>(null);
	let showPhoneBoard = $state(true);
	let phoneAudioOn = $state(false);
	let phoneAudioArmed = $state(false);
	let activeBanner = $state<CutscenePayload | null>(null);
	let revealSlamNonce = $state(0);
	let newlyLockedIds = $state<string[]>([]);
	let newlyJoinedIds = $state<string[]>([]);
	let directorState = createDirectorState();
	let newlyJoinedTimer: ReturnType<typeof setTimeout> | null = null;
	let heardSfx = 0;
	let heardSpeak = 0;
	let lastUrgentSecond = -1;
	let showAllPhoneBluffLies = $state(false);
	let playingRevealAudio = $state(false);
	let code = $state('');
	let name = $state('');
	let avatar = $state<string>('🦊');
	let avatarColor = $state<string>(AVATAR_COLORS[0]);
	let avatarDataUrl = $state<string | null | undefined>(undefined);
	let editAvatarOpen = $state(false);
	let avatarSaveState = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let avatarSaveError = $state('');
	let avatarSaveTimer: ReturnType<typeof setTimeout> | null = null;
	let avatarDirty = false;
	let level = $state<Level>('chill');
	let levelSaving = $state(false);
	let levelError = $state('');
	let drawer = $state(false);
	let settings = $state<GameSettings>(defaultSettings());
	let settingsReady = $state(false);
	let lastSettingsJson = '';
	let picked = $state<string[]>([]);
	let bluff = $state('');
	let scatterInputs = $state<string[]>(['', '', '', '']);
	let roundKey = '';
	let lockedChoice = $state<string | null>(null);
	let lockedVote = $state<string | null>(null);
	let lockedReaction = $state<string | null>(null);
	let tilesLocked = $state(false);
	let wager = $state(false);
	let submitError = $state('');
	let joinError = $state('');
	let joining = $state(false);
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
	const autoAdvanceLeft = $derived(
		snap?.autoAdvanceAt ? Math.max(0, Math.ceil((snap.autoAdvanceAt - now) / 1000)) : null
	);
	const mePlayer = $derived(snap?.players.find((player) => player.id === play?.playerId) ?? null);
	const serverLockedIn = $derived(Boolean(mePlayer?.lockedIn));
	const canEditProfile = $derived(
		snap?.phase === 'lobby' || snap?.phase === 'intro' || snap?.phase === 'results'
	);
	const activeLevel = $derived<Level>(mePlayer?.level ?? level);
	const inAwaitingStage = $derived(Boolean(snap && isAwaitingPhase(snap.phase)));
	const inRevealStage = $derived(Boolean(snap && isRevealPhase(snap.phase)));
	const inActiveMatch = $derived(
		Boolean(
			snap &&
			snap.phase !== 'lobby' &&
			snap.phase !== 'writing' &&
			snap.phase !== 'intro' &&
			snap.phase !== 'results'
		)
	);
	const showWideBoard = $derived(
		Boolean(play && snap && showPhoneBoard && snap.phase !== 'intro' && snap.phase !== 'writing')
	);
	const playerById = $derived(new Map((snap?.players ?? []).map((p) => [p.id, p])));
	const phonePhraseTiles = $derived(
		snap?.phase === 'reveal' && snap.roundMode === 'phrase'
			? phraseRevealTiles(snap.reveal?.correctText)
			: []
	);
	const phoneVisibleBreakdown = $derived(
		(snap?.reveal?.optionBreakdown ?? []).filter((item) => item.correct || item.pickers.length > 0)
	);
	const phoneBluffTruth = $derived(
		(snap?.reveal?.bluffBreakdown ?? []).find((item) => item.isTruth) ?? null
	);
	const phoneBluffOthers = $derived(
		(snap?.reveal?.bluffBreakdown ?? []).filter((item) => !item.isTruth)
	);
	const tabooTeamTotals = $derived.by(() => {
		if (!snap || snap.roundMode !== 'taboo') return null;
		const aPlayers = snap.players.filter((p) => p.team === 'a');
		const bPlayers = snap.players.filter((p) => p.team === 'b');
		if (aPlayers.length === 0 || bPlayers.length === 0) return null;
		return {
			a: aPlayers.reduce((sum, p) => sum + p.gameScore, 0),
			b: bPlayers.reduce((sum, p) => sum + p.gameScore, 0)
		};
	});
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
	const anchoredReactionPlayerIds = $derived.by(() => {
		if (!snap || !showPhoneBoard) return new Set<string>();
		if (
			snap.phase === 'lobby' ||
			inAwaitingStage ||
			(inRevealStage && snap.roundMode !== 'taboo')
		) {
			return new Set(snap.players.map((p) => p.id));
		}
		if (snap.phase === 'results') {
			const top3 = [...snap.players]
				.sort((a, b) => b.gameScore - a.gameScore || b.score - a.score)
				.slice(0, 3);
			return new Set(top3.map((p) => p.id));
		}
		return new Set<string>();
	});
	const toastReactions = $derived(
		showPhoneBoard
			? (snap?.reactions ?? []).filter((r) => !anchoredReactionPlayerIds.has(r.playerId))
			: []
	);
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
		if (snap.phase === 'bluff-vote' || snap.phase === 'imposter-vote')
			return snap.settings.voteSeconds;
		return roundSecondsFor(snap.roundMode, snap.settings);
	});
	const clockRatio = $derived(
		left === null ? 1 : Math.max(0, Math.min(1, left / Math.max(1, clockTotal)))
	);
	const myRank = $derived.by(() => {
		if (!snap || !play) return null;
		const ordered = [...snap.players].sort((a, b) =>
			snap.phase === 'lobby' ? b.score - a.score : b.gameScore - a.gameScore || b.score - a.score
		);
		const idx = ordered.findIndex((p) => p.id === play?.playerId);
		return idx >= 0 ? idx + 1 : null;
	});
	const myFrenchRank = $derived(frenchRankFor(mePlayer?.score ?? 0));
	const myRankProgress = $derived.by(() => {
		if (!myFrenchRank.nextAt) return 1;
		const span = Math.max(1, myFrenchRank.nextAt - myFrenchRank.minScore);
		return Math.max(0, Math.min(1, ((mePlayer?.score ?? 0) - myFrenchRank.minScore) / span));
	});
	const missedRecapCount = $derived((snap?.recap ?? []).filter((item) => item.missed).length);
	const roundModeBadge = $derived(
		snap?.roundMode === 'phrase'
			? 'La Phrase'
			: snap?.roundMode === 'bluff'
				? 'Le Bluff'
				: snap?.roundMode === 'taboo'
					? 'Interdit'
					: snap?.roundMode === 'imposter'
						? 'L’Imposteur'
						: snap?.roundMode === 'scattergories'
							? 'Le Petit Bac'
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
	const tabooRoleInfo = $derived.by(() => {
		const role = snap?.you?.role;
		if (role === 'guesser') {
			return {
				label: 'You Are the Guesser',
				badgeClass: 'border-lime/60 bg-lime/15 text-lime',
				hint: snap?.taboo?.lookAway
					? 'Don’t peek at the TV — listen to your teammates and guess the French phrase!'
					: 'Listen to your teammates and guess the French word!'
			};
		}
		if (role === 'clue') {
			return {
				label: 'You Give Clues',
				badgeClass: 'border-gold/60 bg-gold/15 text-gold',
				hint: 'Describe the French phrase without saying any forbidden word. Tap Got it or Pass!'
			};
		}
		if (role === 'referee') {
			return {
				label: 'You Are the Referee',
				badgeClass: 'border-hot/60 bg-hot/15 text-hot',
				hint: 'Watch the forbidden words and language rule — hit Buzz if they slip!'
			};
		}
		return {
			label: 'On Deck (Bench)',
			badgeClass: 'border-white/25 bg-white/10 text-paper',
			hint: 'Watch this turn — your turn is up next!'
		};
	});
	const tabooCastNames = $derived.by(() => {
		if (!snap?.cast) return null;
		const nameOf = (id: string) => snap.players.find((p) => p.id === id)?.name ?? 'Player';
		return {
			guesser: nameOf(snap.cast.guesserId),
			clues: snap.cast.clueIds.map(nameOf).join(', '),
			referee: nameOf(snap.cast.refereeId)
		};
	});

	function handleSnapshot(current: NonNullable<typeof snap>) {
		if (current.settings) {
			const serialized = JSON.stringify(current.settings);
			if (!settingsReady || serialized !== lastSettingsJson) {
				lastSettingsJson = serialized;
				settings = current.settings;
				settingsReady = true;
			}
		}
		if (current.endsAt !== null || current.autoAdvanceAt !== null) {
			now = Date.now();
		}
		if (current.phase !== 'lobby' && current.phase !== 'intro' && current.phase !== 'results') {
			if (avatarSaveTimer) {
				clearTimeout(avatarSaveTimer);
				avatarSaveTimer = null;
			}
			editAvatarOpen = false;
			avatarDirty = false;
		}

		// Drive distant-player mini-TV presentation beats (celebrations, round intros, lock cascade, joins)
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
		if (showPhoneBoard) {
			if (directed.cutscene) {
				if (
					shouldReplaceCutscene(
						activeBanner?.kind ?? null,
						directed.cutscene.kind,
						directed.phaseChanged
					)
				) {
					activeBanner = directed.cutscene;
				}
			} else if (directed.clearCutscene) {
				activeBanner = null;
			}
		} else {
			activeBanner = null;
		}

		const key = `${current.phase}:${current.round}`;
		if (key !== roundKey) {
			roundKey = key;
			clearDraftTimer();
			picked = [];
			bluff = '';
			scatterInputs = ['', '', '', ''];
			lockedChoice = null;
			lockedVote = null;
			lockedReaction = null;
			tilesLocked = false;
			wager = false;
			submitError = '';
			lieSent = '';
			showAllPhoneBluffLies = false;
			playingRevealAudio = false;
			pronounceError = '';
			pronounceResult = null;
			lastUrgentSecond = -1;
			stopRecording(true);
			if (
				isAwaitingPhase(current.phase) ||
				current.phase === 'taboo' ||
				current.phase === 'lobby'
			) {
				stopSpeech();
			}
			if (current.phase !== 'results') stopRecapAudio();
		}

		// Opt-in distant player audio (SFX + auto French reveal pronunciation; off by default)
		if (phoneAudioOn && phoneAudioArmed) {
			setAudioMix({ sfx: 75, music: 0, voice: 100 });
			if (current.sfxNonce !== heardSfx) {
				heardSfx = current.sfxNonce;
				if (!recording && !grading) {
					playSfx(current.sfx);
				}
			} else if (directed.newlyLockedIds.length > 0 && !recording && !grading) {
				playSfx('lock');
			}
			if (current.speakNonce !== heardSpeak) {
				heardSpeak = current.speakNonce;
				if (current.speak && !recording && !grading && play) {
					void speakFrench(current.speak, current.voice, {
						roomCode: play.code,
						playerToken: play.playerToken,
						rate: current.speakRate
					});
				}
			}
		} else {
			heardSfx = current.sfxNonce;
			heardSpeak = current.speakNonce;
		}
	}

	function saveProfile() {
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(
				PROFILE_KEY,
				JSON.stringify({
					name,
					avatar,
					avatarColor,
					avatarDataUrl: avatarDataUrl ?? null,
					level
				})
			);
		} catch {
			// Ignore storage quota errors.
		}
	}

	onMount(() => {
		client.onSnapshot = handleSnapshot;
		if (typeof sessionStorage !== 'undefined') {
			const savedBoardPref = sessionStorage.getItem(PHONE_BOARD_KEY);
			if (savedBoardPref === '0') showPhoneBoard = false;
			const savedAudioPref = sessionStorage.getItem(PHONE_AUDIO_KEY);
			if (savedAudioPref === '1') phoneAudioOn = true;
		}
		const armOnFirstGesture = () => {
			if (phoneAudioOn && !phoneAudioArmed) {
				armAudio();
				preloadSfx();
				phoneAudioArmed = true;
			}
		};
		window.addEventListener('pointerdown', armOnFirstGesture, { passive: true });
		if (typeof localStorage !== 'undefined') {
			try {
				const raw = localStorage.getItem(PROFILE_KEY);
				if (raw) {
					const parsed = JSON.parse(raw) as {
						name?: string;
						avatar?: string;
						avatarColor?: string;
						avatarDataUrl?: string | null;
						level?: Level;
					};
					if (parsed.name) name = parsed.name;
					if (parsed.avatar) avatar = parsed.avatar;
					if (parsed.avatarColor) avatarColor = parsed.avatarColor;
					if (typeof parsed.avatarDataUrl === 'string') avatarDataUrl = parsed.avatarDataUrl;
					if (parsed.level === 'chill' || parsed.level === 'spicy') level = parsed.level;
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
			const hasTimer = Boolean(current?.endsAt || current?.autoAdvanceAt);
			if (!hasTimer && !recording) return;
			const t = Date.now();
			now = t;
			if (!current || !play || !current.endsAt) return;
			const secs = Math.max(0, Math.ceil((current.endsAt - t) / 1000));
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
			if (
				phoneAudioOn &&
				phoneAudioArmed &&
				waitingOnPlayer &&
				!current.paused &&
				secs <= 5 &&
				secs >= 1
			) {
				if (secs !== lastUrgentSecond) {
					lastUrgentSecond = secs;
					playSfx('urgent');
				}
			} else if (secs > 5) {
				lastUrgentSecond = -1;
			}
		}, 200);
		return () => {
			clearInterval(clock);
			clearDraftTimer();
			window.removeEventListener('pointerdown', armOnFirstGesture);
			if (avatarSaveTimer) {
				clearTimeout(avatarSaveTimer);
				avatarSaveTimer = null;
			}
			if (lobbyReactTimer) {
				clearTimeout(lobbyReactTimer);
				lobbyReactTimer = null;
			}
			if (newlyJoinedTimer) {
				clearTimeout(newlyJoinedTimer);
				newlyJoinedTimer = null;
			}
			client.onSnapshot = null;
			stopRecording(true);
			stopSpeech();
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
		stopSpeech();
		stopRecapAudio();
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

	function togglePhoneBoard() {
		showPhoneBoard = !showPhoneBoard;
		if (!showPhoneBoard) activeBanner = null;
		tapHaptic('light');
		try {
			if (typeof sessionStorage !== 'undefined') {
				sessionStorage.setItem(PHONE_BOARD_KEY, showPhoneBoard ? '1' : '0');
			}
		} catch {
			// Ignore storage errors.
		}
	}

	function togglePhoneAudio() {
		const next = !phoneAudioOn;
		phoneAudioOn = next;
		tapHaptic('light');
		if (next) {
			armAudio();
			preloadSfx();
			setAudioMix({ sfx: 75, music: 0, voice: 100 });
			phoneAudioArmed = true;
			heardSfx = snap?.sfxNonce ?? 0;
			heardSpeak = snap?.speakNonce ?? 0;
			playSfx('lock');
		} else {
			stopSpeech();
		}
		try {
			if (typeof sessionStorage !== 'undefined') {
				sessionStorage.setItem(PHONE_AUDIO_KEY, next ? '1' : '0');
			}
		} catch {
			// Ignore storage errors.
		}
	}

	function playRevealFrench(text: string, slow = false) {
		if (!play || !text.trim()) return;
		tapHaptic('light');
		stopRecapAudio();
		playingRevealAudio = true;
		const voice = snap?.voice === 'fr-FR' ? 'fr-FR' : 'fr-CA';
		const url = `/api/tts?room=${encodeURIComponent(play.code)}&playerToken=${encodeURIComponent(play.playerToken)}&voice=${encodeURIComponent(voice)}&text=${encodeURIComponent(text)}`;
		const audio = new Audio(url);
		audio.playbackRate = slow ? 0.75 : 1;
		recapAudio = audio;
		const finish = () => {
			playingRevealAudio = false;
		};
		audio.onended = finish;
		audio.onerror = () => {
			if (recapAudio === audio) recapAudio = null;
			if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
				try {
					const u = new SpeechSynthesisUtterance(text);
					u.lang = voice;
					u.rate = slow ? 0.75 : 0.95;
					u.onend = finish;
					u.onerror = finish;
					window.speechSynthesis.speak(u);
					return;
				} catch {
					// Fallback finished.
				}
			}
			finish();
		};
		void audio.play().catch(() => {
			audio.onerror?.(new Event('error'));
		});
	}

	function toggleWager() {
		wager = !wager;
		tapHaptic(wager ? 'warn' : 'light');
	}

	async function join(event: SubmitEvent) {
		event.preventDefault();
		if (!code.trim() || !name.trim() || joining) return;
		joinError = '';
		joining = true;
		saveProfile();
		try {
			const joined = await joinRoom(code, name, avatar, level, {
				avatarColor,
				avatarDataUrl,
				clientKey: getClientKey()
			});
			play = { code: joined.code, playerId: joined.playerId, playerToken: joined.playerToken };
			code = joined.code;
			writeJson(PLAY_KEY, play);
			client.listen(play.code, 'player', play.playerToken, () => {
				sessionStorage.removeItem(PLAY_KEY);
				play = null;
				roomEnded = true;
			});
			wake.start((active) => {
				awake = active;
			});
		} catch (err) {
			joinError = err instanceof Error ? err.message : 'Could not join this room.';
		} finally {
			joining = false;
		}
	}

	function applyAvatar(next: {
		avatar: string;
		avatarColor: string;
		avatarDataUrl?: string | null;
	}) {
		avatar = next.avatar;
		avatarColor = next.avatarColor;
		avatarDataUrl = next.avatarDataUrl;
		avatarSaveError = '';
		if (play && canEditProfile) {
			avatarDirty = true;
			avatarSaveState = 'saving';
			if (avatarSaveTimer) clearTimeout(avatarSaveTimer);
			avatarSaveTimer = setTimeout(() => {
				avatarSaveTimer = null;
				void saveLobbyAvatar(false);
			}, 350);
		}
	}

	async function saveLobbyAvatar(closeAfter = false): Promise<boolean> {
		if (avatarSaveTimer) {
			clearTimeout(avatarSaveTimer);
			avatarSaveTimer = null;
		}
		saveProfile();
		if (!play) return false;
		avatarSaveState = 'saving';
		avatarSaveError = '';
		const payload: Record<string, unknown> = {
			type: 'avatar',
			avatar,
			avatarColor
		};
		if (avatarDataUrl !== undefined) {
			payload.avatarDataUrl = avatarDataUrl;
		}
		const result = await sendPlayerWithResult(payload);
		if (!result.ok) {
			avatarSaveState = 'error';
			avatarSaveError = result.error || 'Could not save avatar.';
			return false;
		}
		avatarDirty = false;
		avatarSaveState = 'saved';
		if (closeAfter) editAvatarOpen = false;
		return true;
	}

	async function toggleAvatarEditor() {
		if (editAvatarOpen) {
			if (avatarDirty) {
				const ok = await saveLobbyAvatar(true);
				if (!ok) return;
			} else {
				editAvatarOpen = false;
			}
			return;
		}
		if (mePlayer) {
			avatar = mePlayer.avatar;
			avatarColor = mePlayer.avatarColor;
			if (!mePlayer.avatarUrl) avatarDataUrl = null;
			else if (avatarDataUrl === null) avatarDataUrl = undefined;
		}
		avatarDirty = false;
		avatarSaveState = 'idle';
		avatarSaveError = '';
		editAvatarOpen = true;
	}

	async function updatePlayerLevel(nextLevel: Level) {
		if (!play || levelSaving) return;
		const previous = mePlayer?.level ?? level;
		level = nextLevel;
		levelError = '';
		levelSaving = true;
		tapHaptic('light');
		saveProfile();
		const result = await sendPlayerWithResult({ type: 'level', level: nextLevel });
		levelSaving = false;
		if (!result.ok) {
			level = previous;
			levelError = result.error || 'Could not update difficulty.';
		}
	}

	async function sendPlayer(body: Record<string, unknown>): Promise<boolean> {
		if (!play) return false;
		return client.send(play.code, { ...body, playerToken: play.playerToken });
	}

	async function sendPlayerWithResult(
		body: Record<string, unknown>
	): Promise<{ ok: boolean; error?: string }> {
		if (!play) return { ok: false, error: 'Not connected to room.' };
		return client.sendWithResult(play.code, { ...body, playerToken: play.playerToken });
	}

	function sendHost(type: string, extra: Record<string, unknown> = {}) {
		if (!host) return;
		if (type === 'teams') {
			const teams: Record<string, Team> = {};
			for (const player of snap?.players ?? []) {
				if (player.team) teams[player.id] = player.team;
			}
			teams[String(extra.playerId)] = extra.team as Team;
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
		const remaining = snap?.endsAt ? snap.endsAt - Date.now() : Number.POSITIVE_INFINITY;
		// Near the buzzer, skip debounce so timeout grading sees the latest tiles.
		const delay = remaining < 3000 ? 0 : 300;
		draftTimer = setTimeout(() => {
			draftTimer = null;
			if (!tilesLocked) {
				void sendPlayer({ type: 'draft', tileIds: snapshotIds });
			}
		}, delay);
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
		if (lockedChoice || serverLockedIn) return;
		submitError = '';
		tapHaptic('medium');
		lockedChoice = id;
		const ok = await sendPlayer({ type: 'answer', choiceId: id, wager });
		if (!ok) {
			lockedChoice = null;
			submitError = 'Connection hiccup — tap again to lock in.';
		}
	}

	async function submitBluffLie(event: SubmitEvent) {
		event.preventDefault();
		const cleaned = bluff.trim();
		if (!cleaned || lieSent || serverLockedIn) return;
		submitError = '';
		lieSent = cleaned;
		tapHaptic('medium');
		const ok = await sendPlayer({ type: 'answer', text: cleaned });
		if (!ok) {
			lieSent = '';
			submitError = 'Connection hiccup — tap Send the lie again.';
		}
	}

	async function skipBluffLie() {
		if (lieSent || serverLockedIn) return;
		submitError = '';
		lieSent = 'House decoy will fill your slot';
		tapHaptic('light');
		const ok = await sendPlayer({ type: 'answer', skipBluff: true });
		if (!ok) {
			lieSent = '';
			submitError = 'Connection hiccup — tap again.';
		}
	}

	async function submitImposterClue(event: SubmitEvent) {
		event.preventDefault();
		const cleaned = bluff.trim();
		if (!cleaned || lieSent || serverLockedIn) return;
		submitError = '';
		lieSent = cleaned;
		tapHaptic('medium');
		const res = await sendPlayerWithResult({ type: 'answer', text: cleaned });
		if (!res.ok) {
			lieSent = '';
			submitError = res.error || 'Could not send clue — try a different hint.';
		}
	}

	async function castVote(id: string) {
		if (lockedVote || serverLockedIn) return;
		submitError = '';
		tapHaptic('medium');
		lockedVote = id;
		const ok = await sendPlayer({ type: 'vote', choiceId: id, wager });
		if (!ok) {
			lockedVote = null;
			submitError = 'Connection hiccup — tap your vote again.';
		}
	}

	let lobbyReactCooldown = $state(false);
	let lobbyReactTimer: ReturnType<typeof setTimeout> | null = null;

	function react(stickerId: string) {
		const isSocialStage =
			snap?.phase === 'lobby' || snap?.phase === 'intro' || snap?.phase === 'results';
		if (isSocialStage) {
			if (lobbyReactCooldown) return;
			tapHaptic('light');
			lobbyReactCooldown = true;
			void sendPlayer({ type: 'reaction', emoji: stickerId });
			if (lobbyReactTimer) clearTimeout(lobbyReactTimer);
			lobbyReactTimer = setTimeout(() => {
				lobbyReactTimer = null;
				lobbyReactCooldown = false;
			}, 1500);
			return;
		}
		if (lockedReaction) return;
		tapHaptic('light');
		lockedReaction = stickerId;
		void sendPlayer({ type: 'reaction', emoji: stickerId });
	}

	function scheduleScatterDraftSync(values: string[]) {
		clearDraftTimer();
		const copy = [...values];
		draftTimer = setTimeout(() => {
			draftTimer = null;
			if (!tilesLocked && !serverLockedIn) {
				void sendPlayer({ type: 'draft', answers: copy });
			}
		}, 350);
	}

	function updateScatterInput(idx: number, val: string) {
		if (tilesLocked || serverLockedIn) return;
		const next = [...scatterInputs];
		next[idx] = val;
		scatterInputs = next;
		scheduleScatterDraftSync(next);
	}

	async function lockScatterSheet(event: SubmitEvent) {
		event.preventDefault();
		if (tilesLocked || serverLockedIn) return;
		submitError = '';
		clearDraftTimer();
		tapHaptic('medium');
		tilesLocked = true;
		const ok = await sendPlayer({ type: 'answer', answers: [...scatterInputs] });
		if (!ok) {
			tilesLocked = false;
			submitError = 'Could not submit sheet — tap Lock Sheet again.';
		}
	}

	async function lockTiles() {
		if (tilesLocked || serverLockedIn || picked.length === 0) return;
		submitError = '';
		clearDraftTimer();
		tapHaptic('medium');
		tilesLocked = true;
		const tileIds = [...picked];
		// Flush draft first so a late timeout still grades the phrase if the lock races the clock.
		await sendPlayer({ type: 'draft', tileIds });
		const result = await sendPlayerWithResult({ type: 'answer', tileIds, wager });
		if (!result.ok) {
			tilesLocked = false;
			submitError = result.error || 'Could not submit — tap Lock it again.';
		}
	}
</script>

{#snippet difficultyControl()}
	<div class="grid gap-2 rounded-3xl border border-white/15 bg-white/8 p-3.5 text-left">
		<div class="flex items-center justify-between gap-2">
			<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">Your Difficulty</p>
			{#if snap?.settings && snap.settings.handicap !== 'player'}
				<span class="rounded-full bg-gold/20 px-2 py-0.5 font-sans text-[11px] font-bold text-gold">
					Host set: {snap.settings.handicap}
				</span>
			{/if}
		</div>
		<div class="grid grid-cols-2 gap-2">
			<button
				type="button"
				disabled={levelSaving}
				aria-pressed={activeLevel === 'chill'}
				class="rounded-2xl border-3 py-2.5 text-sm font-black transition {activeLevel === 'chill'
					? 'border-ink bg-lime text-ink shadow-[0_0_0_2px_#dff25a]'
					: 'border-transparent bg-white/10 text-paper/80'}"
				onclick={() => void updatePlayerLevel('chill')}
			>
				{activeLevel === 'chill' ? '✓ Chill' : 'Chill'}
				<span class="block font-sans text-[11px] font-bold opacity-80">
					2 choices · fewer traps
				</span>
			</button>
			<button
				type="button"
				disabled={levelSaving}
				aria-pressed={activeLevel === 'spicy'}
				class="rounded-2xl border-3 py-2.5 text-sm font-black transition {activeLevel === 'spicy'
					? 'border-ink bg-hot text-white shadow-[0_0_0_2px_#ff4d1c]'
					: 'border-transparent bg-white/10 text-paper/80'}"
				onclick={() => void updatePlayerLevel('spicy')}
			>
				{activeLevel === 'spicy' ? '✓ Spicy' : 'Spicy'}
				<span class="block font-sans text-[11px] font-bold opacity-80">
					{snap?.settings?.spicyBonus !== false
						? '4 choices · +25% pts'
						: '4 choices · full challenge'}
				</span>
			</button>
		</div>
		{#if levelError}
			<p class="font-sans text-xs font-bold text-hot">{levelError}</p>
		{/if}
	</div>
{/snippet}

{#snippet frenchReactionPad(social = false)}
	<div class="grid gap-1.5">
		{#if social}
			<p class="text-[11px] font-black tracking-[0.25em] text-gold uppercase">
				React on TV · Learn Québec Slang
			</p>
		{/if}
		<div class="grid grid-cols-3 gap-1.5">
			{#each FRENCH_REACTIONS as sticker (sticker.id)}
				{@const selected = !social && lockedReaction === sticker.id}
				{@const disabled = social ? lobbyReactCooldown : lockedReaction !== null}
				<button
					type="button"
					aria-pressed={selected}
					{disabled}
					class="rounded-2xl border-2 px-2 py-2.5 text-center transition active:scale-95 {selected
						? 'border-ink bg-lime text-ink shadow-[0_0_0_2px_#dff25a]'
						: disabled
							? 'border-transparent bg-white/8 opacity-40'
							: 'border-white/15 bg-white/10 text-paper'}"
					onclick={() => react(sticker.id)}
				>
					<span class="block text-2xl leading-none">{sticker.emoji}</span>
					<span class="mt-1 block text-[11px] leading-tight font-black uppercase">
						{sticker.french}
					</span>
					<span class="block font-sans text-[10px] font-semibold opacity-70">
						{sticker.english}
					</span>
				</button>
			{/each}
		</div>
	</div>
{/snippet}

{#if play && snap && showPhoneBoard}
	<div aria-hidden="true" class="pointer-events-none fixed inset-0 z-0 overflow-hidden">
		<div
			class="phone-ambient-glow absolute inset-0 transition-opacity duration-700 {inActiveMatch
				? 'opacity-30'
				: 'opacity-70'}"
		></div>
		{#if snap.isFinalRound && inActiveMatch}
			<div class="phone-finale-vignette absolute inset-0"></div>
		{/if}
		{#if snap.phase === 'results'}
			<div class="phone-podium-glow absolute inset-0"></div>
		{/if}
	</div>
	<ConfettiBurst nonce={snap.celebration?.nonce ?? 0} kind={snap.celebration?.kind} />
	<PhoneCelebrationBanner banner={activeBanner} onDone={() => (activeBanner = null)} />
{/if}

<main
	class="relative z-10 mx-auto flex min-h-dvh w-full flex-col px-3.5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-paper sm:px-5 {showWideBoard
		? 'max-w-lg lg:max-w-5xl'
		: 'max-w-lg'}"
>
	{#if !play}
		<form class="grid flex-1 content-center gap-4" onsubmit={join}>
			<p class="text-sm font-black tracking-[0.35em] text-lime uppercase">Join the room</p>
			{#if roomEnded}
				<p class="rounded-2xl bg-hot/20 px-4 py-3 font-black">
					That room ended. Enter the new room code or scan the QR again.
				</p>
			{/if}
			{#if joinError}
				<p class="rounded-2xl bg-hot/25 px-4 py-3 font-sans text-sm font-extrabold text-hot">
					{joinError}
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
					<span class="block text-xs font-bold">4 choices · +25% bonus</span>
				</button>
			</div>
			<button
				type="submit"
				disabled={joining}
				class="rounded-2xl bg-lime py-4 text-xl font-black text-ink uppercase disabled:opacity-50"
			>
				{joining ? 'Joining…' : "I'm in"}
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
			<div class="flex flex-wrap items-center justify-end gap-1.5">
				<button
					type="button"
					aria-pressed={showPhoneBoard}
					class="rounded-full px-2.5 py-1.5 text-[11px] font-black uppercase transition {showPhoneBoard
						? 'bg-lime/15 text-lime'
						: 'bg-white/10 text-paper/65'}"
					title="Toggle full game board on your phone (ideal for distant players)"
					onclick={togglePhoneBoard}
				>
					{showPhoneBoard ? 'Board: On' : 'Board: Off'}
				</button>
				<button
					type="button"
					aria-pressed={phoneAudioOn}
					class="rounded-full px-2.5 py-1.5 text-[11px] font-black uppercase transition {phoneAudioOn
						? 'bg-gold/20 text-gold'
						: 'bg-white/10 text-paper/65'}"
					title="Opt-in sound effects & French pronunciation on this device (ideal if you cannot hear the TV)"
					onclick={togglePhoneAudio}
				>
					{phoneAudioOn ? '🔊 Sound' : '🔇 Sound'}
				</button>
				{#if canEditProfile}
					<button
						type="button"
						class="rounded-full bg-white/10 px-3 py-1.5 text-xs font-black uppercase"
						onclick={() => void toggleAvatarEditor()}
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

		{#if editAvatarOpen && canEditProfile}
			<div class="mb-4 grid gap-3">
				<AvatarPicker
					roomCode={snap.code}
					playerToken={play.playerToken}
					{avatar}
					{avatarColor}
					{avatarDataUrl}
					existingAvatarUrl={mePlayer?.avatarUrl ?? null}
					onChange={applyAvatar}
				/>
				{#if avatarSaveError}
					<p class="rounded-2xl bg-hot/20 px-3.5 py-2.5 font-sans text-xs font-bold text-hot">
						{avatarSaveError}
					</p>
				{/if}
				<button
					type="button"
					disabled={avatarSaveState === 'saving'}
					class="rounded-2xl bg-lime py-3.5 text-lg font-black text-ink uppercase disabled:opacity-60"
					onclick={() => void saveLobbyAvatar(true)}
				>
					{avatarSaveState === 'saving'
						? 'Saving to TV…'
						: avatarSaveState === 'saved'
							? 'Saved on TV ✓ · Close'
							: 'Save Avatar on TV'}
				</button>
			</div>
		{/if}
		{#if snap.you}
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
				<div
					class="flex flex-wrap items-center gap-2 text-xs font-black tracking-wider uppercase tabular-nums"
				>
					<span class="text-lime">Game {mePlayer?.gameScore ?? 0}</span>
					<span class="text-paper/65">· Room {mePlayer?.score ?? 0}</span>
					{#if (mePlayer?.streak ?? 0) > 0}
						<span class="text-gold">· 🔥 {mePlayer?.streak}</span>
					{/if}
				</div>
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

		<div
			class={showWideBoard
				? 'grid flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6'
				: 'flex flex-1 flex-col'}
		>
			<div class="flex min-w-0 flex-1 flex-col gap-3">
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
							{#if showPhoneBoard && snap.rules.steps.length > 0}
								<ol class="mt-3 grid gap-1.5 border-t border-white/10 pt-3 text-xs text-paper/80">
									{#each snap.rules.steps as step, idx (`rule-${idx}`)}
										<li>
											<strong class="text-lime">{idx + 1}. {step.title}:</strong>
											{step.detail}
										</li>
									{/each}
								</ol>
							{/if}
							{#if me && snap.mode === 'taboo' && me.team}
								<p class="mt-3 text-xs font-bold text-paper/70 uppercase">
									Team {me.team.toUpperCase()}
								</p>
							{/if}
						</div>
						<RoomShareCard
							roomCode={snap.code}
							playerName={mePlayer?.name ?? name}
							compact
							subtitle="Still time for friends to join before Round 1."
						/>
						{@render difficultyControl()}
						<p class="text-sm font-black tracking-widest text-paper/65 uppercase">
							Round 1 starts as soon as the host taps Go
						</p>
					</section>
				{:else if snap.phase === 'lobby' || snap.phase === 'writing'}
					<section class="grid flex-1 content-center gap-4 text-center">
						{#if snap.phase === 'lobby' && snap.poster && showPhoneBoard}
							<div class="rounded-3xl border border-lime/45 bg-lime/12 px-4 py-3 text-center">
								<p class="text-[11px] font-black tracking-[0.3em] text-lime uppercase">Up Next</p>
								<p class="mt-0.5 text-3xl leading-none font-black uppercase">
									{modeDisplayLabel(snap.poster)}
								</p>
							</div>
						{/if}
						<p class="text-4xl font-black uppercase">
							{snap.phase === 'writing' ? 'Writing a fresh game' : 'Ready to play'}
						</p>
						<p class="font-sans text-sm font-semibold text-paper/75">
							{showPhoneBoard
								? 'Full game board is shown on your phone — tap 🔊 Sound above if you cannot hear the TV.'
								: 'Compact controller mode — tap Board: Off above anytime to show prompts on your phone.'}
						</p>
						{#if snap.phase === 'lobby'}
							{#if showPhoneBoard && snap.players.length > 0}
								<PhoneCastBar
									players={snap.players}
									mode="lobby"
									myPlayerId={play?.playerId ?? null}
									leaderId={snap.leaderId}
									{newlyJoinedIds}
									reactions={snap.reactions}
								/>
							{/if}
							<RoomShareCard roomCode={snap.code} playerName={mePlayer?.name ?? name} />
							{@render difficultyControl()}
							{@render frenchReactionPad(true)}
						{/if}
					</section>
				{:else if snap.phase === 'results'}
					{@const myTitle = snap.titles?.find((t) => t.playerId === play?.playerId)?.title ?? null}
					<section class="flex flex-1 flex-col gap-4 py-2">
						<div class="rounded-3xl border border-lime/40 bg-lime/10 p-5 text-center">
							<p class="text-xs font-black tracking-[0.35em] text-lime uppercase">
								{myRank ? `Finished #${myRank}` : 'Game Over'}
							</p>
							<p class="mt-1 text-5xl leading-none font-black tabular-nums">
								{mePlayer?.gameScore ?? 0} pts
							</p>
							<p
								class="mt-1 font-sans text-xs font-extrabold tracking-widest text-paper/75 uppercase tabular-nums"
							>
								Room Total: {mePlayer?.score ?? 0} pts
							</p>
							{#if myTitle}
								<p
									class="mt-2 inline-block rounded-full bg-lime px-4 py-1 text-sm font-black tracking-widest text-ink uppercase"
								>
									{myTitle}
								</p>
							{/if}
							{#if mePlayer?.statLine}
								<p class="mt-1.5 font-sans text-xs font-bold text-gold">{mePlayer.statLine}</p>
							{/if}
							<div class="mt-3 rounded-2xl bg-ink/50 px-3.5 py-2.5 text-left">
								<div
									class="flex items-center justify-between gap-2 font-sans text-xs font-extrabold"
								>
									<span class="text-lime uppercase">Rank: {myFrenchRank.title}</span>
									<span class="text-paper/70">
										{myFrenchRank.nextAt ? `Next at ${myFrenchRank.nextAt}` : 'Max Rank!'}
									</span>
								</div>
								<p class="mt-0.5 font-sans text-[11px] font-semibold text-paper/70">
									{myFrenchRank.subtitle}
								</p>
								<div class="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
									<div
										class="h-full origin-left rounded-full bg-lime transition-transform duration-300"
										style="transform: scaleX({myRankProgress})"
									></div>
								</div>
							</div>
						</div>
						{#if showPhoneBoard && snap.players.length > 0}
							<PhonePodium
								players={snap.players}
								myPlayerId={play?.playerId ?? null}
								reactions={snap.reactions}
							/>
						{/if}
						{@render frenchReactionPad(true)}
						<RoomShareCard
							roomCode={snap.code}
							playerName={mePlayer?.name ?? name}
							subtitle="Invite friends before the next game starts."
						/>
						{@render difficultyControl()}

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
							<div class="rounded-3xl border border-white/15 bg-white/8 p-4 text-center">
								<p class="text-xl font-black uppercase">Waiting for next game</p>
								<p class="mt-1 font-sans text-xs font-semibold text-paper/70">
									The host will start a new round shortly.
								</p>
							</div>
						{/if}
					</section>
				{:else if snap.choices}
					<div class="grid flex-1 content-center gap-3">
						{#if showPhoneBoard && snap.prompt}
							<div class="rounded-3xl border border-white/15 bg-white/8 px-4 py-3.5 text-center">
								<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">
									Round {snap.round}/{snap.rounds} · {roundModeBadge}
								</p>
								<p
									class="mt-1 font-sans text-xl leading-snug font-extrabold text-paper sm:text-2xl"
								>
									{snap.prompt}
								</p>
							</div>
						{/if}
						{#if lockedChoice || serverLockedIn}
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
						{#if submitError}
							<p class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot">
								{submitError}
							</p>
						{/if}
						{#each snap.choices as choice (choice.id)}
							<button
								type="button"
								aria-pressed={lockedChoice === choice.id}
								disabled={lockedChoice !== null || serverLockedIn}
								class="rounded-3xl border-4 px-4 py-5 text-xl font-black break-words transition active:scale-[0.98] sm:py-6 sm:text-2xl {lockedChoice ===
								choice.id
									? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
									: lockedChoice || serverLockedIn
										? 'border-transparent bg-white/10 opacity-35'
										: 'border-white/15 bg-white/10'}"
								onclick={() => void choose(choice.id)}
							>
								{lockedChoice === choice.id ? '✓ ' : ''}{choice.text}
							</button>
						{/each}
					</div>
				{:else if snap.tiles}
					<div class="grid flex-1 content-center gap-4">
						{#if showPhoneBoard && snap.prompt}
							<div class="rounded-3xl border border-white/15 bg-white/8 px-4 py-3 text-center">
								<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">
									Round {snap.round}/{snap.rounds} · La Phrase
								</p>
								<p class="mt-1 font-sans text-lg leading-snug font-extrabold text-gold sm:text-xl">
									{snap.prompt}
								</p>
							</div>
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
											disabled={tilesLocked || serverLockedIn}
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
									disabled={tilesLocked || serverLockedIn}
									class="rounded-2xl border-4 px-3.5 py-3 text-lg font-black transition active:scale-95 sm:px-4 sm:py-4 sm:text-xl {order >=
									0
										? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
										: tilesLocked || serverLockedIn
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
						{#if !tilesLocked && !serverLockedIn && snap.settings?.allowWager}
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
							{#if !tilesLocked && !serverLockedIn && picked.length > 0}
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
								class="flex-1 rounded-2xl py-4 text-xl font-black {tilesLocked || serverLockedIn
									? 'bg-lime text-ink'
									: 'bg-hot text-white'}"
								disabled={tilesLocked || serverLockedIn || picked.length === 0}
								onclick={() => void lockTiles()}
							>
								{tilesLocked || serverLockedIn
									? `✓ Locked in${wager ? ' · 2X' : ''}`
									: wager
										? 'Lock 2X All-In'
										: 'Lock it'}
							</button>
						</div>
					</div>
				{:else if snap.phase === 'bluff-write'}
					<section class="grid flex-1 content-center gap-4">
						<div class="rounded-3xl border border-gold/45 bg-gold/10 px-4 py-3.5 text-center">
							<p class="text-[11px] font-black tracking-[0.25em] text-gold uppercase">
								Step 1 of 3 · Write a Fake Meaning
							</p>
							{#if showPhoneBoard && snap.prompt}
								<p class="mt-1.5 font-sans text-2xl leading-snug font-extrabold text-paper">
									{snap.prompt}
								</p>
							{/if}
							<p class="mt-1 font-sans text-xs font-semibold text-paper/75">
								Invent a believable English meaning to trick the room.
							</p>
						</div>
						{#if lieSent || serverLockedIn}
							<div class="grid gap-3 text-center">
								<p class="rounded-3xl bg-lime px-4 py-5 text-3xl font-black text-ink">✓ Lie sent</p>
								{#if lieSent}
									<p class="font-sans text-lg font-extrabold">{lieSent}</p>
								{/if}
							</div>
						{:else}
							<form class="grid gap-3.5" onsubmit={(event) => void submitBluffLie(event)}>
								<label class="grid gap-2 text-sm font-black tracking-widest uppercase">
									Your fake English meaning
									<input
										class="rounded-2xl bg-white/10 px-4 py-4 font-sans text-base"
										placeholder="e.g. To lose your keys in a snowbank"
										bind:value={bluff}
										maxlength="140"
										required
									/>
								</label>
								{#if submitError}
									<p
										class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot"
									>
										{submitError}
									</p>
								{/if}
								<button type="submit" class="rounded-2xl bg-lime py-4 text-xl font-black text-ink">
									Send the lie
								</button>
								{#if snap.settings?.bluffAssist}
									<button
										type="button"
										class="rounded-2xl bg-white/10 py-3 font-sans text-xs font-extrabold text-paper/80 uppercase transition active:scale-[0.98]"
										onclick={() => void skipBluffLie()}
									>
										Blanking out? Skip &amp; let house decoy fill
									</button>
								{/if}
							</form>
						{/if}
					</section>
				{:else if snap.phase === 'bluff-vote' && snap.votes}
					<div class="grid flex-1 content-center gap-3">
						<div class="rounded-3xl border border-gold/45 bg-gold/10 px-4 py-3 text-center">
							<p class="text-[11px] font-black tracking-[0.25em] text-gold uppercase">
								Step 2 of 3 · Spot the Real Meaning
							</p>
							{#if showPhoneBoard && snap.prompt}
								<p class="mt-1 font-sans text-xl leading-snug font-extrabold text-paper">
									{snap.prompt}
								</p>
							{/if}
						</div>
						{#if lockedVote || serverLockedIn}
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
						{#if submitError}
							<p class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot">
								{submitError}
							</p>
						{/if}
						{#each snap.votes as vote (vote.id)}
							<button
								type="button"
								aria-pressed={lockedVote === vote.id}
								disabled={lockedVote !== null || serverLockedIn}
								class="rounded-3xl border-4 px-4 py-5 text-left text-xl font-black {lockedVote ===
								vote.id
									? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
									: lockedVote || serverLockedIn
										? 'border-transparent bg-white/10 opacity-35'
										: 'border-white/15 bg-white/10'}"
								onclick={() => void castVote(vote.id)}
							>
								{lockedVote === vote.id ? '✓ ' : ''}{vote.text}
							</button>
						{/each}
					</div>
				{:else if snap.phase === 'imposter-clue' && snap.imposter}
					<section class="grid flex-1 content-center gap-4">
						<div
							class="rounded-3xl border-2 px-4 py-4 text-center {snap.imposter.isImposter
								? 'border-hot bg-hot/15'
								: 'border-lime/60 bg-lime/12'}"
						>
							<p
								class="text-xs font-black tracking-[0.28em] uppercase {snap.imposter.isImposter
									? 'text-hot'
									: 'text-lime'}"
							>
								{snap.imposter.isImposter ? 'You Are the Imposter!' : 'Secret French Word'}
							</p>
							{#if snap.imposter.isImposter}
								<p class="mt-2 font-sans text-xl font-extrabold text-paper">
									Hint: <span class="text-gold">{snap.imposter.hint ?? 'Blend in!'}</span>
								</p>
								<p class="mt-1 font-sans text-xs font-semibold text-paper/75">
									You don’t know the exact French word — write a plausible 1–3 word clue to blend
									in!
								</p>
							{:else}
								<p class="mt-1.5 font-sans text-3xl leading-tight font-black text-paper">
									{snap.imposter.secretWord}
								</p>
								{#if snap.imposter.secretEnglish}
									<p class="mt-1 font-sans text-base font-bold text-gold">
										{snap.imposter.secretEnglish}
									</p>
								{/if}
								<p class="mt-1 font-sans text-xs font-semibold text-paper/75">
									Give a clever 1–3 word clue without naming the secret word!
								</p>
							{/if}
						</div>

						{#if lieSent || serverLockedIn}
							<div class="grid gap-3 text-center">
								<p class="rounded-3xl bg-lime px-4 py-5 text-3xl font-black text-ink">
									✓ Clue sent
								</p>
								{#if lieSent}
									<p class="font-sans text-lg font-extrabold">“{lieSent}”</p>
								{/if}
							</div>
						{:else}
							<form class="grid gap-3.5" onsubmit={(event) => void submitImposterClue(event)}>
								<label class="grid gap-2 text-sm font-black tracking-widest uppercase">
									Your 1–3 word clue
									<input
										class="rounded-2xl bg-white/10 px-4 py-4 font-sans text-base"
										placeholder="e.g. chaud et fromage"
										bind:value={bluff}
										maxlength="40"
										required
									/>
								</label>
								{#if submitError}
									<p
										class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot"
									>
										{submitError}
									</p>
								{/if}
								<button type="submit" class="rounded-2xl bg-lime py-4 text-xl font-black text-ink">
									Send Clue
								</button>
							</form>
						{/if}
					</section>
				{:else if snap.phase === 'imposter-vote' && snap.imposter}
					<div class="grid flex-1 content-center gap-3">
						<div class="rounded-3xl border border-hot/50 bg-hot/10 px-4 py-3 text-center">
							<p class="text-[11px] font-black tracking-[0.25em] text-hot uppercase">
								Step 2 of 3 · Vote for the Imposter
							</p>
							<p class="mt-1 font-sans text-xs font-semibold text-paper/80">
								{snap.imposter.isImposter
									? 'Deflect suspicion — vote for someone else!'
									: `Secret word: ${snap.imposter.secretWord ?? ''} — who looks fake?`}
							</p>
						</div>
						{#if lockedVote || serverLockedIn}
							<p class="rounded-2xl bg-lime px-4 py-3 text-center text-2xl font-black text-ink">
								Vote locked{wager ? ' · 2X ALL IN' : ''}
							</p>
						{:else if snap.settings?.allowWager && !snap.imposter.isImposter}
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
									: '2X All-In Accusation (+2x on hit · −500 on miss)'}
							</button>
						{/if}
						{#if submitError}
							<p class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot">
								{submitError}
							</p>
						{/if}
						{#each snap.imposter.clues as item (item.playerId)}
							{@const isSelf = item.playerId === play?.playerId}
							<button
								type="button"
								aria-pressed={lockedVote === item.playerId}
								disabled={isSelf || lockedVote !== null || serverLockedIn}
								class="flex items-center gap-3 rounded-3xl border-4 px-4 py-4 text-left transition active:scale-[0.98] {lockedVote ===
								item.playerId
									? 'border-ink bg-lime text-ink shadow-[0_0_0_3px_#dff25a]'
									: isSelf
										? 'border-white/10 bg-white/5 opacity-50'
										: lockedVote || serverLockedIn
											? 'border-transparent bg-white/10 opacity-35'
											: 'border-white/15 bg-white/10'}"
								onclick={() => void castVote(item.playerId)}
							>
								<PlayerAvatar
									avatar={item.avatar}
									avatarColor={item.avatarColor}
									avatarUrl={item.avatarUrl}
									name={item.name}
									size="sm"
								/>
								<div class="min-w-0 flex-1">
									<p class="truncate font-sans text-xs font-extrabold uppercase opacity-80">
										{item.name}{isSelf ? ' (You)' : ''}
									</p>
									<p class="font-sans text-lg font-black">
										{lockedVote === item.playerId ? '✓ ' : ''}“{item.clue}”
									</p>
								</div>
							</button>
						{/each}
					</div>
				{:else if snap.phase === 'scatter-write' && snap.scatter}
					<form
						class="grid flex-1 content-center gap-3.5"
						onsubmit={(event) => void lockScatterSheet(event)}
					>
						<div
							class="flex items-center justify-between gap-3 rounded-3xl border border-lime/45 bg-lime/10 px-4 py-3"
						>
							<div class="min-w-0">
								<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">
									Le Petit Bac · {snap.scatter.themeFrench}
								</p>
								<p class="font-sans text-xs font-semibold text-paper/80">
									Start each French word with <strong class="text-lime">
										{snap.scatter.letter}
									</strong> (le/la/un ignored)
								</p>
							</div>
							{#key `pswl-${snap.round}-${snap.scatter.letter}`}
								<span
									class="scatter-letter-stamp grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-lime text-4xl font-black text-ink shadow-lg"
								>
									{snap.scatter.letter}
								</span>
							{/key}
						</div>

						{#if tilesLocked || serverLockedIn}
							<div class="grid gap-2.5 text-center">
								<p class="rounded-3xl bg-lime px-4 py-5 text-3xl font-black text-ink">
									✓ Sheet locked
								</p>
								<div class="grid gap-1.5 text-left">
									{#each snap.scatter.prompts.slice(0, snap.scatter.yourPromptCount) as prompt, idx (`sc-l-${idx}`)}
										<p class="rounded-2xl bg-white/8 px-3.5 py-2 font-sans text-sm">
											<span class="font-bold text-paper/65">{idx + 1}. {prompt}:</span>
											<strong class="ml-1 text-paper">{scatterInputs[idx] || '—'}</strong>
										</p>
									{/each}
								</div>
							</div>
						{:else}
							<div class="grid gap-2.5">
								{#each snap.scatter.prompts.slice(0, snap.scatter.yourPromptCount) as prompt, idx (`sc-i-${idx}`)}
									<label class="grid gap-1 text-xs font-black tracking-wider text-paper/85">
										<span>{idx + 1}. {prompt}</span>
										<input
											type="text"
											class="rounded-2xl bg-white/10 px-4 py-3 font-sans text-base text-paper placeholder:text-paper/40 focus:ring-2 focus:ring-lime focus:outline-none"
											placeholder="French word starting with {snap.scatter.letter}…"
											maxlength="48"
											value={scatterInputs[idx] ?? ''}
											oninput={(event) => updateScatterInput(idx, event.currentTarget.value)}
										/>
									</label>
								{/each}
							</div>
							{#if submitError}
								<p class="rounded-2xl bg-hot/20 px-4 py-2 text-center text-sm font-black text-hot">
									{submitError}
								</p>
							{/if}
							<button
								type="submit"
								class="rounded-2xl bg-lime py-4 text-xl font-black text-ink uppercase"
							>
								Lock Sheet
							</button>
						{/if}
					</form>
				{:else if snap.phase === 'scatter-judging' && snap.scatter}
					<section class="grid flex-1 content-center gap-3 text-center">
						<span
							class="mx-auto grid h-20 w-20 place-items-center rounded-3xl border-4 border-gold bg-gold/15 text-5xl font-black text-gold"
						>
							{snap.scatter.letter}
						</span>
						<p class="text-3xl font-black uppercase">Checking French…</p>
						<p class="font-sans text-sm font-semibold text-paper/75">
							Validating answers and spotting duplicates.
						</p>
					</section>
				{:else if snap.taboo && snap.phase === 'taboo'}
					<section class="grid flex-1 content-center gap-4 text-center">
						{#if showPhoneBoard && tabooTeamTotals}
							<div class="grid grid-cols-2 gap-2">
								<div class="rounded-2xl border border-lime/45 bg-lime/12 px-3 py-2 text-center">
									<p class="text-[10px] font-black tracking-widest text-lime uppercase">Team A</p>
									<p class="text-2xl leading-none font-black tabular-nums">{tabooTeamTotals.a}</p>
								</div>
								<div class="rounded-2xl border border-hot/45 bg-hot/12 px-3 py-2 text-center">
									<p class="text-[10px] font-black tracking-widest text-hot uppercase">Team B</p>
									<p class="text-2xl leading-none font-black tabular-nums">{tabooTeamTotals.b}</p>
								</div>
							</div>
						{/if}
						{#if showPhoneBoard && snap.stamp}
							{#key `tst-${snap.stamp}-${snap.sfxNonce}`}
								<span
									class="phone-stamp mx-auto inline-block rounded-xl border-2 px-3.5 py-0.5 text-sm font-black tracking-widest uppercase {snap.stamp ===
									'CLEAN'
										? 'border-lime bg-lime/15 text-lime'
										: 'border-hot bg-hot/15 text-hot'}"
								>
									{snap.stamp}
								</span>
							{/key}
						{/if}
						<div class="rounded-3xl border-2 px-4 py-3 text-left {tabooRoleInfo.badgeClass}">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<p class="text-sm font-black tracking-[0.2em] uppercase">{tabooRoleInfo.label}</p>
								<span
									class="rounded-full bg-ink/50 px-2.5 py-0.5 text-[11px] font-black text-paper uppercase"
								>
									{snap.taboo.rule}
								</span>
							</div>
							<p class="mt-1 font-sans text-xs font-bold text-paper/85">{tabooRoleInfo.hint}</p>
							{#if showPhoneBoard && tabooCastPlayers}
								<div class="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/15 pt-2">
									{#if tabooCastPlayers.guesser}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-lime/15 py-0.5 pr-2 pl-1 font-sans text-[11px] font-extrabold text-lime"
										>
											<PlayerAvatar
												avatar={tabooCastPlayers.guesser.avatar}
												avatarColor={tabooCastPlayers.guesser.avatarColor}
												avatarUrl={tabooCastPlayers.guesser.avatarUrl}
												name={tabooCastPlayers.guesser.name}
												size="xs"
											/>
											Guesses: {tabooCastPlayers.guesser.name}
										</span>
									{/if}
									{#if tabooCastPlayers.clues.length > 0}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 font-sans text-[11px] font-extrabold text-gold"
										>
											Clues: {tabooCastPlayers.clues.map((p) => p.name).join(', ')}
										</span>
									{/if}
									{#if tabooCastPlayers.referee}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-hot/15 py-0.5 pr-2 pl-1 font-sans text-[11px] font-extrabold text-hot"
										>
											<PlayerAvatar
												avatar={tabooCastPlayers.referee.avatar}
												avatarColor={tabooCastPlayers.referee.avatarColor}
												avatarUrl={tabooCastPlayers.referee.avatarUrl}
												name={tabooCastPlayers.referee.name}
												size="xs"
											/>
											Ref: {tabooCastPlayers.referee.name}
										</span>
									{/if}
								</div>
							{:else if tabooCastNames}
								<p
									class="mt-2 border-t border-white/15 pt-1.5 font-sans text-[11px] font-bold text-paper/75"
								>
									Guesses: <strong class="text-paper">{tabooCastNames.guesser}</strong> · Clues:
									<strong class="text-paper">{tabooCastNames.clues}</strong> · Ref:
									<strong class="text-paper">{tabooCastNames.referee}</strong>
								</p>
							{/if}
						</div>
						{#if snap.taboo.lookAway}
							<p class="text-5xl font-black uppercase">Look away</p>
						{:else if snap.taboo.french}
							{#key `tword-${snap.stamp === 'BUZZ' ? snap.sfxNonce : 0}`}
								<div class="grid gap-3 {snap.stamp === 'BUZZ' ? 'taboo-buzz-shake' : ''}">
									<p class="text-5xl leading-none font-black">{snap.taboo.french}</p>
									<p class="text-2xl text-gold">{snap.taboo.english}</p>
									<div class="flex flex-wrap justify-center gap-2">
										{#each snap.taboo.forbidden ?? [] as word, idx (`pf-${idx}`)}
											<span
												class="rounded-xl border border-hot/50 bg-hot/15 px-3 py-1 text-base font-black text-hot"
											>
												{word}
											</span>
										{/each}
									</div>
								</div>
							{/key}
						{:else}
							<p class="text-4xl font-black uppercase">Listen &amp; cheer</p>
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
						{#if showPhoneBoard && (snap.celebration || snap.reveal?.fastest)}
							<div class="flex flex-wrap items-center justify-center gap-2">
								{#if snap.celebration}
									<span
										class="rounded-full border px-3 py-1 font-sans text-xs font-black tracking-wider uppercase {snap
											.celebration.kind === 'finale'
											? 'border-gold bg-gold/20 text-gold'
											: 'border-lime/70 bg-lime/15 text-lime'}"
									>
										{snap.celebration.headline}{snap.celebration.subline
											? ` · ${snap.celebration.subline}`
											: ''}
									</span>
								{/if}
								{#if snap.reveal?.fastest}
									<span
										class="inline-flex items-center gap-1.5 rounded-full border border-gold/45 bg-gold/15 py-0.5 pr-3 pl-1 font-sans text-xs font-extrabold text-gold"
									>
										<PlayerAvatar
											avatar={snap.reveal.fastest.avatar}
											avatarColor={snap.reveal.fastest.avatarColor}
											avatarUrl={snap.reveal.fastest.avatarUrl}
											name={snap.reveal.fastest.playerName}
											size="xs"
										/>
										⚡ Fastest: {snap.reveal.fastest.playerName} ({(
											snap.reveal.fastest.ms / 1000
										).toFixed(1)}s)
									</span>
								{/if}
							</div>
						{/if}

						{#if snap.reveal?.yourResult}
							{@const mine = snap.reveal.yourResult}
							{#key `mine-${revealSlamNonce}`}
								<div
									class="phone-reveal-slam rounded-3xl border p-4 {mine.correct
										? 'border-lime/55 bg-lime/15 shadow-[0_0_28px_rgba(223,242,90,0.18)]'
										: 'border-hot/40 bg-hot/15'}"
								>
									<p
										class="text-4xl font-black uppercase {mine.correct ? 'text-lime' : 'text-hot'}"
									>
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
									<p class="mt-1 font-sans text-lg font-extrabold text-lime">
										{snap.reveal.correctText}
									</p>
									{#if showPhoneBoard && snap.roundMode === 'phrase' && phonePhraseTiles.length > 0}
										<div class="mt-2 flex flex-wrap items-center justify-center gap-1">
											{#each phonePhraseTiles as tileText, tIdx (`ppt-${tIdx}`)}
												<span
													class="phone-tile-snap rounded-lg border border-lime/75 bg-ink/70 px-2 py-0.5 font-sans text-xs font-black text-lime"
													style:animation-delay="{tIdx * 55}ms"
												>
													{tileText}
												</span>
											{/each}
										</div>
									{/if}
									{#if showPhoneBoard && snap.prompt}
										<p class="mt-1.5 font-sans text-xs font-semibold text-paper/75">
											{snap.prompt}
										</p>
									{/if}
									{#if mePlayer?.lastBonusTag}
										<p
											class="mt-2 inline-block rounded-full bg-gold px-3 py-0.5 font-sans text-xs font-black tracking-wider text-ink uppercase"
										>
											⚡ {mePlayer.lastBonusTag}
										</p>
									{/if}
									{#if showPhoneBoard && snap.pronunciation}
										<p
											class="mt-2 rounded-xl bg-gold/15 px-3 py-1.5 font-sans text-xs font-bold text-gold"
										>
											<span class="mr-1 text-lime uppercase">Cheat Code:</span>{snap.pronunciation}
										</p>
									{/if}
									{#if showPhoneBoard && snap.roundMode !== 'taboo' && snap.roundMode !== 'scattergories'}
										{@const audioPhrase =
											snap.phase === 'bluff-reveal'
												? (snap.prompt ?? '')
												: snap.phase === 'imposter-reveal'
													? (snap.imposter?.reveal?.secretWord ?? snap.reveal?.correctText ?? '')
													: (snap.reveal?.correctText ?? '')}
										{#if audioPhrase}
											<div class="mt-3 flex justify-center gap-2">
												<button
													type="button"
													class="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-black uppercase"
													onclick={() => playRevealFrench(audioPhrase, false)}
												>
													{playingRevealAudio ? 'Playing…' : '▶ Hear French'}
												</button>
												<button
													type="button"
													class="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-black text-gold uppercase"
													onclick={() => playRevealFrench(audioPhrase, true)}
												>
													0.75x Slow
												</button>
											</div>
										{/if}
									{/if}
								</div>
							{/key}
						{:else if snap.stamp}
							<p class="phone-stamp text-6xl font-black text-hot">{snap.stamp}</p>
						{/if}
						{#if snap.hostLine}<p class="text-xl font-black sm:text-2xl">{snap.hostLine}</p>{/if}

						{#if showPhoneBoard && snap.phase === 'scatter-reveal' && snap.scatter?.categories}
							<div class="grid gap-2 rounded-3xl border border-white/15 bg-white/8 p-3.5 text-left">
								<div class="flex items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										{#key `psrl-${revealSlamNonce}`}
											<span
												class="scatter-letter-stamp grid h-8 w-8 place-items-center rounded-xl bg-lime text-lg font-black text-ink"
											>
												{snap.scatter.letter}
											</span>
										{/key}
										<p class="text-[11px] font-black tracking-[0.22em] text-lime uppercase">
											{snap.scatter.themeFrench} · Results
										</p>
									</div>
									{#if snap.scatter.judgedBy}
										<span
											class="rounded-full bg-white/10 px-2 py-0.5 font-sans text-[10px] font-bold text-gold uppercase"
										>
											{snap.scatter.judgedBy}
										</span>
									{/if}
								</div>
								{#each snap.scatter.categories as cat (cat.index)}
									<div class="rounded-2xl bg-ink/50 px-3 py-2">
										<p class="font-sans text-[11px] font-extrabold text-lime uppercase">
											{cat.index + 1}. {cat.prompt}
										</p>
										<div class="mt-1.5 grid gap-1.5">
											{#each cat.answers as ans (ans.playerId)}
												<div class="flex items-center justify-between gap-2 font-sans text-xs">
													<span class="flex min-w-0 items-center gap-1.5 text-paper/90">
														<PlayerAvatar
															avatar={ans.avatar}
															avatarColor={ans.avatarColor}
															avatarUrl={ans.avatarUrl}
															name={ans.playerName}
															size="xs"
														/>
														<span class="truncate">
															<strong>{ans.playerName}:</strong>
															{ans.raw || '—'}
															{#if ans.correction && ans.correction.toLowerCase() !== ans.raw.toLowerCase()}
																<span class="text-lime"> ({ans.correction})</span>
															{/if}
														</span>
													</span>
													<span
														class="shrink-0 font-extrabold {ans.status === 'unique'
															? 'text-lime'
															: ans.status === 'duplicate'
																? 'text-gold'
																: 'text-hot'}"
													>
														{ans.status === 'unique'
															? `+${ans.points}`
															: ans.status === 'duplicate'
																? 'Dup (0)'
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
						{:else if showPhoneBoard && snap.phase === 'imposter-reveal' && snap.imposter?.reveal}
							{@const impRev = snap.imposter.reveal}
							<div class="grid gap-2.5 rounded-3xl border border-hot/50 bg-hot/10 p-3.5 text-left">
								<p
									class="text-[11px] font-black tracking-[0.25em] uppercase {impRev.caught
										? 'text-lime'
										: 'text-hot'}"
								>
									{impRev.caught ? 'Imposter Caught!' : 'Imposter Escaped!'}
								</p>
								<div class="grid gap-2 sm:grid-cols-2">
									<div
										class="phone-imposter-spotlight flex items-center gap-2.5 rounded-2xl border-2 border-hot bg-ink/70 px-3 py-2.5"
									>
										<PlayerAvatar
											avatar={impRev.imposter.avatar}
											avatarColor={impRev.imposter.avatarColor}
											avatarUrl={impRev.imposter.avatarUrl}
											name={impRev.imposter.name}
											size="sm"
											ring
										/>
										<div class="min-w-0">
											<p class="text-[10px] font-black tracking-widest text-hot uppercase">
												The Imposter
											</p>
											<p class="truncate font-sans text-base font-black text-paper">
												{impRev.imposter.name}
											</p>
										</div>
									</div>
									<div class="rounded-2xl border border-lime/40 bg-ink/60 px-3 py-2.5">
										<p class="text-[10px] font-black tracking-widest text-lime uppercase">
											Secret Word
										</p>
										<p class="font-sans text-base font-extrabold text-lime">{impRev.secretWord}</p>
										<p class="font-sans text-xs font-bold text-paper/75">{impRev.secretEnglish}</p>
									</div>
								</div>
								<div class="grid gap-1.5">
									{#each impRev.suspects as item (item.player.playerId)}
										<div
											class="rounded-2xl border px-3 py-2 font-sans text-xs {item.isImposter
												? 'border-hot/65 bg-hot/15'
												: 'border-white/10 bg-ink/50 opacity-85'}"
										>
											<div class="flex items-center justify-between gap-2">
												<span class="flex min-w-0 items-center gap-1.5 font-extrabold">
													<PlayerAvatar
														avatar={item.player.avatar}
														avatarColor={item.player.avatarColor}
														avatarUrl={item.player.avatarUrl}
														name={item.player.name}
														size="xs"
													/>
													<span class="truncate {item.isImposter ? 'text-hot' : 'text-paper'}">
														{item.player.name}{item.isImposter ? ' (Imposter)' : ''}
													</span>
												</span>
												<span class="shrink-0 font-bold text-gold">
													{item.voters.length} vote{item.voters.length === 1 ? '' : 's'}
												</span>
											</div>
											<p class="mt-1 text-paper/85">“{item.clue}”</p>
											{#if item.voters.length > 0}
												<div class="mt-1.5 flex flex-wrap gap-1">
													{#each item.voters as voter (voter.playerId)}
														<span
															class="inline-flex items-center gap-1 rounded-full bg-white/10 py-0.5 pr-2 pl-1 text-[10px] font-bold text-paper"
														>
															<PlayerAvatar
																avatar={voter.avatar}
																avatarColor={voter.avatarColor}
																avatarUrl={voter.avatarUrl}
																name={voter.name}
																size="xs"
															/>
															{voter.name}
														</span>
													{/each}
												</div>
											{/if}
										</div>
									{/each}
								</div>
							</div>
						{:else if showPhoneBoard && snap.phase === 'bluff-reveal' && phoneBluffTruth}
							<div class="phone-bluff-perspective grid gap-2 text-left">
								<div
									class="phone-truth-flip grid gap-2 rounded-3xl border-2 border-lime/65 bg-lime/12 p-3.5 shadow-lg"
								>
									<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">
										Step 3 of 3 · The Truth
									</p>
									<p class="font-sans text-base font-extrabold text-paper">
										{phoneBluffTruth.text}
									</p>
									{#if phoneBluffTruth.fooled.length > 0}
										<div class="flex flex-wrap items-center gap-1.5">
											<span class="font-sans text-[11px] font-bold text-lime uppercase">
												Spotted:
											</span>
											{#each phoneBluffTruth.fooled as voter (voter.playerId)}
												<span
													class="inline-flex items-center gap-1 rounded-full bg-lime py-0.5 pr-2 pl-1 font-sans text-[11px] font-extrabold text-ink"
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
										<p class="font-sans text-xs font-semibold text-paper/65">Nobody spotted it!</p>
									{/if}
								</div>
								{#if phoneBluffOthers.length > 0}
									<button
										type="button"
										class="justify-self-start rounded-full bg-white/10 px-3 py-1 font-sans text-xs font-extrabold text-paper/85 uppercase"
										onclick={() => (showAllPhoneBluffLies = !showAllPhoneBluffLies)}
									>
										{showAllPhoneBluffLies
											? 'Hide lies'
											: `See all ${phoneBluffOthers.length} lies & votes`}
									</button>
									{#if showAllPhoneBluffLies}
										<div class="grid gap-1.5">
											{#each phoneBluffOthers as lie (lie.id)}
												<div
													class="rounded-2xl border border-white/10 bg-ink/50 px-3 py-2.5 font-sans text-xs"
												>
													<p class="font-extrabold text-paper">{lie.text}</p>
													<div class="mt-1.5 flex flex-wrap items-center justify-between gap-2">
														{#if lie.author}
															<span class="inline-flex items-center gap-1 font-bold text-paper/80">
																<PlayerAvatar
																	avatar={lie.author.avatar}
																	avatarColor={lie.author.avatarColor}
																	avatarUrl={lie.author.avatarUrl}
																	name={lie.author.name}
																	size="xs"
																/>
																By {lie.author.name}
															</span>
														{:else}
															<span class="font-bold text-paper/60 uppercase">House decoy</span>
														{/if}
														{#if lie.fooled.length > 0}
															<div class="flex flex-wrap items-center gap-1">
																<span class="text-[10px] font-bold text-gold uppercase">
																	Fooled:
																</span>
																{#each lie.fooled as fooled (fooled.playerId)}
																	<span
																		class="inline-flex items-center gap-1 rounded-full bg-hot/25 py-0.5 pr-2 pl-1 text-[10px] font-extrabold text-paper"
																	>
																		<PlayerAvatar
																			avatar={fooled.avatar}
																			avatarColor={fooled.avatarColor}
																			avatarUrl={fooled.avatarUrl}
																			name={fooled.name}
																			size="xs"
																		/>
																		{fooled.name}
																	</span>
																{/each}
															</div>
														{:else}
															<span class="text-paper/55">No takers</span>
														{/if}
													</div>
												</div>
											{/each}
										</div>
									{/if}
								{/if}
							</div>
						{:else if showPhoneBoard && snap.phase === 'reveal' && phoneVisibleBreakdown.length > 0}
							<div class="grid gap-1.5 rounded-3xl border border-white/15 bg-white/8 p-3 text-left">
								<p class="text-[11px] font-black tracking-[0.25em] text-paper/65 uppercase">
									Room Answers
								</p>
								{#each phoneVisibleBreakdown as item, idx (`pb-${idx}`)}
									<div
										class="rounded-2xl border px-3 py-2 font-sans text-xs {item.correct
											? 'phone-eclair-glow border-lime/65 bg-lime/12'
											: 'border-white/10 bg-ink/40 opacity-85'}"
									>
										<p class="font-extrabold {item.correct ? 'text-lime' : 'text-paper/90'}">
											{item.correct ? '✓ ' : ''}{item.text}
										</p>
										{#if item.pickers.length > 0}
											<div class="mt-1.5 flex flex-wrap gap-1">
												{#each item.pickers as picker (picker.playerId)}
													<span
														class="inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 text-[11px] font-extrabold {item.correct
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
										{/if}
									</div>
								{/each}
							</div>
						{/if}

						{#if showPhoneBoard && snap.pronunciations.length > 0}
							<div class="flex flex-wrap justify-center gap-1.5">
								{#each snap.pronunciations as attempt (attempt.playerId)}
									<span
										class="inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 font-sans text-xs font-extrabold {attempt.passed
											? 'bg-lime text-ink'
											: 'bg-white/12 text-paper'}"
									>
										<PlayerAvatar
											avatar={attempt.avatar}
											avatarColor={attempt.avatarColor}
											avatarUrl={attempt.avatarUrl}
											name={attempt.playerName}
											size="xs"
										/>
										🎙️ {attempt.playerName} · {attempt.scorePct}%{attempt.bonus > 0
											? ` +${attempt.bonus}`
											: ''}
									</span>
								{/each}
							</div>
						{/if}

						{#if showPhoneBoard && inRevealStage && snap.roundMode !== 'taboo'}
							<PhoneCastBar
								players={snap.players}
								mode="reveal"
								myPlayerId={play?.playerId ?? null}
								leaderId={snap.leaderId}
								fastestPlayerId={snap.reveal?.fastest?.playerId ?? null}
								{revealSlamNonce}
								reactions={snap.reactions}
							/>
							<div class="lg:hidden">
								<PhoneStandingsPanel
									players={snap.players}
									phase={snap.phase}
									mode={snap.mode}
									roundMode={snap.roundMode}
									leaderId={snap.leaderId}
									myPlayerId={play?.playerId ?? null}
									{revealSlamNonce}
									variant="compact"
								/>
							</div>
						{/if}

						{#if autoAdvanceLeft !== null && !snap.autoAdvancePaused}
							<p class="text-xs font-black tracking-[0.25em] text-lime uppercase">
								Next round in {autoAdvanceLeft}s
							</p>
						{/if}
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

						{@render frenchReactionPad(false)}
					</section>
				{/if}

				{#if showPhoneBoard && inAwaitingStage && snap.players.length > 0}
					<PhoneCastBar
						players={snap.players}
						mode="waiting"
						myPlayerId={play?.playerId ?? null}
						leaderId={snap.leaderId}
						{newlyLockedIds}
						reactions={snap.reactions}
					/>
				{/if}
			</div>

			{#if showWideBoard}
				<div class="hidden lg:sticky lg:top-4 lg:grid lg:gap-3">
					<PhoneStandingsPanel
						players={snap.players}
						phase={snap.phase}
						mode={snap.mode}
						roundMode={snap.roundMode}
						leaderId={snap.leaderId}
						myPlayerId={play?.playerId ?? null}
						{revealSlamNonce}
						variant="sidebar"
					/>
					{#if snap.reactions.length > 0}
						<div class="grid gap-2 rounded-3xl border border-white/15 bg-white/8 p-3.5 text-left">
							<p class="text-[11px] font-black tracking-[0.22em] text-gold uppercase">
								Live Reactions
							</p>
							<div class="flex flex-wrap gap-1.5">
								{#each snap.reactions.slice(-6) as reaction (reaction.id)}
									{@const who = playerById.get(reaction.playerId)}
									<span
										class="inline-flex items-center gap-1.5 rounded-full border border-lime/40 bg-ink/75 py-1 pr-2.5 pl-1 font-sans text-xs font-extrabold"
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
										<span class="text-base leading-none">{reaction.emoji}</span>
										<span class="text-lime uppercase">{reaction.label || who?.name || ''}</span>
									</span>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		{#if toastReactions.length > 0}
			<div
				aria-hidden="true"
				class="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex flex-wrap items-center justify-center gap-2 px-4"
			>
				{#each toastReactions.slice(-4) as reaction (reaction.id)}
					{@const who = playerById.get(reaction.playerId)}
					<span
						class="phone-toast-react inline-flex items-center gap-1.5 rounded-full border-2 border-lime/70 bg-ink/92 py-1 pr-3 pl-1.5 shadow-2xl"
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
						<span class="text-xl leading-none">{reaction.emoji}</span>
						<span class="font-sans text-xs font-black text-lime uppercase">
							{reaction.label || who?.name || ''}
						</span>
					</span>
				{/each}
			</div>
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
						scatter={snap.scatter}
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
	.phone-ambient-glow {
		background:
			radial-gradient(circle at 20% 18%, rgba(223, 242, 90, 0.14), transparent 48%),
			radial-gradient(circle at 82% 80%, rgba(255, 193, 77, 0.16), transparent 52%);
		animation: phone-ambient 11s ease-in-out infinite alternate;
	}

	.phone-finale-vignette {
		background: radial-gradient(
			ellipse at center,
			rgba(255, 193, 77, 0) 50%,
			rgba(255, 193, 77, 0.2) 85%,
			rgba(255, 77, 28, 0.28) 100%
		);
		animation: phone-finale 2s ease-in-out infinite alternate;
	}

	.phone-podium-glow {
		background: radial-gradient(
			ellipse at 50% 24%,
			rgba(255, 210, 96, 0.24) 0%,
			rgba(223, 242, 90, 0.1) 36%,
			transparent 76%
		);
	}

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

	.phone-reveal-slam {
		animation: phone-slam-in 0.45s cubic-bezier(0.16, 1.48, 0.32, 1) both;
	}

	.phone-stamp {
		animation: phone-stamp-in 0.34s cubic-bezier(0.14, 1.5, 0.35, 1) both;
	}

	.phone-tile-snap {
		animation: phone-tile-pop 0.38s cubic-bezier(0.16, 1.5, 0.32, 1) both;
	}

	.phone-bluff-perspective {
		perspective: 900px;
	}

	.phone-truth-flip {
		transform-origin: center top;
		animation: phone-flip-in 0.62s cubic-bezier(0.18, 1.35, 0.32, 1) both;
	}

	.phone-imposter-spotlight {
		box-shadow: 0 0 28px rgba(255, 77, 28, 0.4);
		animation: phone-slam-in 0.52s cubic-bezier(0.16, 1.45, 0.32, 1) both;
	}

	.phone-eclair-glow {
		box-shadow: 0 0 20px rgba(223, 242, 90, 0.24);
	}

	.scatter-letter-stamp {
		animation: phone-letter-stamp 0.48s cubic-bezier(0.16, 1.55, 0.32, 1) both;
	}

	.taboo-buzz-shake {
		animation: phone-buzz 0.42s ease-in-out both;
	}

	.phone-toast-react {
		animation: phone-toast-rise 3.1s cubic-bezier(0.18, 1.45, 0.32, 1) forwards;
	}

	@keyframes phone-ambient {
		from {
			transform: scale(1) translate3d(-1.5%, -1%, 0);
		}
		to {
			transform: scale(1.06) translate3d(1.5%, 1%, 0);
		}
	}

	@keyframes phone-finale {
		from {
			opacity: 0.68;
		}
		to {
			opacity: 1;
		}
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

	@keyframes phone-slam-in {
		0% {
			opacity: 0;
			transform: scale(0.9) translateY(-8px);
		}
		68% {
			opacity: 1;
			transform: scale(1.03) translateY(1px);
		}
		100% {
			opacity: 1;
			transform: scale(1) translateY(0);
		}
	}

	@keyframes phone-stamp-in {
		0% {
			opacity: 0;
			transform: scale(1.9) rotate(-8deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) rotate(-2deg);
		}
	}

	@keyframes phone-tile-pop {
		0% {
			opacity: 0;
			transform: translateY(14px) scale(0.75);
		}
		70% {
			opacity: 1;
			transform: translateY(-2px) scale(1.06);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes phone-flip-in {
		0% {
			opacity: 0;
			transform: rotateX(-68deg) scale(0.92);
		}
		68% {
			opacity: 1;
			transform: rotateX(7deg) scale(1.02);
		}
		100% {
			opacity: 1;
			transform: rotateX(0deg) scale(1);
		}
	}

	@keyframes phone-letter-stamp {
		0% {
			opacity: 0;
			transform: scale(1.85) rotate(-14deg);
		}
		70% {
			opacity: 1;
			transform: scale(0.94) rotate(4deg);
		}
		100% {
			opacity: 1;
			transform: scale(1) rotate(0deg);
		}
	}

	@keyframes phone-buzz {
		0%,
		100% {
			transform: translateX(0);
		}
		20% {
			transform: translateX(-10px);
		}
		45% {
			transform: translateX(10px);
		}
		70% {
			transform: translateX(-6px);
		}
	}

	@keyframes phone-toast-rise {
		0% {
			opacity: 0;
			transform: translateY(20px) scale(0.7);
		}
		15% {
			opacity: 1;
			transform: translateY(-4px) scale(1.08);
		}
		26% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
		80% {
			opacity: 1;
			transform: translateY(-6px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateY(-20px) scale(0.9);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.phone-ambient-glow,
		.phone-finale-vignette,
		.urgent-edge,
		.urgent-tick,
		.phone-reveal-slam,
		.phone-stamp,
		.phone-tile-snap,
		.phone-truth-flip,
		.phone-imposter-spotlight,
		.scatter-letter-stamp,
		.taboo-buzz-shake,
		.phone-toast-react {
			animation: none;
		}
	}
</style>
