import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { PINS_KEY } from '../../features/countdowns';
import { HTTPRequestType, HttpService } from '../api/http.service';
import { ServerService } from '../server.service';
import { StatisticsService } from '../statistics.service';
import { UtilService } from '../util.service';

interface TokenDetails {
  token: string;
  expiryDate: Date;
}

/** What a sign-in started, kept across the trip to Google and back */
interface PendingSignIn {
  state: string;
  /** PKCE: proves to Google that whoever swaps the code is who asked for it */
  verifier: string;
  /** Asked without a screen, so Google may answer that it needs one */
  quiet: boolean;
  /** Asked to stay signed in, rather than for an hour */
  stay: boolean;
}

/** How long before an hour-long sign-in ends the user is warned */
const WARN_MS = 5 * 60_000;

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomText = (bytes: number) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

/**
 * Google sign-in by redirect (no popup). It lasts an hour: Google sends back an access token, and nothing is kept on the
 * server. When the user picks "Stay signed in", Google sends a code that the Yearly server swaps for a long-lived refresh
 * token, and the device then gets fresh access tokens without asking (server/yearly-server.mjs, "Staying signed in").
 * Without the server, or while it's down, every sign-in lasts an hour.
 */
@Injectable({ providedIn: 'root' })
export class GoogleAuthService {
  isLoggedIn?: boolean = false;
  /** Why the last sign-in didn't finish, shown on the landing page */
  signInError = '';
  /** The sign-in ran out and the server can't renew it: only the user can, as that leaves the page */
  readonly needsSignIn = signal(false);
  /** The page is about to leave for Google's sign-in: the last moment to keep what's being typed */
  readonly leaving = new Subject<void>();

  /** Only logging out removes it, which tells the other tabs (app.component.ts) */
  static readonly ACCESS_TOKEN_KEY = 'googleAccessToken';
  /** The Yearly server session's secret, which keeps this device signed in (and lets it turn notifications on) */
  static readonly SESSION_KEY = 'googleSession';
  private static readonly HOUR_LONG_KEY = 'googleSignInForAnHour';
  /** Set while the sign-in lasts an hour: 'ask' offers to stay signed in, 'later' was told not to (until logging out) */
  readonly hourLong = signal(localStorage.getItem(GoogleAuthService.HOUR_LONG_KEY));
  /** When an hour-long sign-in ends, once that's near and until the user says not now */
  readonly endsAt = signal<number | null>(null);
  /** The token whose end the user has been warned about */
  private warnedToken?: string;
  private PENDING_KEY = 'googleSignIn';
  /** Set for this tab when the server can't keep sign-ins, so the next one asks Google for an hour-long one */
  private NO_SERVER_KEY = 'googleSignInWithoutServer';
  /** Set for this tab once it went to Google by itself, so cancelling or going back there doesn't send it again */
  private AUTO_SIGN_IN_KEY = 'googleSignInByItself';
  /** This page opened by coming back from Google with a new sign-in */
  private justSignedIn = false;
  /** Email of the signed-in account (saved by GoogleUserService), so signing in again skips the account picker */
  static readonly LOGIN_HINT_KEY = 'googleLoginHint';
  private tokenDetails: TokenDetails | null = null;
  private session: string | null = localStorage.getItem(GoogleAuthService.SESSION_KEY);
  /** Shared by concurrent callers (e.g. several 401s at once) so the token is renewed once */
  private pendingToken: Promise<void> | null = null;

  constructor(
    private httpService: HttpService,
    private utilService: UtilService,
    private statistics: StatisticsService,
    private server: ServerService
  ) {
    // Calendar details left by the removed "Ask your calendar" chat
    localStorage.removeItem('askThread');
    this.tokenDetails = this.storedToken();

    // A server session renews the token by itself, now or once back online. Without one, an expired token
    // means signing in again, except offline, where the service worker's cache answers the requests
    this.isLoggedIn = this.session != null || (this.tokenDetails != null && (!this.expired || !navigator.onLine));
  }

  private storedToken(): TokenDetails | null {
    try {
      return JSON.parse(localStorage.getItem(GoogleAuthService.ACCESS_TOKEN_KEY) as string);
    } catch {
      return null;
    }
  }

