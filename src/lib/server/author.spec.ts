import { afterEach, describe, expect, it } from 'vitest';
import {
	assemblePile,
	brainstormStudioTopics,
	generateStudioBatch,
	parseAssistResponse,
	parseBrainstormResponse,
	parseStudioBatchResponse,
	reviewCard
} from './author';
import {
	CATEGORY_CATALOG,
	defaultSettings,
	isCategory,
	normalizeCategorySlug
} from '../game/settings';

const ORIGINAL_KEY = process.env.AI_API_KEY;
afterEach(() => {
	if (ORIGINAL_KEY === undefined) delete process.env.AI_API_KEY;
	else process.env.AI_API_KEY = ORIGINAL_KEY;
});

describe('author review', () => {
	it('keeps a clean éclair card and rejects a duplicate choice', () => {
		const good = reviewCard('eclair', {
			englishPrompt: 'See you later.',
			frenchTarget: 'À plus.',
			choices: [
				{ text: 'À plus.', correct: true },
				{ text: 'À demain.', correct: false },
				{ text: 'Salut.', correct: false },
				{ text: 'Merci.', correct: false }
			]
		});
		expect(good?.frenchTarget).toBe('À plus.');
		const bad = reviewCard('eclair', {
			englishPrompt: 'See you later.',
			frenchTarget: 'À plus.',
			choices: [
				{ text: 'À plus.', correct: true },
				{ text: 'À plus.', correct: false },
				{ text: 'Salut.', correct: false },
				{ text: 'Merci.', correct: false }
			]
		});
		expect(bad).toBeNull();
	});

	it('rejects a bluff the editor will not stand behind and a bad taboo card', () => {
		const bluff = reviewCard(
			'bluff',
			{
				englishPrompt: 'What does it mean?',
				frenchTarget: 'Poser un lapin',
				realMeaning: 'To stand someone up.'
			},
			{ ok: true, sure: false }
		);
		expect(bluff).toBeNull();
		const trusted = reviewCard(
			'bluff',
			{
				englishPrompt: 'What does it mean?',
				frenchTarget: 'Poser un lapin',
				realMeaning: 'To stand someone up.'
			},
			{ ok: true, sure: true }
		);
		expect(trusted?.realMeaning).toMatch(/stand/);
		expect(
			reviewCard('taboo', {
				englishPrompt: 'Winter',
				frenchTarget: 'l’hiver',
				forbidden: ['l’hiver', 'froid', 'janvier']
			})
		).toBeNull();
	});

	it('fills rejected slots from the house deck', () => {
		const settings = defaultSettings('eclair');
		const pile = assemblePile('eclair', [{}], [{ ok: false }], settings, 3);
		expect(pile.cards).toHaveLength(3);
		expect(pile.filled).toBe(3);
		expect(pile.cards.every((card) => card.mode === 'eclair')).toBe(true);
	});

	it('parses Studio AI batch drafts with editor notes and bluff verification warnings', () => {
		const parsed = parseStudioBatchResponse(
			'bluff',
			[
				{
					englishPrompt: 'What does this line mean?',
					frenchTarget: 'Avoir le cœur gros',
					realMeaning: 'To feel heartbroken.'
				},
				{
					englishPrompt: 'What does this line mean?',
					frenchTarget: 'Faux idiome',
					realMeaning: 'Made up.'
				}
			],
			[
				{ ok: true, sure: false, feedback: 'Check if Québécois or general French.' },
				{ ok: false, sure: false, feedback: 'Invented idiom.' }
			],
			{ category: 'idioms', difficulty: 2 }
		);
		expect(parsed.drafts).toHaveLength(1);
		expect(parsed.drafts[0]?.aiVerified).toBe(false);
		expect(parsed.drafts[0]?.editorNotes).toContain('verify before approving');
		expect(parsed.rejectedReasons).toEqual(['Invented idiom.']);
	});

	it('parses single-card AI assist responses cleanly', () => {
		const res = parseAssistResponse(
			'taboo',
			{
				card: {
					englishPrompt: 'Snowstorm',
					frenchTarget: 'une tempête de neige',
					forbidden: ['hiver', 'vent', 'blanc']
				},
				notes: 'Added 3 distinct taboo words.',
				sure: true
			},
			{ mode: 'taboo', category: 'out', difficulty: 1 }
		);
		expect(res?.card.forbidden).toEqual(['hiver', 'vent', 'blanc']);
		expect(res?.sure).toBe(true);
	});

	it('chunks and tops up across multiple waves to return exact requested count (15) without duplicates', async () => {
		process.env.AI_API_KEY = 'sk-test-multiwave';
		let seq = 0;
		let callIndex = 0;
		const fakeFetch: typeof fetch = (_input, init) => {
			callIndex += 1;
			const rawBody = typeof init?.body === 'string' ? init.body : '{}';
			const parsedBody = JSON.parse(rawBody) as {
				messages?: { role: string; content: string }[];
			};
			const sys = parsedBody.messages?.[0]?.content ?? '';
			// Pass 1 (author): produce 6 unique valid taboo cards + 1 duplicate of an earlier card
			if (sys.includes('Canadian French party-game cards')) {
				const cards = [];
				for (let i = 0; i < 6; i += 1) {
					seq += 1;
					cards.push({
						mode: 'taboo',
						category: 'winter',
						difficulty: 1,
						englishPrompt: `Snow item ${seq}`,
						frenchTarget: `mot hiver ${seq}`,
						forbidden: [`indiceA${seq}`, `indiceB${seq}`, `indiceC${seq}`]
					});
				}
				// Inject a duplicate of card #1 on later waves to test cross-wave dedupe
				cards.push({
					mode: 'taboo',
					category: 'winter',
					difficulty: 1,
					englishPrompt: 'Snow item 1',
					frenchTarget: 'mot hiver 1',
					forbidden: ['indiceA1', 'indiceB1', 'indiceC1']
				});
				return Promise.resolve(
					new Response(
						JSON.stringify({ choices: [{ message: { content: JSON.stringify({ cards }) } }] }),
						{
							status: 200,
							headers: { 'Content-Type': 'application/json' }
						}
					)
				);
			}
			// Pass 2 (editor): accept all passed cards
			const userPayload = JSON.parse(parsedBody.messages?.[1]?.content ?? '{}') as {
				cards?: unknown[];
			};
			const notes = (userPayload.cards ?? []).map((card) => ({
				ok: true,
				sure: true,
				feedback: 'Clean',
				card
			}));
			return Promise.resolve(
				new Response(
					JSON.stringify({ choices: [{ message: { content: JSON.stringify({ notes }) } }] }),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					}
				)
			);
		};

		const result = await generateStudioBatch(
			{ mode: 'taboo', category: 'winter', difficulty: 1, count: 15, topic: 'Snowstorm' },
			undefined,
			{ fetcher: fakeFetch }
		);

		expect(result.drafts).toHaveLength(15);
		expect(result.requestedCount).toBe(15);
		expect(result.skippedDuplicates).toBeGreaterThanOrEqual(1);
		expect(result.waves).toBeGreaterThanOrEqual(1);
		expect(callIndex).toBe(6);
		const uniqueTargets = new Set(result.drafts.map((d) => d.draft.frenchTarget));
		expect(uniqueTargets.size).toBe(15);
	});

	it('brainstorms topics and validates built-in + custom category slugs', async () => {
		expect(CATEGORY_CATALOG.length).toBe(12);
		expect(normalizeCategorySlug('Road Trips & Camping!')).toBe('road-trips-camping');
		expect(isCategory('winter')).toBe(true);
		expect(isCategory('road-trips-camping')).toBe(true);
		expect(isCategory('../bad')).toBe(false);
		expect(parseBrainstormResponse({ topics: ['A', 'a', 'B'] })).toEqual(['A', 'B']);

		process.env.AI_API_KEY = 'sk-test-brainstorm';
		const fakeFetch: typeof fetch = () =>
			Promise.resolve(
				new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: JSON.stringify({
										topics: ['Snowbank shovelling struggles', 'Late-night poutine run']
									})
								}
							}
						]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);
		const ideas = await brainstormStudioTopics(
			{ mode: 'eclair', category: 'winter', difficulty: 2 },
			undefined,
			{ fetcher: fakeFetch }
		);
		expect(ideas.topics).toEqual(['Snowbank shovelling struggles', 'Late-night poutine run']);
	});

	it('parses Studio AI batch drafts for imposter and scattergories modes', () => {
		const imp = parseStudioBatchResponse(
			'imposter',
			[
				{
					englishPrompt: 'Ice skates',
					frenchTarget: 'des patins à glace',
					imposterHint: 'Winter sport gear'
				}
			],
			[{ ok: true, sure: true, feedback: 'Great' }],
			{ category: 'winter', difficulty: 1 }
		);
		expect(imp.drafts).toHaveLength(1);
		expect(imp.drafts[0]?.draft.imposterHint).toBe('Winter sport gear');

		const scat = parseStudioBatchResponse(
			'scattergories',
			[
				{
					englishPrompt: 'Winter cabin',
					frenchTarget: 'Au chalet',
					prompts: ['Un vêtement', 'Une boisson chaude', 'Une activité', 'Un objet']
				}
			],
			[{ ok: true, sure: true, feedback: 'Clean' }],
			{ category: 'winter', difficulty: 2 }
		);
		expect(scat.drafts).toHaveLength(1);
		expect(scat.drafts[0]?.draft.prompts).toHaveLength(4);
	});
});
