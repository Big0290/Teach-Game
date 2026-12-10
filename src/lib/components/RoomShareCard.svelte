<script lang="ts">
	import { onMount } from 'svelte';
	import QRCode from 'qrcode';
	import { tapHaptic } from '#lib/room/haptics.ts';
	import {
		buildJoinUrl,
		buildSharePayload,
		canUseWebShare,
		copyToClipboard,
		fetchShareOrigin,
		resolveShareOrigin,
		shareRoomInvite,
		type ResolvedShareOrigin
	} from '#lib/room/share.ts';

	let {
		roomCode,
		playerName = '',
		subtitle = 'Send the join link or show the QR so friends can jump in.',
		compact = false
	}: {
		roomCode: string;
		playerName?: string;
		subtitle?: string;
		compact?: boolean;
	} = $props();

	let originInfo = $state<ResolvedShareOrigin>({
		origin: '',
		tunnel: false,
		lan: false,
		localOnly: false
	});
	let canNativeShare = $state(false);
	let showQr = $state(false);
	let showManualLink = $state(false);
	let qrDataUrl = $state('');
	let qrForUrl = $state('');
	let qrBusy = $state(false);
	let qrError = $state('');
	let copiedState = $state<'idle' | 'link' | 'code' | 'shared' | 'error'>('idle');
	let feedbackMessage = $state('');

	let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
	let qrSeq = 0;

	const normalizedCode = $derived(roomCode.trim().toUpperCase());
	const joinUrl = $derived(buildJoinUrl(originInfo.origin, normalizedCode));
	const sharePayload = $derived(buildSharePayload(originInfo.origin, normalizedCode, playerName));
	const activeQrSrc = $derived(qrForUrl === joinUrl ? qrDataUrl : '');

	function setFeedback(kind: typeof copiedState, message: string, durationMs = 2600) {
		copiedState = kind;
		feedbackMessage = message;
		if (feedbackTimer) clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(() => {
			copiedState = 'idle';
			feedbackMessage = '';
			feedbackTimer = null;
		}, durationMs);
	}

	async function ensureQr(url: string) {
		if (!url) return;
		if (qrForUrl === url && qrDataUrl) return;
		const seq = ++qrSeq;
		qrBusy = true;
		qrError = '';
		try {
			const dataUrl = await QRCode.toDataURL(url, {
				margin: 1,
				width: 240,
				color: { dark: '#140e09', light: '#f6f1e6' }
			});
			if (seq !== qrSeq) return;
			qrDataUrl = dataUrl;
			qrForUrl = url;
		} catch {
			if (seq !== qrSeq) return;
			qrError = 'Could not generate QR code — copy the link below instead.';
			showManualLink = true;
		} finally {
			if (seq === qrSeq) qrBusy = false;
		}
	}

	async function handleShare() {
		if (!joinUrl) return;
		tapHaptic('light');
		const outcome = await shareRoomInvite(sharePayload);
		if (outcome === 'shared') {
			tapHaptic('success');
			setFeedback('shared', 'Invite sent!');
		} else if (outcome === 'copied') {
			tapHaptic('success');
			setFeedback('link', 'Join link copied — paste it to friends!');
		} else if (outcome === 'failed') {
			showManualLink = true;
			setFeedback('error', 'Could not copy automatically — select the link below.', 4000);
		}
	}

	async function handleCopyLink() {
		if (!joinUrl) return;
		tapHaptic('light');
		const ok = await copyToClipboard(joinUrl);
		if (ok) {
			tapHaptic('success');
			setFeedback('link', 'Join link copied — paste it to friends!');
		} else {
			showManualLink = true;
			setFeedback('error', 'Could not copy automatically — select the link below.', 4000);
		}
	}

	async function handleCopyCode() {
		if (!normalizedCode) return;
		tapHaptic('light');
		const ok = await copyToClipboard(normalizedCode);
		if (ok) {
			tapHaptic('success');
			setFeedback('code', `Room code ${normalizedCode} copied!`);
		} else {
			showManualLink = true;
			setFeedback('error', 'Could not copy automatically — share the code above.', 3500);
		}
	}

	function toggleQr() {
		tapHaptic('light');
		showQr = !showQr;
		if (showQr) void ensureQr(joinUrl);
	}

	onMount(() => {
		let active = true;
		canNativeShare = canUseWebShare();
		const browserOrigin = typeof window !== 'undefined' ? window.location.origin : '';
		originInfo = resolveShareOrigin(null, browserOrigin);

		void fetchShareOrigin(browserOrigin).then((resolved) => {
			if (!active) return;
			originInfo = resolved;
			if (showQr) {
				void ensureQr(buildJoinUrl(resolved.origin, normalizedCode));
			}
		});

		return () => {
			active = false;
			if (feedbackTimer) {
				clearTimeout(feedbackTimer);
				feedbackTimer = null;
			}
		};
	});
</script>

