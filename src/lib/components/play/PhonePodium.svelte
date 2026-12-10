<script lang="ts">
	import PlayerAvatar from '#lib/components/PlayerAvatar.svelte';
	import type { PublicPlayer, Snapshot } from '#lib/game/types.ts';

	let {
		players,
		myPlayerId = null,
		reactions = []
	}: {
		players: PublicPlayer[];
		myPlayerId?: string | null;
		reactions?: Snapshot['reactions'];
	} = $props();

	const ranked = $derived(
		[...players].sort((a, b) => b.gameScore - a.gameScore || b.score - a.score)
	);

	const podium = $derived.by(() => {
		const top = ranked.slice(0, 3);
		if (top.length < 2) return top.map((player, idx) => ({ player, rank: idx + 1 }));
		const slots: { player: PublicPlayer; rank: number }[] = [];
		if (top[1]) slots.push({ player: top[1], rank: 2 });
		if (top[0]) slots.push({ player: top[0], rank: 1 });
		if (top[2]) slots.push({ player: top[2], rank: 3 });
		return slots;
	});

	const latestReactionByPlayer = $derived(
		new Map(reactions.map((reaction) => [reaction.playerId, reaction]))
	);

	function podiumDelayMs(rank: number): number {
		if (podium.length <= 1) return 100;
		if (podium.length === 2) return rank === 2 ? 120 : 680;
		if (rank === 3) return 120;
		if (rank === 2) return 620;
		return 1150;
	}
</script>

