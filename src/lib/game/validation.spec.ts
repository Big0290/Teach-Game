import { describe, expect, it } from 'vitest';
import { cards } from '../deck/cards';
import { tokenizeFrenchPhrase, validateCard } from './validation';

describe('card validation', () => {
	it('accepts every card in the built-in house deck', () => {
		expect(cards.length).toBeGreaterThan(0);
		for (const card of cards) {
			const result = validateCard(card);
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
});
