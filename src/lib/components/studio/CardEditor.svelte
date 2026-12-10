<script lang="ts">
	import { speakFrench } from '#lib/audio/stage.ts';
	import { CATEGORY_CATALOG } from '#lib/game/settings.ts';
	import type { CategoryInfo, Choice, Mode } from '#lib/game/types.ts';
	import {
		auditEclairDistractors,
		defaultDraftForMode,
		tokenizeFrenchPhrase,
		validateCard
	} from '#lib/game/validation.ts';
	import type { CardDraftInput, CardStatus, DeckSummary, StudioCard } from '#lib/studio/types.ts';

	let {
		card = null,
		initialMode,
		decks = [],
		categories = [...CATEGORY_CATALOG],
		defaultDeckId = null,
		aiConfigured,
		onClose,
		onSaved
	}: {
		card?: StudioCard | null;
		initialMode: Mode;
		decks?: DeckSummary[];
		categories?: CategoryInfo[];
		defaultDeckId?: number | null;
		aiConfigured: boolean;
		onClose: () => void;
		onSaved: (saved: StudioCard) => void;
	} = $props();

	function initDraft(): CardDraftInput {
		if (card) {
			return {
				mode: card.mode,
				category: card.category,
				difficulty: card.difficulty,
				status: card.status,
				source: card.source,
				deckId: card.deckId,
				englishPrompt: card.englishPrompt,
				frenchTarget: card.frenchTarget,
				pronunciationNote: card.pronunciationNote ?? '',
				choices: card.choices
					? card.choices.map((c) => ({ ...c }))
					: [
							{ id: 'a', text: '', correct: true },
							{ id: 'b', text: '', correct: false },
							{ id: 'c', text: '', correct: false },
							{ id: 'd', text: '', correct: false }
						],
				tiles: card.tiles ? [...card.tiles] : [],
				distractors: card.distractors ? [...card.distractors] : [],
				realMeaning: card.realMeaning ?? '',
				forbidden: card.forbidden
					? [card.forbidden[0] ?? '', card.forbidden[1] ?? '', card.forbidden[2] ?? '']
					: ['', '', ''],
				imposterHint: card.imposterHint ?? '',
				prompts: card.prompts
					? [
							card.prompts[0] ?? '',
							card.prompts[1] ?? '',
							card.prompts[2] ?? '',
							card.prompts[3] ?? ''
						]
					: ['', '', '', ''],
				letters: card.letters ? [...card.letters] : [],
				editorNotes: card.editorNotes ?? '',
				aiVerified: card.aiVerified
			};
		}
		return { ...defaultDraftForMode(initialMode), deckId: defaultDeckId };
	}

	let draft = $state<CardDraftInput>(initDraft());
	let newTile = $state('');
	let newDistractor = $state('');
	let topicHint = $state('');
	let saving = $state(false);
	let aiBusy = $state<'fill' | 'polish' | null>(null);
	let speakingVoice = $state<'fr-CA' | 'fr-FR' | null>(null);
	let errorMessage = $state('');

	async function previewSpeech(voice: 'fr-CA' | 'fr-FR') {
		if (!draft.frenchTarget.trim()) return;
		speakingVoice = voice;
		try {
			await speakFrench(draft.frenchTarget, voice);
		} finally {
			if (speakingVoice === voice) speakingVoice = null;
		}
	}
	let suggestion = $state<{
		card: Partial<CardDraftInput>;
		notes: string;
		sure: boolean;
		action: 'fill' | 'polish';
	} | null>(null);

	const validation = $derived(validateCard(draft));
	const distractorTips = $derived.by(() => {
		if (draft.mode !== 'eclair') return [];
		const list = draft.choices ?? [];
		if (list.length !== 4 || !list.every((c) => c.text.trim())) return [];
		return auditEclairDistractors(list, draft.englishPrompt);
	});

	const eclairChillPreview = $derived.by(() => {
		if (draft.mode !== 'eclair') return [];
		const list = draft.choices ?? [];
		const correct = list.find((c) => c.correct);
		const firstWrong = list.find((c) => !c.correct && c.text.trim());
		return [correct, firstWrong].filter((c): c is Choice => Boolean(c && c.text.trim()));
	});

	function switchMode(nextMode: Mode) {
		if (nextMode === draft.mode) return;
		const fresh = defaultDraftForMode(nextMode);
		draft = {
			...fresh,
			englishPrompt: draft.englishPrompt,
			frenchTarget: draft.frenchTarget,
			pronunciationNote: draft.pronunciationNote,
			category: nextMode === 'bluff' ? 'idioms' : draft.category,
			difficulty: draft.difficulty,
			status: draft.status,
			editorNotes: draft.editorNotes
		};
		if (nextMode === 'phrase' && draft.frenchTarget.trim()) {
			draft.tiles = tokenizeFrenchPhrase(draft.frenchTarget);
		}
		if (nextMode === 'eclair' && draft.choices?.[0] && draft.frenchTarget.trim()) {
			draft.choices[0].text = draft.frenchTarget;
		}
	}

	function setCorrectChoice(index: number) {
		if (!draft.choices) return;
		draft.choices = draft.choices.map((c, idx) => ({ ...c, correct: idx === index }));
		if (draft.choices[index]?.text.trim()) {
			draft.frenchTarget = draft.choices[index].text;
		}
	}

	function syncCorrectChoiceFromTarget() {
		if (!draft.choices) return;
		const idx = draft.choices.findIndex((c) => c.correct);
		const targetIdx = idx >= 0 ? idx : 0;
		draft.choices = draft.choices.map((c, i) =>
			i === targetIdx ? { ...c, text: draft.frenchTarget, correct: true } : c
		);
	}

	function autoTokenize() {
		draft.tiles = tokenizeFrenchPhrase(draft.frenchTarget);
	}

	function addTile() {
		const word = newTile.trim();
		if (!word) return;
		draft.tiles = [...(draft.tiles ?? []), word];
		newTile = '';
	}

	function removeTile(index: number) {
		draft.tiles = (draft.tiles ?? []).filter((_, idx) => idx !== index);
	}

	function moveTile(index: number, delta: -1 | 1) {
		const list = [...(draft.tiles ?? [])];
		const target = index + delta;
		if (target < 0 || target >= list.length) return;
		[list[index], list[target]] = [list[target], list[index]];
		draft.tiles = list;
	}

	function addDistractor() {
		const word = newDistractor.trim();
		if (!word) return;
		draft.distractors = [...(draft.distractors ?? []), word];
		newDistractor = '';
	}

	function removeDistractor(index: number) {
		draft.distractors = (draft.distractors ?? []).filter((_, idx) => idx !== index);
	}

	async function runAiAssist(action: 'fill' | 'polish') {
		aiBusy = action;
		errorMessage = '';
		suggestion = null;
		try {
			const res = await fetch('/api/studio/ai/assist', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action,
					card: draft,
					topicHint: topicHint.trim() || undefined
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				suggestion?: Partial<CardDraftInput>;
				notes?: string;
				sure?: boolean;
				error?: string;
			};
			if (!res.ok || !data.suggestion) {
				errorMessage = data.error ?? 'AI assist failed.';
				return;
			}
			suggestion = {
				card: data.suggestion,
				notes: data.notes ?? '',
				sure: data.sure !== false,
				action
			};
		} catch {
			errorMessage = 'Could not reach AI assist endpoint.';
		} finally {
			aiBusy = null;
		}
	}

	function applySuggestion() {
		if (!suggestion) return;
		const next = suggestion.card;
		draft = {
			...draft,
			category: next.category ?? draft.category,
			difficulty: next.difficulty ?? draft.difficulty,
			englishPrompt: next.englishPrompt ?? draft.englishPrompt,
			frenchTarget: next.frenchTarget ?? draft.frenchTarget,
			pronunciationNote:
				next.pronunciationNote !== undefined ? next.pronunciationNote : draft.pronunciationNote,
			choices:
				draft.mode === 'eclair' && next.choices && next.choices.length > 0
					? [0, 1, 2, 3].map((idx) => ({
							id: next.choices?.[idx]?.id || ['a', 'b', 'c', 'd'][idx],
							text: next.choices?.[idx]?.text ?? '',
							correct: next.choices?.[idx]?.correct === true
						}))
					: draft.choices,
			tiles: draft.mode === 'phrase' && next.tiles ? [...next.tiles] : draft.tiles,
			distractors:
				draft.mode === 'phrase' && next.distractors ? [...next.distractors] : draft.distractors,
			realMeaning:
				draft.mode === 'bluff' && next.realMeaning !== undefined
					? next.realMeaning
					: draft.realMeaning,
			forbidden:
				draft.mode === 'taboo' && next.forbidden
					? [next.forbidden[0] ?? '', next.forbidden[1] ?? '', next.forbidden[2] ?? '']
					: draft.forbidden,
			imposterHint:
				draft.mode === 'imposter' && next.imposterHint !== undefined
					? next.imposterHint
					: draft.imposterHint,
			prompts:
				draft.mode === 'scattergories' && next.prompts
					? [
							next.prompts[0] ?? '',
							next.prompts[1] ?? '',
							next.prompts[2] ?? '',
							next.prompts[3] ?? ''
						]
					: draft.prompts,
			letters: draft.mode === 'scattergories' && next.letters ? [...next.letters] : draft.letters,
			editorNotes: suggestion.notes || draft.editorNotes,
			aiVerified: suggestion.action === 'polish' ? suggestion.sure : draft.aiVerified
		};
		suggestion = null;
	}

	async function save(statusOverride?: CardStatus) {
		errorMessage = '';
		const payload: CardDraftInput = {
			...draft,
			status: statusOverride ?? draft.status ?? 'draft'
		};
		const check = validateCard(payload);
		if (!check.ok) {
			errorMessage = check.errors.join(' ');
			return;
		}

		saving = true;
		try {
			const url = card ? `/api/studio/cards/${card.dbId}` : '/api/studio/cards';
			const method = card ? 'PATCH' : 'POST';
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const data = (await res.json().catch(() => ({}))) as {
				card?: StudioCard;
				error?: string;
				errors?: string[];
			};
			if (!res.ok || !data.card) {
				errorMessage = data.errors?.join(' ') || data.error || 'Could not save card.';
				return;
			}
			onSaved(data.card);
		} catch {
			errorMessage = 'Network error while saving card.';
		} finally {
			saving = false;
		}
	}
