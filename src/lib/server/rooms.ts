import { randomBytes, randomUUID } from 'node:crypto';
import { houseCards } from '../deck/cards';
import { HostDirector } from '../game/host';
import { rulesFor } from '../game/rules';
import {
	choicesFor,
	DEFAULT_SCATTER_LETTERS,
	imposterClueLeaksWord,
	levelOf,
	normFrench,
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
	COMEBACK_BONUS,
	emptyStats,
	frenchRankFor,
	isClutch,
	scoredPoints,
	speedPoints,
	SPICY_BONUS_MULTIPLIER,
	superlativeFor,
	type TitleStats
} from '../game/scoring';
import { categoryLabel, clampSettings, roundSecondsFor } from '../game/settings';
import {
	FRENCH_REACTIONS,
	type BluffBreakdownItem,
	type Card,
	type CelebrationEvent,
	type CelebrationKind,
	type GameMode,
	type GameSettings,
	type ImposterClueItem,
	type ImposterSuspectBreakdown,
	type ImposterView,
	type Level,
	type Mode,
	type OptionBreakdownItem,
	type Phase,
	type PronunciationAttempt,
	type PublicPlayer,
	type RecapItem,
	type RevealPlayerBadge,
	type ScatterCategoryResult,
	type ScatterView,
	type ScoreDelta,
	type Sfx,
	type Snapshot,
	type Stamp,
	type Team
} from '../game/types';
import { assemblePile, authorGame, targetCount } from './author';
import { parseAvatarDataUrl, sanitizeAvatarColor, type AvatarImageType } from './avatar';
import { createCardsBatch, getApprovedCards } from './db/cards';
import { isDbConfigured } from './db/client';
import { getDeck } from './db/decks';
import { serverEnv } from './env';
import { playerOrigin } from './origin';
import { isPronounceConfigured, type PronunciationGrade } from './pronounce';
import { judgeScatterRound, scoreScatterCategories, type ScatterVerdict } from './scatter-judge';

type Submission = {
	ms: number;
	choiceId?: string;
	tileIds?: string[];
	text?: string;
	answers?: string[];
};
type Listener = {
	id: string;
	kind: 'tv' | 'player' | 'host';
	playerId?: string;
	send: (snapshot: Snapshot) => void;
};
type Player = {
	id: string;
	token: string;
	clientKey: string | null;
	name: string;
	avatar: string;
	avatarColor: string;
	avatarVersion: number;
	level: Level;
	team: Team | null;
	connections: number;
	lastSeenAt: number;
	score: number;
	gameScore: number;
	lastDelta: number;
	lastWagered: boolean;
	rankDelta: number;
	streak: number;
	stats: TitleStats;
	reacted: boolean;
	lastReactAt: number;
	lastBonusTag: string | null;
	statLine: string | null;
	title: string | null;
};

export class JoinConflictError extends Error {
	readonly status = 409;
	constructor(message = 'That name is already taken in this room.') {
		super(message);
		this.name = 'JoinConflictError';
	}
}