  /** Also true a minute early, so a request never leaves with a token about to run out */
  private get expired() {
    return this.tokenDetails == null || new Date(this.tokenDetails.expiryDate).getTime() - 60_000 < Date.now();
  }

  /**
   * Sends the page to Google's sign-in, which comes back to / (see completeSignIn).
   * Google shows its permission screen when something isn't granted yet. `stay` shows it regardless, for the refresh token
   * that comes with it: only when the user asks, as the Google Workspace Marketplace allows no second one after installing.
   * Otherwise no refresh token is asked for, so nobody stays signed in without choosing to.
   * `quiet` never shows any screen: Google signs in for another hour, or answers that it can't without one.
   */
  async signIn(stay = false, quiet = false): Promise<never> {
    const server = stay && !sessionStorage.getItem(this.NO_SERVER_KEY) && (await this.server.check());
    const pending: PendingSignIn = { state: randomText(16), verifier: randomText(32), quiet, stay };
    sessionStorage.setItem(this.PENDING_KEY, JSON.stringify(pending));
    const hint = localStorage.getItem(GoogleAuthService.LOGIN_HINT_KEY);
    const params = new URLSearchParams({
      client_id: this.utilService.googleClientId,
      redirect_uri: `${location.origin}/`,
      // Quietly, only what Yearly can't do without: one left unticked would need the screen. The rest comes with what's granted
      scope: quiet ? this.neededScopes.join(' ') : this.utilService.googleLoginScopes,
      state: pending.state,
      include_granted_scopes: 'true',
    });
    if (hint) params.set('login_hint', hint);
    if (quiet) params.set('prompt', 'none');
    else if (server) params.set('prompt', 'consent');
    else if (!hint) params.set('prompt', 'select_account');
    if (server) {
      const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
      params.set('response_type', 'code');
      params.set('access_type', 'offline');
      params.set('code_challenge', base64url(new Uint8Array(challenge)));
      params.set('code_challenge_method', 'S256');
    } else {
      params.set('response_type', 'token');
    }
    this.leaving.next();
    location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
    return new Promise<never>(() => {}); // The page is leaving
  }

  private get neededScopes() {
    return this.utilService.googleLoginScopes.split(' ').filter((scope) => scope.includes('/auth/calendar'));
  }

