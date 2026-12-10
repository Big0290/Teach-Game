import type { Category, Mode } from '../game/types';

export type TonePreset = {
	id: string;
	label: string;
	snippet: string;
};

export const TONE_PRESETS: readonly TonePreset[] = [
	{
		id: 'beginner',
		label: 'Beginner A1/A2',
		snippet: 'Keep vocabulary beginner-friendly (A1/A2) with short, high-frequency sentences.'
	},
	{
		id: 'quebecois',
		label: 'Authentic Québécois',
		snippet: 'Lean into natural everyday Québécois phrasing, contractions, and local expressions.'
	},
	{
		id: 'snappy',
		label: 'Short & Snappy',
		snippet: 'Keep every French line short (3 to 7 words) so it plays fast on a TV screen.'
	},
	{
		id: 'pronunciation',
		label: 'Pronunciation Tips',
		snippet:
			'Include a helpful pronunciationNote explaining silent letters, liaisons, or Québec sounds.'
	},
	{
		id: 'classroom',
		label: 'Classroom-Safe',
		snippet: 'Keep all references clean and ideal for a high-school or university French class.'
	},
	{
		id: 'party',
		label: 'Funny Party Energy',
		snippet: 'Make prompts playful, relatable, and funny for friends in a living room.'
	}
];

export const CATEGORY_SUGGESTIONS: Record<string, readonly string[]> = {
	plans: [
		'Making weekend plans over text',
		'Running late and sending excuses',
		'Hosting a Friday game night',
		'Asking friends for a ride',
		'Cancelling plans politely (or dramatically)',
		'Meeting up downtown after class'
	],
	food: [
		'Ordering at a Québec casse-croûte',
		'Coffee shop & pastry orders',
		'Splitting the bill at a restaurant',
		'Sugar shack (cabane à sucre) favourites',
		'Late-night dépanneur snack run',
		'Cooking dinner with roommates'
	],
	school: [
		'Surviving Monday morning at school',
		'Group project drama & deadlines',
		'Before and after a tough exam',
		'Cafeteria & hallway conversations',
		'Part-time job & first interview',
		'Asking the teacher for extra time'
	],
	out: [
		'Concerts, festivals, and live music',
		'Movie night & binge-watching debates',
		'Hanging out at a summer park or terrace',
		'Weekend road trip with friends',
		'Birthday party moments',
		'Shopping downtown on a Saturday'
	],
	idioms: [
		'Classic Québécois winter idioms',
		'Funny French food expressions',
		'Dramatic French animal idioms',
		'Everyday Montreal slang phrases',
		'Expressing surprise or disbelief',
		'Encouragement & pep-talk idioms'
	],
	travel: [
		'Taking the Montréal metro & bus',
		'Airport check-in and flight delays',
		'Checking into a hotel or chalet',
		'Asking for directions in Old Québec',
		'Road trip stops & gas stations',
		'Packing for a weekend getaway'
	],
	winter: [
		'Surviving a January snowstorm',
		'Shovelling the car out of a snowbank',
		'Bundling up in winter gear (tuque, mitaines)',
		'Snow day cancelled classes',
		'Ice skating & sledding outdoors',
		'Complaining about freezing rain & slush'
	],
	sports: [
		'Watching a Saturday night hockey game',
		'Playing pickup soccer or basketball',
		'Gym workouts & post-game soreness',
		'Skiing & snowboarding on the slopes',
		'Friendly trash talk during a match',
		'Celebrating an overtime goal'
	],
	tech: [
		'Wi-Fi dying right in the middle of something',
		'Low battery panic & charger borrowing',
		'Group chat chaos & voice notes',
		'Video gaming & co-op callouts',
		'Streaming shows & playlist sharing',
		'Forgetting passwords & autocorrect fails'
	],
	family: [
		'Sunday family dinner conversations',
		'Sibling banter & borrowing clothes',
		'Chores around the house',
		'Talking about pets & walking the dog',
		'Holiday gatherings & gifts',
		'Calling parents for advice'
	],
	emotions: [
		'Celebrating big good news',
		'Awkward and embarrassing moments',
		'Monday exhaustion & needing coffee',
		'Hyping up a friend before a big moment',
		'Mild annoyance & everyday pet peeves',
		'Relieved when something works out'
	],
	culture: [
		'Montréal summer festivals & music',
		'Québec slang every visitor should know',
		'Saint-Jean-Baptiste & local traditions',
		'Maple syrup season & cabin weekends',
		'Iconic Canadian & Québec pop culture',
		'Polite everyday greetings in Québec'
	]
};

const MODE_FALLBACKS: Record<Mode, readonly string[]> = {
	eclair: [
		'Everyday fast-thinking reactions',
		'Natural spoken Canadian French replies',
		'Quick situational phrases'
	],
	phrase: [
		'Useful sentence starters & connectors',
		'Everyday questions in natural French',
		'Short conversational sentences'
	],
	bluff: [
		'Surprising real Québécois expressions',
		'Classic figurative French idioms',
		'Colourful everyday French sayings'
	],
	taboo: [
		'Everyday objects & places',
		'Fun weekend activities & nouns',
		'Essential Canadian French vocabulary'
	],
	imposter: [
		'Iconic Québec foods & winter traditions',
		'Everyday places around town',
		'Weekend hobbies & social hangouts'
	],
	scattergories: [
		'Classic Petit Bac everyday categories',
		'Montréal city life & cafés',
		'Winter sports, food & pop culture'
	]
};

export function suggestionsFor(mode: Mode, category: Category): string[] {
	const catList = CATEGORY_SUGGESTIONS[category] ?? [];
	if (catList.length > 0) return [...catList];
	return [...MODE_FALLBACKS[mode]];
}
