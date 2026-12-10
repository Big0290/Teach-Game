export type SoloHostInput = {
	allWrong: boolean;
	allRight?: boolean;
	playerCount?: number;
	fastestName?: string;
	fastestMs?: number;
	limitMs?: number;
	clutchName?: string;
	streakName?: string;
	streak: number;
};

export type BluffHostInput = {
	liar?: string;
	fooled: number;
	anyoneFoundTruth?: boolean;
};

export type ResultsHostInput = {
	winnerName?: string;
	tied?: boolean;
	closeFinish?: boolean;
	solo?: boolean;
};

export type ImposterHostInput = {
	imposterName: string;
	caught: boolean;
	caughtCount: number;
};

export type ScatterHostInput = {
	topName?: string;
	topPoints: number;
	duplicateCount: number;
	anyScored: boolean;
};

const POOLS = {
	soloAllWrong: [
		'Tough one. Nobody took the points on that.',
		'Zero for the room. Worth filing that one away.',
		'That one cleared the whole couch.',
		'Not a single taker. Moving on.',
		'Tricky phrase. Nobody landed on the right answer.',
		'Everyone missed that one. Now you know it.',
		'French takes that round uncontested.'
	],
	soloAllRight: [
		'Clean sweep. Everyone nailed it.',
		'Full marks across the room.',
		'Too easy for this group.',
		'Nobody missed. Not even close.',
		'Every phone locked in the right answer.',
		'Zero hesitation from the whole room.'
	],
	soloFastStatic: [
		'First on the draw, and right on the money.',
		'Fast and accurate. Hard to beat.',
		'Did not overthink that one. Solid round.',
		'Quick read on that phrase.'
	],
	soloFastNamed: [
		'Quick reflexes from {name} on that one.',
		'{name} barely needed the clock.',
		'Sharp answer. {name} beat the room to it.',
		'{name} locked that in before anyone blinked.'
	],
	soloClutchStatic: [
		'Right at the wire. Good save.',
		'Last-second lock-in pays off.',
		'Barely beat the buzzer — still full credit.'
	],
	soloClutchNamed: [
		'{name} beat the clock with seconds to spare.',
		'Cutting it close, {name}, but it counts.',
		'Just under the wire for {name}.'
	],
	soloStreakNamed: [
		'{name} makes it {streak} in a row.',
		'That is {streak} straight for {name}. Steady.',
		'{name} has not missed in {streak} rounds.',
		'Quietly putting together a {streak}-round run, {name}.',
		'{streak} back-to-back for {name}. Someone might want to catch up.'
	],
	soloMixed: [
		'Split room on that one.',
		'Nice work by the ones who caught it.',
		'Half the room had it, half picked up a new phrase.',
		'Solid read. Moving right along.',
		'Points on the board. Next one up.',
		'A few sharp guesses in there.'
	],
	bluffFooledNamed: [
		'{liar} sold that fake meaning to {fooled} of you.',
		'Convincing bluff from {liar}. {fooled} bought it.',
		'{fooled} walked right into {liar}’s trap.',
		'{liar} wrote a more believable meaning than the real one.',
		'Honestly, {liar}’s version sounded pretty plausible.',
		'{liar} walks away with the bluff points.'
	],
	bluffTruth: [
		'Nobody bought the fakes. Good eye.',
		'The real meaning stood out on that one.',
		'Hard to bluff this crowd.',
		'Every decoy got spotted. Respect.',
		'Good instincts. The truth made it through.',
		'Not a single bluff landed.'
	],
	bluffChaos: [
		'Total confusion on that idiom. Believe it or not, it is real.',
		'Wild guess round. Now you have heard that expression.',
		'Nobody trusted the real answer. Fair enough.',
		'Hard to blame anyone for doubting that one.'
	],
	tabooGot: ['Got it.', 'Nice clue.', 'Smooth.', 'Right on.', 'Clean call.', 'Keep rolling.'],
	tabooStreakNamed: [
		'{name} makes it {streak} straight.',
		'{streak} in a row. Good pace.',
		'Dialed in. {streak} on the board for {name}.',
		'Smooth rhythm on {streak} straight.'
	],
	tabooBuzz: [
		'Caught a forbidden word.',
		'Ref caught that one.',
		'Slip of the tongue. Buzzed.',
		'That word was off limits.',
		'Buzzed. Shake it off and keep going.'
	],
	tabooFrenchOnly: [
		'French only this round. The ref heard English.',
		'Caught some English slipping in.',
		'No English allowed. Good call by the ref.',
		'French only. Back on track.'
	],
	timeUp: [
		'Time is up. Good hustle.',
		'Clock is out. Solid turn.',
		'And that is time for this seat.',
		'Hands down. Time is up.'
	],
	resultsWinnerNamed: [
		'{winner} takes this one. Well played.',
		'That is the round. {winner} finishes on top.',
		'Game over. Strong run from {winner}.',
		'{winner} led the way on that set.'
	],
	resultsCloseNamed: [
		'Down to the wire. {winner} edges it out.',
		'Tight finish, with {winner} just ahead.',
		'Could have gone either way, but {winner} takes it.'
	],
	resultsTie: [
		'Dead heat at the top. Rematch?',
		'Exact tie for first. Settle it on the next round.',
		'Split decision at the top of the board.'
	],
	resultsDefault: [
		'That is the round. Ready for another?',
		'Good session. Pick the next mode whenever you are ready.',
		'Solid warm-up. Same set or switch it up?'
	],
	leadChangeNamed: [
		'New leader on the board. {name} moves into first.',
		'{name} just took over the top spot.',
		'Change at the top. {name} pulls ahead.',
		'{name} claims first place.',
		'First place belongs to {name} now.'
	],
	finaleIntro: [
		'Final round. Double points on the line.',
		'Last card of the game, and every point counts double.',
		'Double stakes for the finale. Everything is still in play.'
	],
	wagerWinNamed: [
		'{name} went all in and cashed out huge.',
		'Bold double-down from {name}, and it paid off.',
		'{name} called their shot for double points.'
	],
	wagerBustNamed: [
		'{name} went all in and walked right into a wall.',
		'Rough all-in bust for {name}. Minus five hundred.',
		'Bold gamble from {name}. Did not land.'
	],
	imposterCaughtNamed: [
		'Busted! {name} was the Imposter all along.',
		'Nice detective work. {name} could not bluff past that room.',
		'Caught red-handed! {name} is unmasked.'
	],
	imposterEscapedNamed: [
		'Unbelievable! {name} bluffed right past everyone and escaped!',
		'{name} fooled the whole room as the Imposter.',
		'Clean getaway for {name}. Not enough votes on the real fake.'
	],
	scatterTopNamed: [
		'{name} dominated Le Petit Bac with {points} points.',
		'Sharp French vocabulary from {name} — {points} points on that sheet.',
		'{name} ran away with that letter for {points} points.'
	],
	scatterDuplicates: [
		'Great minds think alike, and duplicates wipe out the points.',
		'Collision on the board! Same French words cancel each other out.',
		'Too many twins on that letter — originality pays next round.'
	],
	scatterAllZero: [
		'Tough letter! Nobody put points on the board that round.',
		'Brutal round on Le Petit Bac. Shake it off for the next letter.'
	]
} as const;