<div class="grid gap-2.5 rounded-3xl border border-lime/35 bg-white/8 p-3.5 text-left">
	<div class="flex items-start justify-between gap-2.5">
		<div class="min-w-0">
			<p class="text-[11px] font-black tracking-[0.25em] text-lime uppercase">Invite Friends</p>
			{#if !compact}
				<p class="mt-0.5 font-sans text-xs font-semibold text-paper/75">{subtitle}</p>
			{:else if subtitle}
				<p class="mt-0.5 font-sans text-[11px] font-semibold text-paper/70">{subtitle}</p>
			{/if}
		</div>
		<button
			type="button"
			class="shrink-0 rounded-2xl border px-3 py-1.5 text-right transition active:scale-95 {copiedState ===
			'code'
				? 'border-lime bg-lime text-ink'
				: 'border-lime/40 bg-ink/70 text-paper'}"
			title="Tap to copy room code"
			onclick={() => void handleCopyCode()}
		>
			<span class="block text-[9px] font-black tracking-[0.22em] uppercase opacity-70">
				{copiedState === 'code' ? 'Copied' : 'Room'}
			</span>
			<span class="block text-base leading-tight font-black tracking-[0.2em]">
				{copiedState === 'code' ? '✓ ' : ''}{normalizedCode}
			</span>
		</button>
	</div>

	<div class="flex flex-wrap gap-2">
		{#if canNativeShare}
			<button
				type="button"
				disabled={!joinUrl}
				class="min-w-32 flex-1 rounded-2xl bg-lime px-4 py-2.5 text-sm font-black tracking-wide text-ink uppercase transition active:scale-[0.98] disabled:opacity-50"
				onclick={() => void handleShare()}
			>
				{copiedState === 'shared' ? '✓ Invite Shared' : 'Share Invite'}
			</button>
			<button
				type="button"
				disabled={!joinUrl}
				class="rounded-2xl px-3.5 py-2.5 text-xs font-black tracking-wide uppercase transition active:scale-[0.98] disabled:opacity-50 {copiedState ===
				'link'
					? 'bg-lime text-ink'
					: 'bg-white/12 text-paper'}"
				onclick={() => void handleCopyLink()}
			>
				{copiedState === 'link' ? '✓ Copied' : 'Copy Link'}
			</button>
		{:else}
			<button
				type="button"
				disabled={!joinUrl}
				class="min-w-36 flex-1 rounded-2xl bg-lime px-4 py-2.5 text-sm font-black tracking-wide text-ink uppercase transition active:scale-[0.98] disabled:opacity-50"
				onclick={() => void handleCopyLink()}
			>
				{copiedState === 'link' ? '✓ Link Copied' : 'Copy Invite Link'}
			</button>
		{/if}
		<button
			type="button"
			aria-expanded={showQr}
			disabled={!joinUrl}
			class="rounded-2xl border px-3.5 py-2.5 text-xs font-black tracking-wide uppercase transition active:scale-[0.98] disabled:opacity-50 {showQr
				? 'border-gold bg-gold text-ink'
				: 'border-white/15 bg-white/10 text-paper'}"
			onclick={toggleQr}
		>
			{showQr ? 'Hide QR' : canNativeShare ? 'QR' : 'Show QR'}
		</button>
	</div>

	{#if feedbackMessage}
		<p
			role="status"
			aria-live="polite"
			class="font-sans text-xs font-bold {copiedState === 'error' ? 'text-hot' : 'text-lime'}"
		>
			{feedbackMessage}
		</p>
	{:else if originInfo.localOnly && originInfo.origin}
		<p class="font-sans text-[11px] font-bold text-gold">
			Localhost link — open over Wi-Fi or the party tunnel so friends on other devices can join.
		</p>
	{:else if originInfo.lan && !originInfo.tunnel}
		<p class="font-sans text-[11px] font-semibold text-paper/65">
			Same Wi-Fi link — friends on this network can join right away.
		</p>
	{/if}

	{#if showQr || showManualLink}
		<div class="grid gap-2.5 rounded-2xl border border-white/12 bg-ink/60 p-3 text-center">
			{#if showQr}
				{#if activeQrSrc}
					<div class="mx-auto rounded-2xl bg-paper p-2.5 text-ink shadow-lg">
						<img
							src={activeQrSrc}
							alt="QR code to join room {normalizedCode}"
							class="mx-auto h-40 w-40 rounded-lg"
						/>
						<p class="mt-1 text-xl leading-none font-black tracking-[0.22em]">
							{normalizedCode}
						</p>
					</div>
					<p class="font-sans text-xs font-semibold text-paper/75">
						Friends nearby can scan right off your screen
					</p>
				{:else if qrError}
					<p class="font-sans text-xs font-bold text-hot">{qrError}</p>
				{:else if qrBusy}
					<p class="py-6 font-sans text-xs font-bold text-paper/65">Generating QR code…</p>
				{/if}
			{/if}

			{#if joinUrl}
				<div
					class="w-full rounded-xl border border-white/15 bg-white/8 px-3 py-2 font-mono text-[11px] break-all text-paper/85 select-all"
				>
					{joinUrl}
				</div>
			{/if}
		</div>
	{/if}
</div>
