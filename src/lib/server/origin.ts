import { networkInterfaces } from 'node:os';
import { readFileSync } from 'node:fs';
import { serverEnv } from './env';

export function publicOrigin(): string | null {
	const value = serverEnv('PUBLIC_ORIGIN');
	if (!value) return null;
	if (value.startsWith('http://') || value.startsWith('https://')) {
		return value.replace(/\/$/, '');
	}
	return null;
}

export function tunnelOrigin(): string | null {
	try {
		const value = readFileSync('.party-origin', 'utf8').trim();
		if (value.startsWith('https://')) return value.replace(/\/$/, '');
	} catch {
		return null;
	}
	return null;
}

export function lanOrigin(port: string): string | null {
	try {
		const nets = networkInterfaces();
		for (const list of Object.values(nets)) {
			for (const net of list ?? []) {
				if (net.family === 'IPv4' && !net.internal) return `http://${net.address}:${port}`;
			}
		}
	} catch {
		return null;
	}
	return null;
}

function isLocalhost(hostname: string): boolean {
	return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '::1';
}

export function playerOrigin(request: URL): { origin: string; tunnel: boolean; lan: boolean } {
	const configured = publicOrigin();
	if (configured) {
		return {
			origin: configured,
			tunnel: configured.startsWith('https://'),
			lan: configured.startsWith('http://')
		};
	}
	const tunnel = tunnelOrigin();
	if (tunnel) return { origin: tunnel, tunnel: true, lan: false };
	if (!isLocalhost(request.hostname)) {
		return {
			origin: request.origin,
			tunnel: request.protocol === 'https:',
			lan: request.protocol === 'http:'
		};
	}
	const lan = lanOrigin(request.port || '5173');
	if (lan) return { origin: lan, tunnel: false, lan: true };
	return { origin: request.origin, tunnel: false, lan: false };
}
