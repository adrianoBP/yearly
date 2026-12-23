import { Injectable, computed, signal } from '@angular/core';
import { UtilService } from './util.service';

/** This tab hid the notice about the server */
const HIDDEN = 'serverNoticeHidden';

/** Whether the Yearly server answers. It's optional: while it's down, UtilService.serverUrl is empty, as if it weren't set up */
@Injectable({ providedIn: 'root' })
export class ServerService {
  constructor(private util: UtilService) {}

  readonly down = computed(() => this.util.serverDown());
  readonly noticeHidden = signal(sessionStorage.getItem(HIDDEN) != null);
  private checking: Promise<boolean> | null = null;

  /** Checks now, when Yearly comes back on screen, and every minute while the server is down */
  start() {
    if (this.util.mockData || !this.util.serverAddress) return;
    this.check();
    setInterval(() => this.down() && document.visibilityState === 'visible' && this.check(), 60_000);
    addEventListener('online', () => this.check());
    // A moment later: a computer that just woke up may still be connecting
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && setTimeout(() => this.check(), 2000));
  }

  /** Asks the server for an answer; false when it's down or not set up */
  check(): Promise<boolean> {
    this.checking ??= this.ask().finally(() => (this.checking = null));
    return this.checking;
  }

  private async ask(): Promise<boolean> {
    if (!this.util.serverAddress) return false;
    let up = false;
    try {
      const response = await fetch(`${this.util.serverAddress}/push/key`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      up = response.status < 500;
    } catch {
      // Offline says nothing about the server
      if (!navigator.onLine) return !this.down();
    }
    this.util.serverDown.set(!up);
    // The next outage is news again
    if (up) this.hideNotice(false);
    return up;
  }

  hideNotice(hidden: boolean) {
    if (hidden) sessionStorage.setItem(HIDDEN, '1');
    else sessionStorage.removeItem(HIDDEN);
    this.noticeHidden.set(hidden);
  }
}
