import { randomBytes, randomUUID } from 'node:crypto';
import { houseCards } from '../deck/cards';
import { HostDirector } from '../game/host';
import { rulesFor } from '../game/rules';
import {
	choicesFor,
	levelOf,
	seatCast,
	seatLabel,
	startBlock,
	tabooCardFor,
	tilesFor,
	tilesMatch,
	type Cast,
	type SeatPlayer
} from '../game/machine';
import {
	applyStakes,
	assignTitles,
	emptyStats,
	isClutch,
	scoredPoints,
	speedPoints,
	type TitleStats
} from '../game/scoring';
import { clampSettings, roundSecondsFor } from '../game/settings';
import type {
	BluffBreakdownItem,
	Card,
	CelebrationEvent,
	CelebrationKind,
	GameMode,
	GameSettings,
	Level,
	Mode,
	OptionBreakdownItem,
	Phase,
	PronunciationAttempt,
	PublicPlayer,
	RecapItem,
	RevealPlayerBadge,
	ScoreDelta,
	Sfx,
	Snapshot,
	Stamp,
	Team
} from '../game/types';
import { assemblePile, authorGame, targetCount } from './author';
import { parseAvatarDataUrl, sanitizeAvatarColor, type AvatarImageType } from './avatar';
import { createCardsBatch, getApprovedCards } from './db/cards';
import { isDbConfigured } from './db/client';
import { getDeck } from './db/decks';
import { serverEnv } from './env';
import { playerOrigin } from './origin';
import { isPronounceConfigured, type PronunciationGrade } from './pronounce';

type Submission = { ms: number; choiceId?: string; tileIds?: string[]; text?: string };
type Listener = {
	id: string;
	kind: 'tv' | 'player' | 'host';
	playerId?: string;
	send: (snapshot: Snapshot) => void;
};
type Player = {
	id: string;
	token: string;
	name: string;
	avatar: string;
	avatarColor: string;
	avatarVersion: number;
	level: Level;
	team: Team | null;
	connections: number;
	lastSeenAt: number;
	score: number;
	lastDelta: number;
	lastWagered: boolean;
	rankDelta: number;
	streak: number;
	stats: TitleStats;
	reacted: boolean;
	title: string | null;
};

type RevealPayload = NonNullable<Snapshot['reveal']>;

type MatchHistoryEntry = {
	id: string;
	mode: Mode;
	frenchTarget: string;
	englishPrompt: string;
	pronunciationNote?: string;
	outcomes: Map<string, 'correct' | 'missed'>;
};

const AUTO_ADVANCE_SOLO_MS = 8000;
const AUTO_ADVANCE_BLUFF_MS = 10000;
const AUTO_ADVANCE_AFTER_MIC_MS = 4000;

type AvatarBlob = {
	data: Buffer;
	contentType: AvatarImageType;
	version: number;
};

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_IDLE_TTL_MS = 4 * 60 * 60 * 1000;
const ROOM_REAP_INTERVAL_MS = 15 * 60 * 1000;
const rooms = new Map<string, GameRoom>();
let reaperTimer: ReturnType<typeof setInterval> | null = null;

function ensureReaper(): void {
	if (reaperTimer) return;
	reaperTimer = setInterval(() => {
		reapIdleRooms();
	}, ROOM_REAP_INTERVAL_MS);
	reaperTimer.unref?.();
}

export function reapIdleRooms(now = Date.now(), ttlMs = ROOM_IDLE_TTL_MS): number {
	let removed = 0;
	for (const [code, room] of rooms) {
		if (room.listenerCount === 0 && now - room.lastActivityAt >= ttlMs) {
			room.dispose();
			rooms.delete(code);
			removed += 1;
		}
	}
	return removed;
}

export function disposeAllRooms(): void {
	if (reaperTimer) {
		clearInterval(reaperTimer);
		reaperTimer = null;
	}
	for (const room of rooms.values()) {
		room.dispose();
	}
	rooms.clear();
}

function codeOf(): string {
	let value = '';
	for (let index = 0; index < 4; index += 1) {
		value += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
	}
	return value;
}

function secret(): string {
	return randomBytes(16).toString('hex');
}

export function getRoom(code: string): GameRoom | undefined {
	const room = rooms.get(code.toUpperCase());
	if (room) room.lastActivityAt = Date.now();
	return room;
}

export function createRoom(requestUrl: URL): GameRoom {
	ensureReaper();
	let code = codeOf();
	while (rooms.has(code)) code = codeOf();
	const room = new GameRoom(code, true);
	rooms.set(code, room);
	const origin = playerOrigin(requestUrl).origin;
	console.log(`\nHost remote (claim once): ${origin}/remote?room=${code}&pair=${room.pairCode}\n`);
	return room;
}

export class GameRoom {
	readonly hostToken = secret();
	readonly tvToken = secret();
	revision = 0;
	lastActivityAt = Date.now();
	pairCode: string | null = secret();
	claimed = false;
	players: Player[] = [];
	settings: GameSettings = clampSettings({ mode: 'eclair' });
	phase: Phase = 'lobby';
	poster: GameMode | null = null;
	cards: Card[] = [];
	index = 0;
	seat = 0;
	locked: string[] = [];
	endsAt: number | null = null;
	autoAdvanceAt: number | null = null;
	paused = false;
	hostLine: string | null = null;
	hostSpeak: string | null = null;
	hostSpeakNonce = 0;
	stamp: Stamp | null = null;
	celebration: CelebrationEvent | null = null;
	speak: string | null = null;
	speakRate: 1 | 0.75 = 1;
	speakNonce = 0;
	sfx: Sfx | null = null;
	sfxNonce = 0;
	note: string | null = null;
	pronunciation: string | null = null;
	pronunciations: PronunciationAttempt[] = [];
	deckNote: string | null = null;
	writing = false;
	reactions: { id: string; playerId: string; emoji: string }[] = [];
	titles: { playerId: string; title: string }[] | null = null;
	reveal: Omit<RevealPayload, 'yourResult'> | null = null;
	cast: Cast | null = null;
	private remainingMs = 0;
	private startedAt = 0;
	private limits = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
	private autoAdvanceRemainingMs = 0;
	private pronounceHolders = new Set<string>();
	private celebrationNonce = 0;
	private abort: AbortController | null = null;
	private listeners: Listener[] = [];
	private waiters = new Set<() => void>();
	private optionSets = new Map<string, { id: string; text: string; correct: boolean }[]>();
	private tileSets = new Map<string, { id: string; text: string }[]>();
	private submissions = new Map<string, Submission>();
	private wagers = new Set<string>();
	private draftTileIds = new Map<string, string[]>();
	private lastPlayerResults = new Map<
		string,
		{
			correct: boolean;
			delta: number;
			submitted: string | null;
			timedOut: boolean;
			wagered?: boolean;
		}
	>();
	private votePicks = new Map<string, string>();
	private votes: { id: string; text: string; authorId: string | null }[] = [];
	private current: Card | null = null;
	private seatStreak = 0;
	private approvedPool: Card[] = [];
	private approvedMixPools: Partial<Record<Mode, Card[]>> = {};
	private matchHistory: MatchHistoryEntry[] = [];
	private pronounced = new Set<string>();
	private host = new HostDirector();
	private avatarBlobs = new Map<string, AvatarBlob>();
	private aiAvatarUsage = new Map<string, number>();
	private aiAvatarTotal = 0;
	private previousLeaderId: string | null = null;

	constructor(
		readonly code: string,
		private readonly liveTimers: boolean
	) {}

	get listenerCount(): number {
		return this.listeners.length + this.waiters.size;
	}

	touchPlayer(playerId?: string): void {
		const now = Date.now();
		this.lastActivityAt = now;
		if (!playerId) return;
		const player = this.players.find((item) => item.id === playerId);
		if (player) player.lastSeenAt = now;
	}

