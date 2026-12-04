import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let dotenvCache: Record<string, string> | null = null;

function readDotenv(): Record<string, string> {
	if (dotenvCache) return dotenvCache;
	const parsed: Record<string, string> = {};
	try {
		const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
		for (const line of raw.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith('#')) continue;
			const eq = trimmed.indexOf('=');
			if (eq <= 0) continue;
			const key = trimmed.slice(0, eq).trim();
			let value = trimmed.slice(eq + 1).trim();
			if (
				(value.startsWith('"') && value.endsWith('"')) ||
				(value.startsWith("'") && value.endsWith("'"))
			) {
				value = value.slice(1, -1);
			}
			parsed[key] = value;
		}
	} catch {
		// No .env file present; rely on process.env.
	}
	dotenvCache = parsed;
	return parsed;
}

export function serverEnv(name: string): string | undefined {
	const raw = Object.prototype.hasOwnProperty.call(process.env, name)
		? process.env[name]
		: process.env.VITEST
			? undefined
			: readDotenv()[name];
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}
