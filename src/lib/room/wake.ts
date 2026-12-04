export class WakeLockController {
	#sentinel: WakeLockSentinel | null = null;
	#active = false;
	#wanted = false;
	#onChange: ((active: boolean) => void) | null = null;
	#boundVisibility: (() => void) | null = null;
	#boundPointer: (() => void) | null = null;

	get supported(): boolean {
		return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
	}

	get active(): boolean {
		return this.#active;
	}

	start(onChange?: (active: boolean) => void): void {
		this.#onChange = onChange ?? null;
		this.#wanted = true;
		if (typeof document === 'undefined') return;

		if (!this.#boundVisibility) {
			this.#boundVisibility = () => {
				if (this.#wanted && document.visibilityState === 'visible') {
					void this.acquire();
				}
			};
			document.addEventListener('visibilitychange', this.#boundVisibility);
		}

		if (!this.#boundPointer) {
			this.#boundPointer = () => {
				if (this.#wanted && !this.#active && document.visibilityState === 'visible') {
					void this.acquire();
				}
			};
			window.addEventListener('pointerdown', this.#boundPointer, { passive: true });
		}

		void this.acquire();
	}

	async acquire(): Promise<boolean> {
		if (!this.#wanted || !this.supported || typeof document === 'undefined') return false;
		if (document.visibilityState !== 'visible') return false;
		if (this.#sentinel && !this.#sentinel.released) {
			this.#setActive(true);
			return true;
		}
		try {
			const sentinel = await navigator.wakeLock.request('screen');
			if (!this.#wanted) {
				void sentinel.release().catch(() => undefined);
				return false;
			}
			this.#sentinel = sentinel;
			sentinel.addEventListener(
				'release',
				() => {
					if (this.#sentinel === sentinel) {
						this.#sentinel = null;
						this.#setActive(false);
					}
				},
				{ once: true }
			);
			this.#setActive(true);
			return true;
		} catch {
			this.#setActive(false);
			return false;
		}
	}

	stop(): void {
		this.#wanted = false;
		if (this.#boundVisibility && typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', this.#boundVisibility);
			this.#boundVisibility = null;
		}
		if (this.#boundPointer && typeof window !== 'undefined') {
			window.removeEventListener('pointerdown', this.#boundPointer);
			this.#boundPointer = null;
		}
		const sentinel = this.#sentinel;
		this.#sentinel = null;
		this.#setActive(false);
		if (sentinel && !sentinel.released) {
			void sentinel.release().catch(() => undefined);
		}
	}

	#setActive(next: boolean): void {
		if (this.#active === next) return;
		this.#active = next;
		this.#onChange?.(next);
	}
}
