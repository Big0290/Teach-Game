<script lang="ts">
	import { onMount } from 'svelte';
	import {
		invalidateMediaCache,
		playSfx,
		speakHostLine
	} from '#lib/audio/stage.ts';

	type AudioAsset = {
		id: string;
		kind: 'sfx' | 'music';
		label: string;
		category?: 'core' | 'moment' | 'reaction';
		description: string;
		prompt: string;
		defaultPrompt: string;
		durationSeconds: number;
		promptInfluence: number | null;
		cached: boolean;
		bytes: number;
		version: number;
		url: string;
	};

	type AudioCatalogPayload = {
		sfx: AudioAsset[];
		music: AudioAsset[];
		apiKeyConfigured: boolean;
		models: {
			sfx: string;
			music: string;
			tts: string;
			stt: string;
		};
		pronounceConfigured: boolean;
		rulesBriefings: {
			total: number;
			cached: number;
			items: { id: string; label: string; text: string; cached: boolean }[];
		};
		hostBanter: {
			total: number;
			cached: number;
			lines: { text: string; cached: boolean }[];
		};
	};

	let { onToast }: { onToast: (message: string) => void } = $props();

	let loading = $state(true);
	let errorMessage = $state('');
	let sfxList = $state<AudioAsset[]>([]);
	let musicList = $state<AudioAsset[]>([]);
	let apiKeyConfigured = $state(false);
	let pronounceConfigured = $state(false);
	let models = $state({
		sfx: 'eleven_text_to_sound_v3',
		music: 'music_v2_5',
		tts: 'eleven_flash_v2_5',
		stt: 'scribe_v2'
	});
	let rulesBriefings = $state<{
		total: number;
		cached: number;
		items: { id: string; label: string; text: string; cached: boolean }[];
	}>({ total: 0, cached: 0, items: [] });
	let hostBanter = $state<{
		total: number;
		cached: number;
		lines: { text: string; cached: boolean }[];
	}>({ total: 0, cached: 0, lines: [] });

	let busyKey = $state<string | null>(null);
	let playingId = $state<string | null>(null);
	let previewAudio: HTMLAudioElement | null = null;

	const sfxCachedCount = $derived(sfxList.filter((item) => item.cached).length);
	const musicCachedCount = $derived(musicList.filter((item) => item.cached).length);

	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	function stopPreview() {
		if (previewAudio) {
			previewAudio.pause();
			previewAudio = null;
		}
		playingId = null;
	}

	async function loadCatalog() {
		loading = true;
		errorMessage = '';
		try {
			const res = await fetch('/api/studio/audio');
			const data = (await res.json().catch(() => ({}))) as Partial<AudioCatalogPayload> & {
				error?: string;
			};
			if (!res.ok) {
				errorMessage = data.error ?? 'Failed to load Audio Studio catalog.';
				return;
			}
			sfxList = data.sfx ?? [];
			musicList = data.music ?? [];
			apiKeyConfigured = Boolean(data.apiKeyConfigured);
			pronounceConfigured = Boolean(data.pronounceConfigured);
			if (data.models) models = data.models;
			if (data.rulesBriefings) rulesBriefings = data.rulesBriefings;
			if (data.hostBanter) hostBanter = data.hostBanter;
		} catch {
			errorMessage = 'Could not connect to Audio Studio API.';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadCatalog();
		return () => stopPreview();
	});

	function previewAsset(asset: AudioAsset) {
		if (playingId === `${asset.kind}:${asset.id}`) {
			stopPreview();
			return;
		}
		stopPreview();
		if (!asset.cached) {
			if (asset.kind === 'sfx') playSfx(asset.id);
			return;
		}
		const audio = new Audio(`${asset.url}${asset.url.includes('?') ? '&' : '?'}t=${Date.now()}`);
		audio.loop = asset.kind === 'music';
		previewAudio = audio;
		playingId = `${asset.kind}:${asset.id}`;
		audio.onended = () => {
			if (previewAudio === audio) {
				previewAudio = null;
				playingId = null;
			}
		};
		void audio.play().catch(() => {
			stopPreview();
		});
	}

	async function generateSingle(asset: AudioAsset) {
		const key = `${asset.kind}:${asset.id}`;
		busyKey = key;
		errorMessage = '';
		stopPreview();
		try {
			const res = await fetch('/api/studio/audio/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kind: asset.kind,
					id: asset.id,
					prompt: asset.prompt,
					durationSeconds: asset.durationSeconds,
					promptInfluence: asset.promptInfluence ?? undefined
				})
			});
			const data = (await res.json().catch(() => ({}))) as { error?: string; bytes?: number };
			if (!res.ok) {
				errorMessage = data.error ?? `Could not generate ${asset.label}.`;
				return;
			}
			invalidateMediaCache();
			onToast(`Generated "${asset.label}" (${formatBytes(data.bytes ?? 0)}).`);
			await loadCatalog();
		} catch {
			errorMessage = `Network error generating ${asset.label}.`;
		} finally {
			busyKey = null;
		}
	}

	async function generatePack(
		kind: 'sfx-pack' | 'music-pack' | 'rules-intros' | 'host-banter',
		label: string
	) {
		busyKey = kind;
		errorMessage = '';
		stopPreview();
		try {
			const res = await fetch('/api/studio/audio/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ kind })
			});
			const data = (await res.json().catch(() => ({}))) as {
				generated?: number;
				skipped?: number;
				failed?: number;
				errors?: string[];
				error?: string;
			};
			if (!res.ok) {
				errorMessage = data.error ?? `Failed generating ${label}.`;
				return;
			}
			invalidateMediaCache();
			const failNote = data.failed ? `, ${data.failed} failed` : '';
			onToast(
				`${label}: ${data.generated ?? 0} generated, ${data.skipped ?? 0} already cached${failNote}.`
			);
			if (data.errors?.length) errorMessage = data.errors[0];
			await loadCatalog();
		} catch {
			errorMessage = `Network error generating ${label}.`;
		} finally {
			busyKey = null;
		}
	}

	async function previewHost(line: string) {
		busyKey = `host:${line}`;
		try {
			await speakHostLine(line);
			await loadCatalog();
		} finally {
			busyKey = null;
		}
	}
