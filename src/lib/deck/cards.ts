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
			choice('b', 'Tu veux qu’on rentre avant l’école ?'),
			choice('c', 'Tu veux que je parte après l’école ?'),
			choice('d', 'Tu penses qu’on a école demain matin ?')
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
			choice('b', 'Je vais partager ma poutine, si tu veux bien.'),
			choice('c', 'Je ne veux pas de poutine, merci beaucoup.'),
			choice('d', 'Je viens de finir une poutine, c’était bon.')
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
			choice('b', 'J’ai déjà fini mes devoirs.'),
			choice('c', 'J’ai oublié mon sac à dos.'),
			choice('d', 'J’ai perdu mes cahiers.')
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
			choice('b', 'Cette toune est ben plate.'),
			choice('c', 'Cette toune est trop longue.'),
			choice('d', 'Cette amie est vraiment malade.')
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
			choice('b', 'Je suis en avance.'),
			choice('c', 'Je suis déjà arrivé.'),
			choice('d', 'Je suis bien partant.')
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
			choice('b', 'On commande des frites ?'),
			choice('c', 'Elles sont froides, les frites ?'),
			choice('d', 'Tu gardes les frites ?')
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
			choice('b', 'Le prof est de bonne humeur.'),
			choice('c', 'Le prof a annulé le cours.'),
			choice('d', 'Le cours est vraiment trop long.')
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
			choice('c', 'On s’en fiche.'),
			choice('d', 'On revient vite.')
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
			choice('c', 'C’est donc ben gentil.'),
			choice('d', 'C’est pas si grave.')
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
			choice('b', 'Je viens de te texter.'),
			choice('c', 'Tu vas me texter.'),
			choice('d', 'Je vais te laisser.')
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
			choice('b', 'On se rejoint quand ?'),
			choice('c', 'On se sépare où ?'),
			choice('d', 'On mange ensemble où ?')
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
			choice('c', 'Je suis parti.'),
			choice('d', 'Je suis contre.')
		]
	},
	{
		id: 'e13',
		mode: 'eclair',
		category: 'tech',
		difficulty: 2,
		englishPrompt: 'The Wi-Fi crashed again.',
		frenchTarget: 'Le Wi-Fi a encore planté.',
		pronunciationNote: '“Planter” is everyday French tech slang for crashing or freezing.',
		choices: [
			choice('a', 'Le Wi-Fi a encore planté.', true),
			choice('b', 'Le Wi-Fi a enfin démarré.'),
			choice('c', 'Le Wi-Fi est vraiment rapide.'),
			choice('d', 'Mon cellulaire a bien chargé.')
		]
	},
	{
		id: 'e14',
		mode: 'eclair',
		category: 'tech',
		difficulty: 2,
		englishPrompt: 'You left me on read.',
		frenchTarget: 'Tu m’as laissé sur « vu ».',
		pronunciationNote: 'Literally “you left me on seen” — universal teen texting French!',
		choices: [
			choice('a', 'Tu m’as laissé sur « vu ».', true),
			choice('b', 'Tu m’as répondu tout de suite.'),
			choice('c', 'Tu m’as appelé hier soir.'),
			choice('d', 'Je t’ai laissé un message vocal.')
		]
	},
	{
		id: 'e15',
		mode: 'eclair',
		category: 'sports',
		difficulty: 2,
		englishPrompt: 'We won at the very last second!',
		frenchTarget: 'On a gagné à la dernière seconde !',
		pronunciationNote: '“À la dernière seconde” = clutch buzzer-beater moment.',
		choices: [
			choice('a', 'On a gagné à la dernière seconde !', true),
			choice('b', 'On a perdu à la dernière seconde !'),
			choice('c', 'On a joué dès la première seconde !'),
			choice('d', 'On a arrêté avant la dernière seconde !')
		]
	},
	{
		id: 'e16',
		mode: 'eclair',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'I’m totally broke this month.',
		frenchTarget: 'Je suis complètement cassé ce mois-ci.',
		pronunciationNote: 'In Québec, “être cassé” (literally broken) means having zero money.',
		choices: [
			choice('a', 'Je suis complètement cassé ce mois-ci.', true),
			choice('b', 'Je suis complètement libre ce mois-ci.'),
			choice('c', 'Je suis déjà payé ce mois-ci.'),
			choice('d', 'Je suis super occupé ce mois-ci.')
		]
	},
	{
		id: 'e17',
		mode: 'eclair',
		category: 'emotions',
		difficulty: 2,
		englishPrompt: 'I’m so embarrassed right now.',
		frenchTarget: 'J’ai tellement honte en ce moment.',
		pronunciationNote: 'Remember: French says “avoir honte” (to HAVE shame), not “être honte.”',
		choices: [
			choice('a', 'J’ai tellement honte en ce moment.', true),
			choice('b', 'J’ai tellement hâte en ce moment.'),
			choice('c', 'J’ai tellement faim en ce moment.'),
			choice('d', 'J’ai tellement chance en ce moment.')
		]
	},
	{
		id: 'e18',
		mode: 'eclair',
		category: 'food',
		difficulty: 2,
		englishPrompt: 'Should we stop at the corner store before heading home?',
		frenchTarget: 'On passe au dépanneur avant de rentrer ?',
		pronunciationNote: '“Dépanneur” (or “le dép”) is Québec’s iconic corner snack & drink store.',
		choices: [
			choice('a', 'On passe au dépanneur avant de rentrer ?', true),
			choice('b', 'On reste au dépanneur après le souper ?'),
			choice('c', 'On travaille au dépanneur toute la nuit ?'),
			choice('d', 'Le dépanneur est fermé avant huit heures ?')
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
		id: 'p9',
		mode: 'phrase',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'My phone is almost dead.',
		frenchTarget: 'Mon téléphone est presque mort',
		pronunciationNote:
			'Super common teen line — “presque mort” works just like English “almost dead.”',
		tiles: ['Mon', 'téléphone', 'est', 'presque', 'mort'],
		distractors: ['Ma', 'chargé', 'trop']
	},
	{
		id: 'p10',
		mode: 'phrase',
		category: 'emotions',
		difficulty: 2,
		englishPrompt: 'Stop making fun of me.',
		frenchTarget: 'Arrête de te moquer de moi',
		pronunciationNote: '“Se moquer de” means to tease or roast someone.',
		tiles: ['Arrête', 'de', 'te', 'moquer', 'de', 'moi'],
		distractors: ['parler', 'toi', 'pour']
	},
	{
		id: 'p11',
		mode: 'phrase',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Let’s play a match tonight.',
		frenchTarget: 'On fait une partie ce soir',
		pronunciationNote: '“Faire une partie” works for video games, hockey, or board games!',
		tiles: ['On', 'fait', 'une', 'partie', 'ce', 'soir'],
		distractors: ['fais', 'un', 'matin']
	},
	{
		id: 'p12',
		mode: 'phrase',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'I can’t wait for the weekend.',
		frenchTarget: 'J’ai trop hâte à la fin de semaine',
		pronunciationNote: 'In Québec, “fin de semaine” is the everyday word for weekend.',
		tiles: ['J’ai', 'trop', 'hâte', 'à', 'la', 'fin', 'de', 'semaine'],
		distractors: ['suis', 'honte', 'le']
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
		id: 'b11',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this Québec idiom actually mean?',
		frenchTarget: 'Pelleter des nuages',
		realMeaning: 'To daydream or chase impossible ideas.',
		pronunciationNote: 'Literally “to shovel clouds” — classic Québec imagery!'
	},
	{
		id: 'b12',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this Québec expression actually mean?',
		frenchTarget: 'Tirer la pipe à quelqu’un',
		realMeaning: 'To tease or pull someone’s leg.',
		pronunciationNote: 'Literally “to pull someone’s pipe” — used when roasting a friend.'
	},
	{
		id: 'b13',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 2,
		englishPrompt: 'What does this expression actually mean?',
		frenchTarget: 'Avoir la mèche courte',
		realMeaning: 'To have a short temper and snap fast.',
		pronunciationNote: 'Literally “to have a short fuse” — identical mental image to English!'
	},
	{
		id: 'b14',
		mode: 'bluff',
		category: 'idioms',
		difficulty: 1,
		englishPrompt: 'What does this expression actually mean?',
		frenchTarget: 'Avoir un chat dans la gorge',
		realMeaning: 'To have a hoarse or scratchy voice.',
		pronunciationNote: 'English has a frog in the throat; French has a cat (“un chat”)!'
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
	},
	{
		id: 't25',
		mode: 'taboo',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Cell phone',
		frenchTarget: 'le téléphone',
		forbidden: ['appeler', 'écran', 'texto']
	},
	{
		id: 't26',
		mode: 'taboo',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Headphones / earbuds',
		frenchTarget: 'les écouteurs',
		forbidden: ['musique', 'oreilles', 'son']
	},
	{
		id: 't27',
		mode: 'taboo',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Video game',
		frenchTarget: 'le jeu vidéo',
		forbidden: ['console', 'jouer', 'manette']
	},
	{
		id: 't28',
		mode: 'taboo',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Text message',
		frenchTarget: 'un texto',
		forbidden: ['message', 'écrire', 'cellulaire']
	},
	{
		id: 'i1',
		mode: 'imposter',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Poutine',
		frenchTarget: 'la poutine',
		imposterHint: 'Classic Québec comfort food',
		pronunciationNote: 'In Québec, “poutine” often sounds like “poo-tsin.”'
	},
	{
		id: 'i2',
		mode: 'imposter',
		category: 'winter',
		difficulty: 1,
		englishPrompt: 'Beanie / winter knit hat',
		frenchTarget: 'une tuque',
		imposterHint: 'Warm winter clothing',
		pronunciationNote: '“Tuque” is essential Canadian French for a knit beanie.'
	},
	{
		id: 'i3',
		mode: 'imposter',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Maple syrup',
		frenchTarget: 'le sirop d’érable',
		imposterHint: 'Sweet Canadian breakfast staple'
	},
	{
		id: 'i4',
		mode: 'imposter',
		category: 'sports',
		difficulty: 1,
		englishPrompt: 'Ice hockey',
		frenchTarget: 'le hockey sur glace',
		imposterHint: 'Popular Canadian winter sport'
	},
	{
		id: 'i5',
		mode: 'imposter',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Convenience store / corner store',
		frenchTarget: 'le dépanneur',
		imposterHint: 'Neighborhood shop you walk to',
		pronunciationNote: 'Often shortened to “le dép” in Montréal.'
	},
	{
		id: 'i6',
		mode: 'imposter',
		category: 'winter',
		difficulty: 2,
		englishPrompt: 'Snowstorm',
		frenchTarget: 'une tempête de neige',
		imposterHint: 'Extreme winter weather'
	},
	{
		id: 'i7',
		mode: 'imposter',
		category: 'travel',
		difficulty: 1,
		englishPrompt: 'The subway / metro',
		frenchTarget: 'le métro',
		imposterHint: 'City public transit'
	},
	{
		id: 'i8',
		mode: 'imposter',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Croissant',
		frenchTarget: 'un croissant',
		imposterHint: 'Bakery pastry'
	},
	{
		id: 'i9',
		mode: 'imposter',
		category: 'culture',
		difficulty: 2,
		englishPrompt: 'Sugar shack',
		frenchTarget: 'la cabane à sucre',
		imposterHint: 'Springtime Québec outing'
	},
	{
		id: 'i10',
		mode: 'imposter',
		category: 'plans',
		difficulty: 1,
		englishPrompt: 'Campfire',
		frenchTarget: 'un feu de camp',
		imposterHint: 'Outdoor evening hangout'
	},
	{
		id: 'i11',
		mode: 'imposter',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'Library',
		frenchTarget: 'la bibliothèque',
		imposterHint: 'Quiet place to study or read'
	},
	{
		id: 'i12',
		mode: 'imposter',
		category: 'out',
		difficulty: 2,
		englishPrompt: 'Summer music festival',
		frenchTarget: 'un festival d’été',
		imposterHint: 'Crowded summer entertainment event'
	},
	{
		id: 'i13',
		mode: 'imposter',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Video game controller',
		frenchTarget: 'une manette',
		imposterHint: 'Gaming gear you hold in your hands',
		pronunciationNote: '“Manette” is French for a game controller (PS5, Switch, Xbox).'
	},
	{
		id: 'i14',
		mode: 'imposter',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Wireless earbuds',
		frenchTarget: 'des écouteurs',
		imposterHint: 'Everyday audio accessory'
	},
	{
		id: 'i15',
		mode: 'imposter',
		category: 'tech',
		difficulty: 1,
		englishPrompt: 'Group chat',
		frenchTarget: 'une discussion de groupe',
		imposterHint: 'Where friends message all day'
	},
	{
		id: 'i16',
		mode: 'imposter',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'Bubble tea',
		frenchTarget: 'un thé aux perles',
		imposterHint: 'Trendy cold sweet drink'
	},
	{
		id: 's1',
		mode: 'scattergories',
		category: 'food',
		difficulty: 1,
		englishPrompt: 'In the kitchen & café',
		frenchTarget: 'À la cuisine',
		prompts: [
			'Un fruit ou légume (A fruit or veggie)',
			'Une boisson (A drink)',
			'Un plat ou dessert (A dish or dessert)',
			'Un objet de cuisine (A kitchen item)'
		]
	},
	{
		id: 's2',
		mode: 'scattergories',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'Around town',
		frenchTarget: 'En ville',
		prompts: [
			'Un lieu en ville (A place in town)',
			'Un moyen de transport (Transport)',
			'Un métier (A job)',
			'Un vêtement (A piece of clothing)'
		]
	},
	{
		id: 's3',
		mode: 'scattergories',
		category: 'culture',
		difficulty: 1,
		englishPrompt: 'Everyday essentials',
		frenchTarget: 'Le grand classique',
		prompts: [
			'Un animal (An animal)',
			'Un pays ou une ville (A country or city)',
			'Un aliment (A food)',
			'Un prénom (A first name)'
		]
	},
	{
		id: 's4',
		mode: 'scattergories',
		category: 'school',
		difficulty: 1,
		englishPrompt: 'School & hobbies',
		frenchTarget: 'À l’école et après',
		prompts: [
			'Un objet dans un sac (Item in a bag)',
			'Une matière ou un loisir (Subject or hobby)',
			'Un verbe d’action (An action verb)',
			'Un adjectif (An adjective)'
		]
	},
	{
		id: 's5',
		mode: 'scattergories',
		category: 'winter',
		difficulty: 2,
		englishPrompt: 'Seasons & outdoors',
		frenchTarget: 'Plein air au Québec',
		prompts: [
			'Quelque chose dans la nature (In nature)',
			'Un vêtement ou accessoire (Clothing or gear)',
			'Un sport ou jeu (A sport or game)',
			'Un mot lié à la météo (Weather word)'
		]
	},
	{
		id: 's6',
		mode: 'scattergories',
		category: 'plans',
		difficulty: 2,
		englishPrompt: 'Weekend hangout',
		frenchTarget: 'La fin de semaine',
		prompts: [
			'Une activité entre amis (Activity with friends)',
			'Quelque chose qu’on mange en soirée (Party snack)',
			'Un endroit pour sortir (Place to hang out)',
			'Un film, chanson ou artiste (Movie, song or artist)'
		]
	},
	{
		id: 's7',
		mode: 'scattergories',
		category: 'family',
		difficulty: 1,
		englishPrompt: 'At home',
		frenchTarget: 'À la maison',
		prompts: [
			'Un meuble ou objet (Furniture or household item)',
			'Une pièce ou endroit (A room or spot)',
			'Une couleur ou matière (Color or material)',
			'Un verbe du quotidien (Everyday verb)'
		]
	},
	{
		id: 's8',
		mode: 'scattergories',
		category: 'travel',
		difficulty: 2,
		englishPrompt: 'Pack your bags',
		frenchTarget: 'En voyage',
		prompts: [
			'Une destination (A destination)',
			'Dans la valise (In your suitcase)',
			'Quelque chose à l’aéroport ou en route (Travel item)',
			'Une langue ou nationalité (Language or nationality)'
		]
	},
	{
		id: 's9',
		mode: 'scattergories',
		category: 'emotions',
		difficulty: 2,
		englishPrompt: 'Feelings & vibes',
		frenchTarget: 'Humeurs et réactions',
		prompts: [
			'Une émotion ou humeur (A feeling or mood)',
			'Un adjectif pour décrire quelqu’un (Describing someone)',
			'Quelque chose qui fait sourire (Something fun)',
			'Un verbe de communication (Talking/reacting verb)'
		]
	},
	{
		id: 's10',
		mode: 'scattergories',
		category: 'tech',
		difficulty: 2,
		englishPrompt: 'Modern life',
		frenchTarget: 'Vie moderne',
		prompts: [
			'Un appareil ou outil (A gadget or tool)',
			'Une marque ou appli (A brand or app)',
			'Un objet sur un bureau (Something on a desk)',
			'Un passe-temps (A pastime)'
		]
	},
	{
		id: 's11',
		mode: 'scattergories',
		category: 'tech',
		difficulty: 2,
		englishPrompt: 'Online & Gaming',
		frenchTarget: 'En ligne et gaming',
		prompts: [
			'Un jeu vidéo ou personnage (Game or character)',
			'Quelque chose qu’on fait sur son cell (Phone action)',
			'Un mot d’argot ou réaction (Slang or reaction)',
			'Une collation de gamer (Gaming snack)'
		]
	},
	{
		id: 's12',
		mode: 'scattergories',
		category: 'out',
		difficulty: 1,
		englishPrompt: 'After school & hangouts',
		frenchTarget: 'Après l’école',
		prompts: [
			'Un endroit où retrouver des amis (Hangout spot)',
			'Un sport ou jeu d’équipe (Sport or team game)',
			'Quelque chose à boire ou grignoter (Drink or snack)',
			'Un style de musique ou artiste (Music genre or artist)'
		]
	}
];

export function houseCards(mode: Card['mode'], categories?: Card['category'][]): Card[] {
	return cards.filter((card) => {
		if (card.mode !== mode) return false;
		if (!categories || categories.length === 0) return true;
		return categories.includes(card.category);
	});
}