{#if podium.length > 0}
	<div class="grid gap-3 rounded-3xl border border-gold/35 bg-white/8 px-3 pt-4 pb-3.5 text-center">
		<p class="text-[11px] font-black tracking-[0.3em] text-gold uppercase">Final Podium</p>

		<div
			class="mx-auto grid w-full items-end gap-2 pt-7 {podium.length === 1
				? 'max-w-52 grid-cols-1'
				: podium.length === 2
					? 'max-w-sm grid-cols-2'
					: 'grid-cols-3'}"
		>
			{#each podium as slot (slot.player.id)}
				{@const delay = podiumDelayMs(slot.rank)}
				{@const isMe = slot.player.id === myPlayerId}
				{@const react = latestReactionByPlayer.get(slot.player.id)}
				<div
					class="relative flex min-w-0 flex-col items-center {slot.rank === 1
						? 'phone-podium-1'
						: 'phone-podium-step'}"
					style:--p-delay="{delay}ms"
				>
					{#if react}
						{#key react.id}
							<span
								class="podium-react-pop pointer-events-none absolute -top-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-lime/80 bg-ink/95 px-2 py-0.5 whitespace-nowrap shadow-xl"
							>
								<span class="text-lg leading-none">{react.emoji}</span>
								{#if react.label}
									<span class="font-sans text-[10px] font-black text-lime uppercase">
										{react.label}
									</span>
								{/if}
							</span>
						{/key}
					{/if}

					{#if slot.rank === 1}
						<span
							aria-hidden="true"
							class="phone-crown mb-0.5 text-2xl leading-none select-none"
							style:--crown-delay="{delay + 420}ms"
						>
							👑
						</span>
					{/if}

					<div class="relative mb-1.5 {slot.rank === 1 ? 'phone-champ-bob' : ''}">
						{#if slot.rank === 1}
							<span
								aria-hidden="true"
								class="phone-champ-aura pointer-events-none absolute -inset-1.5 rounded-full border-2 border-gold/80"
							></span>
						{/if}
						<PlayerAvatar
							avatar={slot.player.avatar}
							avatarColor={slot.player.avatarColor}
							avatarUrl={slot.player.avatarUrl}
							name={slot.player.name}
							size={slot.rank === 1 ? 'md' : 'sm'}
							ring={slot.rank === 1 || isMe}
						/>
					</div>

					<div
						class="flex w-full flex-col items-center justify-between rounded-t-2xl rounded-b-xl border-2 px-2 py-2.5 shadow-xl {slot.rank ===
						1
							? 'min-h-32 border-lime bg-lime text-ink'
							: slot.rank === 2
								? 'min-h-24 border-paper/45 bg-white/15 text-paper'
								: 'min-h-20 border-gold/45 bg-gold/15 text-paper'}"
					>
						<span
							class="rounded-full px-2 py-0.5 text-[10px] font-black uppercase {slot.rank === 1
								? 'bg-ink text-lime'
								: slot.rank === 2
									? 'bg-paper text-ink'
									: 'bg-gold text-ink'}"
						>
							#{slot.rank}
						</span>
						<p class="mt-1 w-full truncate font-sans text-xs font-extrabold sm:text-sm">
							{slot.player.name}{isMe ? ' · You' : ''}
						</p>
						<p class="text-xl leading-none font-black tabular-nums sm:text-2xl">
							{slot.player.gameScore}
						</p>
						<p
							class="mt-0.5 font-sans text-[10px] font-bold tabular-nums {slot.rank === 1
								? 'text-ink/75'
								: 'text-paper/70'}"
						>
							Room {slot.player.score}
						</p>
						{#if slot.player.title}
							<p
								class="mt-1 max-w-full truncate rounded-full px-2 py-0.5 font-sans text-[9px] font-extrabold uppercase {slot.rank ===
								1
									? 'bg-ink/15 text-ink'
									: 'bg-white/10 text-gold'}"
							>
								{slot.player.title}
							</p>
						{/if}
					</div>
				</div>
			{/each}
		</div>

		{#if ranked.length > 3}
			<ol class="grid gap-1.5 border-t border-white/10 pt-2.5 text-left">
				{#each ranked.slice(3) as player, idx (player.id)}
					{@const isMe = player.id === myPlayerId}
					<li
						class="flex items-center justify-between gap-2 rounded-2xl px-3 py-1.5 font-sans text-xs {isMe
							? 'border border-lime/50 bg-lime/12'
							: 'bg-ink/45'}"
					>
						<span class="flex min-w-0 items-center gap-2 font-extrabold">
							<span class="w-6 text-paper/65">#{idx + 4}</span>
							<PlayerAvatar
								avatar={player.avatar}
								avatarColor={player.avatarColor}
								avatarUrl={player.avatarUrl}
								name={player.name}
								size="xs"
							/>
							<span class="truncate">{player.name}{isMe ? ' (You)' : ''}</span>
						</span>
						<span class="shrink-0 font-extrabold tabular-nums">
							<span class="text-lime">{player.gameScore}</span>
							<span class="text-paper/60"> · {player.score}</span>
						</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{/if}

<style>
	.phone-podium-step {
		animation: phone-rise 0.55s cubic-bezier(0.18, 1.35, 0.35, 1) var(--p-delay, 120ms) both;
	}

	.phone-podium-1 {
		animation: phone-champ-rise 0.72s cubic-bezier(0.16, 1.48, 0.32, 1) var(--p-delay, 1150ms) both;
	}

	.phone-crown {
		animation:
			phone-crown-drop 0.5s cubic-bezier(0.18, 1.6, 0.35, 1) var(--crown-delay, 1550ms) both,
			phone-crown-bob 1.2s ease-in-out calc(var(--crown-delay, 1550ms) + 0.5s) infinite;
	}

	.phone-champ-bob {
		animation: phone-champ-float 1.8s ease-in-out infinite;
	}

	.phone-champ-aura {
		animation: phone-aura 1.5s ease-out infinite;
	}

	.podium-react-pop {
		animation: podium-react 3s cubic-bezier(0.18, 1.45, 0.32, 1) forwards;
	}

	@keyframes phone-rise {
		0% {
			opacity: 0;
			transform: translateY(42px) scale(0.86);
		}
		70% {
			opacity: 1;
			transform: translateY(-4px) scale(1.03);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes phone-champ-rise {
		0% {
			opacity: 0;
			transform: translateY(64px) scale(0.75);
		}
		68% {
			opacity: 1;
			transform: translateY(-8px) scale(1.06);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@keyframes phone-crown-drop {
		0% {
			opacity: 0;
			transform: translateY(-28px) scale(1.5) rotate(-14deg);
		}
		100% {
			opacity: 1;
			transform: translateY(0) scale(1) rotate(0deg);
		}
	}

	@keyframes phone-crown-bob {
		0%,
		100% {
			transform: translateY(0) rotate(-4deg);
		}
		50% {
			transform: translateY(-5px) rotate(4deg);
		}
	}

	@keyframes phone-champ-float {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-5px);
		}
	}

	@keyframes phone-aura {
		0% {
			opacity: 0.85;
			transform: scale(0.95);
		}
		100% {
			opacity: 0;
			transform: scale(1.38);
		}
	}

	@keyframes podium-react {
		0% {
			opacity: 0;
			transform: translate(-50%, 10px) scale(0.55);
		}
		16% {
			opacity: 1;
			transform: translate(-50%, -4px) scale(1.1);
		}
		80% {
			opacity: 1;
			transform: translate(-50%, -8px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translate(-50%, -18px) scale(0.88);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.phone-podium-step,
		.phone-podium-1,
		.phone-crown,
		.phone-champ-bob,
		.phone-champ-aura,
		.podium-react-pop {
			animation: none;
		}
	}
</style>
