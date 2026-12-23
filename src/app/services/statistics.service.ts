import { Injectable, signal } from '@angular/core';
import { UtilService } from './util.service';

type Answer = 'yes' | 'no';

const ANSWER = 'statistics';
/** A yes as stored. Change it whenever more is counted: older ones are then asked again, as the privacy policy promises */
const YES = 'yes-2';
/** What this device already sent today: { day, names } */
const SENT = 'statisticsSent';
/** The day the server last counted this device; kept through a log out, so signing in again doesn't count it twice */
const LAST = 'statisticsLast';

const storedAnswer = (): Answer | null => {
  const stored = localStorage.getItem(ANSWER);
  return stored === YES ? 'yes' : stored === 'no' ? 'no' : null;
};
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The owner's statistics on the Yearly server ("Statistics" in server/yearly-server.mjs). EU rules want a yes before an
 * app looks at a device for this, so visits, features, country and device type wait for one.
 */
@Injectable({ providedIn: 'root' })
export class StatisticsService {
  /** This device's answer; null until it's asked */
  readonly answer = signal(storedAnswer());

  constructor(private utilService: UtilService) {}

  /** Without a server nothing is counted, so there's nothing to ask */
  get available() {
    return !!this.utilService.serverUrl;
  }

  /** null asks again */
  setAnswer(answer: Answer | null) {
    if (answer) localStorage.setItem(ANSWER, answer === 'yes' ? YES : answer);
    else localStorage.removeItem(ANSWER);
    if (answer !== 'yes') [SENT, LAST].forEach((key) => localStorage.removeItem(key));
    this.answer.set(answer);
  }

  /** What a sign-in or renewal tells the server, as the end of its address */
  get query() {
    const last = localStorage.getItem(LAST);
    return this.answer() ? `?stats=${this.answer()}${last ? `&last=${last}` : ''}` : '';
  }

  /** The server just counted this device */
  counted() {
    if (this.answer() === 'yes') localStorage.setItem(LAST, today());
  }

  /** Counts a visit or a feature, once a day; the server knows the names */
  count(name: string) {
    if (!this.available || this.answer() !== 'yes') return;
    const day = today();
    const stored = JSON.parse(localStorage.getItem(SENT) ?? 'null');
    const names: string[] = stored?.day === day ? stored.names : [];
    if (names.includes(name)) return;
    localStorage.setItem(SENT, JSON.stringify({ day, names: [...names, name] }));
    this.send(name);
  }

  /** Counts every single one, for services whose limit is in requests a day */
  countRequest(name: string) {
    if (this.available && this.answer() === 'yes') this.send(name);
  }

  private send(name: string) {
    const session = localStorage.getItem('googleSession');
    fetch(`${this.utilService.serverUrl}/stats/${name}`, {
      method: 'POST',
      headers: session ? { 'X-Yearly-Session': session } : {},
      keepalive: true,
    }).catch(() => {}); // One count lost is fine
  }
}
