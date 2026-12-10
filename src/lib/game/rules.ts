import type { GameMode, GameSettings, RulesBriefing } from './types';

export const RULES_SCRIPTS = {
	eclair:
		'Éclair. An English line pops up on the TV. Pick the natural French match on your phone before the clock runs out. Faster answers and streaks pay more.',
	phrase:
		'La Phrase. Read the English prompt on the TV, then tap the French word tiles in order on your phone. Watch out for trap words if you are playing Spicy.',
	bluff:
		'Le Bluff. A real French idiom hits the screen. Invent a believable fake English meaning, then spot the truth while trying to fool everyone else.',
	mix: 'Soirée Mix. Every round switches it up between speed picks, word tiles, and French idiom bluffs. Watch the TV banner to see what is up next, and save your nerve for the double-points finale.',
	tabooCouchFranglais:
		'Le Mot Interdit. The guesser looks away from the TV. Clue-givers describe the French word using Franglais without saying the three forbidden words. The ref holds the buzzer.',
	tabooCouchFrench:
		'Le Mot Interdit, French only. The guesser looks away from the TV. Clue-givers describe the word in French only, avoiding the three forbidden words, or the ref buzzes you.',
	tabooForeheadFranglais:
		'Le Mot Interdit, forehead style. The guesser holds the phone up so everyone else reads the word and gives clues in Franglais without touching the three forbidden words.',
	tabooForeheadFrench:
		'Le Mot Interdit, forehead style, French only. Hold the phone up for your team. Clues must stay in French and avoid the three forbidden words, or the ref buzzes you.',
	imposter:
		'L’Imposteur. Everyone gets the same secret French word on their phone, except one hidden Imposter who only gets a vague hint. Type a short clue without giving the word away, then vote out the fake.',
	scattergories:
		'Le Petit Bac. A letter drops on the screen with four French categories. Type one French word per category starting with that letter before time runs out. Unique answers score big, duplicates cancel out.'
} as const;

export const STATIC_RULES_SCRIPTS: readonly { id: string; label: string; text: string }[] = [
	{ id: 'eclair', label: 'Rules: Éclair', text: RULES_SCRIPTS.eclair },
	{ id: 'phrase', label: 'Rules: La Phrase', text: RULES_SCRIPTS.phrase },
	{ id: 'bluff', label: 'Rules: Le Bluff', text: RULES_SCRIPTS.bluff },
	{ id: 'mix', label: 'Rules: Soirée Mix', text: RULES_SCRIPTS.mix },
	{
		id: 'taboo-couch-franglais',
		label: 'Rules: Interdit (Couch · Franglais)',
		text: RULES_SCRIPTS.tabooCouchFranglais
	},
	{
		id: 'taboo-couch-french',
		label: 'Rules: Interdit (Couch · French Only)',
		text: RULES_SCRIPTS.tabooCouchFrench
	},
	{
		id: 'taboo-forehead-franglais',
		label: 'Rules: Interdit (Forehead · Franglais)',
		text: RULES_SCRIPTS.tabooForeheadFranglais
	},
	{
		id: 'taboo-forehead-french',
		label: 'Rules: Interdit (Forehead · French Only)',
		text: RULES_SCRIPTS.tabooForeheadFrench
	},
	{ id: 'imposter', label: 'Rules: L’Imposteur', text: RULES_SCRIPTS.imposter },
	{ id: 'scattergories', label: 'Rules: Le Petit Bac', text: RULES_SCRIPTS.scattergories }
];

function modeTitle(mode: GameMode): string {
	if (mode === 'mix') return 'Soirée Mix';
	if (mode === 'phrase') return 'La Phrase';
	if (mode === 'bluff') return 'Le Bluff';
	if (mode === 'taboo') return 'Le Mot Interdit';
	if (mode === 'imposter') return 'L’Imposteur';
	if (mode === 'scattergories') return 'Le Petit Bac';
	return 'Éclair';
}

