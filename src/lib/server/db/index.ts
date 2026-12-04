import { getPool } from './client';
import { runMigrations } from './migrations';
import { seedHouseCards } from './seed';

let readyPromise: Promise<boolean> | null = null;

export function ensureDbReady(): Promise<boolean> {
	const pool = getPool();
	if (!pool) return Promise.resolve(false);
	if (!readyPromise) {
		readyPromise = (async () => {
			await runMigrations(pool);
			await seedHouseCards(pool);
			return true;
		})().catch((err) => {
			readyPromise = null;
			throw err;
		});
	}
	return readyPromise;
}

export function resetDbReady(): void {
	readyPromise = null;
}
