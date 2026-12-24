import { Component, effect } from '@angular/core';
import { AuthService } from '../../services/api/auth.service';
import { Router } from '@angular/router';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import { StatisticsService } from '../../services/statistics.service';
import { UtilService } from '../../services/util.service';

@Component({
  selector: 'app-landing',
  imports: [IconComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css',
})
export class LandingComponent {
  sponsorIcon = lucide.Heart;
  tipIcon = lucide.Coffee;
  stayIcon = lucide.KeyRound;
  infoIcon = lucide.Info;

  constructor(
    public authService: AuthService,
    public utilService: UtilService,
    public statistics: StatisticsService,
    private router: Router
  ) {
    // Right away, or once the visitor allows it
    effect(() => statistics.answer() === 'yes' && statistics.count('visit'));
  }

  /** Under its button; the button's popovertarget then shows it */
  placeInfo(event: MouseEvent, info: HTMLElement) {
    info.style.top = `${(event.currentTarget as HTMLElement).getBoundingClientRect().bottom + scrollY + 6}px`;
  }

  async login(stay = false) {
    if (!this.authService.isLoggedIn) await this.authService.signIn(stay);
    this.router.navigate(['/home']);
  }
}
