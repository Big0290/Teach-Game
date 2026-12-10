<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import HostPanel from '#lib/components/HostPanel.svelte';
	import { defaultSettings } from '#lib/game/settings.ts';
	import type { GameSettings, Team } from '#lib/game/types.ts';
	import {
		claimHost,
		HOST_KEY,
		readJson,
		roomAlive,
		RoomClient,
		writeJson,
		type SavedHost
	} from '#lib/room/client.svelte.ts';
	import { tapHaptic } from '#lib/room/haptics.ts';
	import { WakeLockController } from '#lib/room/wake.ts';

	const client = new RoomClient();
	const wake = new WakeLockController();
	let host = $state<SavedHost | null>(null);
	let settings = $state<GameSettings>(defaultSettings());
	let ready = $state(false);
	let awake = $state(false);
	let lastSettingsJson = '';
	let message = $state('');

	const snap = $derived(client.snapshot);

	onMount(() => {
		client.onSnapshot = (current) => {
			const incoming = current.settings;
			if (!incoming) return;
			const serialized = JSON.stringify(incoming);
			if (!ready || serialized !== lastSettingsJson) {
				lastSettingsJson = serialized;
				settings = incoming;
				ready = true;
			}
		};
		wake.start((active) => {
			awake = active;
		});
		void boot();
		return () => {
			client.onSnapshot = null;
			client.stop();
			wake.stop();
		};
	});

	async function boot() {
		const url = new URL(window.location.href);
		const code = url.searchParams.get('room');
		const pair = url.searchParams.get('pair');
		const saved = readJson<SavedHost>(HOST_KEY);
		if (saved && (!code || saved.code === code)) {
			const alive = await roomAlive(saved.code, 'host', saved.hostToken);
			if (!alive) {
				sessionStorage.removeItem(HOST_KEY);
				message = 'That room ended. Press R on the TV for a new remote.';
				return;
			}
			host = saved;
		} else if (code && pair) {
			const token = await claimHost(code, pair);
			if (!token) {
				message = 'That host link is already used.';
				return;
			}
			host = { code, hostToken: token };
			writeJson(HOST_KEY, host);
		} else {
			message = 'Press R on the TV for the one-time host code.';
			return;
		}
		client.listen(host.code, 'host', host.hostToken, () => {
			sessionStorage.removeItem(HOST_KEY);
			host = null;
			message = 'That room ended. Press R on the TV for a new remote.';
		});
	}

	function send(type: string, extra: Record<string, unknown> = {}) {
		if (!host) return;
		tapHaptic('light');
		if (type === 'teams') {
			const teams: Record<string, Team> = {};
			for (const player of snap?.players ?? []) {
				if (player.team) teams[player.id] = player.team;
			}
			teams[String(extra.playerId)] = extra.team as Team;
			void client.send(host.code, { type: 'teams', teams, hostToken: host.hostToken });
			return;
		}
		if (type === 'taboo') {
			void client.send(host.code, { type: 'taboo', verb: 'buzz', hostToken: host.hostToken });
			return;
		}
		void client.send(host.code, { type, hostToken: host.hostToken, ...extra });
	}
</script>

<main
	class="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-3.5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-paper sm:px-5 sm:pt-6"
>
	{#if message}
		<div class="grid flex-1 place-items-center text-center">
			<p class="text-2xl font-black">{message}</p>
		</div>
	{:else if snap && host}
		<header class="mb-4 flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="rounded-full bg-lime/15 px-3 py-1 text-xs font-black tracking-[0.22em] text-lime uppercase"
				>
					Game Master · {snap.code}
				</span>
				{#if wake.supported}
					<button
						type="button"
						class="rounded-full px-2.5 py-1 text-[11px] font-black tracking-wider uppercase {awake
							? 'bg-lime/20 text-lime'
							: 'bg-white/10 text-paper/65'}"
						onclick={() => void wake.acquire()}
					>
						{awake ? '● Awake' : 'Keep awake'}
					</button>
				{/if}
			</div>
			<a
				class="rounded-full bg-white/10 px-4 py-2 text-sm font-black transition active:scale-95"
				href="{resolve('/play')}?room={host.code}"
			>
				Play too
			</a>
		</header>
		<HostPanel
			{settings}
			players={snap.players}
			phase={snap.phase}
			startBlock={snap.startBlock}
			endsAt={snap.endsAt}
			autoAdvanceAt={snap.autoAdvanceAt}
			autoAdvancePaused={snap.autoAdvancePaused}
			paused={snap.paused}
			round={snap.round}
			rounds={snap.rounds}
			roundMode={snap.roundMode}
			isFinalRound={snap.isFinalRound}
			scatter={snap.scatter}
			onchange={(next: GameSettings) => {
				const current = host;
				if (!current) return;
				settings = next;
				lastSettingsJson = JSON.stringify(next);
				void client.send(current.code, {
					type: 'settings',
					settings: next,
					hostToken: current.hostToken
				});
			}}
			onaction={send}
		/>
	{:else}
		<div class="grid flex-1 place-items-center text-center">
			<p class="text-2xl font-black">Claiming the remote…</p>
		</div>
	{/if}
</main>
