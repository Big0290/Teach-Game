import type { Card, Category, Choice, Mode } from '../game/types';

export type CardStatus = 'draft' | 'approved' | 'rejected' | 'archived';

export type CardSource = 'house' | 'manual' | 'ai_studio' | 'ai_live';

export const CARD_STATUSES: CardStatus[] = ['draft', 'approved', 'rejected', 'archived'];

export const CARD_SOURCES: CardSource[] = ['house', 'manual', 'ai_studio', 'ai_live'];

export type StudioCard = Card & {
	dbId: number;
	externalKey: string | null;
	status: CardStatus;
	source: CardSource;
	deckId: number | null;
	deckName: string | null;
	editorNotes: string | null;
	aiVerified: boolean;
	generationRunId: number | null;
	approvedAt: string | null;
	createdAt: string;
	updatedAt: string;
	audioCached?: {
		frCA: boolean;
		frFR: boolean;
	};
};

export type DeckSummary = {
	id: number;
	slug: string | null;
	name: string;
	description: string;
	totalCards: number;
	approvedCards: number;
	approvedByMode: Record<Mode, number>;
	totalByMode: Record<Mode, number>;
	createdAt: string;
	updatedAt: string;
};

export type StudioTtsStatus = {
	configured: boolean;
	model: string;
	outputFormat: string;
	voices: {
		'fr-CA': boolean;
		'fr-FR': boolean;
		host?: boolean;
	};
	cache: {
		files: number;
		bytes: number;
	};
};

export type CardDraftInput = {
	mode: Mode;
	category: Category;
	difficulty: 1 | 2 | 3;
	status?: CardStatus;
	source?: CardSource;
	deckId?: number | null;
	externalKey?: string | null;
	englishPrompt: string;
	frenchTarget: string;
	pronunciationNote?: string | null;
	choices?: Choice[];
	tiles?: string[];
	distractors?: string[];
	realMeaning?: string;
	forbidden?: string[];
	imposterHint?: string;
	prompts?: string[];
	letters?: string[];
	editorNotes?: string | null;
	aiVerified?: boolean;
	generationRunId?: number | null;
};

export type GenerationRun = {
	id: number;
	mode: Mode;
	topic: string;
	instructions: string;
	category: Category;
	difficulty: 1 | 2 | 3 | null;
	model: string;
	requestedCount: number;
	draftedCount: number;
	acceptedCount: number;
	createdAt: string;
};

export type ModeCounts = {
	total: number;
	approved: number;
	draft: number;
	rejected: number;
	archived: number;
};

export type StudioCounts = Record<Mode, ModeCounts>;

export type CardListFilters = {
	mode?: Mode;
	status?: CardStatus | 'all';
	category?: Category;
	difficulty?: 1 | 2 | 3 | 'all';
	source?: CardSource | 'all';
	deckId?: number | 'none' | 'all';
	generationRunId?: number;
	search?: string;
	limit?: number;
	offset?: number;
};

export function emptyStudioCounts(): StudioCounts {
	const blank = (): ModeCounts => ({ total: 0, approved: 0, draft: 0, rejected: 0, archived: 0 });
	return {
		eclair: blank(),
		phrase: blank(),
		bluff: blank(),
		taboo: blank(),
		imposter: blank(),
		scattergories: blank()
	};
}

export function isCardStatus(value: unknown): value is CardStatus {
	return typeof value === 'string' && CARD_STATUSES.includes(value as CardStatus);
}

export function isCardSource(value: unknown): value is CardSource {
	return typeof value === 'string' && CARD_SOURCES.includes(value as CardSource);
}