</script>

<svelte:window
	onkeydown={(event: KeyboardEvent) => {
		if (event.key === 'Escape') onClose();
	}}
/>

<div class="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-xs">
	<button
		type="button"
		aria-label="Close card editor"
		class="flex-1 cursor-default"
		onclick={onClose}
	></button>

	<aside
		class="flex h-dvh w-full max-w-2xl flex-col border-l border-white/15 bg-ink text-paper shadow-2xl"
	>
		<header class="flex items-center justify-between border-b border-white/10 px-6 py-4">
			<div>
				<p class="text-xs font-bold tracking-[0.25em] text-lime uppercase">
					{card ? `Editing Card #${card.dbId}` : 'Create New Card'}
				</p>
				<h2 class="text-xl font-extrabold">{draft.frenchTarget || 'Untitled Card'}</h2>
			</div>
			<button
				type="button"
				class="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-sm font-bold text-paper hover:bg-white/15"
				onclick={onClose}
			>
				Close
			</button>
		</header>

		<div class="flex-1 space-y-5 overflow-y-auto px-6 py-5">
			<section class="rounded-2xl border border-lime/25 bg-lime/5 p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="text-xs font-bold tracking-wider text-lime uppercase">AI Card Assistant</p>
					{#if !aiConfigured}
						<span class="text-xs text-gold">Set AI_API_KEY in .env to enable AI tools</span>
					{/if}
				</div>
				<div class="mt-2.5 flex flex-wrap gap-2">
					<input
						type="text"
						class="min-w-48 flex-1 rounded-xl border border-white/15 bg-ink/80 px-3 py-2 text-sm text-paper placeholder:text-paper/40 focus:border-lime focus:outline-none"
						placeholder="Optional idea hint for AI Fill (e.g. 'waiting for the bus')"
						bind:value={topicHint}
						disabled={!aiConfigured || aiBusy !== null}
					/>
					<button
						type="button"
						class="rounded-xl bg-lime px-3.5 py-2 text-xs font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
						disabled={!aiConfigured || aiBusy !== null}
						onclick={() => runAiAssist('fill')}
					>
						{aiBusy === 'fill' ? 'Filling...' : 'AI Fill Missing'}
					</button>
					<button
						type="button"
						class="rounded-xl border border-lime/50 bg-lime/15 px-3.5 py-2 text-xs font-bold text-lime transition hover:bg-lime/25 disabled:opacity-40"
						disabled={!aiConfigured || aiBusy !== null || !draft.frenchTarget.trim()}
						onclick={() => runAiAssist('polish')}
					>
						{aiBusy === 'polish' ? 'Polishing...' : 'AI Polish (fr-CA)'}
					</button>
				</div>

				{#if suggestion}
					<div class="mt-3 rounded-xl border border-lime/40 bg-ink/90 p-3.5 text-sm">
						<div class="flex items-center justify-between gap-2">
							<p class="font-bold text-lime">
								{suggestion.action === 'polish' ? 'AI Polish Suggestion' : 'AI Fill Suggestion'}
							</p>
							<span
								class="rounded-full px-2 py-0.5 text-[11px] font-bold {suggestion.sure
									? 'bg-lime/20 text-lime'
									: 'bg-gold/20 text-gold'}"
							>
								{suggestion.sure ? 'Verified' : 'Double-check'}
							</span>
						</div>
						{#if suggestion.notes}
							<p class="mt-1 text-xs text-paper/80">{suggestion.notes}</p>
						{/if}
						<div class="mt-2 space-y-1 rounded-lg bg-white/5 p-2.5 text-xs text-paper/90">
							{#if suggestion.card.frenchTarget}
								<p><span class="text-paper/55">French:</span> {suggestion.card.frenchTarget}</p>
							{/if}
							{#if suggestion.card.englishPrompt}
								<p><span class="text-paper/55">English:</span> {suggestion.card.englishPrompt}</p>
							{/if}
							{#if suggestion.card.pronunciationNote}
								<p><span class="text-paper/55">Note:</span> {suggestion.card.pronunciationNote}</p>
							{/if}
							{#if suggestion.card.realMeaning}
								<p><span class="text-paper/55">Meaning:</span> {suggestion.card.realMeaning}</p>
							{/if}
							{#if suggestion.card.forbidden?.length}
								<p>
									<span class="text-paper/55">Forbidden:</span>
									{suggestion.card.forbidden.join(', ')}
								</p>
							{/if}
							{#if suggestion.card.imposterHint}
								<p>
									<span class="text-paper/55">Imposter hint:</span>
									{suggestion.card.imposterHint}
								</p>
							{/if}
							{#if suggestion.card.prompts?.length}
								<p>
									<span class="text-paper/55">Categories:</span>
									{suggestion.card.prompts.join(' · ')}
								</p>
							{/if}
							{#if suggestion.card.tiles?.length}
								<p>
									<span class="text-paper/55">Tiles:</span>
									{suggestion.card.tiles.join(' · ')}
									{#if suggestion.card.distractors?.length}
										| Traps: {suggestion.card.distractors.join(', ')}
									{/if}
								</p>
							{/if}
						</div>
						<div class="mt-3 flex gap-2">
							<button
								type="button"
								class="rounded-lg bg-lime px-3 py-1.5 text-xs font-extrabold text-ink"
								onclick={applySuggestion}
							>
								Apply Suggestion
							</button>
							<button
								type="button"
								class="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-paper"
								onclick={() => (suggestion = null)}
							>
								Dismiss
							</button>
						</div>
					</div>
				{/if}
			</section>

			{#if errorMessage}
				<p
					class="rounded-xl border border-hot/40 bg-hot/15 px-4 py-3 text-sm font-semibold text-hot"
				>
					{errorMessage}
				</p>
			{/if}

			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Game Mode
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper focus:border-lime focus:outline-none"
						value={draft.mode}
						onchange={(event) => switchMode(event.currentTarget.value as Mode)}
					>
						<option value="eclair">Éclair (Speed)</option>
						<option value="phrase">La Phrase (Tiles)</option>
						<option value="bluff">Le Bluff (Idioms)</option>
						<option value="taboo">Le Mot Interdit (Taboo)</option>
						<option value="imposter">L’Imposteur (Secret Word)</option>
						<option value="scattergories">Le Petit Bac (Categories)</option>
					</select>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Card Set
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper focus:border-lime focus:outline-none"
						value={draft.deckId ? String(draft.deckId) : ''}
						onchange={(event) => {
							const val = event.currentTarget.value;
							draft.deckId = val ? Number(val) : null;
						}}
					>
						<option value="">Unassigned</option>
						{#each decks as deck (deck.id)}
							<option value={String(deck.id)}>{deck.name}</option>
						{/each}
					</select>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Category
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper focus:border-lime focus:outline-none"
						value={draft.category}
						onchange={(event) => (draft.category = event.currentTarget.value)}
					>
						{#each categories as category (category.slug)}
							<option value={category.slug}>{category.label}</option>
						{/each}
					</select>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Difficulty
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper focus:border-lime focus:outline-none"
						value={String(draft.difficulty)}
						onchange={(event) =>
							(draft.difficulty = Number(event.currentTarget.value) as 1 | 2 | 3)}
					>
						<option value="1">1 · Beginner</option>
						<option value="2">2 · Everyday</option>
						<option value="3">3 · Spicy</option>
					</select>
				</label>
			</div>

			<div class="grid gap-3">
				<div class="grid gap-1">
					<div class="flex items-center justify-between">
						<label
							for="french-target-input"
							class="text-xs font-bold tracking-wider text-paper/75 uppercase"
						>
							{draft.mode === 'imposter'
								? 'Secret French Word'
								: draft.mode === 'scattergories'
									? 'French Theme Title'
									: 'French Target'}
						</label>
						<div class="flex gap-1.5">
							<button
								type="button"
								class="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-lime hover:bg-white/15 disabled:opacity-40"
								disabled={!draft.frenchTarget.trim() || speakingVoice !== null}
								onclick={() => void previewSpeech('fr-CA')}
							>
								{speakingVoice === 'fr-CA' ? 'Playing...' : 'Speak fr-CA'}
							</button>
							<button
								type="button"
								class="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-paper/80 hover:bg-white/15 disabled:opacity-40"
								disabled={!draft.frenchTarget.trim() || speakingVoice !== null}
								onclick={() => void previewSpeech('fr-FR')}
							>
								{speakingVoice === 'fr-FR' ? 'Playing...' : 'fr-FR'}
							</button>
						</div>
					</div>
					<input
						id="french-target-input"
						type="text"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-base font-semibold text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="e.g. Tu veux qu’on se voie après l’école ?"
						bind:value={draft.frenchTarget}
					/>
				</div>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					{draft.mode === 'taboo'
						? 'English Gloss'
						: draft.mode === 'bluff'
							? 'TV Question Prompt'
							: draft.mode === 'imposter'
								? 'English Meaning'
								: draft.mode === 'scattergories'
									? 'English Theme Subtitle'
									: 'English Prompt'}
					<input
						type="text"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="What players see in English"
						bind:value={draft.englishPrompt}
					/>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Pronunciation / Culture Note (optional, shown on TV reveal)
					<input
						type="text"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="e.g. “Toune” is Québec slang for a song."
						value={draft.pronunciationNote ?? ''}
						oninput={(event) => (draft.pronunciationNote = event.currentTarget.value)}
					/>
				</label>
			</div>

			{#if draft.mode === 'eclair'}
				<section class="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h3 class="text-xs font-bold tracking-wider text-lime uppercase">
							4 Multiple-Choice Options
						</h3>
						<button
							type="button"
							class="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-paper hover:bg-white/15"
							onclick={syncCorrectChoiceFromTarget}
						>
							Sync correct choice from French Target
						</button>
					</div>

					<div class="grid gap-2">
						{#each draft.choices ?? [] as choice, idx (choice.id)}
							<div class="flex items-center gap-2">
								<input
									type="radio"
									name="eclair-correct"
									aria-label="Mark choice {idx + 1} correct"
									class="h-4 w-4 accent-lime"
									checked={choice.correct}
									onchange={() => setCorrectChoice(idx)}
								/>
								<input
									type="text"
									class="flex-1 rounded-xl border px-3 py-2 text-sm text-paper focus:border-lime focus:outline-none {choice.correct
										? 'border-lime/50 bg-lime/10 font-semibold'
										: 'border-white/15 bg-ink/70'}"
									placeholder={choice.correct
										? 'Correct French answer'
										: `Distractor choice ${idx + 1}`}
									bind:value={choice.text}
								/>
							</div>
						{/each}
					</div>

					<div class="rounded-xl bg-ink/70 p-3 text-xs">
						<p class="font-bold text-paper/65 uppercase">Handicap Preview</p>
						<p class="mt-1 text-paper/80">
							<span class="font-bold text-lime">Chill (2 choices):</span>
							{eclairChillPreview.map((c) => c.text).join('  /  ') || 'Add choices above'}
						</p>
						<p class="mt-1 text-paper/75">
							<span class="font-bold text-hot">Spicy (4 choices):</span> all 4 shuffled
						</p>
					</div>
					{#if distractorTips.length > 0}
						<div class="rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs text-gold">
							<p class="font-bold uppercase">Distractor Quality Tip</p>
							<ul class="mt-1 list-disc space-y-0.5 pl-4">
								{#each distractorTips as tip, idx (`dtip-${idx}`)}
									<li>{tip}</li>
								{/each}
							</ul>
						</div>
					{/if}
				</section>
			{:else if draft.mode === 'phrase'}
				<section class="space-y-4 rounded-2xl border border-white/10 bg-white/5 p-4">
					<div>
						<div class="flex items-center justify-between gap-2">
							<h3 class="text-xs font-bold tracking-wider text-lime uppercase">
								Ordered Word Tiles
							</h3>
							<button
								type="button"
								class="rounded-lg bg-lime/20 px-2.5 py-1 text-xs font-bold text-lime hover:bg-lime/30"
								onclick={autoTokenize}
							>
								Auto-tokenize from French Target
							</button>
						</div>

						<div class="mt-2.5 flex flex-wrap gap-2">
							{#each draft.tiles ?? [] as tile, idx (`tile-${idx}`)}
								<div
									class="flex items-center gap-1 rounded-xl border border-lime/40 bg-lime/15 px-2.5 py-1 text-sm font-semibold text-lime"
								>
									<button
										type="button"
										class="text-xs opacity-70 hover:opacity-100"
										title="Move left"
										onclick={() => moveTile(idx, -1)}
									>
										&larr;
									</button>
									<span>{tile}</span>
									<button
										type="button"
										class="text-xs opacity-70 hover:opacity-100"
										title="Move right"
										onclick={() => moveTile(idx, 1)}
									>
										&rarr;
									</button>
									<button
										type="button"
										class="ml-1 text-xs text-hot hover:brightness-125"
										title="Remove tile"
										onclick={() => removeTile(idx)}
									>
										&times;
									</button>
								</div>
							{/each}
						</div>

						<div class="mt-2.5 flex gap-2">
							<input
								type="text"
								class="flex-1 rounded-xl border border-white/15 bg-ink/80 px-3 py-2 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
								placeholder="Add a word tile..."
								bind:value={newTile}
								onkeydown={(event) => {
									if (event.key === 'Enter') {
										event.preventDefault();
										addTile();
									}
								}}
							/>
							<button
								type="button"
								class="rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-paper hover:bg-white/20"
								onclick={addTile}
							>
								Add Tile
							</button>
						</div>
					</div>

					<div>
						<h3 class="text-xs font-bold tracking-wider text-hot uppercase">
							Spicy Trap Distractors (optional, hidden for Chill players)
						</h3>
						<div class="mt-2 flex flex-wrap gap-2">
							{#each draft.distractors ?? [] as word, idx (`trap-${idx}`)}
								<span
									class="flex items-center gap-1.5 rounded-xl border border-hot/40 bg-hot/15 px-2.5 py-1 text-sm font-semibold text-hot"
								>
									{word}
									<button
										type="button"
										class="text-xs hover:text-white"
										onclick={() => removeDistractor(idx)}
									>
										&times;
									</button>
								</span>
							{/each}
						</div>
						<div class="mt-2.5 flex gap-2">
							<input
								type="text"
								class="flex-1 rounded-xl border border-white/15 bg-ink/80 px-3 py-2 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
								placeholder="Add a trap distractor word..."
								bind:value={newDistractor}
								onkeydown={(event) => {
									if (event.key === 'Enter') {
										event.preventDefault();
										addDistractor();
									}
								}}
							/>
							<button
								type="button"
								class="rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-paper hover:bg-white/20"
								onclick={addDistractor}
							>
								Add Trap
							</button>
						</div>
					</div>
				</section>
			{:else if draft.mode === 'bluff'}
				<section class="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
					<h3 class="text-xs font-bold tracking-wider text-lime uppercase">True Idiom Meaning</h3>
					<textarea
						rows="3"
						class="w-full rounded-xl border border-white/15 bg-ink/80 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="The real English meaning mixed in with players' fake lies..."
						value={draft.realMeaning ?? ''}
						oninput={(event) => (draft.realMeaning = event.currentTarget.value)}></textarea>
					<p class="text-xs text-paper/65">
						TV shows <strong class="text-paper">{draft.frenchTarget || '...'}</strong> and players invent
						fake definitions before voting on the real one.
					</p>
				</section>
			{:else if draft.mode === 'taboo'}
				<section class="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
					<h3 class="text-xs font-bold tracking-wider text-hot uppercase">
						3 Forbidden Words (Clue-givers cannot say these)
					</h3>
					<div class="grid gap-2 sm:grid-cols-3">
						{#each [0, 1, 2] as idx (idx)}
							<input
								type="text"
								aria-label="Forbidden word {idx + 1}"
								class="rounded-xl border border-hot/35 bg-ink/80 px-3 py-2 text-sm text-paper placeholder:text-paper/35 focus:border-hot focus:outline-none"
								placeholder="Forbidden #{idx + 1}"
								value={draft.forbidden?.[idx] ?? ''}
								oninput={(event) => {
									const next = [
										draft.forbidden?.[0] ?? '',
										draft.forbidden?.[1] ?? '',
										draft.forbidden?.[2] ?? ''
									];
									next[idx] = event.currentTarget.value;
									draft.forbidden = next;
								}}
							/>
						{/each}
					</div>
				</section>
			{:else if draft.mode === 'imposter'}
				<section class="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
					<h3 class="text-xs font-bold tracking-wider text-gold uppercase">
						Imposter Theme Hint (Shown to Chill Imposter only)
					</h3>
					<input
						type="text"
						class="w-full rounded-xl border border-gold/40 bg-ink/80 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="e.g. Classic Québec comfort food"
						value={draft.imposterHint ?? ''}
						oninput={(event) => (draft.imposterHint = event.currentTarget.value)}
					/>
					<p class="text-xs text-paper/65">
						Crewmates see <strong class="text-paper">{draft.frenchTarget || '...'}</strong>; the
						Imposter only sees this broad hint (Chill) or the category name (Spicy).
					</p>
				</section>
			{:else if draft.mode === 'scattergories'}
				<section class="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
					<h3 class="text-xs font-bold tracking-wider text-lime uppercase">
						4 Category Prompts (Chill fills first 3 · Spicy fills all 4)
					</h3>
					<div class="grid gap-2">
						{#each [0, 1, 2, 3] as idx (idx)}
							<input
								type="text"
								aria-label="Category prompt {idx + 1}"
								class="rounded-xl border border-white/15 bg-ink/80 px-3 py-2 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
								placeholder="Category #{idx + 1} (e.g. Un aliment (A food))"
								value={draft.prompts?.[idx] ?? ''}
								oninput={(event) => {
									const next = [
										draft.prompts?.[0] ?? '',
										draft.prompts?.[1] ?? '',
										draft.prompts?.[2] ?? '',
										draft.prompts?.[3] ?? ''
									];
									next[idx] = event.currentTarget.value;
									draft.prompts = next;
								}}
							/>
						{/each}
					</div>
				</section>
			{/if}

			<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
				Admin / Editor Notes (internal only)
				<input
					type="text"
					class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
					placeholder="Notes on accuracy, classroom unit, or edits..."
					value={draft.editorNotes ?? ''}
					oninput={(event) => (draft.editorNotes = event.currentTarget.value)}
				/>
			</label>

			<section
				class="rounded-2xl border p-3.5 text-xs {validation.ok
					? 'border-lime/35 bg-lime/10 text-lime'
					: 'border-hot/40 bg-hot/10 text-hot'}"
			>
				{#if validation.ok}
					<p class="font-bold">Validation passed — ready to save or approve.</p>
				{:else}
					<p class="font-bold">Fix before saving:</p>
					<ul class="mt-1 list-disc space-y-0.5 pl-4">
						{#each validation.errors as err (err)}
							<li>{err}</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>

		<footer
			class="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-6 py-4"
		>
			<select
				aria-label="Card status"
				class="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm font-semibold text-paper"
				value={draft.status ?? 'draft'}
				onchange={(event) => (draft.status = event.currentTarget.value as CardStatus)}
			>
				<option value="draft">Status: Draft</option>
				<option value="approved">Status: Approved</option>
				<option value="rejected">Status: Rejected</option>
				<option value="archived">Status: Archived</option>
			</select>

			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-paper hover:bg-white/15"
					onclick={onClose}
				>
					Cancel
				</button>
				<button
					type="button"
					class="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-paper hover:bg-white/20 disabled:opacity-40"
					disabled={saving || !validation.ok}
					onclick={() => save('draft')}
				>
					{saving ? 'Saving...' : 'Save Draft'}
				</button>
				<button
					type="button"
					class="rounded-xl bg-lime px-5 py-2.5 text-sm font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={saving || !validation.ok}
					onclick={() => save('approved')}
				>
					{saving ? 'Saving...' : 'Save & Approve'}
				</button>
			</div>
		</footer>
	</aside>
</div>
