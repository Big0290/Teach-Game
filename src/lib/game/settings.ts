import type { Category, CategoryInfo, GameMode, GameSettings, Level, Mode } from './types';

export const CATEGORY_CATALOG: readonly CategoryInfo[] = [
	{ slug: 'plans', label: 'Plans & Hangouts', builtIn: true },
	{ slug: 'food', label: 'Food & Cafés', builtIn: true },
	{ slug: 'school', label: 'School & Work', builtIn: true },
	{ slug: 'out', label: 'Going Out', builtIn: true },
	{ slug: 'idioms', label: 'Idioms & Slang', builtIn: true },
	{ slug: 'travel', label: 'Travel & Transit', builtIn: true },
	{ slug: 'winter', label: 'Winter & Weather', builtIn: true },
	{ slug: 'sports', label: 'Sports & Hockey', builtIn: true },
	{ slug: 'tech', label: 'Tech & Gaming', builtIn: true },
	{ slug: 'family', label: 'Home & Family', builtIn: true },
	{ slug: 'emotions', label: 'Feelings & Reactions', builtIn: true },
	{ slug: 'culture', label: 'Québec Culture', builtIn: true }
];

export const CATEGORIES: Category[] = CATEGORY_CATALOG.map((item) => item.slug);

const MODES: Mode[] = ['eclair', 'phrase', 'bluff', 'taboo', 'imposter', 'scattergories'];
const GAME_MODES: GameMode[] = [
	'eclair',
	'phrase',
	'bluff',
	'taboo',
	'imposter',
	'scattergories',
	'mix'
];
const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function isMode(value: unknown): value is Mode {
	return typeof value === 'string' && MODES.includes(value as Mode);
}

export function isGameMode(value: unknown): value is GameMode {
	return typeof value === 'string' && GAME_MODES.includes(value as GameMode);
}

export function isLevel(value: unknown): value is Level {
	return value === 'chill' || value === 'spicy';
}

export function normalizeCategorySlug(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 32);
}

export function isCategory(value: unknown): value is Category {
	return typeof value === 'string' && CATEGORY_SLUG_RE.test(value);
}

export function categoryLabel(
	slug: string,
	catalog: readonly { slug: string; label: string }[] = CATEGORY_CATALOG
): string {
	const found = catalog.find((item) => item.slug === slug);
	if (found) return found.label;
	return slug
		.split(/[-_]+/)
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}

function clamp(value: number, min: number, max: number): number {
	if (!Number.isFinite(value)) return min;
	return Math.min(max, Math.max(min, Math.round(value)));
}

export function defaultRounds(mode: GameMode): number {
	if (mode === 'mix') return 6;
	if (mode === 'phrase') return 3;
	if (mode === 'bluff') return 2;
	if (mode === 'taboo') return 4;
	if (mode === 'imposter') return 3;
	if (mode === 'scattergories') return 3;
	return 5;
}

export function defaultSeconds(mode: GameMode): number {
	if (mode === 'mix') return 20;
	if (mode === 'phrase') return 30;
	if (mode === 'bluff') return 45;
	if (mode === 'taboo') return 60;
	if (mode === 'imposter') return 35;
	if (mode === 'scattergories') return 60;
	return 15;
}

export function roundSecondsFor(cardMode: Mode, settings: GameSettings): number {
	if (settings.mode !== 'mix') return settings.seconds;
	if (cardMode === 'phrase') return Math.max(settings.seconds, 30);
	if (cardMode === 'bluff') return Math.max(settings.seconds, 45);
	if (cardMode === 'taboo') return Math.max(settings.seconds, 60);
	if (cardMode === 'imposter') return Math.max(settings.seconds, 35);
	if (cardMode === 'scattergories') return Math.max(settings.seconds, 60);
	return Math.max(10, Math.min(settings.seconds, 25));
}

