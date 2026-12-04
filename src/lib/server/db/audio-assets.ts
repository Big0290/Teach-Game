import { isDbConfigured, query } from './client';
import { ensureDbReady } from './index';

export type AudioAssetOverride = {
	assetKey: string;
	kind: 'sfx' | 'music';
	prompt: string;
	durationSeconds: number | null;
	promptInfluence: number | null;
	model: string;
	updatedAt: string;
};

type AudioAssetRow = {
	asset_key: string;
	kind: 'sfx' | 'music';
	prompt: string;
	duration_seconds: number | null;
	prompt_influence: number | null;
	model: string;
	updated_at: Date;
};

export async function listAudioAssetOverrides(): Promise<Map<string, AudioAssetOverride>> {
	const map = new Map<string, AudioAssetOverride>();
	if (!isDbConfigured()) return map;
	try {
		await ensureDbReady();
		const { rows } = await query<AudioAssetRow>(
			`SELECT asset_key, kind, prompt, duration_seconds, prompt_influence, model, updated_at FROM audio_assets`
		);
		for (const row of rows) {
			map.set(row.asset_key, {
				assetKey: row.asset_key,
				kind: row.kind,
				prompt: row.prompt,
				durationSeconds: row.duration_seconds,
				promptInfluence: row.prompt_influence,
				model: row.model,
				updatedAt: row.updated_at.toISOString()
			});
		}
	} catch (err) {
		console.error('[db] failed loading audio asset overrides:', err);
	}
	return map;
}

export async function upsertAudioAssetOverride(input: {
	assetKey: string;
	kind: 'sfx' | 'music';
	prompt: string;
	durationSeconds: number | null;
	promptInfluence: number | null;
	model: string;
}): Promise<void> {
	if (!isDbConfigured()) return;
	try {
		await ensureDbReady();
		await query(
			`
			INSERT INTO audio_assets (asset_key, kind, prompt, duration_seconds, prompt_influence, model, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, now())
			ON CONFLICT (asset_key) DO UPDATE SET
				kind = EXCLUDED.kind,
				prompt = EXCLUDED.prompt,
				duration_seconds = EXCLUDED.duration_seconds,
				prompt_influence = EXCLUDED.prompt_influence,
				model = EXCLUDED.model,
				updated_at = now()
			`,
			[
				input.assetKey,
				input.kind,
				input.prompt,
				input.durationSeconds,
				input.promptInfluence,
				input.model
			]
		);
	} catch (err) {
		console.error('[db] failed saving audio asset override:', err);
	}
}
