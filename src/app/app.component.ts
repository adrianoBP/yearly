import { DatePipe } from '@angular/common';
import { Component, HostListener, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';
import { AuthService } from './services/api/auth.service';
import { GoogleAuthService } from './services/google/auth.service';
import { ServerService } from './services/server.service';
import { StatisticsService } from './services/statistics.service';
import { WindowsService } from './windows/windows.service';

/** Soon after a deploy, yet light on Firebase's free 10 GB a month: each check is about 3 KB */
const UPDATE_CHECK_MS = 2 * 60_000;
const SIGN_IN_CHECK_MS = 30_000;

@Component({
  selector: 'app-root',
  imports: [DatePipe, RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  auth = inject(AuthService);
  server = inject(ServerService);
  retrying = signal(false);
  /** A new version is downloaded, and a reload starts using it */
  updateReady = signal(false);

  async retryServer() {
    this.retrying.set(true);
    await this.server.check();
    this.retrying.set(false);
  }

  /** A ripple spreads from where any button is pressed (styles in styles.css) */
  @HostListener('document:pointerdown', ['$event'])
  ripple(event: PointerEvent) {
    const target = (event.target as Element)?.closest?.<HTMLElement>('.btn, .icon-btn, .chip, .ext-link, .menu button');
    if (target == null || target.matches(':disabled')) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2;
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.cssText = `width:${size}px;height:${size}px;left:${event.clientX - rect.left - size / 2}px;top:${event.clientY - rect.top - size / 2}px`;
    ripple.addEventListener('animationend', () => ripple.remove());
    target.appendChild(ripple);
  }

  /** Height of the on-screen keyboard as --keyboard, for bottom sheets (window-container.component.css).
   *  Android resizes the page for the keyboard (viewport meta interactive-widget), so it stays 0 there; iOS doesn't. */
  private trackKeyboard() {
    const viewport = window.visualViewport;
    if (viewport == null) return;
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const keyboard = Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));
      document.documentElement.style.setProperty('--keyboard', `${keyboard}px`);
    };
    viewport.addEventListener('scroll', update);
    viewport.addEventListener('resize', () => {
      update();
      // Keyboard opened: once the sheet has moved up (its transition is 0.25s), bring the focused field back into view.
      // Only on resize, never on scroll, so it can't fight the user scrolling.
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => document.activeElement?.closest('[role="dialog"]') &&
        document.activeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 260);
    });
  }

  reload() {
    document.location.reload();
  }

  /** Logged out in another tab: this one would keep showing the calendar, with a token that works for up to an hour */
  @HostListener('window:storage', ['$event'])
  loggedOutElsewhere(event: StorageEvent) {
    if (event.key === GoogleAuthService.ACCESS_TOKEN_KEY && event.newValue === null) this.reload();
  }

  /** Looks for a new deploy while the app is on screen, and whenever it's back there: phones keep it in the background */
  @HostListener('document:visibilitychange')
  checkForUpdate() {
    if (document.visibilityState === 'visible' && this.swUpdate.isEnabled) this.swUpdate.checkForUpdate().catch(() => {});
  }

  constructor(private swUpdate: SwUpdate, public windowsService: WindowsService, public statistics: StatisticsService) {
    this.trackKeyboard();
    this.server.start();
    swUpdate.versionUpdates.pipe(filter((e) => e.type === 'VERSION_READY')).subscribe(() => this.updateReady.set(true));
    setInterval(() => this.checkForUpdate(), UPDATE_CHECK_MS);
    setInterval(() => this.auth.checkHour(), SIGN_IN_CHECK_MS);
  }
}
