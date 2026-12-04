import { normFrench } from './machine';
import { isCategory, isMode } from './settings';
import type { Card, Category, Choice, Mode } from './types';
import type { CardDraftInput } from '../studio/types';

export type ValidationResult = {
	ok: boolean;
	errors: string[];
	card?: Card;
};

function asRecord(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function cleanText(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function cleanWords(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.map((item) => cleanText(item)).filter(Boolean);
}

export function tokenizeFrenchPhrase(phrase: string): string[] {
	return phrase
		.trim()
		.replace(/[?.!,;:]+$/g, '')
		.split(/\s+/)
		.map((token) => token.replace(/^[.,!?;:]+|[.,!?;:]+$/g, '').trim())
		.filter(Boolean);
}

export function defaultDraftForMode(mode: Mode): CardDraftInput {
	if (mode === 'eclair') {
		return {
			mode,
			category: 'plans',
			difficulty: 1,
			status: 'draft',
			source: 'manual',
			englishPrompt: '',
			frenchTarget: '',
			pronunciationNote: '',
			choices: [
				{ id: 'a', text: '', correct: true },
				{ id: 'b', text: '', correct: false },
				{ id: 'c', text: '', correct: false },
				{ id: 'd', text: '', correct: false }
			]
		};
	}
	if (mode === 'phrase') {
		return {
			mode,
			category: 'plans',
			difficulty: 1,
			status: 'draft',
			source: 'manual',
			englishPrompt: '',
			frenchTarget: '',
			pronunciationNote: '',
			tiles: [],
			distractors: []
		};
	}
	if (mode === 'bluff') {
		return {
			mode,
			category: 'idioms',
			difficulty: 2,
			status: 'draft',
			source: 'manual',
			englishPrompt: 'What does this Québécois line actually mean?',
			frenchTarget: '',
			pronunciationNote: '',
			realMeaning: ''
		};
	}
	return {
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		status: 'draft',
		source: 'manual',
		englishPrompt: '',
		frenchTarget: '',
		pronunciationNote: '',
		forbidden: ['', '', '']
	};
}

export function validateCard(
	raw: unknown,
	options: { fallbackMode?: Mode; fallbackId?: string; defaultCategory?: Category; defaultDifficulty?: 1 | 2 | 3 } = {}
): ValidationResult {
	const source = asRecord(raw);
	if (!source) return { ok: false, errors: ['Card payload must be an object.'] };

	const mode: Mode | null = isMode(source.mode)
		? source.mode
		: (options.fallbackMode ?? null);
	if (!mode) return { ok: false, errors: ['Mode must be eclair, phrase, bluff, or taboo.'] };

	const errors: string[] = [];
	const englishPrompt = cleanText(source.englishPrompt);
	const frenchTarget = cleanText(source.frenchTarget);
	const pronunciationNote = cleanText(source.pronunciationNote) || undefined;
	const id = cleanText(source.id) || options.fallbackId || `card-${mode}`;

	const rawCategory = cleanText(source.category);
	const category: Category = isCategory(rawCategory)
		? rawCategory
		: options.defaultCategory ?? (mode === 'bluff' ? 'idioms' : 'plans');

	const rawDifficulty = Number(source.difficulty);
	const difficulty: 1 | 2 | 3 =
		rawDifficulty === 1 || rawDifficulty === 2 || rawDifficulty === 3
			? rawDifficulty
			: (options.defaultDifficulty ?? (mode === 'bluff' ? 3 : mode === 'taboo' ? 1 : 2));

	if (!englishPrompt) errors.push('English prompt is required.');
	if (!frenchTarget) errors.push('French target is required.');

	if (mode === 'eclair') {
		const rawChoices = Array.isArray(source.choices) ? source.choices : [];
		const parsed: Choice[] = rawChoices
			.map((item, index) => {
				const row = asRecord(item);
				if (!row) return null;
				return {
					id: cleanText(row.id) || ['a', 'b', 'c', 'd'][index] || `${id}-c${index}`,
					text: cleanText(row.text),
					correct: row.correct === true
				};
			})
			.filter((choice): choice is Choice => Boolean(choice && choice.text));

		if (parsed.length !== 4) {
			errors.push('Éclair cards require exactly 4 non-empty choices.');
		}
		const correctChoices = parsed.filter((choice) => choice.correct);
		if (correctChoices.length !== 1) {
			errors.push('Exactly one choice must be marked correct.');
		} else if (frenchTarget && normFrench(correctChoices[0].text) !== normFrench(frenchTarget)) {
			errors.push('The correct choice text must match the French target.');
		}
		const unique = new Set(parsed.map((choice) => normFrench(choice.text)));
		if (parsed.length > 0 && unique.size !== parsed.length) {
			errors.push('All choices must be distinct.');
		}

		if (errors.length > 0) return { ok: false, errors };
		return {
			ok: true,
			errors: [],
			card: {
				id,
				mode,
				category,
				difficulty,
				englishPrompt,
				frenchTarget,
				pronunciationNote,
				choices: parsed
			}
		};
	}

	if (mode === 'phrase') {
		const tiles = cleanWords(source.tiles);
		const distractors = cleanWords(source.distractors);
		if (tiles.length < 2) {
			errors.push('La Phrase cards require at least 2 word tiles.');
		} else if (frenchTarget && normFrench(tiles.join(' ')) !== normFrench(frenchTarget)) {
			errors.push('Word tiles joined together must match the French target.');
		}
		const normTiles = new Set(tiles.map((word) => normFrench(word)));
		if (distractors.some((word) => normTiles.has(normFrench(word)))) {
			errors.push('Distractor words cannot duplicate any tile word.');
		}
		const normDistractors = new Set(distractors.map((word) => normFrench(word)));
		if (normDistractors.size !== distractors.length) {
			errors.push('Distractor words must be distinct.');
		}

		if (errors.length > 0) return { ok: false, errors };
		return {
			ok: true,
			errors: [],
			card: {
				id,
				mode,
				category,
				difficulty,
				englishPrompt,
				frenchTarget,
				pronunciationNote,
				tiles,
				distractors
			}
		};
	}

	if (mode === 'bluff') {
		const realMeaning = cleanText(source.realMeaning);
		if (!realMeaning) {
			errors.push('Le Bluff cards require the real English meaning.');
		} else if (frenchTarget && normFrench(realMeaning) === normFrench(frenchTarget)) {
			errors.push('Real meaning cannot be identical to the French expression.');
		}

		if (errors.length > 0) return { ok: false, errors };
		return {
			ok: true,
			errors: [],
			card: {
				id,
				mode,
				category,
				difficulty,
				englishPrompt,
				frenchTarget,
				pronunciationNote,
				realMeaning
			}
		};
	}

	const forbidden = cleanWords(source.forbidden);
	if (forbidden.length !== 3) {
		errors.push('Le Mot Interdit cards require exactly 3 forbidden words.');
	}
	const normTarget = normFrench(frenchTarget);
	const normPrompt = normFrench(englishPrompt);
	if (
		forbidden.some((word) => {
			const normWord = normFrench(word);
			return (normTarget && normWord === normTarget) || (normPrompt && normWord === normPrompt);
		})
	) {
		errors.push('Forbidden words cannot repeat the French target or English prompt.');
	}
	const uniqueForbidden = new Set(forbidden.map((word) => normFrench(word)));
	if (forbidden.length > 0 && uniqueForbidden.size !== forbidden.length) {
		errors.push('All 3 forbidden words must be distinct.');
	}

	if (errors.length > 0) return { ok: false, errors };
	return {
		ok: true,
		errors: [],
		card: {
			id,
			mode: 'taboo',
			category,
			difficulty,
			englishPrompt,
			frenchTarget,
			pronunciationNote,
			forbidden
		}
	};
}
