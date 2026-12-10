import { foldAccentLetter, stripLeadingFrenchArticle } from '../game/machine';
import type { RevealPlayerBadge, ScatterAnswerItem, ScatterCategoryResult } from '../game/types';
import { getAiStatus } from './author';
import { serverEnv } from './env';

export type ScatterEntryInput = {
	playerId: string;
	categoryIndex: number;
	raw: string;
};

export type ScatterVerdict = {
	raw: string;
	valid: boolean;
	reason?: string;
	correction?: string;
};

export function normalizeScatterAnswer(raw: string): { core: string; firstLetter: string } {
	const core = stripLeadingFrenchArticle(raw);
	const firstChar = core[0] ?? '';
	return {
		core,
		firstLetter: firstChar ? foldAccentLetter(firstChar) : ''
	};
}

export function precheckScatterAnswer(
	raw: string,
	letter: string
): { ok: boolean; core: string; status: 'ok' | 'empty' | 'invalid'; reason?: string } {
	const cleaned = raw.trim();
	if (!cleaned) return { ok: false, core: '', status: 'empty' };
	const { core, firstLetter } = normalizeScatterAnswer(cleaned);
	const targetLetter = foldAccentLetter(letter.trim().slice(0, 1));
	if (core.length < 2) {
		return { ok: false, core, status: 'invalid', reason: 'Too short' };
	}
	if (!firstLetter || firstLetter !== targetLetter) {
		return {
			ok: false,
			core,
			status: 'invalid',
			reason: `Must start with ${targetLetter}`
		};
	}
	return { ok: true, core, status: 'ok' };
}