	waitForChange(since: number, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
		if (this.revision !== since) return Promise.resolve(true);
		if (signal?.aborted) return Promise.resolve(false);
		const clamped = Math.min(25_000, Math.max(0, Math.round(timeoutMs)));
		if (clamped === 0) return Promise.resolve(false);

		return new Promise((resolve) => {
			let settled = false;
			const done = (changed: boolean) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				this.waiters.delete(onWake);
				signal?.removeEventListener('abort', onAbort);
				resolve(changed);
			};
			const onWake = () => done(true);
			const onAbort = () => done(false);
			const timer = setTimeout(() => done(this.revision !== since), clamped);
			timer.unref?.();
			this.waiters.add(onWake);
			signal?.addEventListener('abort', onAbort, { once: true });
		});
	}

	dispose(): void {
		this.clearTimer();
		this.clearAutoAdvance();
		this.abort?.abort();
		this.abort = null;
		this.listeners = [];
		const pending = [...this.waiters];
		this.waiters.clear();
		for (const wake of pending) wake();
		this.avatarBlobs.clear();
	}

	claim(pairCode: string): string | null {
		if (this.claimed || !this.pairCode || pairCode !== this.pairCode) return null;
		this.claimed = true;
		this.pairCode = null;
		this.broadcast();
		return this.hostToken;
	}

	join(
		name: string,
		avatar: string,
		level: Level,
		options: { avatarColor?: string; avatarDataUrl?: string } = {}
	): { playerId: string; playerToken: string } {
		const id = randomUUID();
		const parsedImage = options.avatarDataUrl ? parseAvatarDataUrl(options.avatarDataUrl) : null;
		const avatarVersion = parsedImage ? 1 : 0;
		if (parsedImage) {
			this.avatarBlobs.set(id, { ...parsedImage, version: 1 });
		}
		const player: Player = {
			id,
			token: secret(),
			name: name.trim().slice(0, 12) || 'Player',
			avatar: avatar || '🦊',
			avatarColor: sanitizeAvatarColor(options.avatarColor, this.players.length),
			avatarVersion,
			level,
			team: null,
			connections: 0,
			lastSeenAt: Date.now(),
			score: 0,
			lastDelta: 0,
			lastWagered: false,
			rankDelta: 0,
			streak: 0,
			stats: emptyStats(),
			reacted: false,
			title: null
		};
		this.players.push(player);
		this.broadcast();
		return { playerId: player.id, playerToken: player.token };
	}

	updateAvatar(
		playerId: string,
		input: { avatar?: string; avatarColor?: string; avatarDataUrl?: string | null }
	): boolean {
		if (this.phase !== 'lobby' && this.phase !== 'intro' && this.phase !== 'results') return false;
		const player = this.players.find((item) => item.id === playerId);
		if (!player) return false;
		if (typeof input.avatar === 'string' && input.avatar.trim()) {
			player.avatar = input.avatar.trim().slice(0, 8);
		}
		if (input.avatarColor !== undefined) {
			player.avatarColor = sanitizeAvatarColor(input.avatarColor);
		}
		if (input.avatarDataUrl === null) {
			this.avatarBlobs.delete(player.id);
			player.avatarVersion = 0;
		} else if (typeof input.avatarDataUrl === 'string' && input.avatarDataUrl.trim()) {
			const parsed = parseAvatarDataUrl(input.avatarDataUrl);
			if (!parsed) return false;
			const nextVersion = player.avatarVersion + 1;
			player.avatarVersion = nextVersion;
			this.avatarBlobs.set(player.id, { ...parsed, version: nextVersion });
		}
		this.broadcast();
		return true;
	}

	getAvatarBlob(playerId: string): AvatarBlob | null {
		return this.avatarBlobs.get(playerId) ?? null;
	}

	consumeAiAvatarQuota(clientKey: string): { ok: boolean; remaining: number; error?: string } {
		const MAX_PER_CLIENT = 3;
		const MAX_PER_ROOM = 20;
		if (this.aiAvatarTotal >= MAX_PER_ROOM) {
			return { ok: false, remaining: 0, error: 'Room AI avatar limit reached.' };
		}
		const used = this.aiAvatarUsage.get(clientKey) ?? 0;
		if (used >= MAX_PER_CLIENT) {
			return { ok: false, remaining: 0, error: 'You used all 3 AI avatar tries in this room.' };
		}
		this.aiAvatarUsage.set(clientKey, used + 1);
		this.aiAvatarTotal += 1;
		return { ok: true, remaining: MAX_PER_CLIENT - (used + 1) };
	}

	refundAiAvatarQuota(clientKey: string): void {
		const used = this.aiAvatarUsage.get(clientKey) ?? 0;
		if (used > 0) this.aiAvatarUsage.set(clientKey, used - 1);
		if (this.aiAvatarTotal > 0) this.aiAvatarTotal -= 1;
	}

	playerByToken(token: string): Player | undefined {
		return this.players.find((player) => player.token === token);
	}

	subscribe(
		kind: Listener['kind'],
		playerId: string | undefined,
		send: (snapshot: Snapshot) => void
	): () => void {
		const id = randomUUID();
		const player = playerId ? this.players.find((item) => item.id === playerId) : undefined;
		if (player) player.connections += 1;
		this.listeners.push({ id, kind, playerId, send });
		this.broadcast();
		return () => {
			this.listeners = this.listeners.filter((listener) => listener.id !== id);
			if (player) player.connections = Math.max(0, player.connections - 1);
			this.broadcast();
		};
	}

	updateSettings(patch: Partial<GameSettings>): void {
		if (this.phase !== 'lobby' && this.phase !== 'results') {
			this.updateAudioSettings(patch);
			return;
		}
		const next = clampSettings({ ...this.settings, ...patch });
		this.poster = next.mode;
		this.settings = next;
		if (this.phase === 'results') {
			this.phase = 'lobby';
			this.clearStageTransient();
		}
		this.broadcast();
	}

	updateAudioSettings(patch: Partial<GameSettings>): void {
		const audioPatch: Partial<GameSettings> = {};
		if (patch.sound !== undefined) audioPatch.sound = patch.sound;
		if (patch.music !== undefined) audioPatch.music = patch.music;
		if (patch.hostVoice !== undefined) audioPatch.hostVoice = patch.hostVoice;
		if (patch.voice !== undefined) audioPatch.voice = patch.voice;
		if (patch.sfxVolume !== undefined) audioPatch.sfxVolume = patch.sfxVolume;
		if (patch.musicVolume !== undefined) audioPatch.musicVolume = patch.musicVolume;
		if (patch.voiceVolume !== undefined) audioPatch.voiceVolume = patch.voiceVolume;
		if (patch.autoAdvance !== undefined) audioPatch.autoAdvance = patch.autoAdvance;
		if (patch.pronunciation !== undefined) audioPatch.pronunciation = patch.pronunciation;
		if (Object.keys(audioPatch).length === 0) return;
		this.settings = clampSettings({ ...this.settings, ...audioPatch });
		if (
			patch.autoAdvance !== undefined &&
			(this.phase === 'reveal' || this.phase === 'bluff-reveal')
		) {
			if (!this.settings.autoAdvance) {
				this.clearAutoAdvance();
			} else if (!this.paused && this.pronounceHolders.size === 0 && !this.autoAdvanceAt) {
				this.scheduleAutoAdvance(
					this.phase === 'bluff-reveal' ? AUTO_ADVANCE_BLUFF_MS : AUTO_ADVANCE_SOLO_MS
				);
			}
		}
		this.broadcast();
	}

	assignTeams(map: Record<string, Team>): void {
		for (const player of this.players) {
			const team = map[player.id];
			if (team === 'a' || team === 'b') player.team = team;
		}
		this.broadcast();
	}

	start(): void {
		if (this.writing) return;
		if (this.phase !== 'lobby' && this.phase !== 'results') return;
		const block = startBlock(this.settings.mode, this.seatPlayers());
		if (block) {
			this.note = block;
			this.broadcast();
			return;
		}
		this.clearAutoAdvance();
		this.clearStageTransient();
		this.locked = this.players.map((player) => player.id);
		for (const player of this.players) {
			player.stats = emptyStats();
			player.streak = 0;
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
			player.title = null;
		}
		this.titles = null;
		this.index = 0;
		this.seat = 0;
		this.poster = this.settings.mode;
		this.approvedPool = [];
		this.approvedMixPools = {};
		this.matchHistory = [];
		this.wagers.clear();
		if (this.settings.ai && serverEnv('AI_API_KEY')) {
			void this.writeFresh();
			return;
		}
		if (isDbConfigured()) {
			void this.startFromDb();
			return;
		}
		this.loadHouse('House deck');
		this.beginMatch();
	}

	skipWriting(): void {
		if (this.phase !== 'writing') return;
		this.abort?.abort();
		this.writing = false;
		this.loadHouse(isDbConfigured() ? 'Studio deck' : 'House deck', isDbConfigured());
		this.beginMatch();
	}

	draftTiles(playerId: string, tileIds: string[]): void {
		if (
			this.phase !== 'question' ||
			this.activeMode() !== 'phrase' ||
			!this.locked.includes(playerId) ||
			this.submissions.has(playerId)
		) {
			return;
		}
		if (!Array.isArray(tileIds)) return;
		const allowed = new Set((this.tileSets.get(playerId) ?? []).map((tile) => tile.id));
		const unique: string[] = [];
		const seen = new Set<string>();
		for (const id of tileIds) {
			if (typeof id === 'string' && allowed.has(id) && !seen.has(id)) {
				seen.add(id);
				unique.push(id);
			}
		}
		if (unique.length === 0) this.draftTileIds.delete(playerId);
		else this.draftTileIds.set(playerId, unique);
	}

	answer(
		playerId: string,
		body: { choiceId?: string; tileIds?: string[]; text?: string; wager?: boolean }
	): void {
		if (!this.locked.includes(playerId) || this.submissions.has(playerId)) return;
		const ms = Date.now() - this.startedAt;
		const mode = this.activeMode();
		if (this.phase === 'question' && mode === 'eclair' && body.choiceId) {
			const allowed = this.optionSets.get(playerId) ?? [];
			if (!allowed.some((choice) => choice.id === body.choiceId)) return;
			if (this.settings.allowWager && body.wager) this.wagers.add(playerId);
			this.submissions.set(playerId, { ms, choiceId: body.choiceId });
		} else if (
			this.phase === 'question' &&
			mode === 'phrase' &&
			Array.isArray(body.tileIds) &&
			body.tileIds.length > 0
		) {
			const allowed = new Set((this.tileSets.get(playerId) ?? []).map((tile) => tile.id));
			const unique = new Set(body.tileIds);
			if (unique.size !== body.tileIds.length || body.tileIds.some((id) => !allowed.has(id))) {
				return;
			}
			this.draftTileIds.delete(playerId);
			if (this.settings.allowWager && body.wager) this.wagers.add(playerId);
			this.submissions.set(playerId, { ms, tileIds: [...body.tileIds] });
		} else if (this.phase === 'bluff-write' && body.text?.trim()) {
			this.submissions.set(playerId, { ms, text: body.text.trim().slice(0, 140) });
		} else return;
		if (this.locked.every((id) => this.submissions.has(id))) {
			if (this.phase === 'bluff-write') this.openVote();
			else this.revealSolo();
			return;
		}
		this.ping('lock');
		this.broadcast();
	}

	vote(playerId: string, choiceId: string, wager = false): void {
		if (
			this.phase !== 'bluff-vote' ||
			!this.locked.includes(playerId) ||
			this.votePicks.has(playerId)
		)
			return;
		const choice = this.votes.find((item) => item.id === choiceId);
		if (!choice || choice.authorId === playerId) return;
		if (this.settings.allowWager && wager) this.wagers.add(playerId);
		this.votePicks.set(playerId, choiceId);
		if (this.locked.every((id) => this.votePicks.has(id))) this.revealBluff();
		else {
			this.ping('lock');
			this.broadcast();
		}
	}

	setPronounceHold(playerId: string, active: boolean): void {
		if (this.phase !== 'reveal' && this.phase !== 'bluff-reveal') return;
		if (!this.locked.includes(playerId)) return;
		if (active) {
			this.pronounceHolders.add(playerId);
			if (this.autoAdvanceAt !== null) {
				this.autoAdvanceRemainingMs = Math.max(
					AUTO_ADVANCE_AFTER_MIC_MS,
					this.autoAdvanceAt - Date.now()
				);
				if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer);
				this.autoAdvanceTimer = null;
				this.autoAdvanceAt = null;
			}
			this.broadcast();
			return;
		}
		this.pronounceHolders.delete(playerId);
		if (
			this.pronounceHolders.size === 0 &&
			!this.paused &&
			this.settings.autoAdvance &&
			!this.autoAdvanceAt
		) {
			this.scheduleAutoAdvance(Math.max(AUTO_ADVANCE_AFTER_MIC_MS, this.autoAdvanceRemainingMs));
		}
		this.broadcast();
	}

	react(playerId: string, emoji: string): void {
		if (this.phase !== 'reveal' && this.phase !== 'bluff-reveal' && this.phase !== 'results')
			return;
		const player = this.players.find((item) => item.id === playerId);
		if (!player || player.reacted) return;
		if (!['🔥', '💀', '👏', '🙄'].includes(emoji)) return;
		player.reacted = true;
		this.reactions = [...this.reactions, { id: randomUUID(), playerId, emoji }];
		const reactionSfx: Record<string, Sfx> = {
			'🔥': 'react-fire',
			'💀': 'react-skull',
			'👏': 'react-clap',
			'🙄': 'react-eyeroll'
		};
		this.ping(reactionSfx[emoji] ?? 'lock');
		this.broadcast();
	}

	pronounceTargetFor(playerId: string): string | null {
		if (this.phase !== 'reveal' && this.phase !== 'bluff-reveal') return null;
		if (this.settings.mode === 'taboo' || !this.settings.pronunciation) return null;
		if (!this.current?.frenchTarget) return null;
		if (!this.locked.includes(playerId) || this.pronounced.has(playerId)) return null;
		return this.current.frenchTarget;
	}

	recordPronunciation(playerId: string, grade: PronunciationGrade): PronunciationAttempt | null {
		const target = this.pronounceTargetFor(playerId);
		if (!target) return null;
		const player = this.players.find((item) => item.id === playerId);
		if (!player) return null;
		this.pronounced.add(playerId);
		this.pronounceHolders.delete(playerId);
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		if (grade.passed && grade.bonus > 0) {
			player.score += grade.bonus;
			player.lastDelta += grade.bonus;
		}
		const newLeaderName = this.updateRanksAfterScore(prevRanks, prevLeader);
		const attempt: PronunciationAttempt = {
			playerId: player.id,
			playerName: player.name,
			avatar: player.avatar,
			avatarColor: player.avatarColor,
			avatarUrl: this.avatarUrlFor(player),
			scorePct: grade.scorePct,
			passed: grade.passed,
			bonus: grade.bonus,
			transcript: grade.transcript,
			words: grade.words
		};
		this.pronunciations = [...this.pronunciations, attempt];
		if (newLeaderName) {
			this.setHostLine(this.host.leadChange(newLeaderName));
			this.triggerCelebration('lead-change', 'NEW LEADER', `${newLeaderName} takes #1!`);
		}
		if (this.settings.autoAdvance && !this.paused && this.pronounceHolders.size === 0) {
			this.scheduleAutoAdvance(Math.max(AUTO_ADVANCE_AFTER_MIC_MS, this.autoAdvanceRemainingMs));
		}
		this.ping(grade.passed ? 'win' : 'wrong');
		this.broadcast();
		return attempt;
	}

	taboo(playerId: string | null, verb: 'got' | 'pass' | 'buzz', fromHost = false): void {
		if (this.phase !== 'taboo' || !this.cast || !this.current) return;
		const clue = playerId ? this.cast.clueIds.includes(playerId) : false;
		const referee = playerId === this.cast.refereeId;
		if ((verb === 'got' || verb === 'pass') && !clue) return;
		if (verb === 'buzz' && !referee && !fromHost) return;
		if (verb === 'got') this.scoreTabooGot();
		if (verb === 'pass') this.seatStreak = 0;
		if (verb === 'buzz') this.scoreTabooBuzz();
		this.index += 1;
		this.dealTabooWord();
	}

	next(): void {
		this.clearAutoAdvance();
		if (this.phase === 'intro') {
			this.hostLine = null;
			this.locked = this.players.map((player) => player.id);
			this.openRound();
			return;
		}
		if (
			this.phase === 'question' ||
			this.phase === 'bluff-write' ||
			this.phase === 'bluff-vote' ||
			this.phase === 'taboo'
		) {
			this.expire();
			return;
		}
		if (this.phase === 'reveal') {
			if (this.settings.mode === 'taboo') {
				this.seat += 1;
				this.openSeat();
				return;
			}
			this.index += 1;
			this.openRound();
			return;
		}
		if (this.phase === 'bluff-reveal') {
			this.index += 1;
			this.openRound();
			return;
		}
		if (this.phase === 'results') {
			this.phase = 'lobby';
			this.poster = null;
			this.current = null;
			this.clearStageTransient();
			this.broadcast();
		}
	}

	replay(rate: 1 | 0.75 = 1): void {
		if (this.phase === 'intro') {
			const rules = rulesFor(this.settings);
			this.setHostLine(rules.spokenScript);
			this.broadcast();
			return;
		}
		if (!this.speak && this.current) this.speak = this.current.frenchTarget;
		if (!this.speak) return;
		this.speakRate = rate;
		this.speakNonce += 1;
		this.broadcast();
	}

	pause(): void {
		if (this.phase === 'reveal' || this.phase === 'bluff-reveal') {
			if (this.paused) {
				this.paused = false;
				if (this.settings.autoAdvance && this.pronounceHolders.size === 0) {
					this.scheduleAutoAdvance(
						Math.max(2000, this.autoAdvanceRemainingMs || AUTO_ADVANCE_SOLO_MS)
					);
				}
				this.broadcast();
				return;
			}
			if (this.autoAdvanceAt !== null) {
				this.autoAdvanceRemainingMs = Math.max(1000, this.autoAdvanceAt - Date.now());
				if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer);
				this.autoAdvanceTimer = null;
				this.autoAdvanceAt = null;
			}
			this.paused = true;
			this.broadcast();
			return;
		}
		if (this.paused) {
			this.arm(this.remainingMs);
			this.broadcast();
			return;
		}
		if (!this.endsAt) return;
		this.remainingMs = Math.max(0, this.endsAt - Date.now());
		this.clearTimer();
		this.paused = true;
		this.endsAt = null;
		this.broadcast();
	}

	endRound(): void {
		this.clearAutoAdvance();
		if (this.phase === 'lobby' || this.phase === 'results' || this.phase === 'writing') return;
		if (this.phase === 'intro') {
			this.phase = 'lobby';
			this.current = null;
			this.clearStageTransient();
			this.broadcast();
			return;
		}
		this.finish();
	}

	resetScores(): void {
		for (const player of this.players) {
			player.score = 0;
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
			player.title = null;
		}
		this.previousLeaderId = null;
		this.titles = null;
		this.broadcast();
	}

	remove(playerId: string): void {
		this.players = this.players.filter((player) => player.id !== playerId);
		this.locked = this.locked.filter((id) => id !== playerId);
		this.avatarBlobs.delete(playerId);
		this.wagers.delete(playerId);
		this.pronounceHolders.delete(playerId);
		const playing = this.phase !== 'lobby' && this.phase !== 'results' && this.phase !== 'writing';
		if (!playing) {
			this.broadcast();
			return;
		}
		const still = this.seatPlayers().filter((player) => this.locked.includes(player.id));
		if (startBlock(this.settings.mode, still)) {
			this.finish();
			return;
		}
		if (
			this.cast &&
			[this.cast.guesserId, this.cast.refereeId, ...this.cast.clueIds].includes(playerId)
		) {
			this.seat += 1;
			this.openSeat();
			return;
		}
		this.broadcast();
	}

	private async startFromDb(): Promise<void> {
		this.writing = true;
		let label = 'Studio deck';
		try {
			if (this.settings.mode === 'mix') {
				const modes = this.mixModes();
				const pools = await Promise.all(
					modes.map((m) => getApprovedCards(m, this.settings.categories, this.settings.deckId))
				);
				this.approvedMixPools = {};
				modes.forEach((m, i) => {
					this.approvedMixPools[m] = pools[i];
				});
			} else {
				this.approvedPool = await getApprovedCards(
					this.settings.mode,
					this.settings.categories,
					this.settings.deckId
				);
			}
			if (this.settings.deckId) {
				const deck = await getDeck(this.settings.deckId).catch(() => null);
				if (deck?.name) label = deck.name;
			}
		} catch {
			this.approvedPool = [];
			this.approvedMixPools = {};
		} finally {
			this.writing = false;
		}
		if (this.phase !== 'lobby' && this.phase !== 'results') return;
		this.loadHouse(label, true);
		this.beginMatch();
	}

	private async writeFresh(): Promise<void> {
		this.phase = 'writing';
		this.writing = true;
		this.clearStageTransient();
		this.broadcast();
		const controller = new AbortController();
		this.abort = controller;
		const killer = setTimeout(() => controller.abort(), 25000);
		try {
			if (this.settings.mode === 'mix') {
				const order = this.mixModes();
				const counts = this.mixModeCounts(order, this.settings.rounds);
				if (isDbConfigured()) {
					const pools = await Promise.all(
						order.map((m) =>
							getApprovedCards(m, this.settings.categories, this.settings.deckId).catch(() => [])
						)
					);
					this.approvedMixPools = {};
					order.forEach((m, i) => {
						this.approvedMixPools[m] = pools[i];
					});
				}
				const results = await Promise.all(
					order.map((m) =>
						counts[m] > 0
							? authorGame({ ...this.settings, mode: m, rounds: counts[m] }, controller.signal, {
									fallbackPool: this.approvedMixPools[m] ?? [],
									shuffleFallback: isDbConfigured()
								})
							: Promise.resolve({ cards: [] as Card[], note: '', aiCards: [] as Card[] })
					)
				);
				if (this.phase !== 'writing') return;
				const byMode: Partial<Record<Mode, Card[]>> = {};
				const aiCards: Card[] = [];
				order.forEach((m, i) => {
					byMode[m] = results[i].cards;
					aiCards.push(...results[i].aiCards);
				});
				this.cards = this.interleaveMix(byMode, this.settings.rounds, order);
				this.deckNote = aiCards.length > 0 ? 'Fresh Soirée Mix' : 'House deck';
				this.writing = false;
				if (aiCards.length > 0 && isDbConfigured()) {
					this.persistLiveAiCards(aiCards);
				}
				this.beginMatch();
				return;
			}
			if (isDbConfigured()) {
				this.approvedPool = await getApprovedCards(
					this.settings.mode,
					this.settings.categories,
					this.settings.deckId
				).catch(() => []);
			}
			const result = await authorGame(this.settings, controller.signal, {
				fallbackPool: this.approvedPool,
				shuffleFallback: isDbConfigured()
			});
			if (this.phase !== 'writing') return;
			this.cards = result.cards;
			this.deckNote = result.note;
			this.writing = false;
			if (result.aiCards.length > 0 && isDbConfigured()) {
				this.persistLiveAiCards(result.aiCards);
			}
			this.beginMatch();
		} catch {
			if (this.phase !== 'writing') return;
			this.writing = false;
			this.loadHouse(isDbConfigured() ? 'Studio deck' : 'House deck', isDbConfigured());
			this.beginMatch();
		} finally {
			clearTimeout(killer);
		}
	}

	private persistLiveAiCards(aiCards: Card[]): void {
		void createCardsBatch(
			aiCards.map((card) => ({
				mode: card.mode,
				category: card.category,
				difficulty: card.difficulty,
				status: 'draft',
				source: 'ai_live',
				englishPrompt: card.englishPrompt,
				frenchTarget: card.frenchTarget,
				pronunciationNote: card.pronunciationNote ?? null,
				choices: card.choices,
				tiles: card.tiles,
				distractors: card.distractors,
				realMeaning: card.realMeaning,
				forbidden: card.forbidden,
				editorNotes: 'Captured from live game AI generation',
				aiVerified: true
			}))
		).catch((err) => {
			console.error('[db] failed saving live AI cards:', err);
		});
	}

	private beginMatch(): void {
		if (this.settings.showRules) {
			this.openIntro();
			return;
		}
		this.openRound();
	}

	private openIntro(): void {
		this.clearTimer();
		this.clearAutoAdvance();
		this.clearStageTransient();
		this.phase = 'intro';
		this.endsAt = null;
		this.paused = false;
		this.current = null;
		const rules = rulesFor(this.settings);
		this.note = `${rules.title} · Rules`;
		this.setHostLine(rules.spokenScript);
		this.ping('lock');
		this.broadcast();
	}

	private loadHouse(prefix: string, shuffleFallback = false): void {
		if (this.settings.mode === 'mix') {
			const order = this.mixModes();
			const counts = this.mixModeCounts(order, this.settings.rounds);
			const byMode: Partial<Record<Mode, Card[]>> = {};
			for (const m of order) {
				if (counts[m] <= 0) continue;
				const pile = assemblePile(m, [], undefined, this.settings, counts[m], {
					fallbackPool: this.approvedMixPools[m] ?? [],
					shuffleFallback
				});
				byMode[m] = pile.cards;
			}
			this.cards = this.interleaveMix(byMode, this.settings.rounds, order);
			this.deckNote =
				this.cards.length < this.settings.rounds
					? `${prefix}. Shortened to ${this.cards.length} rounds.`
					: prefix;
			return;
		}
		const count =
			this.settings.mode === 'taboo' ? targetCount(this.settings) : this.settings.rounds;
		const pile = assemblePile(this.settings.mode, [], undefined, this.settings, count, {
			fallbackPool: this.approvedPool,
			shuffleFallback
		});
		this.cards = pile.cards;
		this.deckNote =
			this.settings.mode !== 'taboo' && this.cards.length < this.settings.rounds
				? `${prefix}. Shortened to ${this.cards.length} rounds.`
				: prefix;
	}

	private openRound(): void {
		this.clearAutoAdvance();
		if (this.settings.mode === 'taboo') {
			this.openSeat();
			return;
		}
		if (this.index >= Math.min(this.settings.rounds, this.cards.length)) {
			this.finish();
			return;
		}
		const card = this.cards[this.index];
		if (card?.mode === 'bluff') this.openBluffWrite();
		else this.openQuestion();
	}

	private openQuestion(): void {
		const card = this.cards[this.index];
		this.current = card;
		this.phase = 'question';
		this.clearStageTransient();
		this.submissions.clear();
		this.wagers.clear();
		this.draftTileIds.clear();
		this.lastPlayerResults.clear();
		this.optionSets.clear();
		this.tileSets.clear();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}
		const limit = Math.min(this.settings.rounds, this.cards.length);
		this.note = `Round ${this.index + 1} / ${limit}`;
		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			const level = levelOf(this.settings, player.level);
			if (card.mode === 'eclair') this.optionSets.set(id, choicesFor(card, level));
			else this.tileSets.set(id, tilesFor(card, level));
		}
		if (this.isFinalRoundNow()) {
			this.triggerCelebration('finale', 'FINAL ROUND · 2X POINTS', 'Every point counts double!');
			this.setHostLine(this.host.finale());
		}
		this.startedAt = Date.now();
		this.limits = roundSecondsFor(card.mode, this.settings) * 1000;
		this.arm(this.limits);
		this.ping('tick');
		this.broadcast();
	}

	private openBluffWrite(): void {
		this.current = this.cards[this.index];
		this.phase = 'bluff-write';
		this.clearStageTransient();
		this.submissions.clear();
		this.wagers.clear();
		this.lastPlayerResults.clear();
		this.votePicks.clear();
		this.votes = [];
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}
		this.note = `Round ${this.index + 1} / ${Math.min(this.settings.rounds, this.cards.length)}`;
		if (this.isFinalRoundNow()) {
			this.triggerCelebration('finale', 'FINAL ROUND · 2X POINTS', 'Every point counts double!');
			this.setHostLine(this.host.finale());
		}
		this.startedAt = Date.now();
		this.limits = roundSecondsFor('bluff', this.settings) * 1000;
		this.arm(this.limits);
		this.broadcast();
	}

	private openVote(): void {
		this.clearTimer();
		this.hostLine = null;
		this.pronunciation = null;
		const real = {
			id: randomUUID(),
			text: this.current?.realMeaning ?? '',
			authorId: null as string | null
		};
		this.votes = [real];
		for (const [playerId, submission] of this.submissions) {
			if (!submission.text) continue;
			this.votes.push({ id: randomUUID(), text: submission.text, authorId: playerId });
		}
		this.votes.sort(() => Math.random() - 0.5);
		this.phase = 'bluff-vote';
		this.startedAt = Date.now();
		this.limits = this.settings.voteSeconds * 1000;
		this.arm(this.limits);
		this.broadcast();
	}

	private revealSolo(): void {
		this.clearTimer();
		const card = this.current;
		if (!card) return;
		const mult = this.currentRoundMultiplier();
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		const deltas: ScoreDelta[] = [];
		const outcomes = new Map<string, 'correct' | 'missed'>();
		this.lastPlayerResults.clear();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}
		let fastest: {
			playerId: string;
			playerName: string;
			avatar: string;
			avatarColor: string;
			avatarUrl: string | null;
			ms: number;
		} | null = null;
		let clutchName: string | undefined;
		let streakName: string | undefined;
		let streakValue = 0;
		let wagerWinName: string | undefined;
		let wagerBustName: string | undefined;
		let anyCorrect = false;
		let correctCount = 0;
		const eclairBuckets = new Map<string, OptionBreakdownItem>();
		if (card.mode === 'eclair' && card.choices) {
			for (const choice of card.choices) {
				eclairBuckets.set(choice.text, {
					text: choice.text,
					correct: choice.correct,
					pickers: []
				});
			}
		}
		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			const wagered = this.settings.allowWager && this.wagers.has(id);
			player.lastWagered = wagered;
			const explicit = this.submissions.get(id);
			const draftIds = !explicit && card.mode === 'phrase' ? this.draftTileIds.get(id) : undefined;
			const submission: Submission | undefined =
				explicit ??
				(draftIds && draftIds.length > 0 ? { ms: this.limits, tileIds: draftIds } : undefined);
			if (!submission) {
				player.streak = 0;
				player.stats.timeouts += 1;
				outcomes.set(id, 'missed');
				const staked = applyStakes({
					baseEarned: 0,
					roundMultiplier: mult,
					wagered,
					hit: false,
					currentScore: player.score
				});
				player.score = staked.nextScore;
				player.lastDelta = staked.delta;
				deltas.push({ playerId: id, delta: staked.delta });
				this.lastPlayerResults.set(id, {
					correct: false,
					delta: staked.delta,
					submitted: null,
					timedOut: true,
					wagered
				});
				if (wagered && !wagerBustName) wagerBustName = player.name;
				continue;
			}
			const submittedText = this.submissionText(player.id, submission);
			if (card.mode === 'eclair' && submittedText) {
				const bucket = eclairBuckets.get(submittedText);
				if (bucket) bucket.pickers.push(this.playerBadge(player, wagered));
			}
			if (!this.submissionCorrect(player.id, submission)) {
				player.streak = 0;
				player.stats.wrong += 1;
				outcomes.set(id, 'missed');
				const staked = applyStakes({
					baseEarned: 0,
					roundMultiplier: mult,
					wagered,
					hit: false,
					currentScore: player.score
				});
				player.score = staked.nextScore;
				player.lastDelta = staked.delta;
				deltas.push({ playerId: id, delta: staked.delta });
				this.lastPlayerResults.set(id, {
					correct: false,
					delta: staked.delta,
					submitted: submittedText,
					timedOut: false,
					wagered
				});
				if (wagered && !wagerBustName) wagerBustName = player.name;
				continue;
			}
			player.streak += 1;
			player.stats.correct += 1;
			if (wagered) {
				player.stats.wagerWins += 1;
				if (!wagerWinName) wagerWinName = player.name;
			}
			outcomes.set(id, 'correct');
			player.stats.timeSum += submission.ms;
			player.stats.timeCount += 1;
			const clutch = isClutch(submission.ms, this.limits);
			if (clutch) {
				player.stats.clutch += 1;
				if (!clutchName) clutchName = player.name;
			}
			const raw = speedPoints(
				this.settings.basePoints,
				this.settings.speedFloor,
				submission.ms,
				this.limits,
				this.settings.speedBonus
			);
			const basePoints = scoredPoints(raw, player.streak, this.settings.streaks);
			const staked = applyStakes({
				baseEarned: basePoints,
				roundMultiplier: mult,
				wagered,
				hit: true,
				currentScore: player.score
			});
			player.score = staked.nextScore;
			player.lastDelta = staked.delta;
			deltas.push({ playerId: id, delta: staked.delta });
			this.lastPlayerResults.set(id, {
				correct: true,
				delta: staked.delta,
				submitted: submittedText,
				timedOut: false,
				wagered
			});
			anyCorrect = true;
			correctCount += 1;
			if (!fastest || submission.ms < fastest.ms) {
				fastest = {
					playerId: player.id,
					playerName: player.name,
					avatar: player.avatar,
					avatarColor: player.avatarColor,
					avatarUrl: this.avatarUrlFor(player),
					ms: submission.ms
				};
			}
			if (player.streak >= streakValue) {
				streakValue = player.streak;
				streakName = player.name;
			}
		}
		this.recordHistory(card, outcomes);
		const newLeaderName = this.updateRanksAfterScore(prevRanks, prevLeader);
		this.stamp = anyCorrect ? 'CLEAN' : 'CAUGHT';
		const isSweep = this.locked.length >= 2 && correctCount === this.locked.length;
		if (newLeaderName) {
			this.triggerCelebration('lead-change', 'NEW LEADER', `${newLeaderName} takes #1!`);
		} else if (streakValue >= 3 && streakName) {
			this.triggerCelebration('streak', `${streakValue} IN A ROW`, `${streakName} is on fire!`);
		} else if (isSweep) {
			this.triggerCelebration('sweep', 'CLEAN SWEEP', 'Everyone nailed it!');
		}
		this.setHostLine(
			newLeaderName
				? this.host.leadChange(newLeaderName)
				: wagerWinName
					? this.host.wagerWin(wagerWinName)
					: wagerBustName && !anyCorrect
						? this.host.wagerBust(wagerBustName)
						: this.host.solo({
								allWrong: !anyCorrect,
								allRight: isSweep,
								playerCount: this.locked.length,
								fastestName: fastest?.playerName,
								fastestMs: fastest?.ms,
								limitMs: this.limits,
								clutchName,
								streakName,
								streak: streakValue
							})
		);
		this.speak = card.frenchTarget;
		this.speakRate = 1;
		this.speakNonce += 1;
		this.pronunciation = this.settings.pronunciation ? (card.pronunciationNote ?? null) : null;
		this.pronunciations = [];
		this.pronounced.clear();
		this.reveal = {
			correctText: card.frenchTarget,
			scores: deltas,
			fastest,
			optionBreakdown: card.mode === 'eclair' ? [...eclairBuckets.values()] : undefined
		};
		this.phase = 'reveal';
		this.endsAt = null;
		this.paused = false;
		for (const player of this.players) player.reacted = false;
		this.scheduleAutoAdvance(AUTO_ADVANCE_SOLO_MS);
		this.ping(streakValue >= 3 ? 'streak' : anyCorrect ? 'win' : 'wrong');
		this.broadcast();
	}

	private revealBluff(): void {
		this.clearTimer();
		const mult = this.currentRoundMultiplier();
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		this.lastPlayerResults.clear();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}
		const real = this.votes.find((vote) => vote.authorId === null);
		const deltas: ScoreDelta[] = [];
		const outcomes = new Map<string, 'correct' | 'missed'>();
		const foolCounts = new Map<string, number>();
		const votersByVoteId = new Map<string, RevealPlayerBadge[]>();
		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			const pickId = this.votePicks.get(id);
			const chosen = this.votes.find((vote) => vote.id === pickId);
			const wagered = this.settings.allowWager && this.wagers.has(id);
			if (chosen && player) {
				const list = votersByVoteId.get(chosen.id) ?? [];
				list.push(this.playerBadge(player, wagered));
				votersByVoteId.set(chosen.id, list);
			}
			if (chosen?.authorId && chosen.authorId !== id) {
				foolCounts.set(chosen.authorId, (foolCounts.get(chosen.authorId) ?? 0) + 1);
			}
		}
		let liar: string | undefined;
		let fooled = 0;
		let anyoneFoundTruth = false;
		let truthCount = 0;
		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			const wagered = this.settings.allowWager && this.wagers.has(id);
			player.lastWagered = wagered;
			const pick = this.votePicks.get(id);
			const chosen = this.votes.find((vote) => vote.id === pick);
			const foundTruth = Boolean(pick && pick === real?.id);
			const truthStaked = applyStakes({
				baseEarned: this.settings.bluffTruth,
				roundMultiplier: mult,
				wagered,
				hit: foundTruth,
				currentScore: player.score
			});
			if (foundTruth) {
				player.stats.correct += 1;
				if (wagered) player.stats.wagerWins += 1;
				outcomes.set(id, 'correct');
				anyoneFoundTruth = true;
				truthCount += 1;
			} else {
				outcomes.set(id, 'missed');
				if (pick) player.stats.wrong += 1;
				else player.stats.timeouts += 1;
			}
			const fools = foolCounts.get(id) ?? 0;
			const foolPoints = fools * this.settings.bluffFool * mult;
			player.stats.fooled += fools;
			const totalDelta = truthStaked.delta + foolPoints;
			player.score = Math.max(0, player.score + totalDelta);
			player.lastDelta = totalDelta;
			deltas.push({ playerId: id, delta: totalDelta });
			this.lastPlayerResults.set(id, {
				correct: foundTruth,
				delta: totalDelta,
				submitted: chosen?.text ?? null,
				timedOut: !pick,
				wagered
			});
			if (fools > fooled) {
				fooled = fools;
				liar = player.name;
			}
		}
		if (this.current) {
			this.recordHistory(this.current, outcomes);
		}
		const bluffBreakdown: BluffBreakdownItem[] = this.votes
			.map((vote) => {
				const isTruth = vote.authorId === null;
				const authorPlayer = vote.authorId
					? this.players.find((item) => item.id === vote.authorId)
					: undefined;
				const pickers = votersByVoteId.get(vote.id) ?? [];
				const pointsEarned = isTruth
					? this.settings.bluffTruth * mult
					: pickers.length * this.settings.bluffFool * mult;
				return {
					id: vote.id,
					text: vote.text,
					isTruth,
					author: authorPlayer ? this.playerBadge(authorPlayer) : null,
					fooled: pickers,
					pointsEarned
				};
			})
			.sort((a, b) => {
				if (a.isTruth !== b.isTruth) return a.isTruth ? -1 : 1;
				return b.fooled.length - a.fooled.length;
			});

		const newLeaderName = this.updateRanksAfterScore(prevRanks, prevLeader);
		this.stamp = deltas.some((delta) => delta.delta > 0) ? 'CLEAN' : 'CAUGHT';
		if (newLeaderName) {
			this.triggerCelebration('lead-change', 'NEW LEADER', `${newLeaderName} takes #1!`);
		} else if (this.locked.length >= 2 && truthCount === this.locked.length) {
			this.triggerCelebration('sweep', 'CLEAN SWEEP', 'Everyone spotted the truth!');
		}
		this.setHostLine(
			newLeaderName
				? this.host.leadChange(newLeaderName)
				: this.host.bluff({ liar, fooled, anyoneFoundTruth })
		);
		this.speak = this.current?.frenchTarget ?? null;
		this.speakRate = 1;
		this.speakNonce += 1;
		this.pronunciation = this.settings.pronunciation
			? (this.current?.pronunciationNote ?? null)
			: null;
		this.pronunciations = [];
		this.pronounced.clear();
		this.reveal = {
			correctText: real?.text ?? '',
			scores: deltas,
			bluffBreakdown
		};
		this.phase = 'bluff-reveal';
		this.endsAt = null;
		this.paused = false;
		for (const player of this.players) player.reacted = false;
		this.scheduleAutoAdvance(AUTO_ADVANCE_BLUFF_MS);
		this.ping('win');
		this.broadcast();
	}

	private openSeat(): void {
		if (this.seat >= this.settings.rounds) {
			this.finish();
			return;
		}
		const cast = seatCast(
			this.seatPlayers().filter((player) => this.locked.includes(player.id)),
			this.seat
		);
		if (!cast) {
			this.finish();
			return;
		}
		this.cast = cast;
		this.phase = 'taboo';
		this.seatStreak = 0;
		this.clearStageTransient();
		this.note = seatLabel(this.seatPlayers(), cast);
		this.startedAt = Date.now();
		this.limits = this.settings.seconds * 1000;
		if (!this.dealTabooWord()) return;
		this.arm(this.limits);
		this.broadcast();
	}

	private dealTabooWord(): boolean {
		if (this.index >= this.cards.length) this.pullHouseCard();
		this.current = this.cards[this.index] ?? null;
		if (!this.current) {
			this.finish();
			return false;
		}
		this.broadcast();
		return true;
	}

	private pullHouseCard(): void {
		const pool =
			this.approvedPool.length > 0
				? this.approvedPool
				: houseCards('taboo', this.settings.categories);
		const source = pool[this.cards.length % Math.max(1, pool.length)];
		if (!source) return;
		this.cards.push({ ...source, id: `${source.id}-pad-${this.cards.length}` });
	}

	private scoreTabooGot(): void {
		if (!this.cast) return;
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.rankDelta = 0;
		}
		this.seatStreak += 1;
		const points = scoredPoints(this.settings.tabooWord, this.seatStreak, this.settings.streaks);
		for (const id of [this.cast.guesserId, ...this.cast.clueIds]) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			player.score += points;
			player.lastDelta = points;
			player.stats.correct += 1;
			if (id === this.cast.guesserId) player.stats.tabooWon += 1;
		}
		this.updateRanksAfterScore(prevRanks, prevLeader);
		const guesser = this.players.find((item) => item.id === this.cast?.guesserId);
		this.stamp = 'CLEAN';
		this.setHostLine(
			this.host.tabooRun(guesser?.name ?? 'They', this.seatStreak),
			this.seatStreak >= 3
		);
		this.speak = this.current?.frenchTarget ?? null;
		this.speakRate = 1;
		this.speakNonce += 1;
		this.ping(this.seatStreak >= 3 ? 'streak' : 'win');
	}

	private scoreTabooBuzz(): void {
		if (!this.cast) return;
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.rankDelta = 0;
		}
		for (const id of [this.cast.guesserId, ...this.cast.clueIds]) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			player.score -= this.settings.tabooPenalty;
			player.lastDelta = -this.settings.tabooPenalty;
			player.stats.wrong += 1;
		}
		this.updateRanksAfterScore(prevRanks, prevLeader);
		this.seatStreak = 0;
		this.stamp = 'BUZZ';
		this.setHostLine(this.host.buzz(this.settings.clueLanguage === 'french'));
		this.speak = null;
		this.ping('buzz');
	}

	private finish(): void {
		this.clearTimer();
		this.clearAutoAdvance();
		this.clearStageTransient();
		this.writing = false;
		this.phase = 'results';
		this.endsAt = null;
		this.paused = false;
		this.cast = null;
		this.current = null;
		this.titles = assignTitles(
			this.players.map((player) => ({ id: player.id, stats: player.stats }))
		);
		for (const title of this.titles) {
			const player = this.players.find((item) => item.id === title.playerId);
			if (player) player.title = title.title;
		}
		const ranked = [...this.players].sort((a, b) => b.score - a.score);
		const top = ranked[0];
		const second = ranked[1];
		const tied = Boolean(top && second && top.score === second.score && top.score > 0);
		const closeFinish = Boolean(
			top && second && top.score > second.score && top.score - second.score <= 500
		);
		if (top && top.score > 0) {
			this.triggerCelebration(
				'podium',
				tied ? 'DEAD HEAT!' : `${top.name.toUpperCase()} WINS!`,
				`${top.score} pts`
			);
		}
		this.setHostLine(
			this.host.results({
				winnerName: top && top.score > 0 ? top.name : undefined,
				tied,
				closeFinish,
				solo: this.players.length <= 1
			})
		);
		this.ping('fanfare');
		this.broadcast();
	}

	private expire(): void {
		if (this.paused) return;
		if (this.phase === 'question') this.revealSolo();
		else if (this.phase === 'bluff-write') this.openVote();
		else if (this.phase === 'bluff-vote') this.revealBluff();
		else if (this.phase === 'taboo') {
			this.clearTimer();
			this.clearStageTransient();
			this.phase = 'reveal';
			this.endsAt = null;
			this.setHostLine(this.host.timeUp());
			this.current = null;
			this.broadcast();
		}
	}

	private submissionText(playerId: string, submission: Submission): string | null {
		if (submission.choiceId) {
			return (
				this.optionSets.get(playerId)?.find((choice) => choice.id === submission.choiceId)?.text ??
				null
			);
		}
		if (submission.tileIds) {
			const lookup = new Map(
				(this.tileSets.get(playerId) ?? []).map((tile) => [tile.id, tile.text])
			);
			const texts = submission.tileIds.map((id) => lookup.get(id) ?? '').filter(Boolean);
			return texts.length > 0 ? texts.join(' ') : null;
		}
		return submission.text ?? null;
	}

	private submissionCorrect(playerId: string, submission: Submission): boolean {
		if (submission.choiceId) {
			return Boolean(
				this.optionSets.get(playerId)?.find((choice) => choice.id === submission.choiceId)?.correct
			);
		}
		if (submission.tileIds && this.current) {
			const lookup = new Map(
				(this.tileSets.get(playerId) ?? []).map((tile) => [tile.id, tile.text])
			);
			const texts = submission.tileIds.map((id) => lookup.get(id) ?? '').filter(Boolean);
			if (texts.length === 0) return false;
			if (
				this.current.tiles &&
				this.current.tiles.length > 0 &&
				tilesMatch(texts, this.current.tiles)
			) {
				return true;
			}
			if (this.current.frenchTarget && tilesMatch(texts, [this.current.frenchTarget])) {
				return true;
			}
		}
		return false;
	}

	private seatPlayers(): SeatPlayer[] {
		return this.players.map((player) => ({ id: player.id, name: player.name, team: player.team }));
	}

	private arm(ms: number): void {
		this.clearTimer();
		this.paused = false;
		this.remainingMs = ms;
		this.endsAt = Date.now() + ms;
		if (!this.liveTimers) return;
		this.timer = setTimeout(() => this.expire(), ms);
	}

	private clearTimer(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}

	private ping(sfx: Sfx): void {
		if (!this.settings.sound) return;
		this.sfx = sfx;
		this.sfxNonce += 1;
	}

	private setHostLine(line: string | null, speak = true): void {
		this.hostLine = line;
		if (speak && line && this.settings.hostVoice && this.settings.voice !== 'off') {
			this.hostSpeak = line;
			this.hostSpeakNonce += 1;
		}
	}

	private broadcast(): void {
		this.lastActivityAt = Date.now();
		this.revision += 1;
		if (this.waiters.size > 0) {
			const pending = [...this.waiters];
			this.waiters.clear();
			for (const wake of pending) wake();
		}
		if (this.listeners.length === 0) return;
		const shared = this.sharedSnapshotState();
		for (const listener of [...this.listeners]) {
			listener.send(this.snapshot(listener.kind, listener.playerId, shared));
		}
	}

	private sharedSnapshotState(): {
		players: PublicPlayer[];
		leaderId: string | null;
		startBlock: string | null;
	} {
		const players = this.publicPlayers();
		let topPlayer: PublicPlayer | null = null;
		for (const player of players) {
			if (!topPlayer || player.score > topPlayer.score) topPlayer = player;
		}
		return {
			players,
			leaderId: topPlayer && topPlayer.score > 0 ? topPlayer.id : null,
			startBlock: startBlock(this.settings.mode, this.seatPlayers())
		};
	}

	snapshot(
		kind: 'tv' | 'player' | 'host',
		playerId?: string,
		shared?: { players: PublicPlayer[]; leaderId: string | null; startBlock: string | null }
	): Snapshot {
		const state = shared ?? this.sharedSnapshotState();
		const role = this.roleFor(playerId);
		const roundMode = this.activeMode();
		const choices =
			kind === 'player' && playerId && this.phase === 'question' && roundMode === 'eclair'
				? (this.optionSets.get(playerId) ?? []).map(({ id, text }) => ({ id, text }))
				: null;
		const tiles =
			kind === 'player' && playerId && this.phase === 'question' && roundMode === 'phrase'
				? (this.tileSets.get(playerId) ?? []).map(({ id, text }) => ({ id, text }))
				: null;
		const votes =
			this.phase === 'bluff-vote' || this.phase === 'bluff-reveal'
				? this.votes
						.filter((vote) => kind !== 'player' || vote.authorId !== playerId)
						.map(({ id, text }) => ({ id, text }))
				: null;
		let prompt: string | null = null;
		if (
			this.current &&
			(this.phase === 'question' || this.phase === 'reveal') &&
			roundMode !== 'taboo'
		) {
			prompt = this.current.englishPrompt;
		}
		if (
			this.current &&
			(this.phase === 'bluff-write' || this.phase === 'bluff-vote' || this.phase === 'bluff-reveal')
		) {
			prompt = this.current.frenchTarget;
		}
		const playingTaboo =
			roundMode === 'taboo' && (this.phase === 'taboo' || this.phase === 'reveal');
		const revealingPhase = this.phase === 'reveal' || this.phase === 'bluff-reveal';
		const isFinalRound = this.isFinalRoundNow();
		const autoAdvancePaused = Boolean(
			this.settings.autoAdvance && revealingPhase && (this.paused || this.pronounceHolders.size > 0)
		);
		return {
			code: this.code,
			revision: this.revision,
			serverNow: Date.now(),
			phase: this.phase,
			viewer: kind,
			you: playerId ? { id: playerId, role: playingTaboo ? role : 'player' } : null,
			players: state.players,
			leaderId: state.leaderId,
			poster: this.phase === 'lobby' ? this.poster : null,
			mode: this.settings.mode,
			roundMode,
			round: this.settings.mode === 'taboo' ? this.seat + 1 : this.index + 1,
			rounds: this.totalPlayableRounds(),
			roundMultiplier: isFinalRound ? 2 : 1,
			isFinalRound,
			endsAt: this.endsAt,
			autoAdvanceAt: revealingPhase ? this.autoAdvanceAt : null,
			autoAdvancePaused,
			paused: this.paused,
			hostLine: this.hostLine,
			hostSpeak: kind === 'tv' ? this.hostSpeak : null,
			hostSpeakNonce: this.hostSpeakNonce,
			stamp: revealingPhase || this.phase === 'taboo' ? this.stamp : null,
			celebration:
				this.phase !== 'lobby' && this.phase !== 'writing' && this.phase !== 'intro'
					? this.celebration
					: null,
			speak: kind === 'tv' ? this.speak : null,
			speakRate: this.speakRate,
			speakNonce: this.speakNonce,
			sfx: kind === 'tv' ? this.sfx : null,
			sfxNonce: this.sfxNonce,
			note: this.note,
			pronunciation: kind === 'tv' && revealingPhase ? this.pronunciation : null,
			pronounceTarget:
				kind === 'player' && playerId && isPronounceConfigured()
					? this.pronounceTargetFor(playerId)
					: null,
			pronounceDone: Boolean(playerId && this.pronounced.has(playerId)),
			pronunciations: revealingPhase ? this.pronunciations : [],
			startBlock: state.startBlock,
			writing: this.writing,
			rules: this.phase === 'intro' ? rulesFor(this.settings) : null,
			deckNote: this.deckNote,
			voice: this.settings.voice,
			prompt,
			choices,
			tiles,
			votes,
			taboo: this.tabooPayload(kind, role),
			reactions: revealingPhase || this.phase === 'results' ? this.reactions : [],
			titles: this.titles,
			recap: kind === 'player' ? this.recapForPlayer(playerId) : null,
			reveal:
				(this.phase === 'reveal' || this.phase === 'bluff-reveal') && this.reveal
					? {
							...this.reveal,
							yourResult:
								kind === 'player' && playerId ? this.lastPlayerResults.get(playerId) : undefined
						}
					: null,
			settings: this.settings,
			pairCode: kind === 'tv' ? this.pairCode : null,
			claimed: this.claimed,
			cast: playingTaboo ? this.cast : null
		};
	}

	private tabooPayload(
		kind: 'tv' | 'player' | 'host',
		role: 'guesser' | 'clue' | 'referee' | 'bench'
	): Snapshot['taboo'] {
		if (this.settings.mode !== 'taboo' || (this.phase !== 'taboo' && this.phase !== 'reveal'))
			return null;
		const rule = this.settings.clueLanguage === 'french' ? 'FRENCH ONLY' : 'FRANGLAIS OK';
		const seatLabelText = this.cast ? seatLabel(this.seatPlayers(), this.cast) : '';
		if (this.phase === 'reveal') {
			return {
				lookAway: false,
				canGot: false,
				canPass: false,
				canBuzz: false,
				rule,
				seatLabel: seatLabelText
			};
		}
		const viewRole = kind === 'tv' ? 'tv' : kind === 'host' ? 'referee' : role;
		const card = tabooCardFor(this.settings.tabooLayout, viewRole, this.current);
		return {
			...card,
			canGot: role === 'clue',
			canPass: role === 'clue',
			canBuzz: role === 'referee' || kind === 'host',
			rule,
			seatLabel: seatLabelText
		};
	}

	private roleFor(playerId?: string): 'guesser' | 'clue' | 'referee' | 'bench' {
		if (!playerId || !this.cast) return 'bench';
		if (playerId === this.cast.guesserId) return 'guesser';
		if (this.cast.clueIds.includes(playerId)) return 'clue';
		if (playerId === this.cast.refereeId) return 'referee';
		return 'bench';
	}

	private avatarUrlFor(player: Player): string | null {
		return player.avatarVersion > 0
			? `/api/rooms/${this.code}/avatar/${player.id}?v=${player.avatarVersion}`
			: null;
	}

	private rankMap(): Map<string, number> {
		const sorted = [...this.players].sort((a, b) => b.score - a.score);
		const map = new Map<string, number>();
		sorted.forEach((player, idx) => {
			map.set(player.id, idx + 1);
		});
		return map;
	}

	private soleLeaderId(): string | null {
		if (this.players.length === 0) return null;
		const sorted = [...this.players].sort((a, b) => b.score - a.score);
		const top = sorted[0];
		const second = sorted[1];
		if (!top || top.score <= 0) return null;
		if (second && second.score === top.score) return null;
		return top.id;
	}

	private updateRanksAfterScore(
		prevRanks: Map<string, number>,
		prevLeader: string | null
	): string | undefined {
		const nextRanks = this.rankMap();
		for (const player of this.players) {
			const before = prevRanks.get(player.id);
			const after = nextRanks.get(player.id);
			player.rankDelta = before && after ? before - after : 0;
		}
		const newLeaderId = this.soleLeaderId();
		const priorLeader = prevLeader ?? this.previousLeaderId;
		if (newLeaderId) {
			this.previousLeaderId = newLeaderId;
		}
		if (this.players.length >= 2 && newLeaderId && priorLeader && newLeaderId !== priorLeader) {
			return this.players.find((p) => p.id === newLeaderId)?.name;
		}
		return undefined;
	}

	private publicPlayers(): PublicPlayer[] {
		const now = Date.now();
		const waiting =
			this.phase === 'question' || this.phase === 'bluff-write' || this.phase === 'bluff-vote';
		return this.players.map((player) => ({
			id: player.id,
			name: player.name,
			avatar: player.avatar,
			avatarColor: player.avatarColor,
			avatarUrl: this.avatarUrlFor(player),
			level: player.level,
			team: player.team,
			score: player.score,
			lastDelta: player.lastDelta,
			lastWagered: player.lastWagered,
			rankDelta: player.rankDelta,
			connected: player.connections > 0 || now - player.lastSeenAt < 35_000,
			title: player.title,
			streak: player.streak,
			lockedIn: waiting && (this.submissions.has(player.id) || this.votePicks.has(player.id))
		}));
	}

	private activeMode(): Mode {
		if (this.current) return this.current.mode;
		if (this.settings.mode !== 'mix') return this.settings.mode;
		return 'eclair';
	}

	private totalPlayableRounds(): number {
		return this.settings.mode === 'taboo'
			? this.settings.rounds
			: Math.min(this.settings.rounds, this.cards.length || this.settings.rounds);
	}

	private isFinalRoundNow(): boolean {
		if (!this.settings.finalDouble || this.settings.mode === 'taboo') return false;
		const activePhase =
			this.phase === 'question' ||
			this.phase === 'reveal' ||
			this.phase === 'bluff-write' ||
			this.phase === 'bluff-vote' ||
			this.phase === 'bluff-reveal';
		if (!activePhase) return false;
		const total = this.totalPlayableRounds();
		return total >= 2 && this.index === total - 1;
	}

	private currentRoundMultiplier(): 1 | 2 {
		return this.isFinalRoundNow() ? 2 : 1;
	}

	private playerBadge(player: Player, wagered = false): RevealPlayerBadge {
		return {
			playerId: player.id,
			name: player.name,
			avatar: player.avatar,
			avatarColor: player.avatarColor,
			avatarUrl: this.avatarUrlFor(player),
			...(wagered ? { wagered: true } : {})
		};
	}

	private triggerCelebration(kind: CelebrationKind, headline: string, subline?: string): void {
		this.celebrationNonce += 1;
		this.celebration = { nonce: this.celebrationNonce, kind, headline, subline };
	}

	private clearStageTransient(): void {
		this.reveal = null;
		this.stamp = null;
		this.celebration = null;
		this.hostLine = null;
		this.speak = null;
		this.speakRate = 1;
		this.pronunciation = null;
		this.pronunciations = [];
		this.pronounced.clear();
		this.reactions = [];
		for (const player of this.players) {
			player.reacted = false;
		}
	}

	private clearAutoAdvance(): void {
		if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer);
		this.autoAdvanceTimer = null;
		this.autoAdvanceAt = null;
		this.autoAdvanceRemainingMs = 0;
		this.pronounceHolders.clear();
	}

	private scheduleAutoAdvance(ms: number): void {
		if (!this.settings.autoAdvance) return;
		if (this.phase !== 'reveal' && this.phase !== 'bluff-reveal') return;
		if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer);
		this.autoAdvanceTimer = null;
		this.autoAdvanceRemainingMs = ms;
		if (this.paused || this.pronounceHolders.size > 0) {
			this.autoAdvanceAt = null;
			return;
		}
		this.autoAdvanceAt = Date.now() + ms;
		if (!this.liveTimers) return;
		this.autoAdvanceTimer = setTimeout(() => {
			if (this.phase === 'reveal' || this.phase === 'bluff-reveal') {
				this.next();
			}
		}, ms);
	}

	private mixModes(): Mode[] {
		const count = Math.max(this.locked.length, this.players.length);
		return count >= 2 ? ['eclair', 'phrase', 'bluff'] : ['eclair', 'phrase'];
	}

	private mixModeCounts(order: Mode[], total: number): Record<Mode, number> {
		const counts: Record<Mode, number> = { eclair: 0, phrase: 0, bluff: 0, taboo: 0 };
		for (let i = 0; i < total; i += 1) {
			counts[order[i % order.length]] += 1;
		}
		return counts;
	}

	private interleaveMix(
		byMode: Partial<Record<Mode, Card[]>>,
		total: number,
		order: Mode[]
	): Card[] {
		const queues: Record<Mode, Card[]> = {
			eclair: [...(byMode.eclair ?? [])],
			phrase: [...(byMode.phrase ?? [])],
			bluff: [...(byMode.bluff ?? [])],
			taboo: []
		};
		const result: Card[] = [];
		for (let i = 0; i < total; i += 1) {
			const preferred = order[i % order.length];
			let picked = queues[preferred].shift();
			if (!picked) {
				for (const fallback of order) {
					picked = queues[fallback].shift();
					if (picked) break;
				}
			}
			if (picked) result.push(picked);
		}
		return result;
	}

	private recordHistory(card: Card, outcomes: Map<string, 'correct' | 'missed'>): void {
		const englishPrompt =
			card.mode === 'bluff' ? (card.realMeaning ?? card.englishPrompt) : card.englishPrompt;
		const existing = this.matchHistory.find((entry) => entry.id === card.id);
		if (existing) {
			existing.outcomes = outcomes;
			return;
		}
		this.matchHistory.push({
			id: card.id,
			mode: card.mode,
			frenchTarget: card.frenchTarget,
			englishPrompt,
			pronunciationNote: card.pronunciationNote,
			outcomes
		});
	}

	private recapForPlayer(playerId?: string): RecapItem[] | null {
		if (this.phase !== 'results' || this.matchHistory.length === 0) return null;
		const items: RecapItem[] = this.matchHistory.map((entry) => ({
			id: entry.id,
			mode: entry.mode,
			frenchTarget: entry.frenchTarget,
			englishPrompt: entry.englishPrompt,
			pronunciationNote: entry.pronunciationNote,
			missed: Boolean(playerId && entry.outcomes.get(playerId) === 'missed')
		}));
		return items.sort((a, b) => Number(b.missed) - Number(a.missed));
	}
}
