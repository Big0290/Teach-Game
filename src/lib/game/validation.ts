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

const FRENCH_STOPWORDS = new Set([
	'le',
	'la',
	'les',
	'un',
	'une',
	'des',
	'de',
	'du',
	'd',
	'l',
	'je',
	'j',
	'tu',
	'il',
	'elle',
	'on',
	'nous',
	'vous',
	'ils',
	'elles',
	'ce',
	'cet',
	'cette',
	'ces',
	'c',
	'est',
	'sont',
	'a',
	'au',
	'aux',
	'en',
	'et',
	'ou',
	'que',
	'qu',
	'qui',
	'ne',
	'n',
	'pas',
	'se',
	's',
	'me',
	'm',
	'te',
	't',
	'mon',
	'ma',
	'mes',
	'ton',
	'ta',
	'tes',
	'son',
	'sa',
	'ses',
	'y',
	'ca'
]);

const ENGLISH_STOPWORDS = new Set([
	'the',
	'that',
	'this',
	'with',
	'from',
	'have',
	'your',
	'about',
	'there',
	'their',
	'would',
	'could',
	'should',
	'want',
	'going',
	'after',
	'before',
	'please',
	'really',
	'very',
	'what',
	'when',
	'where',
	'which'
]);

function stripAccents(value: string): string {
	return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function contentStem(token: string): string {
	const ascii = stripAccents(token);
	if (ascii.length >= 6) return ascii.slice(0, 5);
	if (ascii.length >= 4 && ascii.endsWith('s')) return ascii.slice(0, -1);
	return ascii;
}

function frenchContentTokens(value: string): string[] {
	const raw = stripAccents(normFrench(value))
		.split(/[\s'-]+/)
		.filter(Boolean);
	const content = raw.filter((token) => !FRENCH_STOPWORDS.has(token));
	return content.length > 0 ? content : raw;
}

function extractNumbers(value: string): string[] {
	return (normFrench(value).match(/\d+/g) ?? []).sort();
}

function levenshtein(a: string, b: string): number {
	const m = a.length;
	const n = b.length;
	if (m === 0) return n;
	if (n === 0) return m;
	let prev = Array.from({ length: n + 1 }, (_, i) => i);
	let curr = new Array<number>(n + 1);
	for (let i = 1; i <= m; i += 1) {
		curr[0] = i;
		for (let j = 1; j <= n; j += 1) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}
		[prev, curr] = [curr, prev];
	}
	return prev[n];
}

export function isNearDuplicateFrench(
	candidate: string,
	existing: string
): { similar: boolean; score: number } {
	const normA = normFrench(candidate);
	const normB = normFrench(existing);
	if (!normA || !normB) return { similar: false, score: 0 };
	if (normA === normB) return { similar: true, score: 1 };

	// Distinct explicit numbers (e.g. "huit heures" / "item 1" vs "item 2") are distinct targets.
	const numsA = extractNumbers(normA);
	const numsB = extractNumbers(normB);
	if (numsA.join(',') !== numsB.join(',')) return { similar: false, score: 0 };

	const tokensA = frenchContentTokens(normA);
	const tokensB = frenchContentTokens(normB);
	if (tokensA.length === 0 || tokensB.length === 0) return { similar: false, score: 0 };

	if (tokensA.length === 1 && tokensB.length === 1) {
		const a = tokensA[0];
		const b = tokensB[0];
		const maxLen = Math.max(a.length, b.length);
		const similarity = maxLen === 0 ? 1 : 1 - levenshtein(a, b) / maxLen;
		return { similar: similarity >= 0.82, score: similarity };
	}

	const setA = new Set(tokensA.map(contentStem));
	const setB = new Set(tokensB.map(contentStem));
	let shared = 0;
	for (const stem of setA) {
		if (setB.has(stem)) shared += 1;
	}
	const union = new Set([...setA, ...setB]).size;
	const jaccard = union > 0 ? shared / union : 0;
	const minLen = Math.min(setA.size, setB.size);
	const containment = minLen > 0 ? shared / minLen : 0;
	const similar = shared >= 2 && (jaccard >= 0.65 || (minLen >= 3 && containment >= 0.85));
	return { similar, score: Math.max(jaccard, minLen >= 3 ? containment : 0) };
}

export function findNearDuplicate(
	candidate: string,
	existingTargets: readonly string[]
): string | null {
	for (const target of existingTargets) {
		if (isNearDuplicateFrench(candidate, target).similar) return target;
	}
	return null;
}

function terminalPunctuation(text: string): '?' | '!' | '.' | '' {
	const trimmed = text.trim();
	const last = trimmed[trimmed.length - 1];
	if (last === '?' || last === '!' || last === '.') return last;
	return '';
}

export function auditEclairDistractors(choices: Choice[], englishPrompt = ''): string[] {
	const errors: string[] = [];
	const correct = choices.find((c) => c.correct);
	const wrong = choices.filter((c) => !c.correct);
	if (!correct || wrong.length < 3) return errors;

	// 1. Terminal punctuation parity: prevent "?" or "!" from singling out the answer.
	const correctPunct = terminalPunctuation(correct.text);
	const wrongPuncts = wrong.map((c) => terminalPunctuation(c.text));
	if (correctPunct === '?') {
		const wrongQuestions = wrongPuncts.filter((p) => p === '?').length;
		if (wrongQuestions < wrong.length) {
			errors.push('All Éclair choices must end with "?" when the correct answer is a question.');
		}
	} else {
		const wrongNonQuestions = wrongPuncts.filter((p) => p !== '?').length;
		if (wrongNonQuestions < 2) {
			errors.push(
				'Éclair choices must match statement punctuation so "?" cannot give away the answer.'
			);
		}
		if (correctPunct === '!' && wrongPuncts.every((p) => p !== '!')) {
			errors.push('Do not use "!" only on the correct Éclair choice.');
		}
	}

	// 2. Length-band check: prevent a glaringly longer/shorter correct choice.
	const targetLen = normFrench(correct.text).length;
	if (targetLen >= 14) {
		const wrongLens = wrong.map((c) => normFrench(c.text).length);
		const maxWrong = Math.max(...wrongLens);
		const minWrong = Math.min(...wrongLens);
		if (targetLen > maxWrong * 1.75 || targetLen < minWrong * 0.55) {
			errors.push('Éclair distractors must stay close in length to the French target.');
		}
	}

	// 3. Cognate / loanword giveaway check: if a >=5-char English keyword appears verbatim in the
	// French target (e.g. "poutine", "concert", "pizza"), at least one distractor must share it.
	if (englishPrompt.trim()) {
		const engWords = stripAccents(englishPrompt.toLowerCase())
			.split(/[^a-z]+/)
			.filter((w) => w.length >= 5 && !ENGLISH_STOPWORDS.has(w));
		const targetWords = new Set(
			stripAccents(normFrench(correct.text))
				.split(/[\s'-]+/)
				.filter(Boolean)
		);
		const sharedCognates = engWords.filter((w) => targetWords.has(w));
		for (const cognate of sharedCognates) {
			const distractorHasCognate = wrong.some((c) =>
				stripAccents(normFrench(c.text))
					.split(/[\s'-]+/)
					.includes(cognate)
			);
			if (!distractorHasCognate) {
				errors.push(
					`Éclair distractors should also use "${cognate}" so a single cognate does not give away the answer.`
				);
				break;
			}
		}
	}

	return errors;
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
	if (mode === 'imposter') {
		return {
			mode: 'imposter',
			category: 'food',
			difficulty: 1,
			status: 'draft',
			source: 'manual',
			englishPrompt: '',
			frenchTarget: '',
			pronunciationNote: '',
			imposterHint: ''
		};
	}
	if (mode === 'scattergories') {
		return {
			mode: 'scattergories',
			category: 'culture',
			difficulty: 1,
			status: 'draft',
			source: 'manual',
			englishPrompt: '',
			frenchTarget: '',
			pronunciationNote: '',
			prompts: ['', '', '', ''],
			letters: []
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
	options: {
		fallbackMode?: Mode;
		fallbackId?: string;
		defaultCategory?: Category;
		defaultDifficulty?: 1 | 2 | 3;
		strictDistractors?: boolean;
	} = {}
): ValidationResult {
	const source = asRecord(raw);
	if (!source) return { ok: false, errors: ['Card payload must be an object.'] };

	const mode: Mode | null = isMode(source.mode) ? source.mode : (options.fallbackMode ?? null);
	if (!mode)
		return {
			ok: false,
			errors: ['Mode must be eclair, phrase, bluff, taboo, imposter, or scattergories.']
		};

	const errors: string[] = [];
	const englishPrompt = cleanText(source.englishPrompt);
	const frenchTarget = cleanText(source.frenchTarget);
	const pronunciationNote = cleanText(source.pronunciationNote) || undefined;
	const id = cleanText(source.id) || options.fallbackId || `card-${mode}`;

	const rawCategory = cleanText(source.category);
	const category: Category = isCategory(rawCategory)
		? rawCategory
		: (options.defaultCategory ?? (mode === 'bluff' ? 'idioms' : 'plans'));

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
		if (options.strictDistractors && errors.length === 0) {
			errors.push(...auditEclairDistractors(parsed, englishPrompt));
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

	if (mode === 'imposter') {
		const imposterHint = cleanText(source.imposterHint);
		if (!imposterHint) {
			errors.push('L’Imposteur cards require a category/theme hint for the Imposter.');
		} else if (frenchTarget && normFrench(imposterHint) === normFrench(frenchTarget)) {
			errors.push('Imposter hint cannot repeat the secret French word.');
		}
		if (errors.length > 0) return { ok: false, errors };
		return {
			ok: true,
			errors: [],
			card: {
				id,
				mode: 'imposter',
				category,
				difficulty,
				englishPrompt,
				frenchTarget,
				pronunciationNote,
				imposterHint
			}
		};
	}

	if (mode === 'scattergories') {
		const prompts = cleanWords(source.prompts);
		if (prompts.length !== 4) {
			errors.push('Le Petit Bac sheets require exactly 4 non-empty category prompts.');
		}
		const uniquePrompts = new Set(prompts.map((item) => normFrench(item)));
		if (prompts.length > 0 && uniquePrompts.size !== prompts.length) {
			errors.push('All 4 category prompts must be distinct.');
		}
		const rawLetters = cleanWords(source.letters)
			.map((ch) =>
				ch
					.normalize('NFD')
					.replace(/[\u0300-\u036f]/g, '')
					.toUpperCase()
					.slice(0, 1)
			)
			.filter((ch) => /^[A-Z]$/.test(ch));
		const letters = [...new Set(rawLetters)];
		if (errors.length > 0) return { ok: false, errors };
		return {
			ok: true,
			errors: [],
			card: {
				id,
				mode: 'scattergories',
				category,
				difficulty,
				englishPrompt,
				frenchTarget,
				pronunciationNote,
				prompts,
				...(letters.length > 0 ? { letters } : {})
			}
		};
	}

	if (mode === 'taboo') {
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

	return { ok: false, errors: ['Unsupported card mode.'] };
}
