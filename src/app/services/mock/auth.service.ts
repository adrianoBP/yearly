import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class MockAuthService {
  isLoggedIn?: boolean = true;
  signInError = '';
  readonly needsSignIn = signal(false);
  readonly leaving = new Subject<void>();
  readonly hourLong = signal<string | null>(null);
  readonly endsAt = signal<number | null>(null);

  async completeSignIn(): Promise<void> {}

  async signIn(): Promise<void> {}

  setHourLong(): void {}

  notNow(): void {}

  checkHour(): void {}

  logOut(): void {}
}
