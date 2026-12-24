import { Component, computed, effect, inject, signal } from '@angular/core';
import * as lucide from 'lucide';
import moment from 'moment';
import { isAllDay } from '../src/app/features/all-day';
import { Pin, countdown } from '../src/app/features/countdowns';
import { Event } from '../src/app/interfaces/event.interface';
import { CalendarService } from '../src/app/services/api/calendar.service';
import { CountdownsService } from '../src/app/services/countdowns.service';
import { GoogleAuthService } from '../src/app/services/google/auth.service';
import { SettingsService } from '../src/app/services/settings.service';
import { UtilService, isTask } from '../src/app/services/util.service';
import { IconComponent } from '../src/app/shared/icon/icon.component';
import { EventFormComponent } from './event-form.component';

const YEARLY = 'https://yearly.adrianobp.dev/';

@Component({
  selector: 'app-root',
  imports: [EventFormComponent, IconComponent],
  templateUrl: './popup.component.html',
  styleUrl: './popup.component.css',
})
export class PopupComponent {
  private calendar = inject(CalendarService);
  private settings = inject(SettingsService);
  yearly = YEARLY;
  countdowns = inject(CountdownsService);
  auth = inject(GoogleAuthService);
  sample = inject(UtilService).mockData;
  logOutIcon = lucide.LogOut;
  loadingIcon = lucide.LoaderCircle;
  pinIcon = lucide.Pin;
  closeIcon = lucide.X;
  addIcon = lucide.CalendarPlus;
  searchIcon = lucide.Search;

  /** What the event form is filled in from; null shows the countdowns */
  text = signal<string | null>(null);
  /** The event just saved */
  added = signal<Event | null>(null);
  events = signal<Event[] | null>(null);
  error = signal('');
  filter = signal('');
  /** Whether the calendars are the ones chosen in Yearly (yearly-site.ts), rather than those ticked in Google Calendar */
  matched = signal(true);
  private loads = 0;
  /** What can still be pinned */
  shown = computed(() => {
    const words = this.filter().trim().toLowerCase();
    return this.events()?.filter((event) => !this.countdowns.isPinned(event.id) && (event.title ?? '').toLowerCase().includes(words));
  });

  constructor() {
    // Selected on a page (background.ts), or typed here before the popup closed: signing in closes it
    chrome.storage.session.get('text').then(({ text }) => text && this.text.set(text));
    // The toolbar button is drawn by background.ts, which can't read localStorage
    effect(() => void chrome.storage.local.set({ pins: this.countdowns.pins() }));
    if (this.auth.isLoggedIn) this.load();
    // Changed in Yearly just before opening this
    chrome.storage.onChanged.addListener((changes) => {
      if ('calendars' in changes && this.auth.isLoggedIn) this.load();
    });
  }

  /** What's to come in the next year, with the calendars and filters of Yearly's year view */
  async load() {
    const load = ++this.loads;
    this.error.set('');
    try {
      const { calendars: chosen } = await chrome.storage.local.get('calendars');
      this.matched.set(this.sample || !!chosen);
      if (chosen) this.settings.setSettings({ calendars: chosen });
      const calendars = await this.calendar.getCalendars();
      const { calendars: settings } = this.settings.addCalendars(calendars);
      const events = await this.calendar.getEventsIn(calendars, settings, new Date(), moment().add(1, 'year').toDate());
      if (load !== this.loads) return; // The choice changed meanwhile
      const hidden = new Set(settings.filter((c) => c.hideInYear).map((c) => c.id));
      // shortcut: a pinned event that moves in Google Calendar only catches up when the popup opens; load in background.ts to fix
      this.countdowns.refresh(events);
      this.events.set(
        events
          .filter((event) => event.startMoment.isAfter() && !isTask(event) && !hidden.has(event.calendarId))
          .sort((a, b) => a.startMoment.valueOf() - b.startMoment.valueOf())
      );
    } catch (e) {
      if (load !== this.loads) return;
      console.error(e);
      this.error.set("Couldn't load your calendar. Check your connection and try again.");
    }
  }

  /** The app's countdown, in two parts: "16" + "days to go", or only "Tomorrow", "3h 20m" or "Now" */
  left(pin: Pin): { big: string; small: string } {
    const text = countdown(pin).replace(/^in /, '');
    const days = text.match(/^(\d+) days$/);
    return days ? { big: days[1], small: 'days to go' } : { big: text.charAt(0).toUpperCase() + text.slice(1), small: '' };
  }

  pinDate(pin: Pin) {
    return moment(pin.start).format('dddd D MMMM YYYY');
  }

  /** Yearly, open on that day (src/app/linked-day.ts) */
  dayLink(event: Event) {
    return `${YEARLY}#day=${event.startMoment.format('YYYY-MM-DD')}`;
  }

  when(event: Event) {
    return event.startMoment.format(isAllDay(event) ? 'ddd D MMM YYYY' : 'ddd D MMM YYYY, HH:mm');
  }

  fillIn(text: string) {
    if (!text.trim()) return;
    chrome.storage.session.set({ text });
    this.added.set(null);
    this.text.set(text);
  }

  /** Back from the form, with the event if it was saved */
  closeForm(event: Event | null) {
    chrome.storage.session.remove('text');
    this.text.set(null);
    this.added.set(event);
    if (event) this.load();
    setTimeout(() => document.getElementById('type-it')?.focus());
  }

  signIn() {
    this.auth.signIn().catch((e) => this.error.set(e));
  }

  async logOut() {
    this.auth.logOut();
    localStorage.removeItem('settings');
    await Promise.all([chrome.storage.local.remove(['pins', 'calendars']), chrome.storage.session.remove('text')]);
    location.reload();
  }
}
