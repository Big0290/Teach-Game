export type Mode = 'eclair' | 'phrase' | 'bluff' | 'taboo' | 'imposter' | 'scattergories';

export type GameMode = Mode | 'mix';

export type Level = 'chill' | 'spicy';

export type Category = string;

export type CategoryInfo = {
	slug: string;
	label: string;
	builtIn?: boolean;
	cardCount?: number;
};

export type Team = 'a' | 'b';

export type Phase =
	| 'lobby'
	| 'writing'
	| 'intro'
	| 'question'
	| 'reveal'
	| 'bluff-write'
	| 'bluff-vote'
	| 'bluff-reveal'
	| 'taboo'
	| 'imposter-clue'
	| 'imposter-vote'
	| 'imposter-reveal'
	| 'scatter-write'
	| 'scatter-judging'
	| 'scatter-reveal'
	| 'results';

export type RulesBriefing = {
	mode: GameMode;
	title: string;
	tagline: string;
	steps: { title: string; detail: string }[];
	scoring: string;
	phoneTip: string;
	spokenScript: string;
};

export type Stamp = 'CLEAN' | 'CAUGHT' | 'BUZZ';

export type Sfx =
	| 'tick'
	| 'wrong'
	| 'win'
	| 'buzz'
	| 'fanfare'
	| 'streak'
	| 'lock'
	| 'urgent'
	| 'react-fire'
	| 'react-skull'
	| 'react-clap'
	| 'react-eyeroll';

export type MusicTrack = 'lobby' | 'round' | 'results';

export type Choice = {
	id: string;
	text: string;
	correct: boolean;
};

export type Card = {
	id: string;
	mode: Mode;
	category: Category;
	difficulty: 1 | 2 | 3;
	englishPrompt: string;
	frenchTarget: string;
	pronunciationNote?: string;
	choices?: Choice[];
	tiles?: string[];
	distractors?: string[];
	realMeaning?: string;
	forbidden?: string[];
	imposterHint?: string;
	prompts?: string[];
	letters?: string[];
};

export type PublicDeck = {
	id: number;
	name: string;
	description: string;
	counts: Record<Mode, number>;
};

export type GameSettings = {
	mode: GameMode;
	deckId: number | null;
	rounds: number;
	seconds: number;
	voteSeconds: number;
	tabooLayout: 'couch' | 'forehead';
	clueLanguage: 'franglais' | 'french';
	basePoints: number;
	speedBonus: boolean;
	spicyBonus: boolean;
	speedFloor: number;
	streaks: boolean;
	bluffTruth: number;
	bluffFool: number;
	tabooWord: number;
	tabooPenalty: number;
	imposterCatch: number;
	imposterEscape: number;
	scatterUnique: number;
	finalDouble: boolean;
	allowWager: boolean;
	bluffAssist: boolean;
	autoAdvance: boolean;
	handicap: 'player' | Level;
	categories: Category[];
	voice: 'fr-CA' | 'fr-FR' | 'off';
	sound: boolean;
	music: boolean;
	hostVoice: boolean;
	sfxVolume: number;
	musicVolume: number;
	voiceVolume: number;
	showRules: boolean;
	pronunciation: boolean;
	ai: boolean;
};

export type PublicPlayer = {
	id: string;
	name: string;
	avatar: string;
	avatarColor: string;
	avatarUrl: string | null;
	level: Level;
	team: Team | null;
	score: number;
	gameScore: number;
	lastDelta: number;
	lastWagered: boolean;
	rankDelta: number;
	connected: boolean;
	title: string | null;
	rankTitle?: string;
	statLine?: string | null;
	lastBonusTag?: string | null;
	streak: number;
	lockedIn: boolean;
};

export type PublicChoice = { id: string; text: string };

export type ScoreDelta = { playerId: string; delta: number };

export type RevealPlayerBadge = {
	playerId: string;
	name: string;
	avatar: string;
	avatarColor: string;
	avatarUrl: string | null;
	wagered?: boolean;
};

export type OptionBreakdownItem = {
	text: string;
	correct: boolean;
	pickers: RevealPlayerBadge[];
};

export type BluffBreakdownItem = {
	id: string;
	text: string;
	isTruth: boolean;
	author: RevealPlayerBadge | null;
	fooled: RevealPlayerBadge[];
	pointsEarned: number;
};

export type CelebrationKind = 'streak' | 'lead-change' | 'sweep' | 'finale' | 'podium';

export type CelebrationEvent = {
	nonce: number;
	kind: CelebrationKind;
	headline: string;
	subline?: string;
};

export type CutsceneKind = 'showtime' | 'round-intro' | CelebrationKind;

export type CutscenePayload = {
	nonce: number;
	kind: CutsceneKind;
	headline: string;
	subline?: string;
	kicker?: string;
	durationMs?: number;
	featuredPlayer?: PublicPlayer | null;
	castPlayers?: PublicPlayer[];
};

export type RecapItem = {
	id: string;
	mode: Mode;
	frenchTarget: string;
	englishPrompt: string;
	pronunciationNote?: string;
	missed: boolean;
};

export type PronunciationWord = {
	word: string;
	hit: boolean;
};

export type PronunciationAttempt = {
	playerId: string;
	playerName: string;
	avatar: string;
	avatarColor: string;
	avatarUrl: string | null;
	scorePct: number;
	passed: boolean;
	bonus: number;
	transcript: string;
	words: PronunciationWord[];
};

export type TabooView = {
	lookAway: boolean;
	french?: string;
	english?: string;
	forbidden?: string[];
	canGot: boolean;
	canPass: boolean;
	canBuzz: boolean;
	rule: string;
	seatLabel: string;
};

