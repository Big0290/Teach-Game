import type { Card } from '../game/types';

function choice(id: string, text: string, correct = false) {
	return { id, text, correct };
}

export const cards: Card[] = [
	{
		id: 'e1',
		mode: 'eclair',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Want to hang out after school?',
		frenchTarget: 'Tu veux qu’on se voie après l’école ?',
		pronunciationNote: 'The n in “on” is nasal. Don’t say a hard n.',
		choices: [
			choice('a', 'Tu veux qu’on se voie après l’école ?', true),
			choice('b', 'Tu veux que je parte maintenant ?'),
			choice('c', 'On se voit jamais, non ?'),
			choice('d', 'Quelle heure est-il ?')
		]
	},
	{
		id: 'e2',
		mode: 'eclair',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'I’ll take a poutine, please.',
		frenchTarget: 'Je vais prendre une poutine, s’il vous plaît.',
		pronunciationNote: '“Plaît” rhymes with “play.” The s in “vous” is silent.',
		choices: [
			choice('a', 'Je vais prendre une poutine, s’il vous plaît.', true),
			choice('b', 'Je vais prendre un café noir.'),
			choice('c', 'L’addition, s’il vous plaît.'),
			choice('d', 'Je n’ai pas faim.')
		]
	},
	{
		id: 'e3',
		mode: 'eclair',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'I forgot my homework.',
		frenchTarget: 'J’ai oublié mes devoirs.',
		pronunciationNote: '“Oublié” ends like “ay.” The s on “devoirs” is silent.',
		choices: [
			choice('a', 'J’ai oublié mes devoirs.', true),
			choice('b', 'J’ai fini mes devoirs.'),
			choice('c', 'J’ai perdu mon sac.'),
			choice('d', 'Je suis en retard.')
		]
	},
	{
		id: 'e4',
		mode: 'eclair',
		category: 'out',
		difficulty: 2,
		englishPrompt: 'This song is a banger.',
		frenchTarget: 'Cette toune est malade.',
		pronunciationNote: '“Toune” is Québec for a song. “Malade” here means awesome, not sick.',
		choices: [
			choice('a', 'Cette toune est malade.', true),
			choice('b', 'Cette toune est plate.'),
			choice('c', 'Ce film est trop long.'),
			choice('d', 'J’ai mal à la tête.')
		]
	},
	{
		id: 'e5',
		mode: 'eclair',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'I’m running late.',
		frenchTarget: 'Je suis en retard.',
		choices: [
			choice('a', 'Je suis en retard.', true),
			choice('b', 'Je suis déjà là.'),
			choice('c', 'Je suis fatigué.'),
			choice('d', 'Je suis partant.')
		]
	},
	{
		id: 'e6',
		mode: 'eclair',
		category: 'food',
		difficulty: 2,
		englishPrompt: 'Want to split the fries?',
		frenchTarget: 'On partage les frites ?',
		choices: [
			choice('a', 'On partage les frites ?', true),
			choice('b', 'On commande une pizza ?'),
			choice('c', 'Les frites sont froides.'),
			choice('d', 'Je veux juste de l’eau.')
		]
	},
	{
		id: 'e7',
		mode: 'eclair',
		category: 'school',
		difficulty: 2,
		englishPrompt: 'The teacher is in a mood.',
		frenchTarget: 'Le prof est de mauvais poil.',
		choices: [
			choice('a', 'Le prof est de mauvais poil.', true),
			choice('b', 'Le prof est super chill.'),
			choice('c', 'Le cours est annulé.'),
			choice('d', 'J’ai une bonne note.')
		]
	},
	{
		id: 'e8',
		mode: 'eclair',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Let’s bounce.',
		frenchTarget: 'On s’en va.',
		choices: [
			choice('a', 'On s’en va.', true),
			choice('b', 'On reste ici.'),
			choice('c', 'On recommence.'),
			choice('d', 'On a le temps.')
		]
	},
	{
		id: 'e9',
		mode: 'eclair',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'That’s so awkward.',
		frenchTarget: 'C’est donc ben gênant.',
		pronunciationNote: '“Gênant” starts with a soft zh sound, like the s in “measure.”',
		choices: [
			choice('a', 'C’est donc ben gênant.', true),
			choice('b', 'C’est donc ben le fun.'),
			choice('c', 'C’est pas grave.'),
			choice('d', 'C’est fermé.')
		]
	},
	{
		id: 'e10',
		mode: 'eclair',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'I’ll text you.',
		frenchTarget: 'Je vais te texter.',
		choices: [
			choice('a', 'Je vais te texter.', true),
			choice('b', 'Je vais te laisser.'),
			choice('c', 'Je vais y aller seul.'),
			choice('d', 'Je vais me coucher.')
		]
	},
	{
		id: 'e11',
		mode: 'eclair',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Where are we meeting?',
		frenchTarget: 'On se rejoint où ?',
		choices: [
			choice('a', 'On se rejoint où ?', true),
			choice('b', 'On mange où ?'),
			choice('c', 'Tu t’appelles comment ?'),
			choice('d', 'C’est quand, l’examen ?')
		]
	},
	{
		id: 'e12',
		mode: 'eclair',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'I’m down.',
		frenchTarget: 'Je suis partant.',
		choices: [
			choice('a', 'Je suis partant.', true),
			choice('b', 'Je suis tanné.'),
			choice('c', 'Je suis malade.'),
			choice('d', 'Je suis contre.')
		]
	},
	{
		id: 'p1',
		mode: 'phrase',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'I would like two coffees, please.',
		frenchTarget: 'Je voudrais deux cafés s’il vous plaît',
		tiles: ['Je', 'voudrais', 'deux', 'cafés', 's’il', 'vous', 'plaît'],
		distractors: ['voudrai', 'trois', 'café']
	},
	{
		id: 'p2',
		mode: 'phrase',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'We’re going to the show tonight.',
		frenchTarget: 'On va au spectacle ce soir',
		tiles: ['On', 'va', 'au', 'spectacle', 'ce', 'soir'],
		distractors: ['allons', 'matin', 'film']
	},
	{
		id: 'p3',
		mode: 'phrase',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'Can you pick me up at eight?',
		frenchTarget: 'Tu peux venir me chercher à huit heures',
		tiles: ['Tu', 'peux', 'venir', 'me', 'chercher', 'à', 'huit', 'heures'],
		distractors: ['peut', 'sept', 'laisser']
	},
	{
		id: 'p4',
		mode: 'phrase',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'I don’t have any money on me.',
		frenchTarget: 'Je n’ai pas d’argent sur moi',
		tiles: ['Je', 'n’ai', 'pas', 'd’argent', 'sur', 'moi'],
		distractors: ['as', 'temps', 'toi']
	},
	{
		id: 'p5',
		mode: 'phrase',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'She’s my girlfriend.',
		frenchTarget: 'C’est ma blonde',
		tiles: ['C’est', 'ma', 'blonde'],
		distractors: ['mon', 'chum', 'ami']
	},
	{
		id: 'p6',
		mode: 'phrase',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Let’s grab a bite.',
		frenchTarget: 'On va manger un morceau',
		tiles: ['On', 'va', 'manger', 'un', 'morceau'],
		distractors: ['mange', 'deux', 'dessert']
	},
	{
		id: 'p7',
		mode: 'phrase',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'I’ll be there in ten minutes.',
		frenchTarget: 'J’arrive dans dix minutes',
		tiles: ['J’arrive', 'dans', 'dix', 'minutes'],
		distractors: ['arrive', 'cinq', 'heures']
	},
	{
		id: 'p8',
		mode: 'phrase',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'Don’t tell anyone.',
		frenchTarget: 'Ne le dis à personne',
		tiles: ['Ne', 'le', 'dis', 'à', 'personne'],
		distractors: ['dit', 'tout', 'le monde']
	},
	{
		id: 'b1',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 3,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Avoir les yeux dans la graisse de binnes',
		realMeaning: 'To look half-asleep, with glazed eyes.',
		pronunciationNote: '“Binnes” is baked beans. The image is eyes swimming in bean grease.'
	},
	{
		id: 'b2',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this expression actually mean?',
		frenchTarget: 'Poser un lapin',
		realMeaning: 'To stand someone up.'
	},
	{
		id: 'b3',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 3,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Attacher sa tuque avec de la broche',
		realMeaning: 'To brace yourself for something tough.'
	},
	{
		id: 'b4',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Être dans les patates',
		realMeaning: 'To be completely wrong.'
	},
	{
		id: 'b5',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Lâche pas la patate',
		realMeaning: 'Don’t give up.'
	},
	{
		id: 'b6',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 1,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Avoir de la misère',
		realMeaning: 'To have a hard time.'
	},
	{
		id: 'b7',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 3,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Se faire passer un sapin',
		realMeaning: 'To get ripped off.'
	},
	{
		id: 'b8',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 3,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'Avoir les deux pieds dans la même bottine',
		realMeaning: 'To be clumsy.'
	},
	{
		id: 'b9',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this expression actually mean?',
		frenchTarget: 'Parler à travers son chapeau',
		realMeaning: 'To talk nonsense.'
	},
	{
		id: 'b10',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this Québécois line actually mean?',
		frenchTarget: 'C’est tiguidou',
		realMeaning: 'It’s perfect. All good.'
	},
	{
		id: 't1',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Winter',
		frenchTarget: 'l’hiver',
		forbidden: ['neige', 'froid', 'janvier']
	},
	{
		id: 't2',
		mode: 'taboo',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Phone',
		frenchTarget: 'le cell',
		forbidden: ['appeler', 'texto', 'écran']
	},
	{
		id: 't3',
		mode: 'taboo',
		category: 'out',
		difficulty: 2,
		englishPrompt: 'Song',
		frenchTarget: 'la toune',
		forbidden: ['musique', 'chanter', 'radio']
	},
	{
		id: 't4',
		mode: 'taboo',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Party',
		frenchTarget: 'le party',
		forbidden: ['danser', 'amis', 'samedi']
	},
	{
		id: 't5',
		mode: 'taboo',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'School',
		frenchTarget: 'l’école',
		forbidden: ['prof', 'cours', 'devoirs']
	},
	{
		id: 't6',
		mode: 'taboo',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Poutine',
		frenchTarget: 'la poutine',
		forbidden: ['frites', 'fromage', 'sauce']
	},
	{
		id: 't7',
		mode: 'taboo',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'Boyfriend',
		frenchTarget: 'le chum',
		forbidden: ['blonde', 'amoureux', 'date']
	},
	{
		id: 't8',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Bus',
		frenchTarget: 'l’autobus',
		forbidden: ['arrêt', 'transport', 'monter']
	},
	{
		id: 't9',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Movies',
		frenchTarget: 'le cinéma',
		forbidden: ['film', 'écran', 'popcorn']
	},
	{
		id: 't10',
		mode: 'taboo',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Coffee',
		frenchTarget: 'le café',
		forbidden: ['tasse', 'matin', 'boire']
	},
	{
		id: 't11',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Soccer',
		frenchTarget: 'le soccer',
		forbidden: ['ballon', 'but', 'jouer']
	},
	{
		id: 't12',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Beach',
		frenchTarget: 'la plage',
		forbidden: ['sable', 'été', 'mer']
	},
	{
		id: 't13',
		mode: 'taboo',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Dog',
		frenchTarget: 'le chien',
		forbidden: ['animal', 'aboyer', 'laisse']
	},
	{
		id: 't14',
		mode: 'taboo',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Pizza',
		frenchTarget: 'la pizza',
		forbidden: ['fromage', 'tranche', 'four']
	},
	{
		id: 't15',
		mode: 'taboo',
		category: 'out',
		difficulty: 2,
		englishPrompt: 'Subway',
		frenchTarget: 'le métro',
		forbidden: ['station', 'tunnel', 'rame']
	},
	{
		id: 't16',
		mode: 'taboo',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'Test',
		frenchTarget: 'l’examen',
		forbidden: ['note', 'étudier', 'école']
	},
	{
		id: 't17',
		mode: 'taboo',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Hoodie',
		frenchTarget: 'le coton ouaté',
		forbidden: ['chandail', 'capuchon', 'porter']
	},
	{
		id: 't18',
		mode: 'taboo',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Ice cream',
		frenchTarget: 'la crème glacée',
		forbidden: ['cornet', 'été', 'vanille']
	},
	{
		id: 't19',
		mode: 'taboo',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Wi-Fi',
		frenchTarget: 'le wifi',
		forbidden: ['internet', 'mot de passe', 'connexion']
	},
	{
		id: 't20',
		mode: 'taboo',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'Homework',
		frenchTarget: 'les devoirs',
		forbidden: ['école', 'crayon', 'feuille']
	},
	{
		id: 't21',
		mode: 'taboo',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Fries',
		frenchTarget: 'les frites',
		forbidden: ['patate', 'sel', 'ketchup']
	},
	{
		id: 't22',
		mode: 'taboo',
		category: 'out',
		difficulty: 2,
		englishPrompt: 'Concert',
		frenchTarget: 'le spectacle',
		forbidden: ['scène', 'musique', 'billet']
	},
	{
		id: 't23',
		mode: 'taboo',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Friend',
		frenchTarget: 'un ami',
		forbidden: ['personne', 'ensemble', 'proche']
	},
	{
		id: 't24',
		mode: 'taboo',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'Backpack',
		frenchTarget: 'le sac à dos',
		forbidden: ['école', 'livres', 'épaules']
	}
];

export function houseCards(mode: Card['mode'], categories?: Card['category'][]): Card[] {
	return cards.filter((card) => {
		if (card.mode !== mode) return false;
		if (!categories || categories.length === 0) return true;
		return categories.includes(card.category);
	});
}
