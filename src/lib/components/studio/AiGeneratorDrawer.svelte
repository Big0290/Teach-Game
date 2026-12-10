<script lang="ts">
	import { CATEGORY_CATALOG, categoryLabel } from '#lib/game/settings.ts';
	import type { Category, CategoryInfo, Mode } from '#lib/game/types.ts';
	import { suggestionsFor, TONE_PRESETS } from '#lib/studio/suggestions.ts';
	import type { DeckSummary, GenerationRun, StudioCard } from '#lib/studio/types.ts';

	let {
		initialMode,
		decks = [],
		categories = [...CATEGORY_CATALOG],
		defaultDeckId = null,
		aiModel,
		aiBaseUrl,
		aiConfigured,
		onClose,
		onGenerated
	}: {
		initialMode: Mode;
		decks?: DeckSummary[];
		categories?: CategoryInfo[];
		defaultDeckId?: number | null;
		aiModel: string;
		aiBaseUrl: string;
		aiConfigured: boolean;
		onClose: () => void;
		onGenerated: (payload: {
			run: GenerationRun;
			deckId: number | null;
			cards: StudioCard[];
			requestedCount: number;
			rejectedCount: number;
			skippedDuplicates?: number;
			rejectedReasons: string[];
			waves: number;
			categories?: CategoryInfo[];
		}) => void;
	} = $props();

	let mode = $derived<Mode>(initialMode);
	let category = $derived<Category>(initialMode === 'bluff' ? 'idioms' : 'plans');
	let newCategoryLabel = $state('');
	let targetDeck = $derived<string>(defaultDeckId ? String(defaultDeckId) : '');
	let newDeckName = $state('');
	let difficulty = $state<1 | 2 | 3>(2);
	let count = $state(10);
	let topic = $state('');
	let instructions = $state('');
	let selectedTones = $state<string[]>([]);
	let avoidExisting = $state(true);
	let generating = $state(false);
	let brainstorming = $state(false);
	let shuffleOffset = $state(0);
	let aiIdeas = $state<string[]>([]);
	let errorMessage = $state('');
	let lastSummary = $state<{
		run: GenerationRun;
		saved: number;
		requested: number;
		rejected: number;
		skippedDuplicates: number;
		waves: number;
		reasons: string[];
	} | null>(null);

	const curatedPool = $derived(suggestionsFor(mode, category === '__new__' ? 'plans' : category));

	const visibleSuggestions = $derived.by(() => {
		if (aiIdeas.length > 0) return aiIdeas;
		const list = curatedPool;
		if (list.length <= 6) return list;
		const start = shuffleOffset % list.length;
		return [...list.slice(start), ...list.slice(0, start)].slice(0, 6);
	});

	const effectiveInstructions = $derived.by(() => {
		const toneText = TONE_PRESETS.filter((item) => selectedTones.includes(item.id)).map(
			(item) => item.snippet
		);
		return [...toneText, instructions.trim()].filter(Boolean).join(' ');
	});

	function handleModeChange(next: Mode) {
		mode = next;
		aiIdeas = [];
		if (next === 'bluff') category = 'idioms';
	}

	function handleCategoryChange(next: string) {
		category = next;
		aiIdeas = [];
		shuffleOffset = 0;
	}

	function toggleTone(id: string) {
		selectedTones = selectedTones.includes(id)
			? selectedTones.filter((item) => item !== id)
			: [...selectedTones, id];
	}

	function shuffleSuggestions() {
		aiIdeas = [];
		shuffleOffset = (shuffleOffset + 3) % Math.max(1, curatedPool.length);
	}

	async function brainstormTopics() {
		brainstorming = true;
		errorMessage = '';
		try {
			const catSlug = category === '__new__' ? 'plans' : category;
			const catLabel =
				category === '__new__' && newCategoryLabel.trim()
					? newCategoryLabel.trim()
					: categoryLabel(catSlug, categories);
			const res = await fetch('/api/studio/ai/suggest', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode,
					category: catSlug,
					categoryLabel: catLabel,
					difficulty,
					avoidTopics: [...curatedPool.slice(0, 4), ...aiIdeas]
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				topics?: string[];
				error?: string;
			};
			if (!res.ok || !data.topics?.length) {
				errorMessage = data.error ?? 'Could not brainstorm fresh topics.';
				return;
			}
			aiIdeas = data.topics;
		} catch {
			errorMessage = 'Network error brainstorming topics.';
		} finally {
			brainstorming = false;
		}
	}

	async function generate(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';
		lastSummary = null;
		if (category === '__new__' && !newCategoryLabel.trim()) {
			errorMessage = 'Enter a name for the new category.';
			return;
		}
		generating = true;
		try {
			const res = await fetch('/api/studio/ai/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode,
					category: category === '__new__' ? 'plans' : category,
					newCategoryLabel: category === '__new__' ? newCategoryLabel.trim() : '',
					difficulty,
					count,
					topic,
					instructions: effectiveInstructions,
					avoidExisting,
					deckId: targetDeck && targetDeck !== '__new__' ? Number(targetDeck) : null,
					newDeckName: targetDeck === '__new__' ? newDeckName.trim() : ''
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				run?: GenerationRun;
				deckId?: number | null;
				cards?: StudioCard[];
				requestedCount?: number;
				rejectedCount?: number;
				skippedDuplicates?: number;
				rejectedReasons?: string[];
				waves?: number;
				categories?: CategoryInfo[];
				error?: string;
				message?: string;
			};
			if (!res.ok || !data.run) {
				errorMessage =
					data.error || data.message || `AI batch generation failed (HTTP ${res.status}).`;
				return;
			}
			const createdCards = data.cards ?? [];
			const rejectedCount = data.rejectedCount ?? 0;
			const skippedDuplicates = data.skippedDuplicates ?? 0;
			const rejectedReasons = data.rejectedReasons ?? [];
			const requestedCount = data.requestedCount ?? count;
			const waves = data.waves ?? 1;
			lastSummary = {
				run: data.run,
				saved: createdCards.length,
				requested: requestedCount,
				rejected: rejectedCount,
				skippedDuplicates,
				waves,
				reasons: rejectedReasons
			};
			onGenerated({
				run: data.run,
				deckId: data.deckId ?? null,
				cards: createdCards,
				requestedCount,
				rejectedCount,
				skippedDuplicates,
				rejectedReasons,
				waves,
				categories: data.categories
			});
		} catch {
			errorMessage = 'Network error while calling AI generator.';
		} finally {
			generating = false;
		}
	}