type PoolKey = keyof typeof POOLS;

export const STATIC_HOST_LINES: readonly string[] = [
	...POOLS.soloAllWrong,
	...POOLS.soloAllRight,
	...POOLS.soloFastStatic,
	...POOLS.soloClutchStatic,
	...POOLS.soloMixed,
	...POOLS.bluffTruth,
	...POOLS.bluffChaos,
	...POOLS.tabooBuzz,
	...POOLS.tabooFrenchOnly,
	...POOLS.timeUp,
	...POOLS.resultsTie,
	...POOLS.resultsDefault,
	...POOLS.finaleIntro,
	...POOLS.scatterDuplicates,
	...POOLS.scatterAllZero
];

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const swap = Math.floor(rng() * (i + 1));
		[copy[i], copy[swap]] = [copy[swap], copy[i]];
	}
	return copy;
}

function fill(template: string, vars: Record<string, string | number | undefined>): string {
	return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}

export class HostDirector {
	private bags = new Map<PoolKey, string[]>();
	private lastPicked = new Map<PoolKey, string>();

	constructor(private readonly rng: () => number = Math.random) {}

	private draw(key: PoolKey): string {
		let bag = this.bags.get(key);
		if (!bag || bag.length === 0) {
			bag = shuffle(POOLS[key], this.rng);
			const prev = this.lastPicked.get(key);
			// Avoid immediate repeat across bag boundary when pool has > 1 entry.
			if (prev && bag.length > 1 && bag[bag.length - 1] === prev) {
				[bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
			}
			this.bags.set(key, bag);
		}
		const chosen = bag.pop() ?? POOLS[key][0];
		this.lastPicked.set(key, chosen);
		return chosen;
	}

	solo(input: SoloHostInput): string {
		if (input.allWrong) return this.draw('soloAllWrong');
		if (input.streak >= 3 && input.streakName) {
			return fill(this.draw('soloStreakNamed'), {
				name: input.streakName,
				streak: input.streak
			});
		}
		if (input.clutchName) {
			const useNamed = this.rng() < 0.65;
			return useNamed
				? fill(this.draw('soloClutchNamed'), { name: input.clutchName })
				: this.draw('soloClutchStatic');
		}
		if (input.allRight && (input.playerCount ?? 0) >= 2) {
			return this.draw('soloAllRight');
		}
		const isQuick =
			input.fastestMs !== undefined &&
			input.limitMs !== undefined &&
			input.limitMs > 0 &&
			input.fastestMs <= input.limitMs * 0.4;
		if (input.fastestName && (isQuick || (input.playerCount ?? 0) === 1)) {
			const useNamed = (input.playerCount ?? 0) >= 2 ? this.rng() < 0.6 : this.rng() < 0.45;
			return useNamed
				? fill(this.draw('soloFastNamed'), { name: input.fastestName })
				: this.draw('soloFastStatic');
		}
		return this.draw('soloMixed');
	}

	bluff(input: BluffHostInput): string {
		if (input.liar && input.fooled > 0) {
			return fill(this.draw('bluffFooledNamed'), {
				liar: input.liar,
				fooled: input.fooled
			});
		}
		if (input.anyoneFoundTruth === false) {
			return this.draw('bluffChaos');
		}
		return this.draw('bluffTruth');
	}

	buzz(frenchOnly: boolean): string {
		return this.draw(frenchOnly ? 'tabooFrenchOnly' : 'tabooBuzz');
	}

	tabooRun(name: string, streak: number): string {
		if (streak >= 3) {
			return fill(this.draw('tabooStreakNamed'), { name, streak });
		}
		return this.draw('tabooGot');
	}

	timeUp(): string {
		return this.draw('timeUp');
	}

	results(input: ResultsHostInput = {}): string {
		if (input.tied) return this.draw('resultsTie');
		if (input.winnerName && !input.solo) {
			const key: PoolKey = input.closeFinish ? 'resultsCloseNamed' : 'resultsWinnerNamed';
			return fill(this.draw(key), { winner: input.winnerName });
		}
		return this.draw('resultsDefault');
	}

	leadChange(name: string): string {
		return fill(this.draw('leadChangeNamed'), { name });
	}

	finale(): string {
		return this.draw('finaleIntro');
	}

	wagerWin(name: string): string {
		return fill(this.draw('wagerWinNamed'), { name });
	}

	wagerBust(name: string): string {
		return fill(this.draw('wagerBustNamed'), { name });
	}

	imposter(input: ImposterHostInput): string {
		return fill(this.draw(input.caught ? 'imposterCaughtNamed' : 'imposterEscapedNamed'), {
			name: input.imposterName
		});
	}

	scattergories(input: ScatterHostInput): string {
		if (!input.anyScored) return this.draw('scatterAllZero');
		if (input.topName && input.topPoints > 0) {
			return fill(this.draw('scatterTopNamed'), {
				name: input.topName,
				points: input.topPoints
			});
		}
		if (input.duplicateCount > 0) return this.draw('scatterDuplicates');
		return this.draw('soloMixed');
	}
}

const defaultDirector = new HostDirector();

export function lineSolo(input: SoloHostInput): string {
	return defaultDirector.solo(input);
}

export function lineBluff(input: BluffHostInput): string {
	return defaultDirector.bluff(input);
}

export function lineBuzz(frenchOnly: boolean): string {
	return defaultDirector.buzz(frenchOnly);
}

export function lineTabooRun(name: string, streak: number): string {
	return defaultDirector.tabooRun(name, streak);
}
