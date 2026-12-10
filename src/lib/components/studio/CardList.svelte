<script lang="ts">
	import { speakFrench } from '#lib/audio/stage.ts';
	import { CATEGORY_CATALOG, categoryLabel } from '#lib/game/settings.ts';
	import type { CategoryInfo, Mode } from '#lib/game/types.ts';
	import { validateCard } from '#lib/game/validation.ts';
	import type {
		CardSource,
		CardStatus,
		DeckSummary,
		GenerationRun,
		StudioCard
	} from '#lib/studio/types.ts';

	let {
		cards,
		total,
		loading,
		selectedIds,
		decks = [],
		categories = [...CATEGORY_CATALOG],
		statusFilter,
		categoryFilter,
		difficultyFilter,
		sourceFilter,
		search,
		activeRun = null,
		ttsConfigured = false,
		onFilterChange,
		onToggleSelect,
		onToggleSelectAll,
		onClearSelection,
		onEdit,
		onQuickStatus,
		onDelete,
		onBulkAction,
		onBulkAssignDeck,
		onClearRun,
		onSpoken
	}: {
		cards: StudioCard[];
		total: number;
		loading: boolean;
		selectedIds: number[];
		decks?: DeckSummary[];
		categories?: CategoryInfo[];
		statusFilter: CardStatus | 'all';
		categoryFilter: string;
		difficultyFilter: 1 | 2 | 3 | 'all';
		sourceFilter: CardSource | 'all';
		search: string;
		activeRun?: GenerationRun | null;
		ttsConfigured?: boolean;
		onFilterChange: (patch: {
			status?: CardStatus | 'all';
			category?: string;
			difficulty?: 1 | 2 | 3 | 'all';
			source?: CardSource | 'all';
			search?: string;
		}) => void;
		onToggleSelect: (id: number) => void;
		onToggleSelectAll: () => void;
		onClearSelection: () => void;
		onEdit: (card: StudioCard) => void;
		onQuickStatus: (card: StudioCard, status: CardStatus) => void;
		onDelete: (card: StudioCard) => void;
		onBulkAction: (
			action: 'approve' | 'draft' | 'rejected' | 'archived' | 'delete',
			idsOverride?: number[]
		) => void;
		onBulkAssignDeck?: (deckId: number | null) => void;
		onClearRun: () => void;
		onSpoken?: () => void;
	} = $props();

	let confirmDeleteId = $state<number | null>(null);
	let confirmBulkDelete = $state(false);
	let speakingId = $state<number | null>(null);

	async function playCard(card: StudioCard) {
		speakingId = card.dbId;
		try {
			const engine = await speakFrench(card.frenchTarget, 'fr-CA');
			if (engine === 'elevenlabs' && !card.audioCached?.frCA) {
				onSpoken?.();
			}
		} finally {
			if (speakingId === card.dbId) speakingId = null;
		}
	}

	const allSelected = $derived(
		cards.length > 0 && cards.every((card) => selectedIds.includes(card.dbId))
	);
	const selectedSet = $derived(new Set(selectedIds));
	const batchDraftIds = $derived(
		activeRun ? cards.filter((c) => c.status === 'draft').map((c) => c.dbId) : []
	);

	const statusPills: { id: CardStatus | 'all'; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'draft', label: 'Drafts' },
		{ id: 'approved', label: 'Approved' },
		{ id: 'rejected', label: 'Rejected' },
		{ id: 'archived', label: 'Archived' }
	];

	function statusBadgeClass(status: CardStatus): string {
		if (status === 'approved') return 'bg-lime/20 text-lime border-lime/40';
		if (status === 'draft') return 'bg-gold/20 text-gold border-gold/40';
		if (status === 'rejected') return 'bg-hot/20 text-hot border-hot/40';
		return 'bg-white/10 text-paper/60 border-white/15';
	}

	function sourceLabel(source: CardSource): string {
		if (source === 'house') return 'House';
		if (source === 'ai_studio') return 'AI Studio';
		if (source === 'ai_live') return 'AI Live';
		return 'Manual';
	}

	function modeLabel(mode: Mode): string {
		if (mode === 'eclair') return 'Éclair';
		if (mode === 'phrase') return 'La Phrase';
		if (mode === 'bluff') return 'Le Bluff';
		if (mode === 'imposter') return 'L’Imposteur';
		if (mode === 'scattergories') return 'Le Petit Bac';
		return 'Interdit';
	}
</script>

