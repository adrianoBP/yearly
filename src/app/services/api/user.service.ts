import { Injectable, Injector, signal } from '@angular/core';
import { UtilService } from '../util.service';
import { MockUserService } from '../mock/user.service';
import { GoogleUserService } from '../google/user.service';

export interface User {
  email: string;
}

@Injectable()
export class UserService {
  constructor(private injector: Injector, private utilService: UtilService) {
    this.userService = utilService.mockData
      ? this.injector.get(MockUserService)
      : this.injector.get(GoogleUserService);
    // Loaded by AuthService once signed in: asking while signed out would start a sign-in by itself
  }

  private userService: GoogleUserService | MockUserService;

  // A signal behind a plain property, so OnPush templates showing it redraw once it loads
  private email = signal('');
  get emailAddress() {
    return this.email();
  }
  set emailAddress(value: string) {
    this.email.set(value);
  }

  async loadUserInfo(): Promise<void> {
    const user = await this.userService.getUserInfo();
    this.emailAddress = user!.email;
  }
}
