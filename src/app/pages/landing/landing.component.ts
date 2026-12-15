import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { AuthService } from '../../services/api/auth.service';
import { Router } from '@angular/router';
import { UtilService } from '../../services/util.service';

@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './landing.component.css',
})
export class LandingComponent {
  constructor(
    public authService: AuthService,
    public utilService: UtilService,
    @Inject(Router) private router: Router
  ) {}

  async login() {
    await this.authService.getAccessTokenAsync();
    this.router.navigate(['/home']);
  }
}