export function defaultSettings(mode: GameMode = 'eclair'): GameSettings {
	return {
		mode,
		deckId: null,
		rounds: defaultRounds(mode),
		seconds: defaultSeconds(mode),
		voteSeconds: 20,
		tabooLayout: 'couch',
		clueLanguage: 'franglais',
		basePoints: 1000,
		speedBonus: true,
		spicyBonus: true,
		speedFloor: 100,
		streaks: true,
		bluffTruth: 1000,
		bluffFool: 500,
		tabooWord: 500,
		tabooPenalty: 500,
		imposterCatch: 1000,
		imposterEscape: 1500,
		scatterUnique: 300,
		finalDouble: true,
		allowWager: true,
		bluffAssist: true,
		autoAdvance: true,
		handicap: 'player',
		categories: [],
		voice: 'fr-CA',
		sound: true,
		music: true,
		hostVoice: true,
		sfxVolume: 80,
		musicVolume: 35,
		voiceVolume: 100,
		showRules: true,
		pronunciation: true,
		ai: false
	};
}

export function clampSettings(input: Partial<GameSettings> | undefined): GameSettings {
	const mode = isGameMode(input?.mode) ? input.mode : 'eclair';
	const base = defaultSettings(mode);
	const categories = Array.isArray(input?.categories)
		? [...new Set(input.categories.filter(isCategory))]
		: base.categories;
	const rawDeck = input?.deckId;
	const deckId =
		typeof rawDeck === 'number' && Number.isSafeInteger(rawDeck) && rawDeck > 0 ? rawDeck : null;
	return {
		mode,
		deckId,
		rounds: clamp(input?.rounds ?? base.rounds, 1, 12),
		seconds: clamp(input?.seconds ?? base.seconds, 5, 90),
		voteSeconds: clamp(input?.voteSeconds ?? base.voteSeconds, 5, 90),
		tabooLayout: input?.tabooLayout === 'forehead' ? 'forehead' : 'couch',
		clueLanguage: input?.clueLanguage === 'french' ? 'french' : 'franglais',
		basePoints: clamp(input?.basePoints ?? base.basePoints, 0, 10000),
		speedBonus: input?.speedBonus ?? base.speedBonus,
		spicyBonus: input?.spicyBonus ?? base.spicyBonus,
		speedFloor: clamp(input?.speedFloor ?? base.speedFloor, 0, 10000),
		streaks: input?.streaks ?? base.streaks,
		bluffTruth: clamp(input?.bluffTruth ?? base.bluffTruth, 0, 10000),
		bluffFool: clamp(input?.bluffFool ?? base.bluffFool, 0, 10000),
		tabooWord: clamp(input?.tabooWord ?? base.tabooWord, 0, 10000),
		tabooPenalty: clamp(input?.tabooPenalty ?? base.tabooPenalty, 0, 10000),
		imposterCatch: clamp(input?.imposterCatch ?? base.imposterCatch, 0, 10000),
		imposterEscape: clamp(input?.imposterEscape ?? base.imposterEscape, 0, 10000),
		scatterUnique: clamp(input?.scatterUnique ?? base.scatterUnique, 0, 10000),
		finalDouble: input?.finalDouble ?? base.finalDouble,
		allowWager: input?.allowWager ?? base.allowWager,
		bluffAssist: input?.bluffAssist ?? base.bluffAssist,
		autoAdvance: input?.autoAdvance ?? base.autoAdvance,
		handicap:
			input?.handicap === 'chill' || input?.handicap === 'spicy' ? input.handicap : 'player',
		categories,
		voice: input?.voice === 'fr-FR' || input?.voice === 'off' ? input.voice : 'fr-CA',
		sound: input?.sound ?? base.sound,
		music: input?.music ?? base.music,
		hostVoice: input?.hostVoice ?? base.hostVoice,
		sfxVolume: clamp(input?.sfxVolume ?? base.sfxVolume, 0, 100),
		musicVolume: clamp(input?.musicVolume ?? base.musicVolume, 0, 100),
		voiceVolume: clamp(input?.voiceVolume ?? base.voiceVolume, 0, 100),
		showRules: input?.showRules ?? base.showRules,
		pronunciation: input?.pronunciation ?? base.pronunciation,
		ai: input?.ai ?? base.ai
	};
}

export function levelFor(playerLevel: Level, settings: GameSettings): Level {
	if (settings.handicap === 'chill' || settings.handicap === 'spicy') return settings.handicap;
	return playerLevel;
}
