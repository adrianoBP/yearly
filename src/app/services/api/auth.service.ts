import { Injectable, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { GoogleAuthService } from '../google/auth.service';
import { MockAuthService } from '../mock/auth.service';
import { SettingsService } from '../settings.service';
import { SyncService } from '../sync.service';
import { UserService } from './user.service';
import { UtilService } from '../util.service';

@Injectable()
export class AuthService {
  constructor(
    private injector: Injector,
    private userService: UserService,
    private router: Router
  ) {
    this.authService = this.injector.get(UtilService).mockData
      ? this.injector.get(MockAuthService)
      : this.injector.get(GoogleAuthService);
  }

  private authService: GoogleAuthService | MockAuthService;

  get isLoggedIn(): boolean {
    return this.authService.isLoggedIn || false;
  }

  get signInError(): string {
    return this.authService.signInError;
  }

  /** The sign-in ran out and the server isn't there to renew it */
  get needsSignIn(): boolean {
    return this.authService.needsSignIn();
  }

  /** Finishes a sign-in coming back from Google, then loads the account; runs before the first page (app.config.ts) */
  async init(): Promise<void> {
    await this.authService.completeSignIn();
    if (this.isLoggedIn) this.userService.loadUserInfo().catch(console.warn);
  }

  /** Leaves for Google's sign-in page, which comes back to init */
  async signIn(): Promise<void> {
    await this.authService.signIn();
  }

  logOut(): void {
    this.userService.emailAddress = '';
    this.authService.logOut();
    // The next person to sign in on this browser may be someone else
    this.injector.get(SyncService).forget();
    const settings = this.injector.get(SettingsService);
    settings.setSettings({ ...settings.getSettings(), homeAddress: undefined });
    this.router.navigate(['/']);
  }
}
