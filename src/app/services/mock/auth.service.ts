import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MockAuthService {
  isLoggedIn?: boolean = true;
  signInError = '';
  readonly needsSignIn = signal(false);

  async completeSignIn(): Promise<void> {}

  async signIn(): Promise<void> {}

  logOut(): void {}
}
