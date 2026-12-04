import { levelFor } from './settings';
import type { Card, GameMode, GameSettings, Level, PublicChoice } from './types';

export type SeatPlayer = { id: string; name: string; team: 'a' | 'b' | null };

export type Cast = { guesserId: string; clueIds: string[]; refereeId: string };

export function startBlock(mode: GameMode, players: SeatPlayer[]): string | null {
	if (players.length < 1) return 'Need at least one player.';
	if (mode === 'bluff' && players.length < 2) return 'Le Bluff needs two players.';
	if (mode === 'taboo' && players.length < 3) return 'Le Mot Interdit needs at least 3 players.';
	if (mode === 'taboo' && players.length >= 4) {
		const a = players.filter((player) => player.team === 'a').length;
		const b = players.filter((player) => player.team === 'b').length;
		if (a < 2 || b < 2) return 'Each team needs 2 players.';
	}
	return null;
}

export function seatCast(players: SeatPlayer[], seat: number): Cast | null {
	if (players.length === 3) {
		const guesser = players[seat % 3];
		const clue = players[(seat + 1) % 3];
		const referee = players[(seat + 2) % 3];
		return { guesserId: guesser.id, clueIds: [clue.id], refereeId: referee.id };
	}
	if (players.length < 4) return null;
	const teamA = players.filter((player) => player.team === 'a');
	const teamB = players.filter((player) => player.team === 'b');
	if (teamA.length < 2 || teamB.length < 2) return null;
	const active = seat % 2 === 0 ? teamA : teamB;
	const other = seat % 2 === 0 ? teamB : teamA;
	const turn = Math.floor(seat / 2);
	const guesser = active[turn % active.length];
	return {
		guesserId: guesser.id,
		clueIds: active.filter((player) => player.id !== guesser.id).map((player) => player.id),
		refereeId: other[turn % other.length].id
	};
}

export function seatLabel(players: SeatPlayer[], cast: Cast): string {
	const name = (id: string) => players.find((player) => player.id === id)?.name ?? 'Someone';
	const clues = cast.clueIds.map(name).join(', ');
	return `${name(cast.guesserId)} guesses · ${clues} clues · ${name(cast.refereeId)} refs`;
}

function shuffle<T>(items: T[]): T[] {
	const copy = [...items];
	for (let index = copy.length - 1; index > 0; index -= 1) {
		const swap = Math.floor(Math.random() * (index + 1));
		[copy[index], copy[swap]] = [copy[swap], copy[index]];
	}
	return copy;
}

export function choicesFor(
	card: Card,
	level: Level
): { id: string; text: string; correct: boolean }[] {
	const choices = card.choices ?? [];
	const correct = choices.find((choice) => choice.correct);
	const wrong = choices.filter((choice) => !choice.correct);
	if (!correct) return [];
	const shown = level === 'chill' ? [correct, wrong[0]].filter(Boolean) : choices;
	return shuffle(shown).map((choice, index) => ({
		id: `${card.id}-${level}-${index}-${choice.id}`,
		text: choice.text,
		correct: choice.correct
	}));
}

export function tilesFor(card: Card, level: Level): { id: string; text: string }[] {
	const words = [...(card.tiles ?? [])];
	if (level === 'spicy') words.push(...(card.distractors ?? []));
	return shuffle(words).map((text, index) => ({
		id: `${card.id}-tile-${index}-${text}`,
		text
	}));
}

export function playerChoices(card: Card, level: Level): PublicChoice[] {
	return choicesFor(card, level).map(({ id, text }) => ({ id, text }));
}

export function levelOf(settings: GameSettings, playerLevel: Level): Level {
	return levelFor(playerLevel, settings);
}

export type TabooRole = 'tv' | 'guesser' | 'clue' | 'referee' | 'bench';

export function tabooCardFor(
	layout: 'couch' | 'forehead',
	role: TabooRole,
	card: Card | null
): { lookAway: boolean; french?: string; english?: string; forbidden?: string[] } {
	if (!card) return { lookAway: false };
	const full = {
		lookAway: false,
		french: card.frenchTarget,
		english: card.englishPrompt,
		forbidden: card.forbidden ?? []
	};
	if (layout === 'couch') {
		if (role === 'guesser') return { lookAway: true };
		if (role === 'bench') return { lookAway: false };
		return full;
	}
	if (role === 'guesser' || role === 'referee') return full;
	return { lookAway: false };
}

export function normFrench(value: string): string {
	return value
		.normalize('NFC')
		.toLocaleLowerCase('fr')
		.replace(/[’'`´]/g, "'")
		.replace(/'\s+/g, "'")
		.replace(/[?.!,;:«»"()…—–]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function tilesMatch(texts: string[], tiles: string[]): boolean {
	return normFrench(texts.join(' ')) === normFrench(tiles.join(' '));
}
