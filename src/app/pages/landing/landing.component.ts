import { Component, Inject, effect } from '@angular/core';
import { AuthService } from '../../services/api/auth.service';
import { Router } from '@angular/router';
import { StatisticsService } from '../../services/statistics.service';
import { UtilService } from '../../services/util.service';

@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css',
})
export class LandingComponent {
  constructor(
    public authService: AuthService,
    public utilService: UtilService,
    public statistics: StatisticsService,
    @Inject(Router) private router: Router
  ) {
    // Right away, or once the visitor allows it
    effect(() => statistics.answer() === 'yes' && statistics.count('visit'));
  }

  async login() {
    await this.authService.getAccessTokenAsync();
    this.router.navigate(['/home']);
  }
}
