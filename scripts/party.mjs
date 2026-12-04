import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const port = process.env.PORT ?? '5173';
const originFile = '.party-origin';

function startApp() {
	const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
	return spawn(command, ['vite', 'dev', '--host', '127.0.0.1', '--port', port], {
		stdio: 'inherit',
		env: process.env
	});
}

function startTunnel() {
	const tunnel = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${port}`], {
		stdio: ['ignore', 'pipe', 'pipe']
	});
	const watch = (stream) => {
		if (!stream) return;
		const lines = createInterface({ input: stream });
		lines.on('line', (line) => {
			process.stderr.write(`${line}\n`);
			const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
			if (!match) return;
			writeFileSync(originFile, match[0]);
			console.log(`\nParty URL ${match[0]}`);
			console.log('Open /tv on the television. The host link prints when the room is created.\n');
		});
	};
	watch(tunnel.stdout);
	watch(tunnel.stderr);
	tunnel.on('error', () => {
		console.log('\ncloudflared is missing. Install it with: brew install cloudflared');
		console.log('The game still runs at http://127.0.0.1:' + port + ' and phones may need the LAN address.\n');
	});
	return tunnel;
}

const app = startApp();
let tunnel;
try {
	tunnel = startTunnel();
} catch {
	console.log('brew install cloudflared');
}

function shutdown() {
	app.kill('SIGINT');
	tunnel?.kill('SIGINT');
	process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
