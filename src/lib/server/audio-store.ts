import { randomUUID } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { serverEnv } from './env';

export type AudioNamespace = 'tts' | 'sfx' | 'music' | 'align';

export type AudioStoreStats = {
	files: number;
	bytes: number;
};

export interface AudioStore {
	has(key: string): Promise<boolean>;
	get(key: string): Promise<Buffer | null>;
	put(key: string, data: Buffer): Promise<void>;
	remove(key: string): Promise<boolean>;
	stats(): Promise<AudioStoreStats>;
	hasAsset(namespace: AudioNamespace, key: string): Promise<boolean>;
	getAsset(namespace: AudioNamespace, key: string): Promise<Buffer | null>;
	getAssetInfo(namespace: AudioNamespace, key: string): Promise<{ bytes: number; mtimeMs: number } | null>;
	putAsset(namespace: AudioNamespace, key: string, data: Buffer): Promise<void>;
	removeAsset(namespace: AudioNamespace, key: string): Promise<boolean>;
	getJson<T>(namespace: AudioNamespace, key: string): Promise<T | null>;
	putJson(namespace: AudioNamespace, key: string, value: unknown): Promise<void>;
	namespaceStats(namespace: AudioNamespace): Promise<AudioStoreStats>;
}

const VALID_HEX_KEY = /^[a-f0-9]{16,128}$/i;
const VALID_SLUG_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function assertValidKey(namespace: AudioNamespace, key: string): string {
	const pattern = namespace === 'tts' || namespace === 'align' ? VALID_HEX_KEY : VALID_SLUG_KEY;
	if (!pattern.test(key)) {
		throw new Error('Invalid audio cache key.');
	}
	return key.toLowerCase();
}

export class DiskAudioStore implements AudioStore {
	readonly dir: string;

	constructor(dir: string) {
		this.dir = resolve(dir);
	}

	#namespaceDir(namespace: AudioNamespace): string {
		return namespace === 'tts' ? this.dir : join(this.dir, namespace);
	}

	#filePath(namespace: AudioNamespace, key: string): string {
		const safe = assertValidKey(namespace, key);
		const ext = namespace === 'align' ? '.json' : '.mp3';
		return join(this.#namespaceDir(namespace), `${safe}${ext}`);
	}

	async has(key: string): Promise<boolean> {
		return this.hasAsset('tts', key);
	}

	async get(key: string): Promise<Buffer | null> {
		return this.getAsset('tts', key);
	}

	async put(key: string, data: Buffer): Promise<void> {
		return this.putAsset('tts', key, data);
	}

	async remove(key: string): Promise<boolean> {
		return this.removeAsset('tts', key);
	}

	async stats(): Promise<AudioStoreStats> {
		return this.namespaceStats('tts');
	}

	async hasAsset(namespace: AudioNamespace, key: string): Promise<boolean> {
		try {
			await access(this.#filePath(namespace, key));
			return true;
		} catch {
			return false;
		}
	}

	async getAsset(namespace: AudioNamespace, key: string): Promise<Buffer | null> {
		try {
			return await readFile(this.#filePath(namespace, key));
		} catch (err) {
			if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
			throw err;
		}
	}

	async getAssetInfo(
		namespace: AudioNamespace,
		key: string
	): Promise<{ bytes: number; mtimeMs: number } | null> {
		try {
			const info = await stat(this.#filePath(namespace, key));
			return { bytes: info.size, mtimeMs: Math.round(info.mtimeMs) };
		} catch (err) {
			if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
			throw err;
		}
	}

	async putAsset(namespace: AudioNamespace, key: string, data: Buffer): Promise<void> {
		const target = this.#filePath(namespace, key);
		await mkdir(dirname(target), { recursive: true });
		const tmp = `${target}.${randomUUID()}.tmp`;
		try {
			await writeFile(tmp, data);
			await rename(tmp, target);
		} catch (err) {
			await unlink(tmp).catch(() => undefined);
			throw err;
		}
	}

	async removeAsset(namespace: AudioNamespace, key: string): Promise<boolean> {
		try {
			await unlink(this.#filePath(namespace, key));
			return true;
		} catch (err) {
			if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
			throw err;
		}
	}

	async getJson<T>(namespace: AudioNamespace, key: string): Promise<T | null> {
		const buf = await this.getAsset(namespace, key);
		if (!buf) return null;
		try {
			return JSON.parse(buf.toString('utf8')) as T;
		} catch {
			return null;
		}
	}

	async putJson(namespace: AudioNamespace, key: string, value: unknown): Promise<void> {
		const data = Buffer.from(JSON.stringify(value), 'utf8');
		await this.putAsset(namespace, key, data);
	}

	async namespaceStats(namespace: AudioNamespace): Promise<AudioStoreStats> {
		const targetDir = this.#namespaceDir(namespace);
		const ext = namespace === 'align' ? '.json' : '.mp3';
		try {
			const entries = await readdir(targetDir, { withFileTypes: true });
			let files = 0;
			let bytes = 0;
			for (const entry of entries) {
				if (!entry.isFile() || !entry.name.endsWith(ext)) continue;
				try {
					const info = await stat(join(targetDir, entry.name));
					files += 1;
					bytes += info.size;
				} catch {
					// File removed concurrently.
				}
			}
			return { files, bytes };
		} catch (err) {
			if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
				return { files: 0, bytes: 0 };
			}
			throw err;
		}
	}
}

let cachedStore: DiskAudioStore | null = null;
let cachedDir: string | null = null;

export function defaultAudioCacheDir(): string {
	return (
		serverEnv('AUDIO_CACHE_DIR') ??
		(process.env.NODE_ENV === 'production' ? '/data/audio' : resolve(process.cwd(), '.audio-cache'))
	);
}

export function getAudioStore(): AudioStore {
	const dir = defaultAudioCacheDir();
	if (!cachedStore || cachedDir !== dir) {
		cachedStore = new DiskAudioStore(dir);
		cachedDir = dir;
	}
	return cachedStore;
}
