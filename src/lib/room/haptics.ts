import type { Phase } from '#lib/game/types.ts';

export const URGENT_THRESHOLD_SECONDS = 5;

export type TapHapticStyle = 'light' | 'medium' | 'success' | 'warn';

export type VibrateFn = (pattern: number | number[]) => boolean;

export interface PlayerActionState {
	phase: Phase;
	paused: boolean;
	lockedChoice: boolean;
	tilesLocked: boolean;
	lieSent: boolean;
	lockedVote: boolean;
	serverLockedIn: boolean;
	tabooLookAway?: boolean;
}

const TAP_PATTERNS: Record<TapHapticStyle, number | number[]> = {
	light: 18,
	medium: 30,
	success: [40, 40, 80],
	warn: [50, 40, 50]
};

let iosSwitchLabel: HTMLLabelElement | null = null;

function defaultVibrate(pattern: number | number[]): boolean {
	if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
		return false;
	}
	try {
		return navigator.vibrate(pattern);
	} catch {
		return false;
	}
}

function triggerIosSwitchHaptic(): boolean {
	if (typeof document === 'undefined' || typeof navigator === 'undefined') return false;
	// Only use the Safari 17.4+ switch Taptic workaround when Web Vibration API is absent.
	if (typeof navigator.vibrate === 'function') return false;
	try {
		if (!iosSwitchLabel || !iosSwitchLabel.isConnected) {
			const input = document.createElement('input');
			input.type = 'checkbox';
			input.setAttribute('switch', '');
			input.id = 'chasse-ios-haptic-switch';
			input.tabIndex = -1;
			input.setAttribute('aria-hidden', 'true');

			const label = document.createElement('label');
			label.htmlFor = input.id;
			label.setAttribute('aria-hidden', 'true');
			label.style.cssText =
				'position:fixed;left:-9999px;top:-9999px;width:0;height:0;opacity:0;pointer-events:none;overflow:hidden;';
			label.appendChild(input);
			document.body.appendChild(label);
			iosSwitchLabel = label;
		}
		iosSwitchLabel.click();
		return true;
	} catch {
		return false;
	}
}

export function supportsTimerHaptics(): boolean {
	return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function cancelHaptic(vibrate: VibrateFn = defaultVibrate): void {
	vibrate(0);
}

export function tapHaptic(
	style: TapHapticStyle = 'medium',
	vibrate: VibrateFn = defaultVibrate
): boolean {
	if (vibrate(TAP_PATTERNS[style])) return true;
	return triggerIosSwitchHaptic();
}

export function countdownHapticPattern(secondsLeft: number): number | number[] | null {
	if (secondsLeft === 5 || secondsLeft === 4) return 35;
	if (secondsLeft === 3 || secondsLeft === 2) return [45, 55, 45];
	if (secondsLeft === 1) return [75, 45, 110];
	if (secondsLeft === 0) return 180;
	return null;
}

export function playerNeedsAction(state: PlayerActionState): boolean {
	if (state.paused || state.serverLockedIn) return false;
	if (state.phase === 'question') return !state.lockedChoice && !state.tilesLocked;
	if (state.phase === 'bluff-write' || state.phase === 'imposter-clue') return !state.lieSent;
	if (state.phase === 'bluff-vote' || state.phase === 'imposter-vote') return !state.lockedVote;
	if (state.phase === 'scatter-write') return !state.tilesLocked;
	if (state.phase === 'taboo') return !state.tabooLookAway;
	return false;
}

export class CountdownHaptics {
	private lastTickSecond: number | null = null;
	private lastRoundKey = '';
	private armedForCancel = false;
	private vibrate: VibrateFn;

	constructor(vibrate: VibrateFn = defaultVibrate) {
		this.vibrate = vibrate;
	}

	/**
	 * Evaluates the current countdown state (safe to call on a 200ms timer).
	 * Fires each urgent second (5..1) once and a final 0s buzz if time expires
	 * while the player still needs to act. Returns the fired pattern, or null.
	 */
	tick(
		secondsLeft: number | null,
		roundKey: string,
		needsAction: boolean
	): number | number[] | null {
		if (roundKey !== this.lastRoundKey) {
			this.lastRoundKey = roundKey;
			this.lastTickSecond = null;
			if (this.armedForCancel) {
				this.vibrate(0);
				this.armedForCancel = false;
			}
		}

		if (!needsAction || secondsLeft === null) {
			if (this.armedForCancel) {
				this.vibrate(0);
				this.armedForCancel = false;
			}
			if (secondsLeft === null || secondsLeft > URGENT_THRESHOLD_SECONDS) {
				this.lastTickSecond = null;
			}
			return null;
		}

		if (secondsLeft > URGENT_THRESHOLD_SECONDS) {
			this.lastTickSecond = null;
			return null;
		}

		if (secondsLeft === 0) {
			if (this.lastTickSecond !== null && this.lastTickSecond >= 1) {
				this.lastTickSecond = 0;
				const pattern = countdownHapticPattern(0)!;
				this.vibrate(pattern);
				this.armedForCancel = true;
				return pattern;
			}
			return null;
		}

		if (secondsLeft >= 1 && secondsLeft !== this.lastTickSecond) {
			this.lastTickSecond = secondsLeft;
			const pattern = countdownHapticPattern(secondsLeft);
			if (pattern !== null) {
				this.vibrate(pattern);
				this.armedForCancel = true;
				return pattern;
			}
		}

		return null;
	}

	reset(): void {
		this.lastTickSecond = null;
		this.lastRoundKey = '';
		if (this.armedForCancel) {
			this.vibrate(0);
			this.armedForCancel = false;
		}
	}
}
