<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import AiGeneratorDrawer from '#lib/components/studio/AiGeneratorDrawer.svelte';
	import AudioStudio from '#lib/components/studio/AudioStudio.svelte';
	import CardEditor from '#lib/components/studio/CardEditor.svelte';
	import CardList from '#lib/components/studio/CardList.svelte';
	import { CATEGORY_CATALOG, categoryLabel } from '#lib/game/settings.ts';
	import type { CategoryInfo, Mode } from '#lib/game/types.ts';
	import {
		emptyStudioCounts,
		type CardSource,
		type CardStatus,
		type DeckSummary,
		type GenerationRun,
		type StudioCard,
		type StudioCounts,
		type StudioTtsStatus
	} from '#lib/studio/types.ts';

	const MODES: { id: Mode; label: string; subtitle: string }[] = [
		{ id: 'eclair', label: 'Éclair', subtitle: 'Speed 4-choice' },
		{ id: 'phrase', label: 'La Phrase', subtitle: 'Word tiles' },
		{ id: 'bluff', label: 'Le Bluff', subtitle: 'Real idioms' },
		{ id: 'taboo', label: 'Le Mot Interdit', subtitle: 'Taboo words' },
		{ id: 'imposter', label: 'L’Imposteur', subtitle: 'Secret word & clues' },
		{ id: 'scattergories', label: 'Le Petit Bac', subtitle: 'Letter categories' }
	];

	let studioTab = $state<'cards' | 'audio'>('cards');
	let activeMode = $state<Mode>('eclair');
	let activeDeckFilter = $state<number | 'none' | 'all'>('all');
	let statusFilter = $state<CardStatus | 'all'>('all');
	let categoryFilter = $state<string>('all');
	let difficultyFilter = $state<1 | 2 | 3 | 'all'>('all');
	let sourceFilter = $state<CardSource | 'all'>('all');
	let search = $state('');
	let activeRunId = $state<number | null>(null);

	let cards = $state.raw<StudioCard[]>([]);
	let decks = $state.raw<DeckSummary[]>([]);
	let categories = $state.raw<CategoryInfo[]>([...CATEGORY_CATALOG]);
	let total = $state(0);
	let counts = $state<StudioCounts>(emptyStudioCounts());
	let runs = $state.raw<GenerationRun[]>([]);
	let ai = $state<{ configured: boolean; model: string; baseUrl: string }>({
		configured: false,
		model: 'gpt-4o-mini',
		baseUrl: 'https://api.openai.com/v1'
	});
	let tts = $state<StudioTtsStatus>({
		configured: false,
		model: 'eleven_flash_v2_5',
		outputFormat: 'mp3_44100_128',
		voices: { 'fr-CA': false, 'fr-FR': false },
		cache: { files: 0, bytes: 0 }
	});

	let loading = $state(true);
	let errorBanner = $state('');
	let toast = $state('');
	let selectedIds = $state<number[]>([]);

	let editorOpen = $state(false);
	let editingCard = $state<StudioCard | null>(null);
	let generatorOpen = $state(false);
	let deckModalOpen = $state(false);
	let editingDeck = $state<DeckSummary | null>(null);
	let deckNameInput = $state('');
	let deckDescInput = $state('');
	let savingDeck = $state(false);
	let confirmDeleteDeck = $state(false);
	let importOpen = $state(false);
	let importJson = $state('');
	let importStatus = $state<CardStatus>('draft');
	let importDeckId = $state<string>('');
	let importing = $state(false);
	let prewarmOpen = $state(false);
	let prewarmScope = $state<'mode' | 'all'>('mode');
	let prewarmVoice = $state<'fr-CA' | 'fr-FR' | 'both'>('fr-CA');
	let prewarming = $state(false);

	const selectedDeckId = $derived(typeof activeDeckFilter === 'number' ? activeDeckFilter : null);
	const activeDeckObj = $derived(
		typeof activeDeckFilter === 'number'
			? (decks.find((deck) => deck.id === activeDeckFilter) ?? null)
			: null
	);

	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	let searchDebounce: ReturnType<typeof setTimeout> | null = null;
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	const activeRun = $derived(runs.find((run) => run.id === activeRunId) ?? null);
	const totalApproved = $derived(
		counts.eclair.approved +
			counts.phrase.approved +
			counts.bluff.approved +
			counts.taboo.approved +
			counts.imposter.approved +
			counts.scattergories.approved
	);
	const totalDrafts = $derived(
		counts.eclair.draft +
			counts.phrase.draft +
			counts.bluff.draft +
			counts.taboo.draft +
			counts.imposter.draft +
			counts.scattergories.draft
	);

	function showToast(message: string) {
		toast = message;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toast = '';
		}, 4500);
	}

	async function loadCards() {
		loading = true;
		errorBanner = '';
		try {
			const params = new SvelteURLSearchParams();
			params.set('mode', activeMode);
			if (activeDeckFilter !== 'all') params.set('deckId', String(activeDeckFilter));
			if (statusFilter !== 'all') params.set('status', statusFilter);
			if (categoryFilter !== 'all') params.set('category', categoryFilter);
			if (difficultyFilter !== 'all') params.set('difficulty', String(difficultyFilter));
			if (sourceFilter !== 'all') params.set('source', sourceFilter);
			if (activeRunId) params.set('generationRunId', String(activeRunId));
			if (search.trim()) params.set('search', search.trim());
			params.set('limit', '150');

			const res = await fetch(`/api/studio/cards?${params.toString()}`);
			if (res.status === 401) {
				await goto(resolve('/studio/login'));
				return;
			}
			const data = (await res.json().catch(() => ({}))) as {
				cards?: StudioCard[];
				total?: number;
				counts?: StudioCounts;
				decks?: DeckSummary[];
				categories?: CategoryInfo[];
				runs?: GenerationRun[];
				ai?: { configured: boolean; model: string; baseUrl: string };
				tts?: StudioTtsStatus;
				error?: string;
			};
			if (!res.ok) {
				errorBanner = data.error ?? 'Failed to load studio cards.';
				return;
			}
			cards = data.cards ?? [];
			total = data.total ?? cards.length;
			if (data.counts) counts = data.counts;
			if (data.decks) decks = data.decks;
			if (data.categories) categories = data.categories;
			if (data.runs) runs = data.runs;
			if (data.ai) ai = data.ai;
			if (data.tts) tts = data.tts;
			selectedIds = selectedIds.filter((id) => cards.some((card) => card.dbId === id));
		} catch {
			errorBanner = 'Could not connect to Studio API.';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadCards();
		return () => {
			if (searchDebounce) clearTimeout(searchDebounce);
			if (toastTimer) clearTimeout(toastTimer);
		};
	});

	function selectMode(mode: Mode) {
		if (activeMode === mode && !activeRunId) return;
		activeMode = mode;
		activeRunId = null;
		selectedIds = [];
		void loadCards();
	}

	function handleFilterChange(patch: {
		status?: CardStatus | 'all';
		category?: string;
		difficulty?: 1 | 2 | 3 | 'all';
		source?: CardSource | 'all';
		search?: string;
	}) {
		if (patch.status !== undefined) statusFilter = patch.status;
		if (patch.category !== undefined) categoryFilter = patch.category;
		if (patch.difficulty !== undefined) difficultyFilter = patch.difficulty;
		if (patch.source !== undefined) sourceFilter = patch.source;
		if (patch.search !== undefined) {
			search = patch.search;
			if (searchDebounce) clearTimeout(searchDebounce);
			searchDebounce = setTimeout(() => {
				void loadCards();
			}, 220);
			return;
		}
		void loadCards();
	}

	function toggleSelect(id: number) {
		selectedIds = selectedIds.includes(id)
			? selectedIds.filter((item) => item !== id)
			: [...selectedIds, id];
	}

	function toggleSelectAll() {
		if (cards.length > 0 && cards.every((card) => selectedIds.includes(card.dbId))) {
			selectedIds = [];
		} else {
			selectedIds = cards.map((card) => card.dbId);
		}
	}

	async function quickStatus(card: StudioCard, status: CardStatus) {
		try {
			const res = await fetch(`/api/studio/cards/${card.dbId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status })
			});
			const data = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				errorBanner = data.error ?? 'Could not update card status.';
				return;
			}
			showToast(`Marked "${card.frenchTarget}" as ${status}.`);
			await loadCards();
		} catch {
			errorBanner = 'Network error updating status.';
		}
	}

	async function deleteSingle(card: StudioCard) {
		try {
			const res = await fetch(`/api/studio/cards/${card.dbId}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' }
			});
			if (!res.ok) {
				errorBanner = 'Failed to delete card.';
				return;
			}
			showToast(`Deleted "${card.frenchTarget}".`);
			await loadCards();
		} catch {
			errorBanner = 'Network error deleting card.';
		}
	}

	function openCreateDeck() {
		editingDeck = null;
		deckNameInput = '';
		deckDescInput = '';
		confirmDeleteDeck = false;
		deckModalOpen = true;
	}

	function openEditDeck(deck: DeckSummary) {
		editingDeck = deck;
		deckNameInput = deck.name;
		deckDescInput = deck.description;
		confirmDeleteDeck = false;
		deckModalOpen = true;
	}

	async function saveDeck(event: SubmitEvent) {
		event.preventDefault();
		if (!deckNameInput.trim()) return;
		savingDeck = true;
		errorBanner = '';
		try {
			const url = editingDeck ? `/api/studio/decks/${editingDeck.id}` : '/api/studio/decks';
			const method = editingDeck ? 'PATCH' : 'POST';
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: deckNameInput.trim(),
					description: deckDescInput.trim()
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				deck?: DeckSummary;
				error?: string;
			};
			if (!res.ok || !data.deck) {
				errorBanner = data.error ?? 'Could not save card set.';
				return;
			}
			deckModalOpen = false;
			if (!editingDeck) activeDeckFilter = data.deck.id;
			showToast(
				editingDeck ? `Updated set "${data.deck.name}".` : `Created card set "${data.deck.name}".`
			);
			await loadCards();
		} catch {
			errorBanner = 'Network error saving card set.';
		} finally {
			savingDeck = false;
		}
	}

	async function removeEditingDeck() {
		if (!editingDeck) return;
		savingDeck = true;
		errorBanner = '';
		try {
			const res = await fetch(`/api/studio/decks/${editingDeck.id}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' }
			});
			if (!res.ok) {
				errorBanner = 'Could not delete card set.';
				return;
			}
			if (activeDeckFilter === editingDeck.id) activeDeckFilter = 'all';
			showToast(`Deleted set "${editingDeck.name}" (cards kept as unassigned).`);
			deckModalOpen = false;
			editingDeck = null;
			await loadCards();
		} catch {
			errorBanner = 'Network error deleting card set.';
		} finally {
			savingDeck = false;
		}
	}

	async function assignSelectedToDeck(deckId: number | null) {
		if (selectedIds.length === 0) return;
		try {
			const res = await fetch('/api/studio/cards/bulk', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ids: selectedIds, action: 'assign-deck', deckId })
			});
			const data = (await res.json().catch(() => ({}))) as { affected?: number; error?: string };
			if (!res.ok) {
				errorBanner = data.error ?? 'Could not move cards to set.';
				return;
			}
			const label = deckId ? (decks.find((d) => d.id === deckId)?.name ?? 'set') : 'Unassigned';
			showToast(`Moved ${data.affected ?? 0} card(s) to ${label}.`);
			selectedIds = [];
			await loadCards();
		} catch {
			errorBanner = 'Network error moving cards.';
		}
	}

	async function runBulkAction(
		action: 'approve' | 'draft' | 'rejected' | 'archived' | 'delete',
		idsOverride?: number[]
	) {
		const targetIds = idsOverride ?? selectedIds;
		if (targetIds.length === 0) return;
		try {
			const res = await fetch('/api/studio/cards/bulk', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ids: targetIds, action })
			});
			const data = (await res.json().catch(() => ({}))) as {
				affected?: number;
				skipped?: { id: number; errors: string[] }[];
				error?: string;
			};
			if (!res.ok) {
				errorBanner = data.error ?? 'Bulk action failed.';
				return;
			}
			const skippedNote =
				data.skipped && data.skipped.length > 0
					? ` (${data.skipped.length} skipped due to validation errors)`
					: '';
			showToast(`Updated ${data.affected ?? 0} card(s)${skippedNote}.`);
			selectedIds = [];
			await loadCards();
		} catch {
			errorBanner = 'Network error during bulk update.';
		}
	}

	function exportCurrentCards() {
		const payload = cards.map((card) => ({
			mode: card.mode,
			category: card.category,
			difficulty: card.difficulty,
			status: card.status,
			englishPrompt: card.englishPrompt,
			frenchTarget: card.frenchTarget,
			pronunciationNote: card.pronunciationNote,
			choices: card.choices,
			tiles: card.tiles,
			distractors: card.distractors,
			realMeaning: card.realMeaning,
			forbidden: card.forbidden,
			imposterHint: card.imposterHint,
			prompts: card.prompts,
			letters: card.letters
		}));
		const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = `chasse-aux-mots-${activeMode}.json`;
		anchor.click();
		URL.revokeObjectURL(url);
		showToast(`Exported ${payload.length} ${activeMode} card(s).`);
	}

	async function runImport(event: SubmitEvent) {
		event.preventDefault();
		errorBanner = '';
		let parsed: unknown;
		try {
			parsed = JSON.parse(importJson);
		} catch {
			errorBanner = 'Import JSON could not be parsed.';
			return;
		}
		const list = Array.isArray(parsed)
			? parsed
			: parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
				? (parsed as { cards: unknown[] }).cards
				: null;
		if (!list || list.length === 0) {
			errorBanner = 'Provide a JSON array of cards (or {"cards":[...]}).';
			return;
		}

		importing = true;
		try {
			const res = await fetch('/api/studio/cards', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					cards: list,
					defaultStatus: importStatus,
					defaultDeckId: importDeckId ? Number(importDeckId) : null
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				created?: StudioCard[];
				rejected?: { index: number; errors: string[] }[];
				error?: string;
			};
			if (!res.ok) {
				errorBanner = data.error ?? 'Import failed.';
				return;
			}
			const createdCount = data.created?.length ?? 0;
			const rejectedCount = data.rejected?.length ?? 0;
			showToast(
				`Imported ${createdCount} card(s)${rejectedCount ? `, ${rejectedCount} rejected` : ''}.`
			);
			importOpen = false;
			importJson = '';
			await loadCards();
		} catch {
			errorBanner = 'Network error during JSON import.';
		} finally {
			importing = false;
		}
	}

	async function runPrewarm(event: SubmitEvent) {
		event.preventDefault();
		errorBanner = '';
		prewarming = true;
		try {
			const voices = prewarmVoice === 'both' ? ['fr-CA', 'fr-FR'] : [prewarmVoice];
			const res = await fetch('/api/studio/tts/prewarm', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode: prewarmScope === 'mode' ? activeMode : 'all',
					voices
				})
			});
			const data = (await res.json().catch(() => ({}))) as {
				generated?: number;
				skipped?: number;
				failed?: number;
				errors?: string[];
				tts?: StudioTtsStatus;
				error?: string;
			};
			if (!res.ok) {
				errorBanner = data.error ?? 'Failed to pre-generate audio.';
				return;
			}
			if (data.tts) tts = data.tts;
			const failedNote = data.failed ? `, ${data.failed} failed` : '';
			showToast(
				`Audio cache ready: ${data.generated ?? 0} generated, ${data.skipped ?? 0} already cached${failedNote}.`
			);
			if (data.errors && data.errors.length > 0) {
				errorBanner = data.errors[0];
			}
			prewarmOpen = false;
			await loadCards();
		} catch {
			errorBanner = 'Network error while pre-generating audio.';
		} finally {
			prewarming = false;
		}
	}

	async function logout() {
		await fetch('/api/studio/auth', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' }
		});
		await goto(resolve('/studio/login'));
	}
</script>

<div class="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
	<header class="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
		<div>
			<div class="flex flex-wrap items-center gap-2.5">
				<span class="text-xs font-extrabold tracking-[0.28em] text-lime uppercase">
					Chasse aux Mots
				</span>
				<span
					class="rounded-full border px-2.5 py-0.5 text-[11px] font-bold {ai.configured
						? 'border-lime/40 bg-lime/15 text-lime'
						: 'border-gold/40 bg-gold/10 text-gold'}"
				>
					{ai.configured ? `AI Ready · ${ai.model}` : 'AI Key Not Set'}
				</span>
				<span
					class="rounded-full border px-2.5 py-0.5 text-[11px] font-bold {tts.configured
						? 'border-lime/40 bg-lime/15 text-lime'
						: 'border-white/20 bg-white/5 text-paper/65'}"
				>
					{tts.configured
						? `ElevenLabs · ${tts.cache.files} cached (${formatBytes(tts.cache.bytes)})`
						: 'Browser TTS'}
				</span>
			</div>
			<h1 class="mt-1 text-3xl font-extrabold tracking-tight text-paper">Content Studio</h1>
			<p class="mt-0.5 text-sm text-paper/65">
				{totalApproved} approved live cards · {totalDrafts} drafts waiting for review
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<a
				href={resolve('/tv')}
				class="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-paper hover:bg-white/15"
			>
				Open TV
			</a>
			<button
				type="button"
				class="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-paper hover:bg-white/15"
				onclick={exportCurrentCards}
			>
				Export JSON
			</button>
			<button
				type="button"
				class="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-paper hover:bg-white/15"
				onclick={() => (importOpen = true)}
			>
				Import JSON
			</button>
			<button
				type="button"
				class="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-paper/75 hover:border-hot/40 hover:text-hot"
				onclick={logout}
			>
				Log out
			</button>
		</div>
	</header>

	<nav class="mt-5 flex flex-wrap gap-2">
		<button
			type="button"
			aria-pressed={studioTab === 'cards'}
			class="rounded-xl px-4 py-2 text-sm font-extrabold transition {studioTab === 'cards'
				? 'bg-lime text-ink'
				: 'border border-white/15 bg-white/5 text-paper/80 hover:bg-white/10'}"
			onclick={() => (studioTab = 'cards')}
		>
			Card Decks ({totalApproved} live)
		</button>
		<button
			type="button"
			aria-pressed={studioTab === 'audio'}
			class="rounded-xl px-4 py-2 text-sm font-extrabold transition {studioTab === 'audio'
				? 'bg-lime text-ink'
				: 'border border-white/15 bg-white/5 text-paper/80 hover:bg-white/10'}"
			onclick={() => (studioTab = 'audio')}
		>
			Audio &amp; SFX Studio
		</button>
	</nav>

	{#if studioTab === 'audio'}
		{#if toast}
			<div
				class="mt-4 rounded-2xl border border-lime/40 bg-lime/15 px-4 py-3 text-sm font-bold text-lime"
			>
				{toast}
			</div>
		{/if}
		<div class="mt-5">
			<AudioStudio onToast={showToast} />
		</div>
	{:else}
		<section
			class="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-ink/60 px-4 py-3"
		>
			<div class="flex flex-wrap items-center gap-1.5">
				<span class="mr-1 text-[11px] font-bold tracking-wider text-paper/55 uppercase">
					Card Sets:
				</span>
				<button
					type="button"
					aria-pressed={activeDeckFilter === 'all'}
					class="rounded-full px-3 py-1.5 text-xs font-bold transition {activeDeckFilter === 'all'
						? 'bg-lime text-ink'
						: 'bg-white/10 text-paper/80 hover:bg-white/15'}"
					onclick={() => {
						activeDeckFilter = 'all';
						selectedIds = [];
						void loadCards();
					}}
				>
					All Sets
				</button>
				{#each decks as deck (deck.id)}
					<button
						type="button"
						aria-pressed={activeDeckFilter === deck.id}
						class="rounded-full px-3 py-1.5 text-xs font-bold transition {activeDeckFilter ===
						deck.id
							? 'bg-lime text-ink'
							: 'bg-white/10 text-paper/80 hover:bg-white/15'}"
						onclick={() => {
							activeDeckFilter = deck.id;
							selectedIds = [];
							void loadCards();
						}}
					>
						{deck.name} ({deck.approvedCards}/{deck.totalCards})
					</button>
				{/each}
				<button
					type="button"
					aria-pressed={activeDeckFilter === 'none'}
					class="rounded-full px-3 py-1.5 text-xs font-bold transition {activeDeckFilter === 'none'
						? 'bg-lime text-ink'
						: 'bg-white/10 text-paper/75 hover:bg-white/15'}"
					onclick={() => {
						activeDeckFilter = 'none';
						selectedIds = [];
						void loadCards();
					}}
				>
					Unassigned
				</button>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				{#if activeDeckObj}
					<button
						type="button"
						class="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-paper/85 hover:bg-white/15"
						onclick={() => openEditDeck(activeDeckObj)}
					>
						Edit Set
					</button>
				{/if}
				<button
					type="button"
					class="rounded-xl border border-lime/40 bg-lime/15 px-3 py-1.5 text-xs font-bold text-lime hover:bg-lime/25"
					onclick={openCreateDeck}
				>
					+ New Set
				</button>
			</div>
		</section>

		<section class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
			{#each MODES as mode (mode.id)}
				{@const bucket = counts[mode.id]}
				{@const isActive = activeMode === mode.id}
				<button
					type="button"
					aria-pressed={isActive}
					class="rounded-2xl border p-4 text-left transition {isActive
						? 'border-lime bg-lime/15 shadow-lg'
						: 'border-white/10 bg-ink/60 hover:border-white/25'}"
					onclick={() => selectMode(mode.id)}
				>
					<div class="flex items-center justify-between gap-2">
						<span class="text-lg font-extrabold {isActive ? 'text-lime' : 'text-paper'}">
							{mode.label}
						</span>
						{#if bucket.draft > 0}
							<span class="rounded-full bg-gold px-2.5 py-0.5 text-[11px] font-extrabold text-ink">
								{bucket.draft} draft{bucket.draft === 1 ? '' : 's'}
							</span>
						{/if}
					</div>
					<p class="mt-0.5 text-xs text-paper/65">{mode.subtitle}</p>
					<p class="mt-3 text-xs font-semibold text-paper/85">
						<span class="text-lime">{bucket.approved} live</span> · {bucket.total} total
					</p>
				</button>
			{/each}
		</section>

		<section class="mt-5 flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					class="rounded-xl bg-lime px-4 py-2.5 text-sm font-extrabold text-ink shadow transition hover:brightness-105"
					onclick={() => (generatorOpen = true)}
				>
					+ Generate with AI
				</button>
				<button
					type="button"
					class="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-paper transition hover:bg-white/15"
					onclick={() => {
						editingCard = null;
						editorOpen = true;
					}}
				>
					+ New Manual Card
				</button>
				<button
					type="button"
					class="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-paper transition hover:bg-white/15 disabled:opacity-40"
					disabled={!tts.configured}
					title={tts.configured
						? 'Pre-generate and cache ElevenLabs audio for approved cards'
						: 'Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_FR_CA in .env to enable'}
					onclick={() => (prewarmOpen = true)}
				>
					Pre-generate Audio
				</button>
				{#if counts[activeMode].draft > 0 && statusFilter !== 'draft'}
					<button
						type="button"
						class="rounded-xl border border-gold/40 bg-gold/15 px-3.5 py-2.5 text-xs font-bold text-gold hover:bg-gold/25"
						onclick={() => handleFilterChange({ status: 'draft' })}
					>
						Review {counts[activeMode].draft} Draft{counts[activeMode].draft === 1 ? '' : 's'}
					</button>
				{/if}
			</div>

			{#if runs.length > 0}
				<div class="flex flex-wrap items-center gap-1.5">
					<span class="text-[11px] font-bold tracking-wider text-paper/50 uppercase">
						Recent AI Batches:
					</span>
					{#each runs.slice(0, 4) as run (run.id)}
						<button
							type="button"
							class="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition {activeRunId ===
							run.id
								? 'border-lime bg-lime/20 text-lime'
								: 'border-white/15 bg-white/5 text-paper/75 hover:border-white/30'}"
							onclick={() => {
								activeRunId = activeRunId === run.id ? null : run.id;
								statusFilter = 'all';
								void loadCards();
							}}
						>
							#{run.id}
							{run.topic ? run.topic.slice(0, 22) : categoryLabel(run.category, categories)} ({run.acceptedCount})
						</button>
					{/each}
				</div>
			{/if}
		</section>

		{#if errorBanner}
			<div
				class="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-hot/40 bg-hot/15 px-4 py-3 text-sm font-semibold text-hot"
			>
				<span>{errorBanner}</span>
				<button type="button" class="text-xs underline" onclick={() => (errorBanner = '')}>
					Dismiss
				</button>
			</div>
		{/if}

		{#if toast}
			<div
				class="mt-4 rounded-2xl border border-lime/40 bg-lime/15 px-4 py-3 text-sm font-bold text-lime"
			>
				{toast}
			</div>
		{/if}

		<main class="mt-4 pb-16">
			<CardList
				{cards}
				{total}
				{loading}
				{selectedIds}
				{decks}
				{categories}
				{statusFilter}
				{categoryFilter}
				{difficultyFilter}
				{sourceFilter}
				{search}
				{activeRun}
				ttsConfigured={tts.configured}
				onFilterChange={handleFilterChange}
				onToggleSelect={toggleSelect}
				onToggleSelectAll={toggleSelectAll}
				onClearSelection={() => (selectedIds = [])}
				onEdit={(card: StudioCard) => {
					editingCard = card;
					editorOpen = true;
				}}
				onQuickStatus={quickStatus}
				onDelete={deleteSingle}
				onBulkAction={runBulkAction}
				onBulkAssignDeck={assignSelectedToDeck}
				onClearRun={() => {
					activeRunId = null;
					void loadCards();
				}}
				onSpoken={() => {
					if (tts.configured) void loadCards();
				}}
			/>
		</main>
	{/if}
</div>

{#if editorOpen}
	<CardEditor
		card={editingCard}
		initialMode={activeMode}
		{decks}
		{categories}
		defaultDeckId={selectedDeckId}
		aiConfigured={ai.configured}
		onClose={() => {
			editorOpen = false;
			editingCard = null;
		}}
		onSaved={(saved: StudioCard) => {
			editorOpen = false;
			editingCard = null;
			activeMode = saved.mode;
			showToast(`Saved "${saved.frenchTarget}" (${saved.status}).`);
			void loadCards();
		}}
	/>
{/if}

{#if generatorOpen}
	<AiGeneratorDrawer
		initialMode={activeMode}
		{decks}
		{categories}
		defaultDeckId={selectedDeckId}
		aiModel={ai.model}
		aiBaseUrl={ai.baseUrl}
		aiConfigured={ai.configured}
		onClose={() => (generatorOpen = false)}
		onGenerated={(payload: {
			run: GenerationRun;
			deckId: number | null;
			cards: StudioCard[];
			requestedCount: number;
			rejectedCount: number;
			skippedDuplicates?: number;
			rejectedReasons?: string[];
			waves: number;
			categories?: CategoryInfo[];
		}) => {
			activeMode = payload.run.mode;
			if (payload.deckId) activeDeckFilter = payload.deckId;
			if (payload.categories) categories = payload.categories;
			activeRunId = payload.run.id;
			statusFilter = 'draft';
			generatorOpen = false;
			const dupNote =
				payload.skippedDuplicates && payload.skippedDuplicates > 0
					? ` · ${payload.skippedDuplicates} near-duplicate${payload.skippedDuplicates === 1 ? '' : 's'} skipped`
					: '';
			showToast(
				`Generated ${payload.cards.length} / ${payload.requestedCount} draft(s) in batch #${payload.run.id}${payload.waves > 1 ? ` (${payload.waves} waves)` : ''}${dupNote}.`
			);
			void loadCards();
		}}
	/>
{/if}

