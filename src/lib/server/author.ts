import { houseCards } from '../deck/cards';
import { normFrench } from '../game/machine';
import { CATEGORIES, categoryLabel, isCategory } from '../game/settings';
import { findNearDuplicate, validateCard } from '../game/validation';
import type { Card, Category, GameSettings, Mode } from '../game/types';
import type { CardDraftInput } from '../studio/types';
import { serverEnv } from './env';

export type EditorNote = { ok: boolean; sure?: boolean; feedback?: string; card?: unknown };

export type AiStatus = {
	configured: boolean;
	model: string;
	baseUrl: string;
};

export type StudioGenerateOptions = {
	mode: Mode;
	category: Category;
	difficulty: 1 | 2 | 3;
	count: number;
	topic?: string;
	instructions?: string;
	avoidTargets?: string[];
};

export type ReviewedStudioDraft = {
	draft: CardDraftInput;
	aiVerified: boolean;
	editorNotes: string | null;
};

export type StudioGenerateResult = {
	drafts: ReviewedStudioDraft[];
	requestedCount: number;
	draftedCount: number;
	rejectedCount: number;
	skippedDuplicates: number;
	rejectedReasons: string[];
	waves: number;
	model: string;
};

export type AssistResult = {
	card: Partial<CardDraftInput>;
	notes: string;
	sure: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function shuffle<T>(items: T[]): T[] {
	const copy = [...items];
	for (let index = copy.length - 1; index > 0; index -= 1) {
		const swap = Math.floor(Math.random() * (index + 1));
		[copy[index], copy[swap]] = [copy[swap], copy[index]];
	}
	return copy;
}

export function getAiStatus(): AiStatus {
	const key = serverEnv('AI_API_KEY');
	const baseUrl = (serverEnv('AI_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/$/, '');
	const model = serverEnv('AI_MODEL') ?? 'gpt-4o-mini';
	return {
		configured: Boolean(key),
		model,
		baseUrl
	};
}

let draftSeq = 0;

export function reviewCard(mode: Mode, raw: unknown, note?: EditorNote): Card | null {
	if (note && note.ok === false) return null;
	if (mode === 'bluff' && note?.sure !== true) return null;
	const source = asRecord(note?.card) ?? asRecord(raw);
	if (!source) return null;
	const result = validateCard(source, {
		fallbackMode: mode,
		fallbackId: `ai-${mode}-${(draftSeq += 1)}`,
		strictDistractors: mode === 'eclair'
	});
	return result.ok && result.card ? result.card : null;
}

export function assemblePile(
	mode: Mode,
	rawCards: unknown[],
	notes: EditorNote[] | undefined,
	settings: GameSettings,
	count: number,
	options: { fallbackPool?: Card[]; shuffleFallback?: boolean } = {}
): { cards: Card[]; filled: number; acceptedCards: Card[] } {
	const accepted: Card[] = [];
	for (let index = 0; index < rawCards.length && accepted.length < count; index += 1) {
		const card = reviewCard(mode, rawCards[index], notes?.[index]);
		if (card) accepted.push(card);
	}
	const acceptedCards = [...accepted];
	const basePool =
		options.fallbackPool && options.fallbackPool.length > 0
			? options.fallbackPool
			: houseCards(mode, settings.categories);
	const rawPool = basePool.length > 0 ? basePool : houseCards(mode);
	const pool = options.shuffleFallback ? shuffle(rawPool) : rawPool;
	let filled = 0;
	let cursor = 0;
	while (accepted.length < count && pool.length > 0) {
		accepted.push(pool[cursor % pool.length]);
		cursor += 1;
		filled += 1;
		if (cursor > pool.length * 4) break;
	}
	return { cards: accepted.slice(0, count), filled, acceptedCards };
}

export function targetCount(settings: GameSettings): number {
	if (settings.mode === 'taboo') return Math.min(20, Math.max(16, settings.rounds * 4));
	return Math.min(12, settings.rounds);
}

type ChatMessage = { role: 'system' | 'user'; content: string };

async function chat(
	messages: ChatMessage[],
	signal?: AbortSignal,
	temperature = 0.8,
	options: { throwOnError?: boolean; maxTokens?: number; fetcher?: typeof fetch } = {}
): Promise<unknown> {
	const key = serverEnv('AI_API_KEY');
	if (!key) {
		if (options.throwOnError) throw new Error('AI_API_KEY is not configured on the server.');
		return null;
	}
	const { baseUrl, model } = getAiStatus();
	const doFetch = options.fetcher ?? fetch;
	const body: Record<string, unknown> = {
		model,
		temperature,
		response_format: { type: 'json_object' },
		messages
	};
	if (options.maxTokens) body.max_tokens = options.maxTokens;
	const response = await doFetch(`${baseUrl}/chat/completions`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${key}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(body),
		signal
	});
	if (!response.ok) {
		if (options.throwOnError) {
			let detail = response.statusText || 'Request rejected';
			try {
				const errJson = (await response.json()) as {
					error?: { message?: string };
					message?: string;
				};
				detail = errJson.error?.message || errJson.message || detail;
			} catch {
				// Ignore non-JSON error bodies.
			}
			// Redact anything that looks like an API key fragment in provider error messages.
			const safeDetail = detail.replace(/(?:sk|k)-[A-Za-z0-9_*-]{6,}/g, '[redacted-key]');
			throw new Error(`AI provider error (${response.status}): ${safeDetail}`);
		}
		return null;
	}
	const payload = (await response.json()) as {
		choices?: { message?: { content?: string } }[];
	};
	const content = payload.choices?.[0]?.message?.content;
	if (!content) {
		if (options.throwOnError) throw new Error('AI provider returned an empty response.');
		return null;
	}
	try {
		return JSON.parse(content) as unknown;
	} catch {
		if (options.throwOnError) throw new Error('AI provider returned non-JSON content.');
		return null;
	}
}

function sampleVoice(mode: Mode): Card[] {
	return houseCards(mode).slice(0, 2);
}

function modeSchemaInstruction(mode: Mode): string {
	if (mode === 'eclair') {
		return [
			'Each card needs englishPrompt, frenchTarget, optional pronunciationNote, and 4 choices ([{id:"a",text:"...",correct:true}, ...]).',
			'Exactly one choice is correct and its text equals frenchTarget. All 4 choices must be distinct.',
			'HARD DISTRACTOR RULES: (1) All 4 choices MUST share the same terminal punctuation (all end in "?" if frenchTarget is a question, or all end in "." if it is a statement).',
			'(2) Keep all 4 choices in a very similar length and word-count band.',
			'(3) NEVER allow a one-word giveaway: reuse the key noun, cognate, or verb structure from frenchTarget across at least 2–3 distractors while twisting tense, pronoun, negation, preposition, or subtle meaning so players must actually read the whole French sentence.'
		].join(' ');
	}
	if (mode === 'phrase') {
		return 'Each card needs englishPrompt, frenchTarget, optional pronunciationNote, tiles (string[] whose words joined with spaces rebuild frenchTarget), and distractors (2 or 3 plausible French trap words that are not in tiles).';
	}
	if (mode === 'bluff') {
		return 'Each card is a REAL French or Québécois idiom. frenchTarget is the expression. englishPrompt is a short question like "What does this Québécois line actually mean?". realMeaning is the true English meaning. Optional pronunciationNote explaining the imagery or pronunciation. Do not invent fake idioms.';
	}
	if (mode === 'imposter') {
		return 'Each card needs frenchTarget (a vivid, fun French or Québécois noun/phrase that crewmates will give 1–3 word clues about), englishPrompt (clear English translation), imposterHint (a short, broad theme hint in English for the Imposter that does NOT reveal frenchTarget, e.g. "Québec comfort food" or "Winter gear"), and optional pronunciationNote.';
	}
	if (mode === 'scattergories') {
		return 'Each card is a themed French Petit Bac sheet: frenchTarget is a short French theme title (e.g. "À la cuisine"), englishPrompt is the English theme subtitle (e.g. "In the kitchen"), and prompts is an array of EXACTLY 4 distinct bilingual category prompts (e.g. ["Un fruit ou légume (A fruit or veggie)", "Un ustensile (A utensil)", "Un plat (A dish)", "Un verbe de cuisine (A cooking verb)"]).';
	}
	return 'Each card needs frenchTarget, an English gloss in englishPrompt, optional pronunciationNote, and forbidden (exactly 3 obvious clue words in French that are distinct and are not frenchTarget or englishPrompt).';
}

function authorPrompt(settings: GameSettings, mode: Mode, count: number): string {
	const cats = settings.categories.length > 0 ? settings.categories : CATEGORIES;
	return [
		`Write EXACTLY ${count} original ${mode} cards for teens in a living room.`,
		'Canadian French. Sharp, funny, and safe for a family room. No slurs. No sexual content.',
		`Categories: ${cats.join(', ')}.`,
		modeSchemaInstruction(mode),
		`Match this voice: ${JSON.stringify(sampleVoice(mode))}`,
		'Return JSON: {"cards":[...]}.'
	]
		.filter(Boolean)
		.join('\n');
}

function studioBatchPrompt(
	options: StudioGenerateOptions,
	batchCount: number,
	angleHint?: string
): string {
	const difficultyLabel =
		options.difficulty === 1
			? '1 (beginner-friendly everyday French)'
			: options.difficulty === 2
				? '2 (conversational / colloquial Canadian French)'
				: '3 (tricky idioms, slang, or fast-thinking phrases)';
	const avoid = (options.avoidTargets ?? []).slice(-60);
	const catName = categoryLabel(options.category);
	return [
		`Write EXACTLY ${batchCount} distinct, original ${options.mode} cards for a Canadian French party-learning game. Your "cards" array MUST contain ${batchCount} items — do not stop early.`,
		'Natural spoken Canadian French / Québécois where fitting. Sharp, playful, and safe for a family room or classroom. No slurs, no sexual content.',
		`Category: ${catName} (use exact slug "${options.category}" in the category field).`,
		`Target difficulty: ${difficultyLabel}.`,
		options.topic?.trim() ? `Theme / lesson topic: ${options.topic.trim()}` : '',
		angleHint ? `Angle for this batch slice: ${angleHint}` : '',
		options.instructions?.trim() ? `Extra admin instructions: ${options.instructions.trim()}` : '',
		modeSchemaInstruction(options.mode),
		avoid.length > 0
			? `Do NOT repeat or closely paraphrase any of these existing French targets: ${JSON.stringify(avoid)}`
			: '',
		`Match this style and JSON structure: ${JSON.stringify(sampleVoice(options.mode))}`,
		`Return JSON: {"cards":[...]} with all ${batchCount} cards.`
	]
		.filter(Boolean)
		.join('\n');
}

export function parseStudioBatchResponse(
	mode: Mode,
	rawCards: unknown[],
	notesRaw: unknown[] | undefined,
	defaults: { category: Category; difficulty: 1 | 2 | 3 }
): { drafts: ReviewedStudioDraft[]; rejectedReasons: string[] } {
	const drafts: ReviewedStudioDraft[] = [];
	const rejectedReasons: string[] = [];

	for (let index = 0; index < rawCards.length; index += 1) {
		const noteRow = Array.isArray(notesRaw) ? asRecord(notesRaw[index]) : null;
		const ok = noteRow ? noteRow.ok !== false : true;
		const sure = noteRow?.sure === true;
		const feedback = text(noteRow?.feedback) || null;
		if (!ok) {
			rejectedReasons.push(feedback || `Card #${index + 1} rejected by French editor.`);
			continue;
		}
		const source = asRecord(noteRow?.card) ?? asRecord(rawCards[index]);
		const validated = validateCard(source, {
			fallbackMode: mode,
			fallbackId: `studio-ai-${mode}-${index + 1}`,
			defaultCategory: defaults.category,
			defaultDifficulty: defaults.difficulty,
			strictDistractors: mode === 'eclair'
		});
		if (!validated.ok || !validated.card) {
			rejectedReasons.push(`Card #${index + 1}: ${validated.errors.join(' ')}`);
			continue;
		}
		const card = validated.card;
		const warningNote =
			mode === 'bluff' && !sure
				? [feedback, 'Editor was not 100% certain of this idiom — verify before approving.']
						.filter(Boolean)
						.join(' ')
				: feedback;
		drafts.push({
			draft: {
				mode: card.mode,
				category: isCategory(card.category) ? card.category : defaults.category,
				difficulty: card.difficulty,
				status: 'draft',
				source: 'ai_studio',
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
				editorNotes: warningNote,
				aiVerified: mode === 'bluff' ? sure : noteRow ? sure || ok : false
			},
			aiVerified: mode === 'bluff' ? sure : noteRow ? sure || ok : false,
			editorNotes: warningNote
		});
	}

	return { drafts, rejectedReasons };
}

export function parseAssistResponse(
	mode: Mode,
	payload: unknown,
	fallback: Partial<CardDraftInput>
): AssistResult | null {
	const root = asRecord(payload);
	if (!root) return null;
	const cardSource = asRecord(root.card) ?? root;
	const notes = text(root.notes) || text(root.feedback) || 'Suggested edits ready.';
	const sure = root.sure !== false;

	const merged: Record<string, unknown> = {
		...fallback,
		...cardSource,
		mode
	};

	const validated = validateCard(merged, {
		fallbackMode: mode,
		defaultCategory: fallback.category ?? (mode === 'bluff' ? 'idioms' : 'plans'),
		defaultDifficulty: fallback.difficulty ?? 2
	});

	if (validated.ok && validated.card) {
		const card = validated.card;
		return {
			card: {
				mode: card.mode,
				category: card.category,
				difficulty: card.difficulty,
				englishPrompt: card.englishPrompt,
				frenchTarget: card.frenchTarget,
				pronunciationNote: card.pronunciationNote ?? '',
				choices: card.choices,
				tiles: card.tiles,
				distractors: card.distractors,
				realMeaning: card.realMeaning,
				forbidden: card.forbidden,
				imposterHint: card.imposterHint,
				prompts: card.prompts,
				letters: card.letters
			},
			notes,
			sure
		};
	}

	// Even if partially complete, return cleaned fields so admin can finish tweaking
	const partial: Partial<CardDraftInput> = {
		mode,
		englishPrompt: text(cardSource.englishPrompt) || fallback.englishPrompt || '',
		frenchTarget: text(cardSource.frenchTarget) || fallback.frenchTarget || '',
		pronunciationNote: text(cardSource.pronunciationNote) || fallback.pronunciationNote || ''
	};
	if (isCategory(cardSource.category)) partial.category = cardSource.category;
	const diff = Number(cardSource.difficulty);
	if (diff === 1 || diff === 2 || diff === 3) partial.difficulty = diff;
	if (mode === 'eclair' && Array.isArray(cardSource.choices)) {
		partial.choices = cardSource.choices
			.map((item, idx) => {
				const row = asRecord(item);
				if (!row) return null;
				return {
					id: text(row.id) || ['a', 'b', 'c', 'd'][idx] || `c${idx}`,
					text: text(row.text),
					correct: row.correct === true
				};
			})
			.filter((c): c is { id: string; text: string; correct: boolean } => Boolean(c));
	}
	if (mode === 'phrase') {
		if (Array.isArray(cardSource.tiles)) {
			partial.tiles = cardSource.tiles.map((t) => text(t)).filter(Boolean);
		}
		if (Array.isArray(cardSource.distractors)) {
			partial.distractors = cardSource.distractors.map((t) => text(t)).filter(Boolean);
		}
	}
	if (mode === 'bluff' && typeof cardSource.realMeaning === 'string') {
		partial.realMeaning = text(cardSource.realMeaning);
	}
	if (mode === 'taboo' && Array.isArray(cardSource.forbidden)) {
		partial.forbidden = cardSource.forbidden.map((t) => text(t)).filter(Boolean);
	}
	if (mode === 'imposter' && typeof cardSource.imposterHint === 'string') {
		partial.imposterHint = text(cardSource.imposterHint);
	}
	if (mode === 'scattergories') {
		if (Array.isArray(cardSource.prompts)) {
			partial.prompts = cardSource.prompts.map((t) => text(t)).filter(Boolean);
		}
		if (Array.isArray(cardSource.letters)) {
			partial.letters = cardSource.letters
				.map((t) => text(t).toUpperCase().slice(0, 1))
				.filter(Boolean);
		}
	}

	return {
		card: partial,
		notes: validated.errors.length > 0 ? `${notes} (${validated.errors.join(' ')})` : notes,
		sure: false
	};
}

export function parseBrainstormResponse(payload: unknown): string[] {
	const root = asRecord(payload);
	const raw = root?.topics ?? root?.ideas ?? root?.suggestions;
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of raw) {
		const value = text(item).slice(0, 90);
		if (!value) continue;
		const key = value.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(value);
		if (out.length >= 8) break;
	}
	return out;
}

export async function brainstormStudioTopics(
	input: {
		mode: Mode;
		category: Category;
		categoryLabel?: string;
		difficulty: 1 | 2 | 3;
		avoidTopics?: string[];
	},
	signal?: AbortSignal,
	extra: { fetcher?: typeof fetch } = {}
): Promise<{ topics: string[]; model: string }> {
	const status = getAiStatus();
	if (!status.configured) {
		throw new Error('AI_API_KEY is not configured on the server.');
	}
	const label = input.categoryLabel?.trim() || categoryLabel(input.category);
	const diffLabel =
		input.difficulty === 1
			? 'beginner friendly'
			: input.difficulty === 2
				? 'everyday conversational'
				: 'spicy / idiomatic';
	const avoid = (input.avoidTopics ?? []).slice(0, 15);
	const response = await chat(
		[
			{
				role: 'system',
				content:
					'You brainstorm creative, playful, living-room-safe theme prompts for a Canadian French party learning game. Return JSON only: {"topics":["short theme 1", ...]} with exactly 6 crisp ideas (4–8 words each).'
			},
			{
				role: 'user',
				content: [
					`Game mode: ${input.mode}`,
					`Category: ${label} (${input.category})`,
					`Difficulty: ${diffLabel}`,
					avoid.length > 0 ? `Avoid repeating these topics: ${JSON.stringify(avoid)}` : '',
					'Make them specific, vivid, fun for teens/adults learning Canadian French, and diverse.'
				]
					.filter(Boolean)
					.join('\n')
			}
		],
		signal,
		0.95,
		{ throwOnError: true, maxTokens: 400, fetcher: extra.fetcher }
	);
	const topics = parseBrainstormResponse(response);
	if (topics.length === 0) {
		throw new Error('AI did not return topic suggestions.');
	}
	return { topics, model: status.model };
}

const PARALLEL_ANGLES = [
	'Focus on common everyday conversations and relatable reactions.',
	'Focus on playful, funny, or slightly unexpected twists on the theme.',
	'Focus on punchy, memorable colloquial phrasing and lively scenarios.'
] as const;

function planInitialChunks(count: number): number[] {
	if (count <= 8) return [count + (count >= 4 ? 2 : 1)];
	if (count <= 14) {
		const half = Math.ceil(count / 2);
		return [half + 1, count - half + 1];
	}
	const third = Math.ceil(count / 3);
	const rem = count - third * 2;
	return [third + 1, third + 1, Math.max(2, rem + 1)];
}

async function runSingleWave(
	options: StudioGenerateOptions,
	waveAsk: number,
	angleHint: string | undefined,
	signal: AbortSignal | undefined,
	throwOnError: boolean,
	fetcher?: typeof fetch
): Promise<{
	draftedCount: number;
	drafts: ReviewedStudioDraft[];
	rejectedReasons: string[];
}> {
	const drafted = await chat(
		[
			{
				role: 'system',
				content:
					'You write Canadian French party-game cards. Reply with JSON only. The French must sound natural and idiomatic. Always produce the exact number of cards requested.'
			},
			{ role: 'user', content: studioBatchPrompt(options, waveAsk, angleHint) }
		],
		signal,
		0.85,
		{ throwOnError, maxTokens: 4096, fetcher }
	);

	const draftedCards = asRecord(drafted)?.cards;
	const list = Array.isArray(draftedCards) ? draftedCards : [];
	if (list.length === 0) {
		if (throwOnError) {
			throw new Error('AI provider returned no draft cards. Check your AI_MODEL and AI_API_KEY.');
		}
		return { draftedCount: 0, drafts: [], rejectedReasons: [] };
	}

	const edited = await chat(
		[
			{
				role: 'system',
				content:
					'You are a strict Canadian French copy editor. Fix accents, agreement, gender, and natural phrasing. For eclair, ensure exactly 4 unique choices, the correct choice matches frenchTarget, all 4 choices match terminal punctuation (? vs .) and length band, and distractors are plausible near-misses sharing topic keywords (no obvious one-word giveaways—rewrite weak distractors!). For phrase, ensure tiles join cleanly to frenchTarget and distractors do not overlap tiles. For bluff, set sure=false if you are not 100% certain the idiom is real. For taboo, ensure 3 unique forbidden words none equal to the target. For imposter, ensure imposterHint is broad and does not reveal frenchTarget. For scattergories, ensure prompts has exactly 4 distinct bilingual category prompts. Return JSON {"notes":[{"ok":true,"sure":true,"feedback":"short note","card":{...}}]} with the exact same number of items and order.'
			},
			{ role: 'user', content: JSON.stringify({ mode: options.mode, cards: list }) }
		],
		signal,
		0.35,
		{ maxTokens: 4096, fetcher }
	);

	const notesRaw = asRecord(edited)?.notes;
	const parsed = parseStudioBatchResponse(
		options.mode,
		list,
		Array.isArray(notesRaw) ? notesRaw : undefined,
		{ category: options.category, difficulty: options.difficulty }
	);
	return {
		draftedCount: list.length,
		drafts: parsed.drafts,
		rejectedReasons: parsed.rejectedReasons
	};
}

export async function generateStudioBatch(
	options: StudioGenerateOptions,
	signal?: AbortSignal,
	extra: { fetcher?: typeof fetch } = {}
): Promise<StudioGenerateResult> {
	const status = getAiStatus();
	if (!status.configured) {
		throw new Error('AI_API_KEY is not configured on the server.');
	}
	const count = Math.min(20, Math.max(1, Math.round(options.count)));

	const accepted: ReviewedStudioDraft[] = [];
	const avoidList = [...(options.avoidTargets ?? [])];
	const seenTargets = new Set<string>(avoidList.map((t) => normFrench(t)).filter(Boolean));
	const rejectedReasons: string[] = [];
	let skippedDuplicates = 0;
	let totalDrafted = 0;
	let waves = 0;

	const collect = (waveResult: {
		draftedCount: number;
		drafts: ReviewedStudioDraft[];
		rejectedReasons: string[];
	}): number => {
		totalDrafted += waveResult.draftedCount;
		rejectedReasons.push(...waveResult.rejectedReasons);
		let added = 0;
		for (const item of waveResult.drafts) {
			if (accepted.length >= count) break;
			const target = item.draft.frenchTarget;
			const key = normFrench(target);
			if (!key || seenTargets.has(key)) {
				skippedDuplicates += 1;
				rejectedReasons.push(`Duplicate skipped: "${target}".`);
				continue;
			}
			const nearMatch = findNearDuplicate(target, avoidList);
			if (nearMatch) {
				skippedDuplicates += 1;
				rejectedReasons.push(`Near duplicate skipped: "${target}" (close to "${nearMatch}").`);
				continue;
			}
			seenTargets.add(key);
			avoidList.push(target);
			accepted.push(item);
			added += 1;
		}
		return added;
	};

	// Stage 1: run initial chunks in parallel so 10-20 card batches finish in ~10-20s instead of timing out.
	const initialChunks = planInitialChunks(count);
	waves += 1;
	const settled = await Promise.allSettled(
		initialChunks.map((ask, idx) =>
			runSingleWave(
				{ ...options, count: ask, avoidTargets: avoidList },
				ask,
				initialChunks.length > 1 ? PARALLEL_ANGLES[idx % PARALLEL_ANGLES.length] : undefined,
				signal,
				true,
				extra.fetcher
			)
		)
	);

	let firstError: Error | null = null;
	for (const outcome of settled) {
		if (outcome.status === 'fulfilled') {
			collect(outcome.value);
		} else if (!firstError) {
			firstError =
				outcome.reason instanceof Error
					? outcome.reason
					: new Error(String(outcome.reason ?? 'Wave failed'));
		}
	}

	if (accepted.length === 0 && firstError) {
		throw firstError;
	}

	// Stage 2: up to 2 fast top-up waves if rejections or duplicates left us short of the requested count.
	let topUps = 0;
	while (accepted.length < count && topUps < 2 && !signal?.aborted) {
		topUps += 1;
		waves += 1;
		const remaining = count - accepted.length;
		const ask = Math.min(8, remaining + 1);
		try {
			const result = await runSingleWave(
				{ ...options, count: ask, avoidTargets: avoidList },
				ask,
				'Fresh angle distinct from all previous cards.',
				signal,
				false,
				extra.fetcher
			);
			const added = collect(result);
			if (added === 0) break;
		} catch {
			// Preserve already-accepted cards rather than failing the whole batch on a late timeout.
			break;
		}
	}

	if (accepted.length === 0) {
		throw new Error('AI provider returned no valid cards. Try adjusting the topic or retrying.');
	}

	const finalDrafts = accepted.slice(0, count);
	return {
		drafts: finalDrafts,
		requestedCount: count,
		draftedCount: totalDrafted,
		rejectedCount: Math.max(0, totalDrafted - finalDrafts.length),
		skippedDuplicates,
		rejectedReasons: rejectedReasons.slice(0, 12),
		waves,
		model: status.model
	};
}

export async function completeCardFields(
	input: Partial<CardDraftInput> & { mode: Mode; topicHint?: string },
	signal?: AbortSignal
): Promise<AssistResult> {
	const status = getAiStatus();
	if (!status.configured) {
		throw new Error('AI_API_KEY is not configured on the server.');
	}
	const response = await chat(
		[
			{
				role: 'system',
				content:
					'You help a teacher/admin finish creating a Canadian French party-game card. Fill in all missing fields while preserving what the admin already provided. Reply with JSON only: {"card":{...},"notes":"short summary","sure":true}.'
			},
			{
				role: 'user',
				content: [
					`Mode: ${input.mode}`,
					modeSchemaInstruction(input.mode),
					input.topicHint ? `Idea / hint: ${input.topicHint}` : '',
					`Current partial card: ${JSON.stringify(input)}`,
					`Example style: ${JSON.stringify(sampleVoice(input.mode)[0])}`
				]
					.filter(Boolean)
					.join('\n')
			}
		],
		signal,
		0.65,
		{ throwOnError: true }
	);
	const parsed = parseAssistResponse(input.mode, response, input);
	if (!parsed) throw new Error('AI did not return a valid completion.');
	return parsed;
}

export async function polishCard(
	input: Partial<CardDraftInput> & { mode: Mode },
	signal?: AbortSignal
): Promise<AssistResult> {
	const status = getAiStatus();
	if (!status.configured) {
		throw new Error('AI_API_KEY is not configured on the server.');
	}
	const response = await chat(
		[
			{
				role: 'system',
				content:
					'You are a Canadian French copy editor for a party learning game. Improve accents, grammar, agreement, natural Québécois/Canadian phrasing, pronunciationNote clarity, and distractor/forbidden quality without changing the intended meaning. For bluff, set sure=false if you cannot swear the idiom is real. Reply with JSON only: {"card":{...},"notes":"what you improved or verified","sure":true}.'
			},
			{
				role: 'user',
				content: [
					`Mode: ${input.mode}`,
					modeSchemaInstruction(input.mode),
					`Card to polish: ${JSON.stringify(input)}`
				].join('\n')
			}
		],
		signal,
		0.3,
		{ throwOnError: true }
	);
	const parsed = parseAssistResponse(input.mode, response, input);
	if (!parsed) throw new Error('AI did not return a valid polish suggestion.');
	return parsed;
}

export async function authorGame(
	settings: GameSettings,
	signal: AbortSignal,
	options: { fallbackPool?: Card[]; shuffleFallback?: boolean } = {}
): Promise<{ cards: Card[]; note: string; aiCards: Card[] }> {
	const mode: Mode = settings.mode === 'mix' ? 'eclair' : settings.mode;
	const count = targetCount(settings);
	const house = () => assemblePile(mode, [], undefined, settings, count, options);
	if (!settings.ai || !serverEnv('AI_API_KEY')) {
		const pile = house();
		return { cards: pile.cards, note: 'House deck', aiCards: [] };
	}
	try {
		const drafted = await chat(
			[
				{
					role: 'system',
					content:
						'You write French party-game cards. Reply with JSON only. The French must be something a person would actually say.'
				},
				{ role: 'user', content: authorPrompt(settings, mode, count) }
			],
			signal
		);
		const draftedCards = asRecord(drafted)?.cards;
		const list = Array.isArray(draftedCards) ? draftedCards : [];
		const edited = await chat(
			[
				{
					role: 'system',
					content:
						'You edit Canadian French. Fix accents, agreement, and gender. Reject a bluff if you will not swear the idiom is real. Reject a taboo card with fewer than 3 forbidden words or a forbidden word that is the target. For imposter, ensure imposterHint does not reveal frenchTarget. For scattergories, ensure 4 unique category prompts. Return JSON {"notes":[{"ok":true,"sure":true,"card":{...}}]} in the same order.'
				},
				{ role: 'user', content: JSON.stringify({ mode, cards: list }) }
			],
			signal
		);
		const notesRaw = asRecord(edited)?.notes;
		const notes = Array.isArray(notesRaw)
			? notesRaw.map((note) => {
					const row = asRecord(note);
					return {
						ok: row?.ok !== false,
						sure: row?.sure === true,
						card: row?.card
					};
				})
			: list.map(() => ({ ok: mode !== 'bluff', sure: false }));
		let pile = assemblePile(mode, list, notes, settings, count, options);
		if (pile.filled === count) {
			const retry = await chat(
				[
					{ role: 'system', content: 'Rewrite the rejected cards. JSON only: {"cards":[...]}.' },
					{ role: 'user', content: authorPrompt(settings, mode, count) }
				],
				signal
			);
			const retryCards = asRecord(retry)?.cards;
			if (Array.isArray(retryCards)) {
				pile = assemblePile(
					mode,
					retryCards,
					retryCards.map(() => ({ ok: true, sure: false })),
					settings,
					count,
					options
				);
			}
		}
		const note =
			pile.filled > 0 ? `Fresh cards, ${pile.filled} filled from the house deck` : 'Fresh cards';
		return { cards: pile.cards, note, aiCards: pile.acceptedCards };
	} catch {
		const pile = house();
		return { cards: pile.cards, note: 'House deck', aiCards: [] };
	}
}