function normalizePlayerName(value: string): string {
	return value
		.trim()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/\s+/g, ' ')
		.toLowerCase();
}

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
const HOUSE_DECOY_AUTHOR = '__house__';
const FALLBACK_BLUFF_DECOYS = [
	'To show up late holding an iced coffee.',
	'To fall asleep five minutes before dessert.',
	'To pretend you understood the whole joke.',
	'To lose your mittens during the first snowstorm.',
	'To brag about a shortcut that takes twice as long.',
	'To argue loudly over the last piece of poutine.'
] as const;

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
	reactions: {
		id: string;
		playerId: string;
		emoji: string;
		label?: string;
		english?: string;
		at?: number;
	}[] = [];
	titles: { playerId: string; title: string }[] | null = null;
	reveal: Omit<RevealPayload, 'yourResult'> | null = null;
	cast: Cast | null = null;
	private remainingMs = 0;
	private startedAt = 0;
	private finishedAt = 0;
	private limits = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private lateRevealTimer: ReturnType<typeof setTimeout> | null = null;
	private autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
	private static readonly LATE_ANSWER_GRACE_MS = 500;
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
	private imposterId: string | null = null;
	private imposterBag: string[] = [];
	private imposterClues: ImposterClueItem[] = [];
	private imposterReveal: ImposterView['reveal'] = null;
	private scatterLetter = 'A';
	private scatterUsedLetters = new Set<string>();
	private scatterDrafts = new Map<string, string[]>();
	private scatterVerdicts = new Map<string, ScatterVerdict>();
	private scatterJudgedBy: 'ai' | 'fallback' | 'host' = 'fallback';
	private scatterCategories: ScatterCategoryResult[] = [];
	private scatterRoundDeltas = new Map<string, number>();
	private scatterJudgeSeq = 0;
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
		this.clearLateRevealTimer();
		this.clearAutoAdvance();
		this.scatterJudgeSeq += 1;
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
		options: { avatarColor?: string; avatarDataUrl?: string | null; clientKey?: string } = {}
	): { playerId: string; playerToken: string; reclaimed?: boolean } {
		const cleanName = name.trim().replace(/\s+/g, ' ').slice(0, 12) || 'Player';
		const normalizedName = normalizePlayerName(cleanName);
		const cleanClientKey =
			typeof options.clientKey === 'string' && options.clientKey.trim()
				? options.clientKey.trim().slice(0, 64)
				: null;

		const existing = cleanClientKey
			? this.players.find((item) => item.clientKey === cleanClientKey)
			: undefined;

		if (existing) {
			existing.lastSeenAt = Date.now();
			if (this.canEditProfile()) {
				const collision = this.players.find(
					(item) => item.id !== existing.id && normalizePlayerName(item.name) === normalizedName
				);
				if (collision) {
					throw new JoinConflictError('That name is already taken in this room.');
				}
				existing.name = cleanName;
				existing.level = level;
				if (typeof avatar === 'string' && avatar.trim()) {
					existing.avatar = avatar.trim().slice(0, 8);
				}
				if (options.avatarColor !== undefined) {
					existing.avatarColor = sanitizeAvatarColor(options.avatarColor);
				}
				if (options.avatarDataUrl === null) {
					this.avatarBlobs.delete(existing.id);
					existing.avatarVersion = 0;
				} else if (typeof options.avatarDataUrl === 'string' && options.avatarDataUrl.trim()) {
					const parsed = parseAvatarDataUrl(options.avatarDataUrl);
					if (parsed) {
						const nextVersion = existing.avatarVersion + 1;
						existing.avatarVersion = nextVersion;
						this.avatarBlobs.set(existing.id, { ...parsed, version: nextVersion });
					}
				}
			}
			this.broadcast();
			return { playerId: existing.id, playerToken: existing.token, reclaimed: true };
		}

		const duplicate = this.players.find(
			(item) => normalizePlayerName(item.name) === normalizedName
		);
		if (duplicate) {
			throw new JoinConflictError('That name is already taken in this room.');
		}

		const id = randomUUID();
		const parsedImage = options.avatarDataUrl ? parseAvatarDataUrl(options.avatarDataUrl) : null;
		const avatarVersion = parsedImage ? 1 : 0;
		if (parsedImage) {
			this.avatarBlobs.set(id, { ...parsedImage, version: 1 });
		}
		const player: Player = {
			id,
			token: secret(),
			clientKey: cleanClientKey,
			name: cleanName,
			avatar: avatar || '🦊',
			avatarColor: sanitizeAvatarColor(options.avatarColor, this.players.length),
			avatarVersion,
			level,
			team: null,
			connections: 0,
			lastSeenAt: Date.now(),
			score: 0,
			gameScore: 0,
			lastDelta: 0,
			lastWagered: false,
			rankDelta: 0,
			streak: 0,
			stats: emptyStats(),
			reacted: false,
			lastReactAt: 0,
			lastBonusTag: null,
			statLine: null,
			title: null
		};
		this.players.push(player);
		this.broadcast();
		return { playerId: player.id, playerToken: player.token, reclaimed: false };
	}

	canEditProfile(): boolean {
		return this.phase === 'lobby' || this.phase === 'intro' || this.phase === 'results';
	}

	updateLevel(playerId: string, level: Level): boolean {
		if (!this.canEditProfile()) return false;
		const player = this.players.find((item) => item.id === playerId);
		if (!player) return false;
		if (player.level === level) return true;
		player.level = level;
		this.broadcast();
		return true;
	}

	updateAvatar(
		playerId: string,
		input: { avatar?: string; avatarColor?: string; avatarDataUrl?: string | null }
	): boolean {
		if (!this.canEditProfile()) return false;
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
		if (this.phase === 'lobby') {
			this.poster = next.mode;
		}
		this.settings = next;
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
		if (patch.autoAdvance !== undefined && this.isRevealPhase()) {
			if (!this.settings.autoAdvance) {
				this.clearAutoAdvance();
			} else if (!this.paused && this.pronounceHolders.size === 0 && !this.autoAdvanceAt) {
				this.scheduleAutoAdvance(
					this.phase === 'reveal' ? AUTO_ADVANCE_SOLO_MS : AUTO_ADVANCE_BLUFF_MS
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
			player.gameScore = 0;
			player.stats = emptyStats();
			player.streak = 0;
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
			player.lastBonusTag = null;
			player.statLine = null;
			player.title = null;
		}
		this.previousLeaderId = null;
		this.titles = null;
		this.index = 0;
		this.seat = 0;
		this.poster = this.settings.mode;
		this.approvedPool = [];
		this.approvedMixPools = {};
		this.matchHistory = [];
		this.wagers.clear();
		this.imposterId = null;
		this.imposterBag = [];
		this.imposterClues = [];
		this.imposterReveal = null;
		this.scatterUsedLetters.clear();
		this.scatterDrafts.clear();
		this.scatterVerdicts.clear();
		this.scatterCategories = [];
		this.scatterRoundDeltas.clear();
		this.scatterJudgeSeq += 1;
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

	draftScatter(playerId: string, answers: string[]): void {
		if (
			this.phase !== 'scatter-write' ||
			!this.locked.includes(playerId) ||
			this.submissions.has(playerId) ||
			!Array.isArray(answers)
		) {
			return;
		}
		const cleaned = answers
			.slice(0, 4)
			.map((val) => (typeof val === 'string' ? val.trim().slice(0, 48) : ''));
		this.scatterDrafts.set(playerId, cleaned);
	}

	overrideScatterAnswer(playerId: string, categoryIndex: number, valid: boolean): boolean {
		if (this.phase !== 'scatter-reveal' || !this.current) return false;
		if (!this.locked.includes(playerId)) return false;
		const prompts = this.current.prompts ?? [];
		if (categoryIndex < 0 || categoryIndex >= prompts.length) return false;
		const key = `${playerId}:${categoryIndex}`;
		const existing = this.scatterVerdicts.get(key);
		if (!existing || !existing.raw.trim()) return false;
		this.scatterVerdicts.set(key, {
			...existing,
			valid,
			reason: valid ? undefined : 'Rejected by host'
		});
		this.scatterJudgedBy = 'host';
		this.applyScatterScoring(true);
		if (this.settings.autoAdvance && !this.paused) {
			this.scheduleAutoAdvance(Math.max(6000, this.autoAdvanceRemainingMs));
		}
		this.broadcast();
		return true;
	}

	answer(
		playerId: string,
		body: {
			choiceId?: string;
			tileIds?: string[];
			text?: string;
			answers?: string[];
			wager?: boolean;
			skipBluff?: boolean;
		}
	): boolean {
		// Idempotent: already locked in counts as success so retries don't unlock the phone UI.
		if (this.submissions.has(playerId)) return true;
		if (!this.locked.includes(playerId)) return false;
		const ms = Date.now() - this.startedAt;
		const mode = this.activeMode();
		if (this.phase === 'question' && mode === 'eclair' && body.choiceId) {
			const allowed = this.optionSets.get(playerId) ?? [];
			if (!allowed.some((choice) => choice.id === body.choiceId)) return false;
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
				return false;
			}
			this.draftTileIds.delete(playerId);
			if (this.settings.allowWager && body.wager) this.wagers.add(playerId);
			this.submissions.set(playerId, { ms, tileIds: [...body.tileIds] });
		} else if (this.phase === 'bluff-write' && body.text?.trim()) {
			this.submissions.set(playerId, { ms, text: body.text.trim().slice(0, 140) });
		} else if (this.phase === 'bluff-write' && this.settings.bluffAssist && body.skipBluff) {
			this.submissions.set(playerId, { ms, text: '' });
		} else if (this.phase === 'imposter-clue' && typeof body.text === 'string') {
			return this.submitImposterClue(playerId, body.text).ok;
		} else if (this.phase === 'scatter-write' && Array.isArray(body.answers)) {
			const cleaned = body.answers
				.slice(0, 4)
				.map((val) => (typeof val === 'string' ? val.trim().slice(0, 48) : ''));
			this.scatterDrafts.delete(playerId);
			this.submissions.set(playerId, { ms, answers: cleaned });
			if (this.locked.every((id) => this.submissions.has(id))) {
				void this.judgeScatter();
				return true;
			}
			this.ping('lock');
			this.broadcast();
			return true;
		} else return false;
		if (this.locked.every((id) => this.submissions.has(id))) {
			this.clearLateRevealTimer();
			if (this.phase === 'bluff-write') this.openVote();
			else this.revealSolo();
			return true;
		}
		this.ping('lock');
		this.broadcast();
		return true;
	}

	submitImposterClue(playerId: string, rawText: string): { ok: boolean; error?: string } {
		if (
			this.phase !== 'imposter-clue' ||
			!this.locked.includes(playerId) ||
			this.submissions.has(playerId)
		) {
			return { ok: false, error: 'Clue submission is not open right now.' };
		}
		const cleaned = rawText.trim().replace(/\s+/g, ' ').slice(0, 40);
		if (!cleaned) {
			return { ok: false, error: 'Type a short clue first.' };
		}
		if (this.current && imposterClueLeaksWord(cleaned, this.current.frenchTarget)) {
			return {
				ok: false,
				error: 'Too close! Do not put the secret French word in your clue.'
			};
		}
		const ms = Date.now() - this.startedAt;
		this.submissions.set(playerId, { ms, text: cleaned });
		if (this.locked.every((id) => this.submissions.has(id))) {
			this.openImposterVote();
			return { ok: true };
		}
		this.ping('lock');
		this.broadcast();
		return { ok: true };
	}

	vote(playerId: string, choiceId: string, wager = false): void {
		if (!this.locked.includes(playerId) || this.votePicks.has(playerId)) return;
		if (this.phase === 'imposter-vote') {
			if (choiceId === playerId || !this.locked.includes(choiceId)) return;
			if (this.settings.allowWager && wager) this.wagers.add(playerId);
			this.votePicks.set(playerId, choiceId);
			if (this.locked.every((id) => this.votePicks.has(id))) this.revealImposter();
			else {
				this.ping('lock');
				this.broadcast();
			}
			return;
		}
		if (this.phase !== 'bluff-vote') return;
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
		if (!this.isRevealPhase()) return;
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
		const isSocialStage =
			this.phase === 'lobby' || this.phase === 'intro' || this.phase === 'results';
		if (!this.isRevealPhase() && !isSocialStage) return;
		const player = this.players.find((item) => item.id === playerId);
		if (!player) return;
		const now = Date.now();
		if (isSocialStage) {
			if (now - player.lastReactAt < 1500) return;
			player.lastReactAt = now;
		} else if (player.reacted) {
			return;
		}
		const sticker = FRENCH_REACTIONS.find((item) => item.id === emoji || item.emoji === emoji);
		const resolvedEmoji = sticker?.emoji ?? (emoji === '🙄' ? '🙄' : null);
		if (!resolvedEmoji) return;
		if (!isSocialStage) player.reacted = true;
		const nextEntry = {
			id: randomUUID(),
			playerId,
			emoji: resolvedEmoji,
			label: sticker?.french,
			english: sticker?.english,
			at: now
		};
		const kept = isSocialStage
			? this.reactions.filter((r) => !r.at || now - r.at < 8_000).slice(-13)
			: this.reactions.slice(-13);
		this.reactions = [...kept, nextEntry];
		const reactionSfx: Record<string, Sfx> = {
			'🔥': 'react-fire',
			'💀': 'react-skull',
			'👏': 'react-clap',
			'🙄': 'react-eyeroll',
			'🤯': 'react-fire',
			'😤': 'react-skull',
			'🫶': 'react-clap'
		};
		this.ping(reactionSfx[resolvedEmoji] ?? 'lock');
		this.broadcast();
	}

	pronounceTargetFor(playerId: string): string | null {
		if (
			this.phase !== 'reveal' &&
			this.phase !== 'bluff-reveal' &&
			this.phase !== 'imposter-reveal'
		) {
			return null;
		}
		if (
			this.settings.mode === 'taboo' ||
			this.settings.mode === 'scattergories' ||
			!this.settings.pronunciation
		)
			return null;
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
			player.gameScore += grade.bonus;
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
			this.phase === 'imposter-clue' ||
			this.phase === 'imposter-vote' ||
			this.phase === 'scatter-write' ||
			this.phase === 'taboo'
		) {
			// Host / remote "next" skips the late-answer grace used by the live timer.
			this.expire({ immediate: true });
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
		if (
			this.phase === 'bluff-reveal' ||
			this.phase === 'imposter-reveal' ||
			this.phase === 'scatter-reveal'
		) {
			this.index += 1;
			this.openRound();
			return;
		}
		if (this.phase === 'results') {
			// Guard live rooms against accidental double-tap / auto-advance skipping the podium
			if (this.liveTimers && Date.now() - this.finishedAt < 2500) return;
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
		if (this.isRevealPhase()) {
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
		this.clearLateRevealTimer();
		this.paused = true;
		this.endsAt = null;
		this.broadcast();
	}

	extendTimer(deltaSeconds = 15): boolean {
		const clampedSeconds = Math.max(-30, Math.min(120, Math.round(deltaSeconds)));
		const deltaMs = clampedSeconds * 1000;
		if (deltaMs === 0) return false;
		if (this.isRevealPhase()) {
			if (!this.settings.autoAdvance) return false;
			if (this.paused || this.autoAdvanceAt === null) {
				this.autoAdvanceRemainingMs = Math.max(
					2000,
					(this.autoAdvanceRemainingMs || AUTO_ADVANCE_SOLO_MS) + deltaMs
				);
				this.broadcast();
				return true;
			}
			const nextMs = Math.max(2000, this.autoAdvanceAt - Date.now() + deltaMs);
			this.scheduleAutoAdvance(nextMs);
			this.broadcast();
			return true;
		}
		if (
			this.phase !== 'question' &&
			this.phase !== 'bluff-write' &&
			this.phase !== 'bluff-vote' &&
			this.phase !== 'imposter-clue' &&
			this.phase !== 'imposter-vote' &&
			this.phase !== 'scatter-write' &&
			this.phase !== 'taboo'
		) {
			return false;
		}
		if (this.paused) {
			this.remainingMs = Math.max(1000, this.remainingMs + deltaMs);
			this.limits = Math.max(this.limits, this.remainingMs);
			this.broadcast();
			return true;
		}
		if (this.endsAt === null) return false;
		const nextRemaining = Math.max(1000, this.endsAt - Date.now() + deltaMs);
		this.limits = Math.max(this.limits, nextRemaining);
		this.arm(nextRemaining);
		this.broadcast();
		return true;
	}

	adjustScore(playerId: string, delta: number, scope: 'both' | 'game' | 'room' = 'both'): boolean {
		const player = this.players.find((item) => item.id === playerId);
		if (!player || !Number.isFinite(delta)) return false;
		const clamped = Math.max(-10000, Math.min(10000, Math.round(delta)));
		if (clamped === 0) return true;
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		if (scope === 'both' || scope === 'room') {
			player.score = Math.max(0, player.score + clamped);
		}
		if (scope === 'both' || scope === 'game') {
			player.gameScore = Math.max(0, player.gameScore + clamped);
		}
		player.lastDelta = clamped;
		this.updateRanksAfterScore(prevRanks, prevLeader);
		this.broadcast();
		return true;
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
			player.gameScore = 0;
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
			player.lastBonusTag = null;
			player.statLine = null;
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
		if (
			(this.phase === 'imposter-clue' || this.phase === 'imposter-vote') &&
			this.imposterId === playerId
		) {
			this.index += 1;
			this.openRound();
			return;
		}
		if (this.locked.length > 0) {
			if (this.phase === 'question' && this.locked.every((id) => this.submissions.has(id))) {
				this.revealSolo();
				return;
			}
			if (this.phase === 'bluff-write' && this.locked.every((id) => this.submissions.has(id))) {
				this.openVote();
				return;
			}
			if (this.phase === 'bluff-vote' && this.locked.every((id) => this.votePicks.has(id))) {
				this.revealBluff();
				return;
			}
			if (this.phase === 'imposter-clue' && this.locked.every((id) => this.submissions.has(id))) {
				this.openImposterVote();
				return;
			}
			if (this.phase === 'imposter-vote' && this.locked.every((id) => this.votePicks.has(id))) {
				this.revealImposter();
				return;
			}
			if (this.phase === 'scatter-write' && this.locked.every((id) => this.submissions.has(id))) {
				void this.judgeScatter();
				return;
			}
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
				imposterHint: card.imposterHint,
				prompts: card.prompts,
				letters: card.letters,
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
		else if (card?.mode === 'imposter') this.openImposterClue();
		else if (card?.mode === 'scattergories') this.openScatterWrite();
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
		const realText = this.current?.realMeaning ?? '';
		const real = {
			id: randomUUID(),
			text: realText,
			authorId: null as string | null
		};
		this.votes = [real];
		const usedTexts = new Set<string>([normFrench(realText)].filter(Boolean));
		for (const [playerId, submission] of this.submissions) {
			const lie = submission.text?.trim();
			if (!lie) continue;
			const key = normFrench(lie);
			if (!key || usedTexts.has(key)) continue;
			usedTexts.add(key);
			this.votes.push({ id: randomUUID(), text: lie, authorId: playerId });
		}
		if (this.settings.bluffAssist) {
			const desiredVotes = Math.max(3, Math.min(4, this.locked.length + 1));
			if (this.votes.length < desiredVotes) {
				const decoyPool = [
					...this.cards
						.filter((card) => card.mode === 'bluff' && card.id !== this.current?.id)
						.map((card) => card.realMeaning ?? ''),
					...this.approvedPool
						.filter((card) => card.mode === 'bluff' && card.id !== this.current?.id)
						.map((card) => card.realMeaning ?? ''),
					...houseCards('bluff').map((card) => card.realMeaning ?? ''),
					...FALLBACK_BLUFF_DECOYS
				]
					.map((entry) => entry.trim())
					.filter(Boolean)
					.sort(() => Math.random() - 0.5);
				for (const decoy of decoyPool) {
					if (this.votes.length >= desiredVotes) break;
					const key = normFrench(decoy);
					if (!key || usedTexts.has(key)) continue;
					usedTexts.add(key);
					this.votes.push({ id: randomUUID(), text: decoy, authorId: HOUSE_DECOY_AUTHOR });
				}
			}
		}
		this.votes.sort(() => Math.random() - 0.5);
		this.phase = 'bluff-vote';
		this.startedAt = Date.now();
		this.limits = this.settings.voteSeconds * 1000;
		this.arm(this.limits);
		this.broadcast();
	}

	private pickNextImposter(): string | null {
		const eligible = this.locked.filter((id) => this.players.some((p) => p.id === id));
		if (eligible.length === 0) return null;
		this.imposterBag = this.imposterBag.filter((id) => eligible.includes(id));
		if (this.imposterBag.length === 0) {
			const fresh = [...eligible].sort(() => Math.random() - 0.5);
			if (fresh.length > 1 && fresh[fresh.length - 1] === this.imposterId) {
				[fresh[0], fresh[fresh.length - 1]] = [fresh[fresh.length - 1], fresh[0]];
			}
			this.imposterBag = fresh;
		}
		return this.imposterBag.pop() ?? eligible[0];
	}

	private openImposterClue(): void {
		const card = this.cards[this.index];
		if (!card) {
			this.finish();
			return;
		}
		this.current = card;
		this.phase = 'imposter-clue';
		this.clearStageTransient();
		this.submissions.clear();
		this.wagers.clear();
		this.lastPlayerResults.clear();
		this.votePicks.clear();
		this.imposterClues = [];
		this.imposterReveal = null;
		this.imposterId = this.pickNextImposter();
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
		this.limits = roundSecondsFor('imposter', this.settings) * 1000;
		this.arm(this.limits);
		this.ping('tick');
		this.broadcast();
	}

	private openImposterVote(): void {
		this.clearTimer();
		this.hostLine = null;
		this.pronunciation = null;
		const clues: ImposterClueItem[] = [];
		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			const sub = this.submissions.get(id);
			clues.push({
				playerId: player.id,
				name: player.name,
				avatar: player.avatar,
				avatarColor: player.avatarColor,
				avatarUrl: this.avatarUrlFor(player),
				clue: sub?.text?.trim() || '(no clue)'
			});
		}
		this.imposterClues = clues.sort(() => Math.random() - 0.5);
		this.phase = 'imposter-vote';
		this.startedAt = Date.now();
		this.limits = this.settings.voteSeconds * 1000;
		this.arm(this.limits);
		this.ping('tick');
		this.broadcast();
	}

	private revealImposter(): void {
		this.clearTimer();
		const card = this.current;
		if (!card || !this.imposterId) {
			this.finish();
			return;
		}
		const imposterPlayer = this.players.find((p) => p.id === this.imposterId);
		if (!imposterPlayer) {
			this.finish();
			return;
		}
		const mult = this.currentRoundMultiplier();
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		this.lastPlayerResults.clear();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}

		const votersBySuspect = new Map<string, RevealPlayerBadge[]>();
		for (const id of this.locked) {
			const voter = this.players.find((p) => p.id === id);
			const suspectId = this.votePicks.get(id);
			if (!voter || !suspectId) continue;
			const wagered = this.settings.allowWager && this.wagers.has(id);
			const list = votersBySuspect.get(suspectId) ?? [];
			list.push(this.playerBadge(voter, wagered));
			votersBySuspect.set(suspectId, list);
		}

		const imposterVoteCount = votersBySuspect.get(this.imposterId)?.length ?? 0;
		let maxOtherVotes = 0;
		for (const [suspectId, list] of votersBySuspect) {
			if (suspectId !== this.imposterId && list.length > maxOtherVotes) {
				maxOtherVotes = list.length;
			}
		}
		const caught = imposterVoteCount > 0 && imposterVoteCount > maxOtherVotes;

		const deltas: ScoreDelta[] = [];
		const outcomes = new Map<string, 'correct' | 'missed'>();
		let crewCount = 0;
		let crewRightCount = 0;

		for (const id of this.locked) {
			const player = this.players.find((item) => item.id === id);
			if (!player) continue;
			const wagered = this.settings.allowWager && this.wagers.has(id);
			player.lastWagered = wagered;
			const pick = this.votePicks.get(id);
			const pickedPlayer = pick ? this.players.find((p) => p.id === pick) : undefined;
			const isImp = id === this.imposterId;
			let hit = false;
			let baseEarned = 0;

			if (isImp) {
				hit = !caught;
				baseEarned = hit ? this.settings.imposterEscape : 0;
			} else {
				crewCount += 1;
				const spottedImposter = pick === this.imposterId;
				if (spottedImposter) {
					crewRightCount += 1;
					hit = true;
					baseEarned = caught
						? this.settings.imposterCatch
						: Math.round(this.settings.imposterCatch * 0.4);
				}
			}

			const staked = applyStakes({
				baseEarned,
				roundMultiplier: mult,
				wagered,
				hit,
				currentScore: player.gameScore
			});
			player.gameScore = staked.nextScore;
			player.score = Math.max(0, player.score + staked.delta);
			player.lastDelta = staked.delta;
			if (hit) {
				player.stats.correct += 1;
				if (wagered) player.stats.wagerWins += 1;
				outcomes.set(id, 'correct');
			} else {
				outcomes.set(id, 'missed');
				if (pick || isImp) player.stats.wrong += 1;
				else player.stats.timeouts += 1;
			}
			deltas.push({ playerId: id, delta: staked.delta });
			this.lastPlayerResults.set(id, {
				correct: hit,
				delta: staked.delta,
				submitted: isImp ? 'Imposter' : (pickedPlayer?.name ?? null),
				timedOut: !isImp && !pick,
				wagered
			});
		}

		this.recordHistory(card, outcomes);
		const suspects: ImposterSuspectBreakdown[] = this.imposterClues
			.map((entry) => {
				const p = this.players.find((item) => item.id === entry.playerId);
				if (!p) return null;
				return {
					player: this.playerBadge(p),
					clue: entry.clue,
					isImposter: p.id === this.imposterId,
					voters: votersBySuspect.get(p.id) ?? []
				};
			})
			.filter((item): item is ImposterSuspectBreakdown => Boolean(item))
			.sort((a, b) => {
				if (a.isImposter !== b.isImposter) return a.isImposter ? -1 : 1;
				return b.voters.length - a.voters.length;
			});

		this.imposterReveal = {
			imposter: this.playerBadge(imposterPlayer),
			caught,
			secretWord: card.frenchTarget,
			secretEnglish: card.englishPrompt,
			suspects
		};

		const newLeaderName = this.updateRanksAfterScore(prevRanks, prevLeader);
		this.stamp = caught ? 'CAUGHT' : 'CLEAN';
		if (newLeaderName) {
			this.triggerCelebration('lead-change', 'NEW LEADER', `${newLeaderName} takes #1!`);
		} else if (caught && crewCount >= 2 && crewRightCount === crewCount) {
			this.triggerCelebration('sweep', 'UNANIMOUS CATCH!', `${imposterPlayer.name} was exposed!`);
		}
		this.setHostLine(
			newLeaderName
				? this.host.leadChange(newLeaderName)
				: this.host.imposter({
						imposterName: imposterPlayer.name,
						caught,
						caughtCount: crewRightCount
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
			scores: deltas
		};
		this.phase = 'imposter-reveal';
		this.endsAt = null;
		this.paused = false;
		for (const player of this.players) player.reacted = false;
		this.scheduleAutoAdvance(AUTO_ADVANCE_BLUFF_MS);
		this.ping(caught ? 'win' : 'wrong');
		this.broadcast();
	}

	private scatterPromptCountFor(player: Player, totalPrompts: number): number {
		const effective = levelOf(this.settings, player.level);
		return effective === 'chill' ? Math.min(3, totalPrompts) : totalPrompts;
	}

	private openScatterWrite(): void {
		const card = this.cards[this.index];
		if (!card || !card.prompts || card.prompts.length === 0) {
			this.finish();
			return;
		}
		this.current = card;
		this.phase = 'scatter-write';
		this.clearStageTransient();
		this.submissions.clear();
		this.wagers.clear();
		this.lastPlayerResults.clear();
		this.scatterDrafts.clear();
		this.scatterVerdicts.clear();
		this.scatterCategories = [];
		this.scatterRoundDeltas.clear();
		this.scatterJudgeSeq += 1;
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
		}
		const letterPool =
			card.letters && card.letters.length > 0 ? card.letters : [...DEFAULT_SCATTER_LETTERS];
		let available = letterPool.filter((l) => !this.scatterUsedLetters.has(l));
		if (available.length === 0) {
			this.scatterUsedLetters.clear();
			available = letterPool;
		}
		this.scatterLetter = available[Math.floor(Math.random() * available.length)] ?? 'A';
		this.scatterUsedLetters.add(this.scatterLetter);
		this.note = `Round ${this.index + 1} / ${Math.min(this.settings.rounds, this.cards.length)}`;
		if (this.isFinalRoundNow()) {
			this.triggerCelebration('finale', 'FINAL ROUND · 2X POINTS', 'Every point counts double!');
			this.setHostLine(this.host.finale());
		}
		this.startedAt = Date.now();
		this.limits = roundSecondsFor('scattergories', this.settings) * 1000;
		this.arm(this.limits);
		this.ping('tick');
		this.broadcast();
	}

	private async judgeScatter(): Promise<void> {
		this.clearTimer();
		const card = this.current;
		if (!card || !card.prompts) {
			this.finish();
			return;
		}
		const seq = (this.scatterJudgeSeq += 1);
		this.phase = 'scatter-judging';
		this.endsAt = null;
		this.paused = false;
		this.broadcast();

		const prompts = card.prompts;
		const entries: { playerId: string; categoryIndex: number; raw: string }[] = [];
		for (const id of this.locked) {
			const player = this.players.find((p) => p.id === id);
			if (!player) continue;
			const answers = this.submissions.get(id)?.answers ?? this.scatterDrafts.get(id) ?? [];
			const maxPrompts = this.scatterPromptCountFor(player, prompts.length);
			for (let idx = 0; idx < maxPrompts; idx += 1) {
				entries.push({
					playerId: id,
					categoryIndex: idx,
					raw: answers[idx] ?? ''
				});
			}
		}

		const judged = await judgeScatterRound({
			letter: this.scatterLetter,
			prompts,
			entries,
			skipAi: !this.liveTimers
		});
		if (seq !== this.scatterJudgeSeq || this.phase !== 'scatter-judging') return;

		this.scatterVerdicts = judged.verdicts;
		this.scatterJudgedBy = judged.judgedBy;
		this.applyScatterScoring(false);
		this.phase = 'scatter-reveal';
		for (const player of this.players) player.reacted = false;
		this.scheduleAutoAdvance(AUTO_ADVANCE_BLUFF_MS);
		this.ping(this.players.some((p) => p.lastDelta > 0) ? 'win' : 'wrong');
		this.broadcast();
	}

	private applyScatterScoring(isOverride: boolean): void {
		const card = this.current;
		if (!card || !card.prompts) return;
		const mult = this.currentRoundMultiplier();
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		const prompts = card.prompts;

		const lockedPlayers = this.locked
			.map((id) => this.players.find((p) => p.id === id))
			.filter((p): p is Player => Boolean(p));

		const scored = scoreScatterCategories({
			prompts,
			players: lockedPlayers.map((p) => ({
				badge: this.playerBadge(p),
				promptCount: this.scatterPromptCountFor(p, prompts.length)
			})),
			verdicts: this.scatterVerdicts,
			uniquePoints: this.settings.scatterUnique,
			roundMultiplier: mult
		});

		this.scatterCategories = scored.categories;
		const deltas: ScoreDelta[] = [];
		let topName: string | undefined;
		let topPoints = 0;
		let anyScored = false;

		if (!isOverride) {
			this.lastPlayerResults.clear();
			for (const player of this.players) {
				player.lastDelta = 0;
				player.lastWagered = false;
				player.rankDelta = 0;
			}
		}

		for (const player of lockedPlayers) {
			const nextRoundPts = scored.pointsByPlayer.get(player.id) ?? 0;
			const prevRoundPts = isOverride ? (this.scatterRoundDeltas.get(player.id) ?? 0) : 0;
			const diff = nextRoundPts - prevRoundPts;
			this.scatterRoundDeltas.set(player.id, nextRoundPts);
			player.gameScore = Math.max(0, player.gameScore + diff);
			player.score = Math.max(0, player.score + diff);
			player.lastDelta = nextRoundPts;
			if (!isOverride) {
				if (nextRoundPts > 0) player.stats.correct += 1;
				else player.stats.wrong += 1;
			}
			deltas.push({ playerId: player.id, delta: nextRoundPts });
			const validHits = scored.validCountByPlayer.get(player.id) ?? 0;
			this.lastPlayerResults.set(player.id, {
				correct: nextRoundPts > 0,
				delta: nextRoundPts,
				submitted: `${validHits}/${this.scatterPromptCountFor(player, prompts.length)} valid`,
				timedOut: false
			});
			if (nextRoundPts > 0) anyScored = true;
			if (nextRoundPts > topPoints) {
				topPoints = nextRoundPts;
				topName = player.name;
			}
		}

		const newLeaderName = this.updateRanksAfterScore(prevRanks, prevLeader);
		this.stamp = anyScored ? 'CLEAN' : 'CAUGHT';
		if (!isOverride && newLeaderName) {
			this.triggerCelebration('lead-change', 'NEW LEADER', `${newLeaderName} takes #1!`);
		}
		if (!isOverride) {
			this.setHostLine(
				newLeaderName
					? this.host.leadChange(newLeaderName)
					: this.host.scattergories({
							topName,
							topPoints,
							duplicateCount: scored.duplicateCount,
							anyScored
						})
			);
		}
		this.reveal = {
			correctText: `${this.scatterLetter} · ${card.frenchTarget}`,
			scores: deltas
		};
	}

	private revealSolo(): void {
		this.clearTimer();
		this.clearLateRevealTimer();
		const card = this.current;
		if (!card) return;
		const mult = this.currentRoundMultiplier();
		const prevRanks = this.rankMap();
		const prevLeader = this.soleLeaderId();
		const underdogs = this.underdogSet();
		const deltas: ScoreDelta[] = [];
		const outcomes = new Map<string, 'correct' | 'missed'>();
		this.lastPlayerResults.clear();
		for (const player of this.players) {
			player.lastDelta = 0;
			player.lastWagered = false;
			player.rankDelta = 0;
			player.lastBonusTag = null;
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
		const phraseBuckets = new Map<string, OptionBreakdownItem>();
		const phraseCorrectKey = normFrench(card.frenchTarget) || card.frenchTarget;
		if (card.mode === 'phrase') {
			phraseBuckets.set(phraseCorrectKey, {
				text: card.frenchTarget,
				correct: true,
				pickers: []
			});
		}
		const phraseTimedOut: RevealPlayerBadge[] = [];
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
					currentScore: player.gameScore
				});
				player.gameScore = staked.nextScore;
				player.score = Math.max(0, player.score + staked.delta);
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
				if (card.mode === 'phrase') {
					phraseTimedOut.push(this.playerBadge(player, wagered));
				}
				continue;
			}
			const submittedText = this.submissionText(player.id, submission);
			if (card.mode === 'eclair' && submittedText) {
				const bucket = eclairBuckets.get(submittedText);
				if (bucket) bucket.pickers.push(this.playerBadge(player, wagered));
			}
			if (!this.submissionCorrect(player.id, submission)) {
				if (card.mode === 'phrase' && submittedText) {
					const key = normFrench(submittedText) || submittedText;
					const existing = phraseBuckets.get(key) ?? {
						text: submittedText,
						correct: false,
						pickers: []
					};
					existing.pickers.push(this.playerBadge(player, wagered));
					phraseBuckets.set(key, existing);
				}
				player.streak = 0;
				player.stats.wrong += 1;
				outcomes.set(id, 'missed');
				const staked = applyStakes({
					baseEarned: 0,
					roundMultiplier: mult,
					wagered,
					hit: false,
					currentScore: player.gameScore
				});
				player.gameScore = staked.nextScore;
				player.score = Math.max(0, player.score + staked.delta);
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
			if (card.mode === 'phrase') {
				phraseBuckets.get(phraseCorrectKey)?.pickers.push(this.playerBadge(player, wagered));
			}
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
			let basePoints = scoredPoints(raw, player.streak, this.settings.streaks);
			const effectiveLevel = levelOf(this.settings, player.level);
			if (this.settings.spicyBonus && effectiveLevel === 'spicy') {
				basePoints = Math.round(basePoints * SPICY_BONUS_MULTIPLIER);
				player.lastBonusTag = 'SPICY +25%';
			}
			if (underdogs.has(id)) {
				basePoints += COMEBACK_BONUS;
				player.lastBonusTag = `COMEBACK +${COMEBACK_BONUS}`;
			}
			const staked = applyStakes({
				baseEarned: basePoints,
				roundMultiplier: mult,
				wagered,
				hit: true,
				currentScore: player.gameScore
			});
			player.gameScore = staked.nextScore;
			player.score = Math.max(0, player.score + staked.delta);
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
		let optionBreakdown: OptionBreakdownItem[] | undefined;
		if (card.mode === 'eclair') {
			optionBreakdown = [...eclairBuckets.values()];
		} else if (card.mode === 'phrase') {
			const entries = [...phraseBuckets.values()].sort((a, b) => {
				if (a.correct !== b.correct) return a.correct ? -1 : 1;
				return b.pickers.length - a.pickers.length;
			});
			if (phraseTimedOut.length > 0) {
				entries.push({
					text: 'No answer (timed out)',
					correct: false,
					pickers: phraseTimedOut
				});
			}
			optionBreakdown = entries;
		}
		this.reveal = {
			correctText: card.frenchTarget,
			scores: deltas,
			fastest,
			optionBreakdown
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
			if (chosen?.authorId && chosen.authorId !== HOUSE_DECOY_AUTHOR && chosen.authorId !== id) {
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
				currentScore: player.gameScore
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
			const rawDelta = truthStaked.delta + foolPoints;
			const nextGameScore = Math.max(0, player.gameScore + rawDelta);
			const appliedDelta = nextGameScore - player.gameScore;
			player.gameScore = nextGameScore;
			player.score = Math.max(0, player.score + appliedDelta);
			player.lastDelta = appliedDelta;
			deltas.push({ playerId: id, delta: appliedDelta });
			this.lastPlayerResults.set(id, {
				correct: foundTruth,
				delta: appliedDelta,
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
				const authorPlayer =
					vote.authorId && vote.authorId !== HOUSE_DECOY_AUTHOR
						? this.players.find((item) => item.id === vote.authorId)
						: undefined;
				const pickers = votersByVoteId.get(vote.id) ?? [];
				const pointsEarned = isTruth
					? this.settings.bluffTruth * mult
					: authorPlayer
						? pickers.length * this.settings.bluffFool * mult
						: 0;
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
			player.gameScore += points;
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
			player.gameScore -= this.settings.tabooPenalty;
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
		this.scatterJudgeSeq += 1;
		this.writing = false;
		this.phase = 'results';
		this.finishedAt = Date.now();
		this.endsAt = null;
		this.paused = false;
		this.cast = null;
		this.current = null;
		this.titles = assignTitles(
			this.players.map((player) => ({ id: player.id, stats: player.stats }))
		);
		for (const title of this.titles) {
			const player = this.players.find((item) => item.id === title.playerId);
			if (player) {
				player.title = title.title;
				player.statLine = superlativeFor(player.stats, player.level);
			}
		}
		const ranked = [...this.players].sort((a, b) => b.gameScore - a.gameScore || b.score - a.score);
		const top = ranked[0];
		const second = ranked[1];
		const tied = Boolean(top && second && top.gameScore === second.gameScore && top.gameScore > 0);
		const closeFinish = Boolean(
			top && second && top.gameScore > second.gameScore && top.gameScore - second.gameScore <= 500
		);
		if (top) {
			this.triggerCelebration(
				'podium',
				top.gameScore > 0
					? tied
						? 'DEAD HEAT!'
						: `${top.name.toUpperCase()} WINS!`
					: 'FINAL PODIUM!',
				top.gameScore > 0 ? `${top.gameScore} pts` : 'Ready for a rematch?'
			);
		}
		this.setHostLine(
			this.host.results({
				winnerName: top && top.gameScore > 0 ? top.name : undefined,
				tied,
				closeFinish,
				solo: this.players.length <= 1
			})
		);
		this.ping('fanfare');
		this.broadcast();
	}

	private expire(opts: { immediate?: boolean } = {}): void {
		if (this.paused) return;
		if (this.phase === 'question') {
			// Give in-flight "Lock it" requests a short window after the clock hits 0.
			// Without this, a correct lock can land in reveal and be silently dropped,
			// then a stale draft (or timeout) grades the player wrong.
			if (opts.immediate || !this.liveTimers) {
				this.revealSolo();
				return;
			}
			if (this.lateRevealTimer) return;
			this.clearTimer();
			this.endsAt = Date.now();
			this.broadcast();
			this.lateRevealTimer = setTimeout(() => {
				this.lateRevealTimer = null;
				if (this.phase === 'question') this.revealSolo();
			}, GameRoom.LATE_ANSWER_GRACE_MS);
			return;
		}
		if (this.phase === 'bluff-write') this.openVote();
		else if (this.phase === 'bluff-vote') this.revealBluff();
		else if (this.phase === 'imposter-clue') this.openImposterVote();
		else if (this.phase === 'imposter-vote') this.revealImposter();
		else if (this.phase === 'scatter-write') void this.judgeScatter();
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

	private clearLateRevealTimer(): void {
		if (this.lateRevealTimer) clearTimeout(this.lateRevealTimer);
		this.lateRevealTimer = null;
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

	private activeScoreOf(player: { score: number; gameScore: number }): number {
		return this.phase === 'lobby' ? player.score : player.gameScore;
	}

	private sharedSnapshotState(): {
		players: PublicPlayer[];
		leaderId: string | null;
		startBlock: string | null;
	} {
		const players = this.publicPlayers();
		let topPlayer: PublicPlayer | null = null;
		for (const player of players) {
			const val = this.activeScoreOf(player);
			const topVal = topPlayer ? this.activeScoreOf(topPlayer) : -Infinity;
			if (!topPlayer || val > topVal || (val === topVal && player.score > topPlayer.score)) {
				topPlayer = player;
			}
		}
		return {
			players,
			leaderId: topPlayer && this.activeScoreOf(topPlayer) > 0 ? topPlayer.id : null,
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
		const playingImposter =
			this.phase === 'imposter-clue' ||
			this.phase === 'imposter-vote' ||
			this.phase === 'imposter-reveal';
		const revealingPhase = this.isRevealPhase();
		const isFinalRound = this.isFinalRoundNow();
		const autoAdvancePaused = Boolean(
			this.settings.autoAdvance && revealingPhase && (this.paused || this.pronounceHolders.size > 0)
		);
		const youRole = playingTaboo
			? role
			: playingImposter && playerId
				? playerId === this.imposterId
					? 'imposter'
					: 'crew'
				: 'player';
		return {
			code: this.code,
			revision: this.revision,
			serverNow: Date.now(),
			phase: this.phase,
			viewer: kind,
			you: playerId ? { id: playerId, role: youRole } : null,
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
			hostSpeak:
				kind === 'tv' ||
				(kind === 'player' &&
					(revealingPhase || this.phase === 'results' || this.phase === 'intro'))
					? this.hostSpeak
					: null,
			hostSpeakNonce: this.hostSpeakNonce,
			stamp: revealingPhase || this.phase === 'taboo' ? this.stamp : null,
			celebration:
				this.phase !== 'lobby' && this.phase !== 'writing' && this.phase !== 'intro'
					? this.celebration
					: null,
			speak: kind === 'tv' || (kind === 'player' && revealingPhase) ? this.speak : null,
			speakRate: this.speakRate,
			speakNonce: this.speakNonce,
			sfx: kind === 'tv' || kind === 'player' ? this.sfx : null,
			sfxNonce: this.sfxNonce,
			note: this.note,
			pronunciation: revealingPhase ? this.pronunciation : null,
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
			imposter: this.imposterPayload(kind, playerId),
			scatter: this.scatterPayload(kind, playerId),
			reactions: revealingPhase
				? this.reactions.map(({ id, playerId: pid, emoji, label, english }) => ({
						id,
						playerId: pid,
						emoji,
						label,
						english
					}))
				: this.phase === 'lobby' || this.phase === 'intro' || this.phase === 'results'
					? this.reactions
							.filter((r) => !r.at || Date.now() - r.at < 8_000)
							.map(({ id, playerId: pid, emoji, label, english }) => ({
								id,
								playerId: pid,
								emoji,
								label,
								english
							}))
					: [],
			titles: this.titles,
			recap: kind === 'player' ? this.recapForPlayer(playerId) : null,
			reveal:
				revealingPhase && this.reveal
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

	private isRevealPhase(): boolean {
		return (
			this.phase === 'reveal' ||
			this.phase === 'bluff-reveal' ||
			this.phase === 'imposter-reveal' ||
			this.phase === 'scatter-reveal'
		);
	}

	private imposterPayload(kind: 'tv' | 'player' | 'host', playerId?: string): ImposterView | null {
		if (
			this.phase !== 'imposter-clue' &&
			this.phase !== 'imposter-vote' &&
			this.phase !== 'imposter-reveal'
		) {
			return null;
		}
		const card = this.current;
		if (!card) return null;
		const isImp = Boolean(playerId && playerId === this.imposterId);
		const clues = this.phase === 'imposter-clue' ? [] : this.imposterClues;
		if (this.phase === 'imposter-reveal') {
			return {
				isImposter: isImp,
				secretWord: card.frenchTarget,
				secretEnglish: card.englishPrompt,
				clues,
				reveal: this.imposterReveal
			};
		}
		if (kind !== 'player' || !playerId) {
			return { isImposter: false, clues };
		}
		if (isImp) {
			const player = this.players.find((item) => item.id === playerId);
			const effectiveLevel = player ? levelOf(this.settings, player.level) : 'chill';
			const hint =
				effectiveLevel === 'chill'
					? (card.imposterHint ?? categoryLabel(card.category))
					: categoryLabel(card.category);
			return { isImposter: true, hint, clues };
		}
		return {
			isImposter: false,
			secretWord: card.frenchTarget,
			secretEnglish: card.englishPrompt,
			clues
		};
	}

	private scatterPayload(kind: 'tv' | 'player' | 'host', playerId?: string): ScatterView | null {
		if (
			this.phase !== 'scatter-write' &&
			this.phase !== 'scatter-judging' &&
			this.phase !== 'scatter-reveal'
		) {
			return null;
		}
		const card = this.current;
		if (!card || !card.prompts) return null;
		const player = playerId ? this.players.find((item) => item.id === playerId) : undefined;
		const yourPromptCount =
			kind === 'player' && player
				? this.scatterPromptCountFor(player, card.prompts.length)
				: card.prompts.length;
		return {
			letter: this.scatterLetter,
			themeFrench: card.frenchTarget,
			themeEnglish: card.englishPrompt,
			prompts: card.prompts,
			yourPromptCount,
			judging: this.phase === 'scatter-judging',
			...(this.phase === 'scatter-reveal'
				? {
						judgedBy: this.scatterJudgedBy,
						categories: this.scatterCategories
					}
				: {})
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
		const sorted = [...this.players].sort(
			(a, b) => this.activeScoreOf(b) - this.activeScoreOf(a) || b.score - a.score
		);
		const map = new Map<string, number>();
		sorted.forEach((player, idx) => {
			map.set(player.id, idx + 1);
		});
		return map;
	}

	private soleLeaderId(): string | null {
		if (this.players.length === 0) return null;
		const sorted = [...this.players].sort(
			(a, b) => this.activeScoreOf(b) - this.activeScoreOf(a) || b.score - a.score
		);
		const top = sorted[0];
		const second = sorted[1];
		if (!top || this.activeScoreOf(top) <= 0) return null;
		if (second && this.activeScoreOf(second) === this.activeScoreOf(top)) return null;
		return top.id;
	}

	private underdogSet(): Set<string> {
		const set = new Set<string>();
		if (this.players.length < 3 || this.index < 1) return set;
		const sorted = [...this.players].sort((a, b) => b.gameScore - a.gameScore);
		const topScore = sorted[0]?.gameScore ?? 0;
		const cutoff = Math.ceil(sorted.length / 2);
		for (let idx = cutoff; idx < sorted.length; idx += 1) {
			const p = sorted[idx];
			if (topScore - p.gameScore >= 500) set.add(p.id);
		}
		return set;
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
			if (player.rankDelta > 0 && after && !player.lastBonusTag) {
				const passed = this.players.find(
					(other) =>
						other.id !== player.id &&
						(prevRanks.get(other.id) ?? 99) < (before ?? 99) &&
						(nextRanks.get(other.id) ?? 0) > after
				);
				if (passed) {
					player.lastBonusTag = `PASSED ${passed.name.toUpperCase()}`;
				}
			}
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
			this.phase === 'question' ||
			this.phase === 'bluff-write' ||
			this.phase === 'bluff-vote' ||
			this.phase === 'imposter-clue' ||
			this.phase === 'imposter-vote' ||
			this.phase === 'scatter-write';
		return this.players.map((player) => ({
			id: player.id,
			name: player.name,
			avatar: player.avatar,
			avatarColor: player.avatarColor,
			avatarUrl: this.avatarUrlFor(player),
			level: player.level,
			team: player.team,
			score: player.score,
			gameScore: player.gameScore,
			lastDelta: player.lastDelta,
			lastWagered: player.lastWagered,
			rankDelta: player.rankDelta,
			connected: player.connections > 0 || now - player.lastSeenAt < 35_000,
			title: player.title,
			rankTitle: frenchRankFor(player.score).title,
			statLine: this.phase === 'results' ? player.statLine : null,
			lastBonusTag: this.isRevealPhase() ? player.lastBonusTag : null,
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
			this.phase === 'bluff-reveal' ||
			this.phase === 'imposter-clue' ||
			this.phase === 'imposter-vote' ||
			this.phase === 'imposter-reveal' ||
			this.phase === 'scatter-write' ||
			this.phase === 'scatter-judging' ||
			this.phase === 'scatter-reveal';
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
			player.lastBonusTag = null;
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
		if (!this.isRevealPhase()) return;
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
			if (this.isRevealPhase()) {
				this.next();
			}
		}, ms);
	}

	private mixModes(): Mode[] {
		const count = Math.max(this.locked.length, this.players.length);
		return count >= 2 ? ['eclair', 'phrase', 'bluff'] : ['eclair', 'phrase'];
	}

	private mixModeCounts(order: Mode[], total: number): Record<Mode, number> {
		const counts: Record<Mode, number> = {
			eclair: 0,
			phrase: 0,
			bluff: 0,
			taboo: 0,
			imposter: 0,
			scattergories: 0
		};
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
			taboo: [],
			imposter: [],
			scattergories: []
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
