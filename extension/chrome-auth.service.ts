import { Injectable, inject } from '@angular/core';
import { HTTPRequestType, HttpService } from '../src/app/services/api/http.service';
import { GoogleAuthService } from '../src/app/services/google/auth.service';

const SIGNED_IN = GoogleAuthService.ACCESS_TOKEN_KEY;

/** Google sign-in through Chrome, which keeps and renews the token itself: no redirect, no Yearly server */
@Injectable()
export class ChromeAuthService extends GoogleAuthService {
  private http = inject(HttpService);
  /** Chrome keeps its permission after logging out, so whether the user is signed in here is kept apart */
  override isLoggedIn?: boolean = localStorage.getItem(SIGNED_IN) != null;

  override async signIn(): Promise<never> {
    // Before asking: Google's window closes the popup, which then opens signed in the next time
    localStorage.setItem(SIGNED_IN, 'chrome');
    try {
      await chrome.identity.getAuthToken({ interactive: true });
    } catch (e) {
      localStorage.removeItem(SIGNED_IN);
      throw `Sign-in didn't finish: ${(e as Error).message}`;
    }
    location.reload();
    return new Promise<never>(() => {}); // The page is reloading
  }

  private async chromeToken(): Promise<string> {
    try {
      const { token } = await chrome.identity.getAuthToken({ interactive: false });
      if (token) return token;
    } catch (e) {
      if (!navigator.onLine) throw e;
      console.warn('Chrome has no Google sign-in for this extension', e);
    }
    this.needsSignIn.set(true);
    throw 'Your sign-in ran out. Sign in again to carry on.';
  }

  override async makeRequest<T>(url: string, method: HTTPRequestType, body: unknown = null): Promise<T> {
    const send = (token: string) => this.http.request<T>(method, url, { Authorization: `Bearer ${token}` }, body);
    const token = await this.chromeToken();
    try {
      return await send(token);
    } catch (error) {
      if (error !== 'Unauthorized') throw error;
      await chrome.identity.removeCachedAuthToken({ token });
      return send(await this.chromeToken());
    }
  }

  override logOut(): void {
    super.logOut();
    chrome.identity.clearAllCachedAuthTokens().catch(console.warn);
  }
}