<div class="grid gap-4">
	{#if activeRun}
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-lime/40 bg-lime/10 px-4 py-3"
		>
			<div>
				<p class="text-xs font-bold tracking-wider text-lime uppercase">
					Reviewing AI Batch #{activeRun.id} · {modeLabel(activeRun.mode)}
				</p>
				<p class="text-sm text-paper/90">
					{activeRun.topic || 'General topic'} · {activeRun.acceptedCount} drafts saved ({activeRun.model})
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{#if batchDraftIds.length > 0}
					<button
						type="button"
						class="rounded-xl bg-lime px-3.5 py-2 text-xs font-bold text-ink transition hover:brightness-105"
						onclick={() => onBulkAction('approve', batchDraftIds)}
					>
						Approve All Drafts ({batchDraftIds.length})
					</button>
				{/if}
				<button
					type="button"
					class="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-paper hover:bg-white/15"
					onclick={onClearRun}
				>
					Exit Batch View
				</button>
			</div>
		</div>
	{/if}

	<div class="grid gap-3 rounded-2xl border border-white/10 bg-ink/60 p-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap gap-1.5">
				{#each statusPills as pill (pill.id)}
					<button
						type="button"
						aria-pressed={statusFilter === pill.id}
						class="rounded-full px-3.5 py-1.5 text-xs font-bold transition {statusFilter === pill.id
							? 'bg-lime text-ink'
							: 'bg-white/10 text-paper/80 hover:bg-white/15'}"
						onclick={() => onFilterChange({ status: pill.id })}
					>
						{pill.label}
					</button>
				{/each}
			</div>

			<p class="text-xs font-medium text-paper/60">
				Showing {cards.length} of {total} cards
			</p>
		</div>

		<div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
			<input
				type="search"
				class="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm text-paper placeholder:text-paper/40 focus:border-lime focus:outline-none lg:col-span-2"
				placeholder="Search French, English, choices, or forbidden words..."
				value={search}
				oninput={(event) => onFilterChange({ search: event.currentTarget.value })}
			/>

			<select
				aria-label="Filter by category"
				class="rounded-xl border border-white/15 bg-ink px-3 py-2 text-sm text-paper focus:border-lime focus:outline-none"
				value={categoryFilter}
				onchange={(event) => onFilterChange({ category: event.currentTarget.value })}
			>
				<option value="all">All categories</option>
				{#each categories as category (category.slug)}
					<option value={category.slug}>{category.label}</option>
				{/each}
			</select>

			<select
				aria-label="Filter by difficulty"
				class="rounded-xl border border-white/15 bg-ink px-3 py-2 text-sm text-paper focus:border-lime focus:outline-none"
				value={String(difficultyFilter)}
				onchange={(event) => {
					const val = event.currentTarget.value;
					onFilterChange({
						difficulty: val === 'all' ? 'all' : (Number(val) as 1 | 2 | 3)
					});
				}}
			>
				<option value="all">All difficulties</option>
				<option value="1">Level 1 (Easy)</option>
				<option value="2">Level 2 (Medium)</option>
				<option value="3">Level 3 (Hard)</option>
			</select>

			<select
				aria-label="Filter by source"
				class="rounded-xl border border-white/15 bg-ink px-3 py-2 text-sm text-paper focus:border-lime focus:outline-none"
				value={sourceFilter}
				onchange={(event) =>
					onFilterChange({ source: event.currentTarget.value as CardSource | 'all' })}
			>
				<option value="all">All sources</option>
				<option value="ai_studio">AI Studio</option>
				<option value="ai_live">AI Live Capture</option>
				<option value="manual">Manual</option>
				<option value="house">House Deck</option>
			</select>
		</div>
	</div>

	{#if selectedIds.length > 0}
		<div
			class="sticky top-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-lime/50 bg-ink/95 px-4 py-3 shadow-xl backdrop-blur"
		>
			<div class="flex items-center gap-3">
				<span class="rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-ink">
					{selectedIds.length} selected
				</span>
				<button
					type="button"
					class="text-xs font-semibold text-paper/70 hover:text-paper"
					onclick={() => {
						confirmBulkDelete = false;
						onClearSelection();
					}}
				>
					Clear selection
				</button>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					class="rounded-xl bg-lime px-3.5 py-1.5 text-xs font-bold text-ink hover:brightness-105"
					onclick={() => {
						confirmBulkDelete = false;
						onBulkAction('approve');
					}}
				>
					Approve Selected
				</button>
				<button
					type="button"
					class="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-paper hover:bg-white/15"
					onclick={() => {
						confirmBulkDelete = false;
						onBulkAction('draft');
					}}
				>
					Move to Draft
				</button>
				<button
					type="button"
					class="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-paper hover:bg-white/15"
					onclick={() => {
						confirmBulkDelete = false;
						onBulkAction('archived');
					}}
				>
					Archive
				</button>
				{#if onBulkAssignDeck}
					<select
						aria-label="Move selected cards to set"
						class="rounded-xl border border-white/20 bg-ink px-2.5 py-1.5 text-xs font-semibold text-paper"
						value=""
						onchange={(event) => {
							const val = event.currentTarget.value;
							if (!val) return;
							event.currentTarget.value = '';
							onBulkAssignDeck(val === 'none' ? null : Number(val));
						}}
					>
						<option value="">Move to Set...</option>
						<option value="none">Unassigned</option>
						{#each decks as deck (deck.id)}
							<option value={String(deck.id)}>{deck.name}</option>
						{/each}
					</select>
				{/if}
				{#if confirmBulkDelete}
					<button
						type="button"
						class="rounded-xl bg-hot px-3.5 py-1.5 text-xs font-bold text-white"
						onclick={() => {
							confirmBulkDelete = false;
							onBulkAction('delete');
						}}
					>
						Confirm Delete ({selectedIds.length})
					</button>
				{:else}
					<button
						type="button"
						class="rounded-xl border border-hot/40 bg-hot/15 px-3 py-1.5 text-xs font-semibold text-hot hover:bg-hot/25"
						onclick={() => (confirmBulkDelete = true)}
					>
						Delete
					</button>
				{/if}
			</div>
		</div>
	{/if}

	{#if loading}
		<div
			class="rounded-2xl border border-white/10 bg-ink/50 p-10 text-center text-sm text-paper/65"
		>
			Loading cards...
		</div>
	{:else if cards.length === 0}
		<div class="rounded-2xl border border-dashed border-white/20 bg-ink/40 p-10 text-center">
			<p class="text-base font-bold text-paper">No cards match these filters</p>
			<p class="mt-1 text-sm text-paper/65">
				Try switching the status filter, clearing your search, or generating a fresh AI batch.
			</p>
		</div>
	{:else}
		<div class="flex items-center gap-2 px-1">
			<label class="flex cursor-pointer items-center gap-2 text-xs font-semibold text-paper/70">
				<input
					type="checkbox"
					class="h-4 w-4 accent-lime"
					checked={allSelected}
					onchange={onToggleSelectAll}
				/>
				Select all visible ({cards.length})
			</label>
		</div>

		<div class="grid gap-3">
			{#each cards as card (card.dbId)}
				{@const check = validateCard(card)}
				{@const isSelected = selectedSet.has(card.dbId)}
				<article
					class="rounded-2xl border p-4 transition {isSelected
						? 'border-lime/60 bg-ink/90'
						: 'border-white/10 bg-ink/65 hover:border-white/20'}"
				>
					<div class="flex items-start gap-3">
						<input
							type="checkbox"
							aria-label="Select card {card.frenchTarget}"
							class="mt-1.5 h-4 w-4 shrink-0 accent-lime"
							checked={isSelected}
							onchange={() => onToggleSelect(card.dbId)}
						/>

						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-1.5">
								<span
									class="rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase {statusBadgeClass(
										card.status
									)}"
								>
									{card.status}
								</span>
								<span
									class="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-paper/80 uppercase"
								>
									{categoryLabel(card.category, categories)}
								</span>
								<span
									class="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-paper/75"
								>
									L{card.difficulty}
								</span>
								<span
									class="rounded-full bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-paper/65"
								>
									{sourceLabel(card.source)}
								</span>
								{#if card.deckName}
									<span
										class="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-paper/90"
									>
										Set: {card.deckName}
									</span>
								{/if}
								{#if card.aiVerified}
									<span
										class="rounded-full bg-lime/15 px-2 py-0.5 text-[11px] font-semibold text-lime"
									>
										AI Verified
									</span>
								{:else if card.mode === 'bluff' && card.source !== 'house'}
									<span
										class="rounded-full bg-gold/20 px-2 py-0.5 text-[11px] font-semibold text-gold"
									>
										Verify Idiom
									</span>
								{/if}
								{#if ttsConfigured && (card.audioCached?.frCA || card.audioCached?.frFR)}
									<span
										class="rounded-full bg-lime/15 px-2 py-0.5 text-[11px] font-semibold text-lime"
									>
										Audio Cached
									</span>
								{/if}
								{#if !check.ok}
									<span
										class="rounded-full bg-hot/20 px-2.5 py-0.5 text-[11px] font-bold text-hot"
										title={check.errors.join(' ')}
									>
										Invalid: {check.errors[0]}
									</span>
								{/if}
							</div>

							<div class="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
								<h3 class="text-lg font-bold text-paper">{card.frenchTarget}</h3>
								<p class="text-sm text-paper/75">{card.englishPrompt}</p>
							</div>

							{#if card.pronunciationNote}
								<p class="mt-1 text-xs text-gold/90">Note: {card.pronunciationNote}</p>
							{/if}

							{#if card.mode === 'eclair' && card.choices}
								<div class="mt-2.5 flex flex-wrap gap-1.5">
									{#each card.choices as choice (choice.id)}
										<span
											class="rounded-lg border px-2.5 py-1 text-xs {choice.correct
												? 'border-lime/50 bg-lime/15 font-semibold text-lime'
												: 'border-white/10 bg-white/5 text-paper/75'}"
										>
											{choice.correct ? '✓ ' : ''}{choice.text}
										</span>
									{/each}
								</div>
							{:else if card.mode === 'phrase'}
								<div class="mt-2.5 flex flex-wrap items-center gap-1.5">
									{#each card.tiles ?? [] as tile, idx (`${card.dbId}-t-${idx}`)}
										<span class="rounded-lg bg-lime/15 px-2 py-0.5 text-xs font-semibold text-lime">
											{tile}
										</span>
									{/each}
									{#if (card.distractors ?? []).length > 0}
										<span class="px-1 text-[11px] text-paper/40">| traps:</span>
										{#each card.distractors ?? [] as trap, idx (`${card.dbId}-d-${idx}`)}
											<span class="rounded-lg bg-hot/15 px-2 py-0.5 text-xs text-hot">
												{trap}
											</span>
										{/each}
									{/if}
								</div>
							{:else if card.mode === 'bluff' && card.realMeaning}
								<p class="mt-2 rounded-xl bg-white/5 px-3 py-2 text-xs text-paper/90">
									<span class="font-bold text-lime">Real meaning:</span>
									{card.realMeaning}
								</p>
							{:else if card.mode === 'taboo' && card.forbidden}
								<div class="mt-2.5 flex flex-wrap items-center gap-1.5">
									<span class="text-[11px] font-bold text-hot uppercase">Forbidden:</span>
									{#each card.forbidden as word, idx (`${card.dbId}-f-${idx}`)}
										<span
											class="rounded-lg border border-hot/30 bg-hot/15 px-2.5 py-0.5 text-xs font-semibold text-hot"
										>
											{word}
										</span>
									{/each}
								</div>
							{:else if card.mode === 'imposter' && card.imposterHint}
								<p class="mt-2 rounded-xl bg-gold/10 px-3 py-2 text-xs text-paper/90">
									<span class="font-bold text-gold">Imposter hint:</span>
									{card.imposterHint}
								</p>
							{:else if card.mode === 'scattergories' && card.prompts}
								<div class="mt-2.5 flex flex-wrap items-center gap-1.5">
									{#each card.prompts as prompt, idx (`${card.dbId}-sc-${idx}`)}
										<span
											class="rounded-lg border border-lime/30 bg-lime/10 px-2.5 py-0.5 text-xs font-semibold text-lime"
										>
											{idx + 1}. {prompt}
										</span>
									{/each}
								</div>
							{/if}

							{#if card.editorNotes}
								<p class="mt-2 text-xs text-paper/60 italic">Editor: {card.editorNotes}</p>
							{/if}
						</div>

						<div class="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
							<button
								type="button"
								class="rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-paper/85 hover:bg-white/15 disabled:opacity-50"
								title={ttsConfigured ? 'Speak with ElevenLabs (fr-CA)' : 'Speak French (fr-CA)'}
								disabled={speakingId === card.dbId}
								onclick={() => void playCard(card)}
							>
								{speakingId === card.dbId ? '...' : 'Speak'}
							</button>

							{#if card.status !== 'approved'}
								<button
									type="button"
									disabled={!check.ok}
									class="rounded-xl bg-lime px-3 py-1.5 text-xs font-bold text-ink transition hover:brightness-105 disabled:opacity-35"
									onclick={() => onQuickStatus(card, 'approved')}
								>
									Approve
								</button>
							{:else}
								<button
									type="button"
									class="rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-paper/80 hover:bg-white/15"
									onclick={() => onQuickStatus(card, 'draft')}
								>
									Unpublish
								</button>
							{/if}

							{#if card.status === 'draft'}
								<button
									type="button"
									class="rounded-xl border border-hot/30 bg-hot/10 px-2.5 py-1.5 text-xs font-semibold text-hot hover:bg-hot/20"
									onclick={() => onQuickStatus(card, 'rejected')}
								>
									Reject
								</button>
							{/if}

							<button
								type="button"
								class="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-paper hover:bg-white/20"
								onclick={() => onEdit(card)}
							>
								Edit
							</button>

							{#if confirmDeleteId === card.dbId}
								<button
									type="button"
									class="rounded-xl bg-hot px-2.5 py-1.5 text-xs font-bold text-white"
									onclick={() => {
										confirmDeleteId = null;
										onDelete(card);
									}}
								>
									Confirm
								</button>
							{:else}
								<button
									type="button"
									class="rounded-xl px-2 py-1.5 text-xs font-semibold text-paper/55 hover:text-hot"
									onclick={() => (confirmDeleteId = card.dbId)}
								>
									Delete
								</button>
							{/if}
						</div>
					</div>
				</article>
			{/each}
		</div>
	{/if}
</div>