export type ImposterClueItem = {
	playerId: string;
	name: string;
	avatar: string;
	avatarColor: string;
	avatarUrl: string | null;
	clue: string;
};

export type ImposterSuspectBreakdown = {
	player: RevealPlayerBadge;
	clue: string;
	isImposter: boolean;
	voters: RevealPlayerBadge[];
};

export type ImposterView = {
	isImposter: boolean;
	secretWord?: string;
	secretEnglish?: string;
	hint?: string;
	clues: ImposterClueItem[];
	reveal?: {
		imposter: RevealPlayerBadge;
		caught: boolean;
		secretWord: string;
		secretEnglish: string;
		suspects: ImposterSuspectBreakdown[];
	} | null;
};

export type ScatterAnswerStatus = 'unique' | 'duplicate' | 'invalid' | 'empty';

export type ScatterAnswerItem = {
	playerId: string;
	playerName: string;
	avatar: string;
	avatarColor: string;
	avatarUrl: string | null;
	raw: string;
	status: ScatterAnswerStatus;
	reason?: string;
	correction?: string;
	points: number;
	valid: boolean;
};

export type ScatterCategoryResult = {
	index: number;
	prompt: string;
	answers: ScatterAnswerItem[];
};

export type ScatterView = {
	letter: string;
	themeFrench: string;
	themeEnglish: string;
	prompts: string[];
	yourPromptCount: number;
	judging: boolean;
	judgedBy?: 'ai' | 'fallback' | 'host';
	categories?: ScatterCategoryResult[];
};

export type Snapshot = {
	code: string;
	revision?: number;
	serverNow?: number;
	phase: Phase;
	viewer: 'tv' | 'player' | 'host';
	you: {
		id: string;
		role: 'guesser' | 'clue' | 'referee' | 'bench' | 'imposter' | 'crew' | 'player';
	} | null;
	players: PublicPlayer[];
	leaderId: string | null;
	poster: GameMode | null;
	mode: GameMode;
	roundMode: Mode;
	round: number;
	rounds: number;
	roundMultiplier: 1 | 2;
	isFinalRound: boolean;
	endsAt: number | null;
	autoAdvanceAt: number | null;
	autoAdvancePaused: boolean;
	paused: boolean;
	hostLine: string | null;
	hostSpeak: string | null;
	hostSpeakNonce: number;
	stamp: Stamp | null;
	celebration: CelebrationEvent | null;
	speak: string | null;
	speakRate: 1 | 0.75;
	speakNonce: number;
	sfx: Sfx | null;
	sfxNonce: number;
	note: string | null;
	pronunciation: string | null;
	pronounceTarget: string | null;
	pronounceDone: boolean;
	pronunciations: PronunciationAttempt[];
	startBlock: string | null;
	writing: boolean;
	rules: RulesBriefing | null;
	deckNote: string | null;
	voice: GameSettings['voice'];
	prompt: string | null;
	choices: PublicChoice[] | null;
	tiles: PublicChoice[] | null;
	votes: PublicChoice[] | null;
	taboo: TabooView | null;
	imposter: ImposterView | null;
	scatter: ScatterView | null;
	reactions: {
		id: string;
		playerId: string;
		emoji: string;
		label?: string;
		english?: string;
	}[];
	titles: { playerId: string; title: string }[] | null;
	recap: RecapItem[] | null;
	reveal: {
		correctText: string;
		scores: ScoreDelta[];
		fastest?: {
			playerId: string;
			playerName: string;
			avatar: string;
			avatarColor: string;
			avatarUrl: string | null;
			ms: number;
		} | null;
		optionBreakdown?: OptionBreakdownItem[];
		bluffBreakdown?: BluffBreakdownItem[];
		yourResult?: {
			correct: boolean;
			delta: number;
			submitted: string | null;
			timedOut: boolean;
			wagered?: boolean;
		};
	} | null;
	settings: GameSettings | null;
	pairCode: string | null;
	claimed: boolean;
	cast: { guesserId: string; clueIds: string[]; refereeId: string } | null;
};

export const AVATARS = [
	'🦊',
	'🐻',
	'🦉',
	'🦝',
	'🦫',
	'🫎',
	'🐙',
	'🐸',
	'🦁',
	'🐯',
	'🐼',
	'🐧',
	'🦄',
	'🦖',
	'🤖',
	'👻'
] as const;

export const AVATAR_COLORS = [
	'#dff25a',
	'#ff4d1c',
	'#ffc14d',
	'#38bdf8',
	'#c084fc',
	'#fb7185',
	'#34d399',
	'#60a5fa'
] as const;

export const REACTIONS = ['🔥', '💀', '👏', '🙄'] as const;

export type FrenchReactionSticker = {
	id: string;
	emoji: string;
	french: string;
	english: string;
};

export const FRENCH_REACTIONS: readonly FrenchReactionSticker[] = [
	{ id: 'malade', emoji: '🔥', french: 'MALADE!', english: 'Awesome' },
	{ id: 'mort', emoji: '💀', french: 'J’SUIS MORT', english: 'I’m dead' },
	{ id: 'quoi', emoji: '🤯', french: 'QUOI?!', english: 'What?!' },
	{ id: 'propre', emoji: '👏', french: 'PROPRE!', english: 'So clean' },
	{ id: 'arnaque', emoji: '😤', french: 'ARNAQUE!', english: 'Rigged!' },
	{ id: 'tropbon', emoji: '🫶', french: 'TROP BON', english: 'Too good' }
] as const;