  /** Finishes a sign-in that Google redirected back from; runs before the first page is chosen (app.config.ts) */
  async completeSignIn(): Promise<void> {
    const query = new URLSearchParams(location.search);
    const fragment = new URLSearchParams(location.hash.slice(1));
    const answer = query.has('state') ? query : fragment.has('state') ? fragment : null;
    if (answer == null) return this.resumeHourLong();
    let pending: PendingSignIn | null = null;
    try {
      pending = JSON.parse(sessionStorage.getItem(this.PENDING_KEY) ?? 'null');
    } catch {
      // Treated as not started here
    }
    sessionStorage.removeItem(this.PENDING_KEY);
    // The code or token mustn't stay in the address bar or the history
    history.replaceState(null, '', location.pathname);
    // Only a sign-in this tab started counts, so another site can't sign the user in to an account of its choosing
    if (pending == null || answer.get('state') !== pending.state) return;

    try {
      const error = answer.get('error');
      if (error && pending.quiet) throw 'Your sign-in ran out. Continue with Google to carry on.';
      if (error) throw error === 'access_denied' ? 'Sign-in was cancelled.' : `Google refused the sign-in (${error}).`;
      // Google lets people leave permissions unticked; without the calendar ones Yearly would open on an empty year
      const granted = answer.get('scope')?.split(' ');
      if (granted && !this.neededScopes.every((scope) => granted.includes(scope)))
        throw 'Yearly needs your Google Calendar to show your year. Continue with Google again, and tick the calendar boxes when Google asks.';
      const code = answer.get('code');
      if (code == null) {
        this.saveToken(answer.get('access_token') ?? '', Number(answer.get('expires_in')));
        // Asked to stay while the server was down: offered again once it answers
        const canStay = this.utilService.serverAddress && !sessionStorage.getItem(this.NO_SERVER_KEY);
        if (this.session == null && canStay && !pending.quiet) this.setHourLong(pending.stay ? 'ask' : 'later');
      } else {
        const response = await fetch(`${this.utilService.serverAddress}/auth/token${this.statistics.query}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, redirectUri: `${location.origin}/`, codeVerifier: pending.verifier }),
          signal: AbortSignal.timeout(15_000), // The first page waits for this
        });
        if (response.status === 503) {
          // The server isn't set up to keep sign-ins: ask Google again, for an hour-long one
          sessionStorage.setItem(this.NO_SERVER_KEY, '1');
          await this.signIn(pending.stay);
        }
        if (!response.ok) throw `The Yearly server couldn't finish the sign-in (${response.status}). Try again.`;
        const { session, accessToken, expiresIn } = await response.json();
        if (session) {
          this.statistics.counted();
          this.saveSession(session);
        } else if (this.session == null && !this.hourLong()) this.setHourLong('ask');
        this.saveToken(accessToken, expiresIn);
      }
      this.isLoggedIn = true;
      this.justSignedIn = true;
    } catch (e) {
      // The server went down on the way: Google can still sign in for an hour
      if (typeof e !== 'string' && navigator.onLine && !(await this.server.check())) await this.signIn(pending.stay);
      this.signInError = typeof e === 'string' ? e : "Couldn't reach the Yearly server to finish the sign-in. Try again.";
    }
  }

  /** An hour-long sign-in that ran out, opened again while the server is down or has no session for it */
  private async resumeHourLong(): Promise<void> {
    if (this.isLoggedIn || this.tokenDetails == null || !this.utilService.serverAddress || !navigator.onLine) return;
    if (this.hourLong() || !(await this.server.check())) await this.signInByItself();
  }

  /** Goes to Google without a click: once, and only before the page is used, as leaving it could lose an unsaved event */
  private async signInByItself(): Promise<void> {
    if (!this.expired || sessionStorage.getItem(this.AUTO_SIGN_IN_KEY) || navigator.userActivation?.hasBeenActive !== false) return;
    sessionStorage.setItem(this.AUTO_SIGN_IN_KEY, '1');
    await this.signIn(false, true);
  }

  /** A fresh access token: from the server session without asking, otherwise by signing in again */
  getAccessTokenAsync(): Promise<void> {
    this.pendingToken ??= this.renewToken().finally(() => (this.pendingToken = null));
    return this.pendingToken;
  }

  private async renewToken(): Promise<void> {
    if (this.session != null && !this.server.down()) {
      try {
        return await this.refresh();
      } catch (e) {
        // The server answers (or this device is offline): a passing problem
        if (e === 'Unauthorized' || (await this.server.check())) throw e;
      }
    }
    return this.signInAgain();
  }

  /** Nothing can renew the sign-in but Google's page: goes there, or asks the user to when the page is in use */
  private async signInAgain(): Promise<void> {
    this.stopSignInLoop();
    const canStay = this.session == null && this.hourLong() != null;
    if (this.session == null && !canStay && (!this.utilService.serverAddress || (await this.server.check()))) return this.signIn();
    if (navigator.onLine && !this.needsSignIn()) {
      await this.signInByItself();
      this.needsSignIn.set(true);
      this.server.hideNotice(false);
    }
    throw canStay && !this.server.down()
      ? 'Your sign-in ran out. Sign in again to carry on.'
      : "Your sign-in ran out, and the Yearly server can't be reached to renew it.";
  }

  /** Google refused a sign-in it has only just given (a missing permission, say): another one would be refused too, for ever */
  private stopSignInLoop() {
    if (this.justSignedIn && !this.expired) throw 'Unauthorized';
  }

  private async refresh(): Promise<void> {
    const response = await fetch(`${this.utilService.serverAddress}/auth/refresh${this.statistics.query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.session}` },
      // Woken from sleep, a dead connection can hang for good, and every request waits on this one renewal
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 503) {
      // Revoked at Google, unused for months, signed out on the server, or (503) the server no longer keeps sign-ins
      if (response.status === 503) sessionStorage.setItem(this.NO_SERVER_KEY, '1');
      this.saveSession(null);
      this.stopSignInLoop();
      if (response.status === 401) this.setHourLong('ask');
      return this.signInAgain();
    }
    if (!response.ok) throw `Couldn't renew the sign-in (${response.status}).`;
    this.statistics.counted();
    const { accessToken, expiresIn } = await response.json();
    this.saveToken(accessToken, expiresIn);
  }

