<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	let password = $state('');
	let submitting = $state(false);
	let errorMessage = $state('');
	let configured = $state(true);

	onMount(async () => {
		try {
			const res = await fetch('/api/studio/auth');
			if (res.ok) {
				const data = (await res.json()) as { authenticated: boolean; configured: boolean };
				configured = data.configured;
				if (data.authenticated) {
					await goto(resolve('/studio'));
				}
			}
		} catch {
			// Ignore initial check failure; form submission will report details.
		}
	});

	async function handleLogin(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';
		if (!password.trim()) return;
		submitting = true;
		try {
			const res = await fetch('/api/studio/auth', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password })
			});
			const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
			if (!res.ok) {
				errorMessage = data.error ?? 'Login failed.';
				return;
			}
			await goto(resolve('/studio'));
		} catch {
			errorMessage = 'Could not reach the server.';
		} finally {
			submitting = false;
		}
	}
</script>

<main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
	<div class="rounded-3xl border border-white/15 bg-ink/85 p-8 shadow-2xl backdrop-blur">
		<p class="text-xs font-bold tracking-[0.28em] text-lime uppercase">Chasse aux Mots</p>
		<h1 class="mt-2 text-3xl font-extrabold tracking-tight text-paper">Content Studio</h1>
		<p class="mt-2 text-sm text-paper/70">
			Sign in to create, AI-generate, edit, and approve French game cards.
		</p>

		{#if !configured}
			<div class="mt-6 rounded-2xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">
				<p class="font-semibold">ADMIN_PASSWORD is not configured yet.</p>
				<p class="mt-1 text-paper/80">
					Set <code class="rounded bg-white/10 px-1.5 py-0.5">ADMIN_PASSWORD</code> in your
					<code class="rounded bg-white/10 px-1.5 py-0.5">.env</code> file and restart the server.
				</p>
			</div>
		{/if}

		{#if errorMessage}
			<p class="mt-5 rounded-xl border border-hot/40 bg-hot/15 px-4 py-3 text-sm font-semibold text-hot">
				{errorMessage}
			</p>
		{/if}

		<form class="mt-6 grid gap-4" onsubmit={handleLogin}>
			<label class="grid gap-1.5 text-sm font-semibold text-paper/90">
				Admin Password
				<input
					type="password"
					class="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-base text-paper placeholder:text-paper/40 focus:border-lime focus:outline-none"
					placeholder="Enter studio password"
					bind:value={password}
					autocomplete="current-password"
					required
					disabled={!configured || submitting}
				/>
			</label>

			<button
				type="submit"
				class="mt-1 rounded-xl bg-lime px-5 py-3.5 text-base font-bold text-ink transition hover:brightness-105 disabled:opacity-40"
				disabled={!configured || submitting || !password.trim()}
			>
				{submitting ? 'Signing in...' : 'Unlock Studio'}
			</button>
		</form>

		<div class="mt-6 border-t border-white/10 pt-4 text-center">
			<a class="text-sm font-medium text-paper/65 transition hover:text-lime" href={resolve('/')}>
				&larr; Back to Game Launcher
			</a>
		</div>
	</div>
</main>
