import { Injectable } from '@angular/core';
import { GoogleAuthService } from './auth.service';
import { User } from '../api/user.service';

@Injectable({ providedIn: 'root' })
export class GoogleUserService {
  constructor(private googleAuthService: GoogleAuthService) {}


  async getUserInfo(): Promise<User> {
    // The main calendar's id is the account's email. Google's userinfo needs a permission Yearly doesn't ask for
    const url = 'https://www.googleapis.com/calendar/v3/calendars/primary';
    const { id: email } = await this.googleAuthService.makeRequest<{ id: string }>(url, 'get');
    localStorage.setItem(GoogleAuthService.LOGIN_HINT_KEY, email);
    return { email };
  }
}
