import { describe, expect, it } from 'vitest';
import { cards } from '../deck/cards';
import {
	auditEclairDistractors,
	findNearDuplicate,
	isNearDuplicateFrench,
	tokenizeFrenchPhrase,
	validateCard
} from './validation';

describe('card validation', () => {
	it('accepts every card in the built-in house deck including strict Éclair distractor audits', () => {
		expect(cards.length).toBeGreaterThan(0);
		const ids = new Set<string>();
		for (const card of cards) {
			expect(ids.has(card.id), `Duplicate house card id: ${card.id}`).toBe(false);
			ids.add(card.id);
			const result = validateCard(card, { strictDistractors: card.mode === 'eclair' });
			expect(result.ok, `Card ${card.id} failed: ${result.errors.join('; ')}`).toBe(true);
		}
	});

	it('catches invalid eclair choices', () => {
		const res = validateCard({
			mode: 'eclair',
			category: 'plans',
			difficulty: 1,
			englishPrompt: 'See you soon',
			frenchTarget: 'À bientôt',
			choices: [
				{ id: 'a', text: 'Salut', correct: true },
				{ id: 'b', text: 'Salut', correct: false },
				{ id: 'c', text: 'Merci', correct: false }
			]
		});
		expect(res.ok).toBe(false);
		expect(res.errors.length).toBeGreaterThanOrEqual(2);
	});

	it('catches overlapping phrase distractors and mismatched tiles', () => {
		const mismatch = validateCard({
			mode: 'phrase',
			category: 'food',
			difficulty: 1,
			englishPrompt: 'Two coffees',
			frenchTarget: 'Deux cafés',
			tiles: ['Trois', 'cafés'],
			distractors: ['un']
		});
		expect(mismatch.ok).toBe(false);

		const overlap = validateCard({
			mode: 'phrase',
			category: 'food',
			difficulty: 1,
			englishPrompt: 'Two coffees',
			frenchTarget: 'Deux cafés',
			tiles: ['Deux', 'cafés'],
			distractors: ['deux']
		});
		expect(overlap.ok).toBe(false);
	});

	it('validates bluff and taboo rules strictly', () => {
		const badBluff = validateCard({
			mode: 'bluff',
			category: 'idioms',
			difficulty: 2,
			englishPrompt: 'What does it mean?',
			frenchTarget: 'Poser un lapin',
			realMeaning: 'Poser un lapin'
		});
		expect(badBluff.ok).toBe(false);

		const badTaboo = validateCard({
			mode: 'taboo',
			category: 'out',
			difficulty: 1,
			englishPrompt: 'Winter',
			frenchTarget: 'l’hiver',
			forbidden: ['neige', 'Neige', 'froid']
		});
		expect(badTaboo.ok).toBe(false);
	});

	it('tokenizes French phrases cleanly for tile creation', () => {
		expect(tokenizeFrenchPhrase('Tu veux qu’on se voie après l’école ?')).toEqual([
			'Tu',
			'veux',
			'qu’on',
			'se',
			'voie',
			'après',
			'l’école'
		]);
	});

	it('flags punctuation tells, length outliers, and cognate giveaways in Éclair distractors', () => {
		// Question mark tell
		const punctIssues = auditEclairDistractors(
			[
				{ id: 'a', text: 'On partage les frites ?', correct: true },
				{ id: 'b', text: 'Les frites sont froides.', correct: false },
				{ id: 'c', text: 'Je veux de l’eau.', correct: false },
				{ id: 'd', text: 'On rentre vite.', correct: false }
			],
			'Want to split the fries?'
		);
		expect(punctIssues.some((e) => e.includes('?'))).toBe(true);

		// Cognate giveaway ("poutine" only in correct choice)
		const cognateIssues = auditEclairDistractors(
			[
				{ id: 'a', text: 'Je vais prendre une poutine, s’il vous plaît.', correct: true },
				{ id: 'b', text: 'Je vais prendre un café noir, s’il vous plaît.', correct: false },
				{ id: 'c', text: 'Je vais commander une salade, merci beaucoup.', correct: false },
				{ id: 'd', text: 'Je vais manger du fromage, merci beaucoup.', correct: false }
			],
			'I will take a poutine, please.'
		);
		expect(cognateIssues.some((e) => e.includes('poutine'))).toBe(true);
	});

	it('detects fuzzy near-duplicates while keeping distinct cards separate', () => {
		expect(
			isNearDuplicateFrench(
				'Tu veux qu’on se voie après l’école demain ?',
				'Tu veux qu’on se voie après l’école ?'
			).similar
		).toBe(true);
		expect(isNearDuplicateFrench('les poutines', 'la poutine').similar).toBe(true);
		expect(isNearDuplicateFrench('mot hiver 1', 'mot hiver 2').similar).toBe(false);
		expect(
			findNearDuplicate('Une grosse tempête de neige', ['La tempête de neige', 'Un café glacé'])
		).toBe('La tempête de neige');
	});

	it('validates imposter and scattergories cards strictly', () => {
		expect(
			validateCard({
				mode: 'imposter',
				category: 'food',
				difficulty: 1,
				englishPrompt: 'Poutine',
				frenchTarget: 'la poutine',
				imposterHint: 'la poutine'
			}).ok
		).toBe(false);

		expect(
			validateCard({
				mode: 'imposter',
				category: 'food',
				difficulty: 1,
				englishPrompt: 'Poutine',
				frenchTarget: 'la poutine',
				imposterHint: 'Classic Québec comfort food'
			}).ok
		).toBe(true);

		expect(
			validateCard({
				mode: 'scattergories',
				category: 'food',
				difficulty: 1,
				englishPrompt: 'Kitchen',
				frenchTarget: 'À la cuisine',
				prompts: ['A', 'B', 'C']
			}).ok
		).toBe(false);

		const scValid = validateCard({
			mode: 'scattergories',
			category: 'food',
			difficulty: 1,
			englishPrompt: 'Kitchen',
			frenchTarget: 'À la cuisine',
			prompts: ['Un fruit', 'Une boisson', 'Un plat', 'Un objet'],
			letters: ['é', 'c', 'C']
		});
		expect(scValid.ok).toBe(true);
		expect(scValid.card?.letters).toEqual(['E', 'C']);
	});
});
