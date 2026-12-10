import { afterEach, describe, expect, it } from 'vitest';
import {
	judgeScatterRound,
	normalizeScatterAnswer,
	precheckScatterAnswer,
	scoreScatterCategories,
	type ScatterVerdict
} from './scatter-judge';

const ORIGINAL_KEY = process.env.AI_API_KEY;
afterEach(() => {
	if (ORIGINAL_KEY === undefined) delete process.env.AI_API_KEY;
	else process.env.AI_API_KEY = ORIGINAL_KEY;
});

describe('scatter-judge', () => {
	it('strips leading French articles and folds accents when checking starting letter', () => {
		expect(normalizeScatterAnswer("L'éléphant")).toEqual({ core: 'éléphant', firstLetter: 'E' });
		expect(normalizeScatterAnswer('une crème glacée')).toEqual({
			core: 'crème glacée',
			firstLetter: 'C'
		});
		expect(normalizeScatterAnswer('ça marche')).toEqual({ core: 'ça marche', firstLetter: 'C' });

		expect(precheckScatterAnswer('Érable', 'E').ok).toBe(true);
		expect(precheckScatterAnswer('le café', 'C').ok).toBe(true);
		expect(precheckScatterAnswer('la pomme', 'C')).toMatchObject({
			ok: false,
			status: 'invalid'
		});
		expect(precheckScatterAnswer('   ', 'C')).toMatchObject({ ok: false, status: 'empty' });
	});

	it('uses batched AI judging when configured and falls back cleanly when offline', async () => {
		process.env.AI_API_KEY = 'sk-test-scatter';
		const fakeFetch: typeof fetch = () =>
			Promise.resolve(
				new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: JSON.stringify({
										verdicts: [
											{ id: '0::cafe', valid: true, reason: '', correction: 'café' },
											{ id: '0::chair', valid: false, reason: 'English word, not French' }
										]
									})
								}
							}
						]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);

		const aiResult = await judgeScatterRound({
			letter: 'C',
			prompts: ['Une boisson (A drink)'],
			entries: [
				{ playerId: 'p1', categoryIndex: 0, raw: 'le cafe' },
				{ playerId: 'p2', categoryIndex: 0, raw: 'chair' },
				{ playerId: 'p3', categoryIndex: 0, raw: 'pomme' }
			],
			fetcher: fakeFetch
		});

		expect(aiResult.judgedBy).toBe('ai');
		expect(aiResult.verdicts.get('p1:0')).toMatchObject({ valid: true, correction: 'café' });
		expect(aiResult.verdicts.get('p2:0')).toMatchObject({
			valid: false,
			reason: 'English word, not French'
		});
		expect(aiResult.verdicts.get('p3:0')).toMatchObject({ valid: false });

		// Fallback when fetch fails
		const fallbackResult = await judgeScatterRound({
			letter: 'C',
			prompts: ['Une boisson (A drink)'],
			entries: [
				{ playerId: 'p1', categoryIndex: 0, raw: 'café' },
				{ playerId: 'p2', categoryIndex: 0, raw: 'banane' }
			],
			fetcher: () => Promise.reject(new Error('offline'))
		});
		expect(fallbackResult.judgedBy).toBe('fallback');
		expect(fallbackResult.verdicts.get('p1:0')?.valid).toBe(true);
		expect(fallbackResult.verdicts.get('p2:0')?.valid).toBe(false);
	});

	it('zeros duplicate valid answers (ignoring articles) and awards unique + full-sheet bonuses', () => {
		const verdicts = new Map<string, ScatterVerdict>([
			['p1:0', { raw: 'le café', valid: true }],
			['p2:0', { raw: 'un café', valid: true }],
			['p1:1', { raw: 'croissant', valid: true }],
			['p2:1', { raw: 'crêpe', valid: true }],
			['p1:2', { raw: 'couteau', valid: true }],
			['p2:2', { raw: 'cuillère', valid: true }]
		]);

		const scored = scoreScatterCategories({
			prompts: ['Boisson', 'Plat', 'Objet'],
			players: [
				{
					badge: {
						playerId: 'p1',
						name: 'Alex',
						avatar: '🦊',
						avatarColor: '#dff25a',
						avatarUrl: null
					},
					promptCount: 3
				},
				{
					badge: {
						playerId: 'p2',
						name: 'Sam',
						avatar: '🐻',
						avatarColor: '#ff4d1c',
						avatarUrl: null
					},
					promptCount: 3
				}
			],
			verdicts,
			uniquePoints: 300,
			roundMultiplier: 1
		});

		expect(scored.duplicateCount).toBe(2);
		expect(
			scored.categories[0]?.answers.every((a) => a.status === 'duplicate' && a.points === 0)
		).toBe(true);
		// Each player got 2 unique answers (600 pts), no full-sheet bonus because cat 0 was a duplicate
		expect(scored.pointsByPlayer.get('p1')).toBe(600);
		expect(scored.pointsByPlayer.get('p2')).toBe(600);

		// Now flip p2's duplicate to invalid -> p1 becomes unique on all 3 categories (+900 + 200 full sheet = 1100)!
		verdicts.set('p2:0', { raw: 'un café', valid: false, reason: 'Rejected by host' });
		const afterOverride = scoreScatterCategories({
			prompts: ['Boisson', 'Plat', 'Objet'],
			players: [
				{
					badge: {
						playerId: 'p1',
						name: 'Alex',
						avatar: '🦊',
						avatarColor: '#dff25a',
						avatarUrl: null
					},
					promptCount: 3
				},
				{
					badge: {
						playerId: 'p2',
						name: 'Sam',
						avatar: '🐻',
						avatarColor: '#ff4d1c',
						avatarUrl: null
					},
					promptCount: 3
				}
			],
			verdicts,
			uniquePoints: 300,
			roundMultiplier: 1
		});
		expect(afterOverride.pointsByPlayer.get('p1')).toBe(1100);
		expect(afterOverride.pointsByPlayer.get('p2')).toBe(600);
	});
});