  private saveToken(token: string, expiresInSeconds: number) {
    this.tokenDetails = { token, expiryDate: new Date(Date.now() + expiresInSeconds * 1000) };
    localStorage.setItem(GoogleAuthService.ACCESS_TOKEN_KEY, JSON.stringify(this.tokenDetails));
    sessionStorage.removeItem(this.AUTO_SIGN_IN_KEY);
    this.needsSignIn.set(false);
  }

  private saveSession(session: string | null) {
    this.session = session;
    if (session == null) localStorage.removeItem(GoogleAuthService.SESSION_KEY);
    else localStorage.setItem(GoogleAuthService.SESSION_KEY, session);
    this.setHourLong(null);
  }

  setHourLong(state: 'ask' | 'later' | null) {
    if (state) localStorage.setItem(GoogleAuthService.HOUR_LONG_KEY, state);
    else localStorage.removeItem(GoogleAuthService.HOUR_LONG_KEY);
    this.hourLong.set(state);
  }

  notNow() {
    this.setHourLong('later');
    // Said before the end was near, it doesn't cover the warning still to come
    if (this.endsAt()) this.warnedToken = this.tokenDetails?.token;
    this.endsAt.set(null);
  }

  /**
   * Warns shortly before an hour-long sign-in ends, and asks to sign in again once it has, before a change fails to save.
   * Called every so often rather than at a set time, as timers stand still while a computer sleeps.
   */
  checkHour() {
    if (!this.isLoggedIn) return;
    const stored = this.storedToken();
    if (stored && stored.token !== this.tokenDetails?.token) {
      // Another tab signed in again
      this.tokenDetails = stored;
      this.session = localStorage.getItem(GoogleAuthService.SESSION_KEY);
      this.hourLong.set(localStorage.getItem(GoogleAuthService.HOUR_LONG_KEY));
      this.needsSignIn.set(false);
    }
    if (!this.hourLong() || this.tokenDetails == null) return this.endsAt.set(null);
    const end = new Date(this.tokenDetails.expiryDate).getTime();
    const left = end - Date.now();
    this.endsAt.set(left > 0 && left <= WARN_MS && this.tokenDetails.token !== this.warnedToken ? end : null);
    if (left <= 0 && !this.needsSignIn()) this.getAccessTokenAsync().catch(() => {});
  }

  logOut(): void {
    // The server deletes the refresh token; keepalive lets it finish while the page moves on
    if (this.session)
      fetch(`${this.utilService.serverAddress}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.session}` },
        keepalive: true,
      }).catch(() => {});
    this.saveSession(null);
    this.tokenDetails = null;
    this.isLoggedIn = false;
    this.signInError = '';
    this.needsSignIn.set(false);
    localStorage.removeItem(GoogleAuthService.ACCESS_TOKEN_KEY);
    // A deliberate log out shows the account picker next time, to allow switching accounts
    localStorage.removeItem(GoogleAuthService.LOGIN_HINT_KEY);
    localStorage.removeItem(PINS_KEY);
    // The offline copies of the calendar, routes and maps (ngsw-config.json dataGroups) don't outlive the account either.
    // Entries are emptied rather than the caches deleted: the running worker keeps its open handles to them.
    globalThis.caches
      ?.keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.includes(':data:'))
            .map(async (name) => {
              const cache = await caches.open(name);
              await Promise.all((await cache.keys()).map((request) => cache.delete(request)));
            })
        )
      )
      .catch(() => {});
    navigator.clearAppBadge?.().catch(() => {});
  }

  /** Asks Google with the access token; when Google says it's no longer good, gets a new one and asks once more */
  async makeRequest<T>(url: string, method: HTTPRequestType, body: unknown = null, reAuthorise = true): Promise<T> {
    // Renewed ahead of time rather than after Google's 401; offline the old token goes, and the cached copy answers
    if (this.session && this.expired && navigator.onLine) await this.getAccessTokenAsync().catch(() => {});
    const send = () => this.httpService.request<T>(method, url, { Authorization: `Bearer ${this.tokenDetails?.token}` }, body);
    try {
      return await send();
    } catch (error) {
      if (error !== 'Unauthorized' || !reAuthorise) throw error;
      await this.getAccessTokenAsync();
      return send();
    }
  }
}