{#if deckModalOpen}
	<div class="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4 backdrop-blur-xs">
		<form
			class="w-full max-w-md rounded-3xl border border-white/15 bg-ink p-6 shadow-2xl"
			onsubmit={saveDeck}
		>
			<div class="flex items-center justify-between">
				<h2 class="text-xl font-extrabold text-paper">
					{editingDeck ? 'Edit Card Set' : 'Create Card Set'}
				</h2>
				<button
					type="button"
					class="rounded-xl bg-white/10 px-3 py-1 text-xs font-bold text-paper"
					onclick={() => (deckModalOpen = false)}
				>
					Close
				</button>
			</div>

			<div class="mt-4 grid gap-3">
				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Set Name
					<input
						type="text"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm font-semibold text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="e.g. Unit 2: Food & Cafes"
						bind:value={deckNameInput}
						maxlength="80"
						required
					/>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Description (optional)
					<textarea
						rows="2"
						class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
						placeholder="What this pack covers..."
						bind:value={deckDescInput}
						maxlength="240"></textarea>
				</label>
			</div>

			<div class="mt-5 flex flex-wrap items-center justify-between gap-2">
				{#if editingDeck && editingDeck.slug !== 'house-deck'}
					{#if confirmDeleteDeck}
						<button
							type="button"
							class="rounded-xl bg-hot px-3.5 py-2 text-xs font-bold text-white"
							disabled={savingDeck}
							onclick={() => void removeEditingDeck()}
						>
							Confirm Delete Set
						</button>
					{:else}
						<button
							type="button"
							class="rounded-xl border border-hot/40 bg-hot/10 px-3 py-2 text-xs font-semibold text-hot"
							onclick={() => (confirmDeleteDeck = true)}
						>
							Delete Set
						</button>
					{/if}
				{:else}
					<span></span>
				{/if}

				<button
					type="submit"
					class="rounded-xl bg-lime px-5 py-2.5 text-sm font-extrabold text-ink disabled:opacity-40"
					disabled={savingDeck || !deckNameInput.trim()}
				>
					{savingDeck ? 'Saving...' : editingDeck ? 'Save Set' : 'Create Set'}
				</button>
			</div>
		</form>
	</div>
{/if}

{#if prewarmOpen}
	<div class="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4 backdrop-blur-xs">
		<form
			class="w-full max-w-md rounded-3xl border border-white/15 bg-ink p-6 shadow-2xl"
			onsubmit={runPrewarm}
		>
			<div class="flex items-center justify-between">
				<div>
					<p class="text-xs font-bold tracking-[0.22em] text-lime uppercase">ElevenLabs Cache</p>
					<h2 class="mt-0.5 text-xl font-extrabold text-paper">Pre-generate Audio</h2>
				</div>
				<button
					type="button"
					class="rounded-xl bg-white/10 px-3 py-1 text-xs font-bold text-paper disabled:opacity-40"
					disabled={prewarming}
					onclick={() => (prewarmOpen = false)}
				>
					Close
				</button>
			</div>

			<p class="mt-2 text-xs text-paper/70">
				Generates MP3 clips for approved cards that are not cached yet. Already-cached clips are
				skipped at zero cost.
			</p>

			<div class="mt-4 grid gap-3">
				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Cards to Pre-warm
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
						bind:value={prewarmScope}
						disabled={prewarming}
					>
						<option value="mode">
							Approved {activeMode} cards ({counts[activeMode].approved})
						</option>
						<option value="all">All approved cards ({totalApproved})</option>
					</select>
				</label>

				<label class="grid gap-1 text-xs font-bold tracking-wider text-paper/75 uppercase">
					Voice Accent
					<select
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-paper"
						bind:value={prewarmVoice}
						disabled={prewarming}
					>
						<option value="fr-CA">Canadian French (fr-CA)</option>
						<option value="fr-FR">French from France (fr-FR)</option>
						<option value="both">Both accents (fr-CA + fr-FR)</option>
					</select>
				</label>
			</div>

			<div class="mt-5 flex items-center justify-between gap-3">
				<p class="text-xs text-paper/60">
					Model: <span class="font-semibold text-paper/85">{tts.model}</span>
				</p>
				<button
					type="submit"
					class="rounded-xl bg-lime px-5 py-2.5 text-sm font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={prewarming}
				>
					{prewarming ? 'Generating MP3s...' : 'Start Pre-warm'}
				</button>
			</div>
		</form>
	</div>
{/if}

{#if importOpen}
	<div class="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4 backdrop-blur-xs">
		<form
			class="w-full max-w-xl rounded-3xl border border-white/15 bg-ink p-6 shadow-2xl"
			onsubmit={runImport}
		>
			<div class="flex items-center justify-between">
				<h2 class="text-xl font-extrabold text-paper">Import Cards from JSON</h2>
				<button
					type="button"
					class="rounded-xl bg-white/10 px-3 py-1 text-xs font-bold text-paper"
					onclick={() => (importOpen = false)}
				>
					Close
				</button>
			</div>
			<p class="mt-1 text-xs text-paper/65">
				Paste an array of card objects (or an exported studio JSON file). Every card is validated
				before saving.
			</p>
			<textarea
				rows="9"
				class="mt-3 w-full rounded-2xl border border-white/15 bg-white/5 p-3 font-mono text-xs text-paper placeholder:text-paper/35 focus:border-lime focus:outline-none"
				placeholder={`[{"mode":"eclair","category":"plans","difficulty":1,"englishPrompt":"...","frenchTarget":"...","choices":[...]}]`}
				bind:value={importJson}
				required></textarea>
			<div class="mt-4 flex flex-wrap items-center justify-between gap-3">
				<div class="flex flex-wrap gap-2">
					<select
						aria-label="Imported card status"
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-paper"
						bind:value={importStatus}
					>
						<option value="draft">Import as Draft</option>
						<option value="approved">Import as Approved</option>
					</select>
					<select
						aria-label="Imported card set"
						class="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-paper"
						bind:value={importDeckId}
					>
						<option value="">Unassigned</option>
						{#each decks as deck (deck.id)}
							<option value={String(deck.id)}>{deck.name}</option>
						{/each}
					</select>
				</div>
				<button
					type="submit"
					class="rounded-xl bg-lime px-5 py-2.5 text-sm font-extrabold text-ink disabled:opacity-40"
					disabled={importing || !importJson.trim()}
				>
					{importing ? 'Importing...' : 'Import Cards'}
				</button>
			</div>
		</form>
	</div>
{/if}
