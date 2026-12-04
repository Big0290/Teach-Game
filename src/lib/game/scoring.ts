export const WAGER_PENALTY = 500;

export function speedPoints(
	base: number,
	floor: number,
	elapsedMs: number,
	limitMs: number,
	enabled: boolean
): number {
	if (!enabled) return base;
	const limit = Math.max(1, limitMs);
	const remaining = Math.max(0, limit - elapsedMs);
	return Math.max(floor, Math.round(base * (remaining / limit)));
}

export function streakMultiplier(streak: number, enabled: boolean): number {
	if (!enabled || streak <= 1) return 1;
	return Math.min(2, 1 + 0.25 * (streak - 1));
}

export function scoredPoints(raw: number, streak: number, streaksOn: boolean): number {
	return Math.round(raw * streakMultiplier(streak, streaksOn));
}

export function applyStakes(input: {
	baseEarned: number;
	roundMultiplier: 1 | 2;
	wagered: boolean;
	hit: boolean;
	currentScore: number;
	penalty?: number;
}): { delta: number; nextScore: number } {
	if (input.hit) {
		const earned = Math.round(input.baseEarned * input.roundMultiplier * (input.wagered ? 2 : 1));
		return { delta: earned, nextScore: input.currentScore + earned };
	}
	if (!input.wagered) {
		return { delta: 0, nextScore: input.currentScore };
	}
	const penalty = input.penalty ?? WAGER_PENALTY;
	const nextScore = Math.max(0, input.currentScore - penalty);
	return { delta: nextScore - input.currentScore, nextScore };
}

export function isClutch(elapsedMs: number, limitMs: number): boolean {
	return elapsedMs >= limitMs - 2000 && elapsedMs <= limitMs + 250;
}

export type TitleStats = {
	correct: number;
	wrong: number;
	timeouts: number;
	timeSum: number;
	timeCount: number;
	clutch: number;
	fooled: number;
	tabooWon: number;
	wagerWins: number;
};

export function emptyStats(): TitleStats {
	return {
		correct: 0,
		wrong: 0,
		timeouts: 0,
		timeSum: 0,
		timeCount: 0,
		clutch: 0,
		fooled: 0,
		tabooWon: 0,
		wagerWins: 0
	};
}

const TITLE_KEYS = [
	'Hot mic',
	'High Roller',
	'Menace',
	'Dictionary',
	'Lightning',
	'Clutch',
	'Chaos',
	'Ghost'
] as const;

export type TitleName = (typeof TITLE_KEYS)[number] | 'Just vibing';

function signals(stats: TitleStats): Record<(typeof TITLE_KEYS)[number], number> {
	const average = stats.timeCount > 0 ? stats.timeSum / stats.timeCount : Number.POSITIVE_INFINITY;
	return {
		'Hot mic': stats.tabooWon,
		'High Roller': stats.wagerWins >= 2 ? stats.wagerWins * 2 : 0,
		Menace: stats.fooled,
		Dictionary: stats.correct,
		Lightning: stats.timeCount > 0 ? 1 / average : 0,
		Clutch: stats.clutch,
		Chaos: stats.wrong,
		Ghost: stats.timeouts
	};
}

export function assignTitles(
	players: { id: string; stats: TitleStats }[]
): { playerId: string; title: TitleName }[] {
	return players.map((player) => {
		const scored = signals(player.stats);
		let best: (typeof TITLE_KEYS)[number] = 'Dictionary';
		let bestValue = 0;
		for (const key of TITLE_KEYS) {
			if (scored[key] > bestValue) {
				best = key;
				bestValue = scored[key];
			}
		}
		return { playerId: player.id, title: bestValue > 0 ? best : 'Just vibing' };
	});
}