</script>

<div class="grid gap-6 pb-16">
	{#if !apiKeyConfigured}
		<div class="rounded-2xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">
			<p class="font-bold">ELEVENLABS_API_KEY is not configured</p>
			<p class="mt-1 text-paper/80">
				Add <code class="rounded bg-white/10 px-1.5 py-0.5">ELEVENLABS_API_KEY</code> to
				<code class="rounded bg-white/10 px-1.5 py-0.5">.env</code> to generate custom SFX v3,
				instrumental music loops, voiced host banter, and Scribe mic pronunciation bonuses. Until
				then, the TV plays built-in WebAudio synth effects and browser speech.
			</p>
		</div>
	{/if}

	{#if errorMessage}
		<div class="flex items-center justify-between gap-3 rounded-2xl border border-hot/40 bg-hot/15 px-4 py-3 text-sm font-semibold text-hot">
			<span>{errorMessage}</span>
			<button type="button" class="text-xs underline" onclick={() => (errorMessage = '')}>
				Dismiss
			</button>
		</div>
	{/if}

	<section class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
		<div class="rounded-2xl border border-white/10 bg-ink/65 p-4">
			<p class="text-xs font-bold tracking-wider text-lime uppercase">SFX v3 Pack</p>
			<p class="mt-1 text-2xl font-extrabold text-paper">
				{sfxCachedCount} / {sfxList.length}
			</p>
			<p class="mt-0.5 text-xs text-paper/60">Model: {models.sfx}</p>
		</div>
		<div class="rounded-2xl border border-white/10 bg-ink/65 p-4">
			<p class="text-xs font-bold tracking-wider text-lime uppercase">Music Loops</p>
			<p class="mt-1 text-2xl font-extrabold text-paper">
				{musicCachedCount} / {musicList.length}
			</p>
			<p class="mt-0.5 text-xs text-paper/60">Model: {models.music}</p>
		</div>
		<div class="rounded-2xl border border-white/10 bg-ink/65 p-4">
			<p class="text-xs font-bold tracking-wider text-lime uppercase">Host Banter</p>
			<p class="mt-1 text-2xl font-extrabold text-paper">
				{hostBanter.cached} / {hostBanter.total}
			</p>
			<p class="mt-0.5 text-xs text-paper/60">Reusable announcer cues</p>
		</div>
		<div class="rounded-2xl border border-white/10 bg-ink/65 p-4">
			<p class="text-xs font-bold tracking-wider text-lime uppercase">Mic Pronunciation</p>
			<p class="mt-1 text-2xl font-extrabold {pronounceConfigured ? 'text-lime' : 'text-paper/50'}">
				{pronounceConfigured ? 'Active' : 'Off'}
			</p>
			<p class="mt-0.5 text-xs text-paper/60">Scribe STT: {models.stt} (+250 bonus)</p>
		</div>
	</section>

	{#if loading}
		<div class="rounded-2xl border border-white/10 bg-ink/50 p-10 text-center text-sm text-paper/65">
			Loading Audio &amp; SFX Studio...
		</div>
	{:else}
		<section class="grid gap-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 class="text-xl font-extrabold text-paper">Game-Show SFX Soundboard</h2>
					<p class="text-xs text-paper/65">
						Curate prompts and generate studio SFX via ElevenLabs SFX v3. Ungenerated cues fall back
						to built-in WebAudio tones.
					</p>
				</div>
				<button
					type="button"
					class="rounded-xl bg-lime px-4 py-2.5 text-xs font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={!apiKeyConfigured || busyKey !== null || sfxCachedCount === sfxList.length}
					onclick={() => void generatePack('sfx-pack', 'SFX Pack')}
				>
					{busyKey === 'sfx-pack'
						? 'Generating SFX Pack...'
						: sfxCachedCount === sfxList.length
							? 'All 12 SFX Cached'
							: `Generate Missing SFX (${sfxList.length - sfxCachedCount})`}
				</button>
			</div>

			<div class="grid gap-3 md:grid-cols-2">
				{#each sfxList as item (item.id)}
					{@const itemKey = `sfx:${item.id}`}
					<article class="rounded-2xl border border-white/10 bg-ink/65 p-4">
						<div class="flex items-start justify-between gap-3">
							<div>
								<div class="flex flex-wrap items-center gap-2">
									<h3 class="text-base font-bold text-paper">{item.label}</h3>
									<span
										class="rounded-full px-2 py-0.5 text-[11px] font-bold {item.cached
											? 'bg-lime/20 text-lime'
											: 'bg-white/10 text-paper/60'}"
									>
										{item.cached ? `Cached · ${formatBytes(item.bytes)}` : 'Synth Fallback'}
									</span>
								</div>
								<p class="mt-0.5 text-xs text-paper/60">{item.description}</p>
							</div>
							<button
								type="button"
								class="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-paper hover:bg-white/20"
								onclick={() => previewAsset(item)}
							>
								{playingId === itemKey ? 'Stop' : item.cached ? 'Play SFX' : 'Test Synth'}
							</button>
						</div>

						<div class="mt-3 grid gap-2">
							<textarea
								rows="2"
								aria-label="Prompt for {item.label}"
								class="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-paper focus:border-lime focus:outline-none"
								bind:value={item.prompt}
							></textarea>

							<div class="flex flex-wrap items-center justify-between gap-2">
								<label class="flex items-center gap-2 text-xs text-paper/75">
									Duration:
									<input
										type="number"
										min="0.5"
										max="10"
										step="0.1"
										class="w-16 rounded-lg border border-white/15 bg-ink px-2 py-1 text-xs text-paper"
										bind:value={item.durationSeconds}
									/>
									s
								</label>

								<div class="flex items-center gap-2">
									{#if item.prompt !== item.defaultPrompt}
										<button
											type="button"
											class="text-xs font-semibold text-paper/60 hover:text-paper"
											onclick={() => (item.prompt = item.defaultPrompt)}
										>
											Reset
										</button>
									{/if}
									<button
										type="button"
										class="rounded-xl bg-lime/20 px-3 py-1.5 text-xs font-bold text-lime hover:bg-lime/30 disabled:opacity-40"
										disabled={!apiKeyConfigured || busyKey !== null}
										onclick={() => void generateSingle(item)}
									>
										{busyKey === itemKey
											? 'Generating...'
											: item.cached
												? 'Regenerate'
												: 'Generate'}
									</button>
								</div>
							</div>
						</div>
					</article>
				{/each}
			</div>
		</section>

		<section class="grid gap-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 class="text-xl font-extrabold text-paper">Background Music Loops (Auto-Ducking)</h2>
					<p class="text-xs text-paper/65">
						Instrumental tracks generated via ElevenLabs Music API. The TV loops them softly and
						automatically ducks volume whenever French speech or host banter plays.
					</p>
				</div>
				<button
					type="button"
					class="rounded-xl bg-lime px-4 py-2.5 text-xs font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={!apiKeyConfigured || busyKey !== null || musicCachedCount === musicList.length}
					onclick={() => void generatePack('music-pack', 'Music Loops')}
				>
					{busyKey === 'music-pack'
						? 'Composing Music...'
						: musicCachedCount === musicList.length
							? 'All 3 Loops Cached'
							: `Generate Missing Music (${musicList.length - musicCachedCount})`}
				</button>
			</div>

			<div class="grid gap-3 lg:grid-cols-3">
				{#each musicList as track (track.id)}
					{@const trackKey = `music:${track.id}`}
					<article class="flex flex-col justify-between rounded-2xl border border-white/10 bg-ink/65 p-4">
						<div>
							<div class="flex items-start justify-between gap-2">
								<div>
									<h3 class="text-base font-bold text-paper">{track.label}</h3>
									<span
										class="mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold {track.cached
											? 'bg-lime/20 text-lime'
											: 'bg-white/10 text-paper/60'}"
									>
										{track.cached ? `Cached · ${formatBytes(track.bytes)}` : 'Not Generated'}
									</span>
								</div>
								{#if track.cached}
									<button
										type="button"
										class="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-paper hover:bg-white/20"
										onclick={() => previewAsset(track)}
									>
										{playingId === trackKey ? 'Stop' : 'Loop Preview'}
									</button>
								{/if}
							</div>
							<p class="mt-1.5 text-xs text-paper/60">{track.description}</p>
							<textarea
								rows="3"
								aria-label="Prompt for {track.label}"
								class="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-paper focus:border-lime focus:outline-none"
								bind:value={track.prompt}
							></textarea>
						</div>

						<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
							<label class="flex items-center gap-1.5 text-xs text-paper/75">
								Length:
								<input
									type="number"
									min="10"
									max="45"
									step="5"
									class="w-16 rounded-lg border border-white/15 bg-ink px-2 py-1 text-xs text-paper"
									bind:value={track.durationSeconds}
								/>
								s
							</label>
							<button
								type="button"
								class="rounded-xl bg-lime/20 px-3 py-1.5 text-xs font-bold text-lime hover:bg-lime/30 disabled:opacity-40"
								disabled={!apiKeyConfigured || busyKey !== null}
								onclick={() => void generateSingle(track)}
							>
								{busyKey === trackKey
									? 'Composing...'
									: track.cached
										? 'Regenerate'
										: 'Compose Loop'}
							</button>
						</div>
					</article>
				{/each}
			</div>
		</section>

		<section class="grid gap-3 rounded-2xl border border-white/10 bg-ink/65 p-5">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 class="text-lg font-extrabold text-paper">Pre-Game Rules Briefings</h2>
					<p class="text-xs text-paper/65">
						Spoken by the host on the rules explainer screen before Round 1 ({rulesBriefings.cached} / {rulesBriefings.total} cached).
					</p>
				</div>
				<button
					type="button"
					class="rounded-xl bg-lime px-4 py-2 text-xs font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={!apiKeyConfigured || busyKey !== null || rulesBriefings.cached === rulesBriefings.total}
					onclick={() => void generatePack('rules-intros', 'Rules Briefings')}
				>
					{busyKey === 'rules-intros'
						? 'Pre-warming...'
						: rulesBriefings.cached === rulesBriefings.total
							? 'All Rules Cached'
							: `Pre-warm Rules Intros (${rulesBriefings.total - rulesBriefings.cached})`}
				</button>
			</div>

			<div class="grid gap-2 md:grid-cols-2">
				{#each rulesBriefings.items as rule (rule.id)}
					<div class="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
						<div class="min-w-0">
							<p class="text-sm font-bold text-paper">{rule.label}</p>
							<p class="mt-0.5 line-clamp-2 text-xs text-paper/65">{rule.text}</p>
							<p class="mt-1 text-[11px] {rule.cached ? 'text-lime' : 'text-paper/50'}">
								{rule.cached ? 'Cached' : 'Not cached yet'}
							</p>
						</div>
						<button
							type="button"
							class="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-paper hover:bg-white/20 disabled:opacity-40"
							disabled={busyKey !== null}
							onclick={() => void previewHost(rule.text)}
						>
							{busyKey === `host:${rule.text}` ? '...' : 'Play'}
						</button>
					</div>
				{/each}
			</div>
		</section>

		<section class="grid gap-3 rounded-2xl border border-white/10 bg-ink/65 p-5">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 class="text-lg font-extrabold text-paper">Voiced Game-Show Host Banter</h2>
					<p class="text-xs text-paper/65">
						{hostBanter.cached} / {hostBanter.total} dry non-repeating host lines cached using
						<code class="rounded bg-white/10 px-1">ELEVENLABS_VOICE_HOST</code>.
					</p>
				</div>
				<button
					type="button"
					class="rounded-xl bg-lime px-4 py-2 text-xs font-extrabold text-ink transition hover:brightness-105 disabled:opacity-40"
					disabled={!apiKeyConfigured || busyKey !== null || hostBanter.cached === hostBanter.total}
					onclick={() => void generatePack('host-banter', 'Host Banter')}
				>
					{busyKey === 'host-banter'
						? 'Pre-warming...'
						: hostBanter.cached === hostBanter.total
							? 'All Host Lines Cached'
							: `Pre-warm Host Banter (${hostBanter.total - hostBanter.cached})`}
				</button>
			</div>

			<div class="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
				{#each hostBanter.lines as line (line.text)}
					<div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
						<div class="min-w-0">
							<p class="truncate text-sm font-semibold text-paper" title={line.text}>{line.text}</p>
							<p class="text-[11px] {line.cached ? 'text-lime' : 'text-paper/50'}">
								{line.cached ? 'Cached' : 'Not cached yet'}
							</p>
						</div>
						<button
							type="button"
							class="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-paper hover:bg-white/20 disabled:opacity-40"
							disabled={busyKey !== null}
							onclick={() => void previewHost(line.text)}
						>
							{busyKey === `host:${line.text}` ? '...' : 'Play'}
						</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
