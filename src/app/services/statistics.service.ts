import { Injectable, signal } from '@angular/core';
import { UtilService } from './util.service';

type Answer = 'yes' | 'no';

const ANSWER = 'statistics';
/** What this device already sent today: { day, names } */
const SENT = 'statisticsSent';

/**
 * The owner's statistics on the Yearly server ("Statistics" in server/yearly-server.mjs). EU rules want a yes before an
 * app looks at a device for this, so visits, features, country and device type wait for one.
 */
@Injectable({ providedIn: 'root' })
export class StatisticsService {
  /** This device's answer; null until it's asked */
  readonly answer = signal(localStorage.getItem(ANSWER) as Answer | null);

  constructor(private utilService: UtilService) {}

  /** Without a server nothing is counted, so there's nothing to ask */
  get available() {
    return !!this.utilService.serverUrl;
  }

  /** null asks again */
  setAnswer(answer: Answer | null) {
    if (answer) localStorage.setItem(ANSWER, answer);
    else localStorage.removeItem(ANSWER);
    if (answer !== 'yes') localStorage.removeItem(SENT);
    this.answer.set(answer);
  }

  /** Counts a visit or a feature, once a day; the server knows the names */
  count(name: string) {
    if (!this.available || this.answer() !== 'yes') return;
    const day = new Date().toISOString().slice(0, 10);
    const stored = JSON.parse(localStorage.getItem(SENT) ?? 'null');
    const names: string[] = stored?.day === day ? stored.names : [];
    if (names.includes(name)) return;
    localStorage.setItem(SENT, JSON.stringify({ day, names: [...names, name] }));
    const session = localStorage.getItem('googleSession');
    fetch(`${this.utilService.serverUrl}/stats/${name}`, {
      method: 'POST',
      headers: session ? { 'X-Yearly-Session': session } : {},
      keepalive: true,
    }).catch(() => {}); // One count lost is fine
  }
}