export async function judgeScatterRound(input: {
	letter: string;
	prompts: string[];
	entries: ScatterEntryInput[];
	skipAi?: boolean;
	signal?: AbortSignal;
	fetcher?: typeof fetch;
}): Promise<{
	verdicts: Map<string, ScatterVerdict>;
	judgedBy: 'ai' | 'fallback';
}> {
	const verdicts = new Map<string, ScatterVerdict>();
	const candidates = new Map<string, { categoryIndex: number; category: string; answer: string }>();

	for (const entry of input.entries) {
		const verdictKey = `${entry.playerId}:${entry.categoryIndex}`;
		const pre = precheckScatterAnswer(entry.raw, input.letter);
		if (!pre.ok) {
			verdicts.set(verdictKey, {
				raw: entry.raw.trim(),
				valid: false,
				reason: pre.reason
			});
			continue;
		}
		verdicts.set(verdictKey, {
			raw: entry.raw.trim(),
			valid: true
		});
		const dedupeKey = `${entry.categoryIndex}::${pre.core}`;
		if (!candidates.has(dedupeKey)) {
			candidates.set(dedupeKey, {
				categoryIndex: entry.categoryIndex,
				category: input.prompts[entry.categoryIndex] ?? `Category ${entry.categoryIndex + 1}`,
				answer: entry.raw.trim()
			});
		}
	}

	const key = serverEnv('AI_API_KEY');
	if (input.skipAi || !key || candidates.size === 0) {
		return { verdicts, judgedBy: 'fallback' };
	}

	const { baseUrl, model } = getAiStatus();
	const doFetch = input.fetcher ?? fetch;
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 10_000);
	const onExternalAbort = () => controller.abort();
	input.signal?.addEventListener('abort', onExternalAbort, { once: true });

	try {
		const items = [...candidates.entries()].map(([id, item]) => ({
			id,
			category: item.category,
			answer: item.answer
		}));
		const response = await doFetch(`${baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${key}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				model,
				temperature: 0.1,
				max_tokens: 900,
				response_format: { type: 'json_object' },
				messages: [
					{
						role: 'system',
						content: [
							'You are a friendly, fair Canadian French Petit Bac (Scattergories) judge for a party learning game.',
							'For each item, decide if the player answer is a real French or Québécois word/phrase that plausibly fits the category.',
							'Be forgiving of missing accents or minor 1-letter spelling slips (mark valid=true and optionally give the clean French spelling in "correction").',
							'Reject pure English words (unless standard loanwords used in Québec French like hockey/poutine/week-end), gibberish, or clearly off-category answers with a crisp 3–6 word reason.',
							'Return JSON only: {"verdicts":[{"id":"...","valid":true,"reason":"","correction":""}]}.'
						].join(' ')
					},
					{
						role: 'user',
						content: JSON.stringify({ letter: input.letter, items })
					}
				]
			}),
			signal: controller.signal
		});
		if (!response.ok) {
			return { verdicts, judgedBy: 'fallback' };
		}
		const payload = (await response.json()) as {
			choices?: { message?: { content?: string } }[];
		};
		const rawContent = payload.choices?.[0]?.message?.content;
		if (!rawContent) return { verdicts, judgedBy: 'fallback' };
		const parsed = JSON.parse(rawContent) as {
			verdicts?: { id?: string; valid?: boolean; reason?: string; correction?: string }[];
		};
		if (!Array.isArray(parsed.verdicts)) {
			return { verdicts, judgedBy: 'fallback' };
		}
		const aiByDedupe = new Map<string, { valid: boolean; reason?: string; correction?: string }>();
		for (const row of parsed.verdicts) {
			if (typeof row?.id === 'string') {
				aiByDedupe.set(row.id, {
					valid: row.valid !== false,
					reason:
						typeof row.reason === 'string' && row.reason.trim()
							? row.reason.trim().slice(0, 60)
							: undefined,
					correction:
						typeof row.correction === 'string' && row.correction.trim()
							? row.correction.trim().slice(0, 48)
							: undefined
				});
			}
		}

		for (const entry of input.entries) {
			const verdictKey = `${entry.playerId}:${entry.categoryIndex}`;
			const pre = precheckScatterAnswer(entry.raw, input.letter);
			if (!pre.ok) continue;
			const dedupeKey = `${entry.categoryIndex}::${pre.core}`;
			const aiDecision = aiByDedupe.get(dedupeKey);
			if (aiDecision) {
				verdicts.set(verdictKey, {
					raw: entry.raw.trim(),
					valid: aiDecision.valid,
					reason: aiDecision.valid
						? undefined
						: (aiDecision.reason ?? 'Not valid French for this category'),
					correction: aiDecision.valid ? aiDecision.correction : undefined
				});
			}
		}
		return { verdicts, judgedBy: 'ai' };
	} catch {
		return { verdicts, judgedBy: 'fallback' };
	} finally {
		clearTimeout(timeout);
		input.signal?.removeEventListener('abort', onExternalAbort);
	}
}

export function scoreScatterCategories(input: {
	prompts: string[];
	players: { badge: RevealPlayerBadge; promptCount: number }[];
	verdicts: Map<string, ScatterVerdict>;
	uniquePoints: number;
	roundMultiplier: 1 | 2;
}): {
	categories: ScatterCategoryResult[];
	pointsByPlayer: Map<string, number>;
	validCountByPlayer: Map<string, number>;
	duplicateCount: number;
} {
	const pointsByPlayer = new Map<string, number>();
	const uniqueCountByPlayer = new Map<string, number>();
	const validCountByPlayer = new Map<string, number>();
	for (const p of input.players) {
		pointsByPlayer.set(p.badge.playerId, 0);
		uniqueCountByPlayer.set(p.badge.playerId, 0);
		validCountByPlayer.set(p.badge.playerId, 0);
	}

	let duplicateCount = 0;
	const categories: ScatterCategoryResult[] = input.prompts.map((prompt, categoryIndex) => {
		const coreCounts = new Map<string, number>();
		for (const p of input.players) {
			if (categoryIndex >= p.promptCount) continue;
			const v = input.verdicts.get(`${p.badge.playerId}:${categoryIndex}`);
			if (!v || !v.valid || !v.raw.trim()) continue;
			const { core } = normalizeScatterAnswer(v.raw);
			if (!core) continue;
			coreCounts.set(core, (coreCounts.get(core) ?? 0) + 1);
		}

		const answers: ScatterAnswerItem[] = [];
		for (const p of input.players) {
			if (categoryIndex >= p.promptCount) continue;
			const v = input.verdicts.get(`${p.badge.playerId}:${categoryIndex}`);
			const raw = v?.raw?.trim() ?? '';
			if (!raw) {
				answers.push({
					playerId: p.badge.playerId,
					playerName: p.badge.name,
					avatar: p.badge.avatar,
					avatarColor: p.badge.avatarColor,
					avatarUrl: p.badge.avatarUrl,
					raw: '',
					status: 'empty',
					points: 0,
					valid: false
				});
				continue;
			}
			if (!v?.valid) {
				answers.push({
					playerId: p.badge.playerId,
					playerName: p.badge.name,
					avatar: p.badge.avatar,
					avatarColor: p.badge.avatarColor,
					avatarUrl: p.badge.avatarUrl,
					raw,
					status: 'invalid',
					reason: v?.reason,
					points: 0,
					valid: false
				});
				continue;
			}
			const { core } = normalizeScatterAnswer(raw);
			const dup = (coreCounts.get(core) ?? 0) >= 2;
			validCountByPlayer.set(p.badge.playerId, (validCountByPlayer.get(p.badge.playerId) ?? 0) + 1);
			if (dup) {
				duplicateCount += 1;
				answers.push({
					playerId: p.badge.playerId,
					playerName: p.badge.name,
					avatar: p.badge.avatar,
					avatarColor: p.badge.avatarColor,
					avatarUrl: p.badge.avatarUrl,
					raw,
					status: 'duplicate',
					reason: 'Duplicate answer',
					correction: v.correction,
					points: 0,
					valid: true
				});
			} else {
				const pts = input.uniquePoints * input.roundMultiplier;
				pointsByPlayer.set(p.badge.playerId, (pointsByPlayer.get(p.badge.playerId) ?? 0) + pts);
				uniqueCountByPlayer.set(
					p.badge.playerId,
					(uniqueCountByPlayer.get(p.badge.playerId) ?? 0) + 1
				);
				answers.push({
					playerId: p.badge.playerId,
					playerName: p.badge.name,
					avatar: p.badge.avatar,
					avatarColor: p.badge.avatarColor,
					avatarUrl: p.badge.avatarUrl,
					raw,
					status: 'unique',
					correction: v.correction,
					points: pts,
					valid: true
				});
			}
		}

		return { index: categoryIndex, prompt, answers };
	});

	// Full-sheet bonus (+200 * multiplier) for completing every assigned category with unique valid answers
	for (const p of input.players) {
		const uniqueHits = uniqueCountByPlayer.get(p.badge.playerId) ?? 0;
		if (p.promptCount > 0 && uniqueHits >= p.promptCount) {
			pointsByPlayer.set(
				p.badge.playerId,
				(pointsByPlayer.get(p.badge.playerId) ?? 0) + 200 * input.roundMultiplier
			);
		}
	}

	return { categories, pointsByPlayer, validCountByPlayer, duplicateCount };
}