export function rulesFor(settings: GameSettings): RulesBriefing {
	const pronNote = settings.pronunciation ? ' · +250 mic bonus on reveal' : '';
	const stakesNote = [
		settings.finalDouble ? 'Final Round 2x' : null,
		settings.allowWager ? '2x All-In wager (-500 on miss)' : null
	]
		.filter(Boolean)
		.join(' · ');
	const extraNote = stakesNote ? ` · ${stakesNote}` : '';

	if (settings.mode === 'mix') {
		return {
			mode: 'mix',
			title: modeTitle('mix'),
			tagline: 'Party medley. Rotating speed picks, word tiles, and idiom bluffs.',
			steps: [
				{
					title: 'Watch the mode',
					detail: 'Rounds rotate automatically between Éclair, La Phrase, and Le Bluff.'
				},
				{
					title: 'Risk it with 2x All-In',
					detail: settings.allowWager
						? 'Feeling sure? Tap 2x All-In before locking in for double points — or lose 500 on a miss.'
						: 'Lock in fast on your phone to stack speed and streak bonuses.'
				},
				{
					title: 'Double-stakes finale',
					detail: settings.finalDouble
						? 'The final round pays 2x points across the board — anyone can steal the podium.'
						: 'Keep your streak alive through the final round to claim first place.'
				}
			],
			scoring: `Up to ${settings.basePoints} pts/round${extraNote}${pronNote}`,
			phoneTip:
				'Each round rotates between quick picks, word tiles, and bluffing. Toggle 2x All-In before locking in if you feel confident!',
			spokenScript: RULES_SCRIPTS.mix
		};
	}

	if (settings.mode === 'eclair') {
		const scoringParts = [
			`Up to ${settings.basePoints} pts`,
			settings.speedBonus ? 'speed bonus on' : 'flat scoring',
			settings.spicyBonus ? 'Spicy +25%' : null,
			settings.streaks ? 'streak multipliers up to 2x' : null
		].filter(Boolean);
		return {
			mode: 'eclair',
			title: modeTitle('eclair'),
			tagline: 'Speed translation. Trust your ear and lock in fast.',
			steps: [
				{
					title: 'Read the TV',
					detail: 'An everyday English phrase appears on the big screen.'
				},
				{
					title: 'Pick on your phone',
					detail:
						settings.handicap === 'chill'
							? 'Everyone gets 2 choices (Chill).'
							: settings.handicap === 'spicy'
								? 'Everyone gets 4 choices (Spicy).'
								: 'Chill gets 2 choices; Spicy faces all 4.'
				},
				{
					title: 'Beat the clock',
					detail: `You have ${settings.seconds}s per round. Faster correct answers and streaks score bigger.`
				}
			],
			scoring: `${scoringParts.join(' · ')}${extraNote}${pronNote}`,
			phoneTip: `Watch the TV, then tap the matching French phrase within ${settings.seconds}s. Faster locks earn more points.`,
			spokenScript: RULES_SCRIPTS.eclair
		};
	}

	if (settings.mode === 'phrase') {
		const scoringParts = [
			`Up to ${settings.basePoints} pts`,
			settings.speedBonus ? 'speed bonus on' : 'flat scoring',
			settings.spicyBonus ? 'Spicy +25%' : null,
			settings.streaks ? 'streaks up to 2x' : null
		].filter(Boolean);
		return {
			mode: 'phrase',
			title: modeTitle('phrase'),
			tagline: 'Build the French sentence word by word.',
			steps: [
				{
					title: 'Check the prompt',
					detail: 'An English sentence appears on the TV.'
				},
				{
					title: 'Tap tiles in order',
					detail:
						settings.handicap === 'chill'
							? 'Arrange the exact French words — no trap tiles.'
							: settings.handicap === 'spicy'
								? 'Watch out: extra distractor words are mixed into your tiles.'
								: 'Tap tiles in order. Spicy players also get extra trap words.'
				},
				{
					title: 'Lock it in',
					detail: `Tap "Lock it" before the ${settings.seconds}s timer expires. Tap a chosen tile again to remove it.`
				}
			],
			scoring: `${scoringParts.join(' · ')}${extraNote}${pronNote}`,
			phoneTip: `Tap French word tiles in order to build the sentence, then press "Lock it" before ${settings.seconds}s runs out.`,
			spokenScript: RULES_SCRIPTS.phrase
		};
	}

	if (settings.mode === 'bluff') {
		return {
			mode: 'bluff',
			title: modeTitle('bluff'),
			tagline: 'Real French idioms. Convincing fake definitions.',
			steps: [
				{
					title: 'See the idiom',
					detail: 'A real French or Québécois expression appears on the TV.'
				},
				{
					title: 'Write a fake meaning',
					detail: `You have ${settings.seconds}s to invent a believable English definition on your phone.`
				},
				{
					title: 'Spot the truth',
					detail: `Vote in ${settings.voteSeconds}s. Find the real meaning while fooling other players into picking yours.`
				}
			],
			scoring: `+${settings.bluffTruth} pts for the truth · +${settings.bluffFool} pts per player fooled${extraNote}${pronNote}`,
			phoneTip: `First write a believable fake English meaning (${settings.seconds}s), then vote for the real one (${settings.voteSeconds}s).`,
			spokenScript: RULES_SCRIPTS.bluff
		};
	}

	if (settings.mode === 'imposter') {
		return {
			mode: 'imposter',
			title: modeTitle('imposter'),
			tagline: 'One player has no idea what the French word is. Spot the fake.',
			steps: [
				{
					title: 'Check your secret card',
					detail:
						'Crewmates see the secret French word and meaning. One hidden Imposter only sees a vague hint.'
				},
				{
					title: 'Send a 1–3 word clue',
					detail: `Type a clever French or Franglais clue in ${settings.seconds}s — prove you know the word without saying it!`
				},
				{
					title: 'Expose the Imposter',
					detail: `Read every clue on screen, then vote in ${settings.voteSeconds}s. Catch the Imposter or they steal the round.`
				}
			],
			scoring: `+${settings.imposterCatch} pts to catch · +${settings.imposterEscape} pts if Imposter escapes${extraNote}${pronNote}`,
			phoneTip:
				'Look closely at your secret role on your phone. Type a subtle clue, then tap the player whose clue feels off!',
			spokenScript: RULES_SCRIPTS.imposter
		};
	}

	if (settings.mode === 'scattergories') {
		return {
			mode: 'scattergories',
			title: modeTitle('scattergories'),
			tagline: 'Classic French Petit Bac. One letter, four categories, zero duplicates.',
			steps: [
				{
					title: 'Watch the letter drop',
					detail:
						'One starting letter and 4 French categories appear on screen (Chill fills 3, Spicy fills all 4).'
				},
				{
					title: 'Write fast in French',
					detail: `Type one French word per category starting with that letter in ${settings.seconds}s (leading le/la/un/une are ignored).`
				},
				{
					title: 'Stand out to score',
					detail:
						'Unique valid French answers score big. Duplicate answers cancel out, and a perfect sheet earns a +200 bonus!'
				}
			],
			scoring: `+${settings.scatterUnique} pts per unique answer · +200 full-sheet bonus${extraNote}`,
			phoneTip:
				'Type one French word per line starting with the round letter. Drafts auto-save even if time runs out!',
			spokenScript: RULES_SCRIPTS.scattergories
		};
	}

	const isForehead = settings.tabooLayout === 'forehead';
	const isFrenchOnly = settings.clueLanguage === 'french';
	const spokenScript = isForehead
		? isFrenchOnly
			? RULES_SCRIPTS.tabooForeheadFrench
			: RULES_SCRIPTS.tabooForeheadFranglais
		: isFrenchOnly
			? RULES_SCRIPTS.tabooCouchFrench
			: RULES_SCRIPTS.tabooCouchFranglais;

	return {
		mode: 'taboo',
		title: modeTitle('taboo'),
		tagline: isFrenchOnly
			? 'Rapid-fire clues in French only. Dodge the forbidden words.'
			: 'Rapid-fire clues in Franglais. Dodge the forbidden words.',
		steps: [
			{
				title: isForehead ? 'Hold up the phone' : 'Guesser looks away',
				detail: isForehead
					? 'The guesser holds their phone facing teammates; the TV stays hidden.'
					: 'The guesser looks away from the TV while teammates read the word on screen.'
			},
			{
				title: isFrenchOnly ? 'Clues in French only' : 'Clues in Franglais',
				detail: isFrenchOnly
					? 'Describe the target using French only — no English, and none of the 3 forbidden words.'
					: 'Describe the target in French or Franglais without saying the word or the 3 forbidden words.'
			},
			{
				title: 'Score or get buzzed',
				detail: `Clue-givers tap "Got it" or "Pass" during the ${settings.seconds}s turn. The referee hits Buzz on any violation.`
			}
		],
		scoring: `+${settings.tabooWord} pts per word · −${settings.tabooPenalty} pts per buzz${settings.streaks ? ' · hot-seat streak multiplier' : ''}`,
		phoneTip: isForehead
			? 'Check your role on screen: Guesser holds the phone out, Clue-givers tap Got it / Pass, Ref holds the Buzz button.'
			: 'Check your role on screen: if it says LOOK AWAY, turn from the TV. Clue-givers tap Got it / Pass; Ref holds Buzz.',
		spokenScript
	};
}
