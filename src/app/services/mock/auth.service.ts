import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MockAuthService {
  isLoggedIn?: boolean = true;
  signInError = '';
  readonly needsSignIn = signal(false);

  constructor() {}

  async completeSignIn(): Promise<void> {}

  async signIn(): Promise<void> {}

  loginWithGoogle(): void {}

  logOut(): void {}
}