</script>

<svelte:window
	onkeydown={(event: KeyboardEvent) => {
		if (event.key === 'Escape' && !generating) onClose();
	}}
/>

<div class="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-xs">
	<button
		type="button"
		aria-label="Close AI generator"
		class="flex-1 cursor-default"
		onclick={() => {
			if (!generating) onClose();
		}}
	></button>

	<aside
		class="flex h-dvh w-full max-w-xl flex-col border-l border-white/15 bg-ink text-paper shadow-2xl"
	>
		<header class="flex items-center justify-between border-b border-white/10 px-6 py-4">
			<div>
				<p class="text-xs font-bold tracking-[0.25em] text-lime uppercase">
					Multi-Wave AI Card Factory
				</p>
				<h2 class="text-xl font-extrabold">Generate Draft Batch</h2>
			</div>
			<button
				type="button"
				class="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-sm font-bold text-paper hover:bg-white/15 disabled:opacity-40"
				disabled={generating}
				onclick={onClose}
			>
				Close
			</button>
		</header>

		<form class="flex flex-1 flex-col overflow-hidden" onsubmit={generate}>
			<div class="flex-1 space-y-5 overflow-y-auto px-6 py-5">
				<div
					class="rounded-2xl border px-4 py-3 text-xs {aiConfigured
						? 'border-lime/35 bg-lime/10 text-paper/90'
						: 'border-gold/40 bg-gold/10 text-gold'}"
				>
					{#if aiConfigured}
						<p class="font-bold text-lime">Connected to {aiModel}</p>
						<p class="mt-0.5 text-paper/70">
							Endpoint: {aiBaseUrl}. Automatically chunks &amp; tops up waves through the Canadian
							French copy editor so you get the exact count requested.
						</p>
					{:else}
						<p class="font-bold">AI_API_KEY is not set</p>
						<p class="mt-0.5 text-paper/80">
							Add <code class="rounded bg-white/10 px-1">AI_API_KEY</code> to your
							<code class="rounded bg-white/10 px-1">.env</code> file and restart Docker/server.
						</p>
					{/if}
				</div>

				{#if errorMessage}
					<p
						class="rounded-xl border border-hot/40 bg-hot/15 px-4 py-3 text-sm font-semibold text-hot"
					>
						{errorMessage}
					</p>
				{/if}

				{#if lastSummary}
					<div class="rounded-2xl border border-lime/40 bg-lime/10 p-4 text-sm">
						<p class="font-bold text-lime">
							Batch #{lastSummary.run.id}: {lastSummary.saved} / {lastSummary.requested} drafts ready
							({lastSummary.waves} wave{lastSummary.waves === 1 ? '' : 's'})
						</p>
						{#if lastSummary.skippedDuplicates > 0}
							<p class="mt-1 text-xs font-semibold text-gold">
								{lastSummary.skippedDuplicates} near/exact duplicate(s) skipped automatically.
							</p>
						{/if}
						{#if lastSummary.rejected > 0}
							<p class="mt-1 text-xs text-paper/80">
								{lastSummary.rejected} extra draft(s) filtered out by the French editor / validator.
							</p>
						{/if}
						{#if lastSummary.reasons.length > 0}
							<ul class="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-paper/70">
								{#each lastSummary.reasons.slice(0, 5) as reason, idx (`rr-${idx}`)}
									<li>{reason}</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}

				<div class="grid gap-3 sm:grid-cols-2">
					<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
						Game Mode
						<select
							class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
							value={mode}
							onchange={(event) => handleModeChange(event.currentTarget.value as Mode)}
							disabled={generating}
						>
							<option value="eclair">Éclair (Speed 4-choice)</option>
							<option value="phrase">La Phrase (Word tiles)</option>
							<option value="bluff">Le Bluff (Real idioms)</option>
							<option value="taboo">Le Mot Interdit (Taboo)</option>
							<option value="imposter">L’Imposteur (Secret word)</option>
							<option value="scattergories">Le Petit Bac (Categories)</option>
						</select>
					</label>

					<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
						Category
						<select
							class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
							value={category}
							onchange={(event) => handleCategoryChange(event.currentTarget.value)}
							disabled={generating}
						>
							{#each categories as item (item.slug)}
								<option value={item.slug}>{item.label}</option>
							{/each}
							<option value="__new__">+ Create a new category...</option>
						</select>
					</label>
				</div>

				{#if category === '__new__'}
					<input
						type="text"
						class="w-full rounded-xl border border-lime/40 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/40 focus:border-lime focus:outline-none"
						placeholder="New category name (e.g. Health & Doctor, Camping, Music)"
						maxlength="48"
						bind:value={newCategoryLabel}
						required
						disabled={generating}
					/>
				{/if}

				<div class="grid gap-3 sm:grid-cols-2">
					<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
						Difficulty
						<select
							class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
							value={String(difficulty)}
							onchange={(event) => (difficulty = Number(event.currentTarget.value) as 1 | 2 | 3)}
							disabled={generating}
						>
							<option value="1">1 · Beginner Friendly</option>
							<option value="2">2 · Everyday Canadian French</option>
							<option value="3">3 · Spicy / Idiomatic</option>
						</select>
					</label>

					<div class="grid gap-1">
						<div
							class="flex items-center justify-between text-xs font-bold tracking-wider text-paper/75 uppercase"
						>
							<label for="batch-size-range">Batch Size ({count} cards)</label>
							<div class="flex gap-1">
								{#each [5, 10, 15, 20] as preset (preset)}
									<button
										type="button"
										class="rounded-md px-1.5 py-0.5 text-[11px] font-extrabold {count === preset
											? 'bg-lime text-ink'
											: 'bg-white/10 text-paper/75 hover:bg-white/20'}"
										disabled={generating}
										onclick={() => (count = preset)}
									>
										{preset}
									</button>
								{/each}
							</div>
						</div>
						<input
							id="batch-size-range"
							type="range"
							min="1"
							max="20"
							class="mt-1.5 accent-lime"
							bind:value={count}
							disabled={generating}
						/>
					</div>
				</div>

				<div class="grid gap-2">
					<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
						Save Generated Drafts Into Card Set
						<select
							class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
							bind:value={targetDeck}
							disabled={generating}
						>
							<option value="">Unassigned (All Approved pool)</option>
							{#each decks as deck (deck.id)}
								<option value={String(deck.id)}>{deck.name}</option>
							{/each}
							<option value="__new__">+ Create a new card set...</option>
						</select>
					</label>
					{#if targetDeck === '__new__'}
						<input
							type="text"
							class="rounded-xl border border-lime/40 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/40 focus:border-lime focus:outline-none"
							placeholder="New card set name (e.g. Unit 3: Winter Slang)"
							bind:value={newDeckName}
							required
							disabled={generating}
						/>
					{/if}
				</div>

				<div class="grid gap-2">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<label
							for="ai-topic-input"
							class="text-xs font-bold tracking-wider text-paper/75 uppercase"
						>
							Topic / Lesson Theme
						</label>
						<div class="flex items-center gap-1.5">
							<button
								type="button"
								class="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-paper/80 hover:bg-white/20 disabled:opacity-40"
								disabled={generating || brainstorming}
								onclick={shuffleSuggestions}
							>
								Shuffle
							</button>
							{#if aiConfigured}
								<button
									type="button"
									class="rounded-lg border border-lime/40 bg-lime/15 px-2.5 py-1 text-[11px] font-extrabold text-lime hover:bg-lime/25 disabled:opacity-40"
									disabled={generating || brainstorming}
									onclick={() => void brainstormTopics()}
								>
									{brainstorming ? 'Thinking...' : 'AI Brainstorm'}
								</button>
							{/if}
						</div>
					</div>
					<input
						id="ai-topic-input"
						type="text"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="Pick a suggestion below or type any custom lesson / theme..."
						bind:value={topic}
						disabled={generating}
					/>
					<div class="flex flex-wrap gap-1.5">
						{#each visibleSuggestions as idea (idea)}
							<button
								type="button"
								class="rounded-full border px-2.5 py-1 text-[11px] font-medium transition {topic ===
								idea
									? 'border-lime bg-lime/20 text-lime'
									: 'border-white/15 bg-white/5 text-paper/80 hover:border-lime/50 hover:text-lime'}"
								disabled={generating}
								onclick={() => (topic = idea)}
							>
								+ {idea}
							</button>
						{/each}
					</div>
				</div>

				<div class="grid gap-2">
					<p class="text-xs font-bold tracking-wider text-paper/75 uppercase">
						Style &amp; Tone Presets
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each TONE_PRESETS as preset (preset.id)}
							{@const active = selectedTones.includes(preset.id)}
							<button
								type="button"
								aria-pressed={active}
								class="rounded-full border px-3 py-1 text-xs font-bold transition {active
									? 'border-lime bg-lime text-ink'
									: 'border-white/15 bg-white/5 text-paper/80 hover:border-white/30'}"
								disabled={generating}
								onclick={() => toggleTone(preset.id)}
							>
								{active ? '✓ ' : ''}{preset.label}
							</button>
						{/each}
					</div>

					<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
						Extra Instructions (optional)
						<textarea
							rows="2"
							class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
							placeholder="Any specific grammar focus, verb tense, or vocabulary to include..."
							bind:value={instructions}
							disabled={generating}></textarea>
					</label>
				</div>

				<label class="flex cursor-pointer items-center gap-2.5 text-sm text-paper/85">
					<input
						type="checkbox"
						class="h-4 w-4 accent-lime"
						bind:checked={avoidExisting}
						disabled={generating}
					/>
					Avoid repeating existing cards in this game mode
				</label>
			</div>

			<footer class="flex items-center justify-between gap-3 border-t border-white/10 px-6 py-4">
				<p class="text-xs text-paper/60">
					{generating
						? `Generating & editing ${count} cards in waves...`
						: 'All cards land in Drafts first'}
				</p>
				<button
					type="submit"
					class="rounded-xl bg-lime px-5 py-3 text-sm font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={!aiConfigured || generating}
				>
					{generating ? 'Generating...' : `Generate ${count} Drafts`}
				</button>
			</footer>
		</form>
	</aside>
</div>
