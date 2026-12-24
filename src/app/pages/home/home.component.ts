import { ApplicationRef, ChangeDetectorRef, Component, HostListener, NgZone, ViewChild, effect, inject, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import moment from 'moment';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import { LONG_PRESS_MS, SwipeDirective } from '../../shared/swipe/swipe.directive';
import { Day, Month } from '../../interfaces/month.interface';
import { DayHover, MonthComponent } from './month/month.component';
import { GoogleCalendar } from '../../services/google/calendar.service';
import { Event, EventDisplayDetails } from '../../interfaces/event.interface';
import { CalendarService } from '../../services/api/calendar.service';
import { Settings, SettingsService } from '../../services/settings.service';
import { WindowContainerComponent } from '../../windows/window-container/window-container.component';
import { WindowsService } from '../../windows/windows.service';
import { EventsListParameters } from '../../windows/events-list/events-list.component';
import { EditEventParameters } from '../../windows/event-edit/event-edit.component';
import { takeUnsavedEvent } from '../../windows/event-edit/unsaved-event';
import { UtilService, canEditEvent, isTask, isWritableCalendar } from '../../services/util.service';
import { AuthService } from '../../services/api/auth.service';
import { UserService } from '../../services/api/user.service';
import { bucketEventsByDay, dayKey } from './events-by-day';
import { withViewTransition } from '../../view-transition';
import { pushBackStep } from '../../back-steps';
import { takeLinkedDay } from '../../linked-day';
import { DatePickerComponent } from '../../shared/date-picker/date-picker.component';
import { SyncService } from '../../services/sync.service';
import { FeaturesService } from '../../services/features.service';
import { ServerService } from '../../services/server.service';
import { StatisticsService } from '../../services/statistics.service';
import { YearReviewParameters } from '../../windows/year-review/year-review.component';
import { SearchCommand, SearchComponent } from './search/search.component';
import { CountdownsService } from '../../services/countdowns.service';
import { isAllDay } from '../../features/all-day';
import { Pin, countdown } from '../../features/countdowns';
import { NotificationsService } from '../../services/notifications.service';
import { WeatherService } from '../../services/weather.service';

const TEMP_EVENT_ID = 'temp-id';
// Per browser tab: a reload (or coming back from settings) keeps the year, a new tab starts at today
const YEAR_KEY = 'yearly.year';

function savedYear(): number | null {
  const year = Number(sessionStorage.getItem(YEAR_KEY));
  return Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : null;
}

@Component({
  selector: 'app-home',
  imports: [IconComponent, SwipeDirective, RouterLink, MonthComponent, WindowContainerComponent, DatePickerComponent, SearchComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {
  chevronLeftIcon = lucide.ChevronLeft;
  chevronRightIcon = lucide.ChevronRight;
  cogIcon = lucide.Settings;
  exitIcon = lucide.LogOut;
  addEventIcon = lucide.CalendarPlus;
  leaveIcon = lucide.TreePalm;
  reviewIcon = lucide.ChartColumn;
  mapIcon = lucide.MapPin;
  typeIcon = lucide.Keyboard;
  moreIcon = lucide.Ellipsis;
  sponsorIcon = lucide.Heart;
  tipIcon = lucide.Coffee;
  helpIcon = lucide.CircleQuestionMark;
  searchIcon = lucide.Search;
  closeIcon = lucide.X;
  todayIcon = lucide.CalendarDays;
  warningIcon = lucide.TriangleAlert;

  /** What the warning icon says, and the notice it opens again (app.component.html); null when all is well */
  get warning(): { label: string; text: string; show: () => void } | null {
    if (this.server.down()) {
      const text = "Yearly's server can't be reached";
      return this.server.noticeHidden() ? { label: 'Server not reachable', text, show: () => this.server.hideNotice(false) } : null;
    }
    if (this.authService.hourLong !== 'later' || this.authService.needsSignIn) return null;
    return {
      label: 'Some features are off',
      text: 'Some features are off until you stay signed in: notifications, and football matches in crowd alerts',
      show: () => this.authService.offerToStay(),
    };
  }

  isLoading = true;
  /** The calendars or the year on screen couldn't be loaded, so what's shown is saved events, or none */
  private loadFailed = false;
  server = inject(ServerService);
  private appRef = inject(ApplicationRef);

  settings: Settings = {
    calendars: [],
  };

  currentYear = new Date().getFullYear();
  /** From a link (linked-day.ts): its panel opens once the year has loaded */
  private linkedDay = takeLinkedDay();
  year: number = this.linkedDay?.getFullYear() ?? savedYear() ?? this.currentYear;
  months: Month[] = [];

  /** Raw events of the displayed year; eventsByDay is derived from it */
  private events: Event[] = [];
  // shortcut: lives as long as this page, so returning from settings refetches; fine while settings can change what is shown
  private yearCache = new Map<number, Event[]>();
  /** What the year grid draws: tasks are left out */
  eventsByDay = new Map<string, Event[]>();
  /** Every event, tasks included, for the day panel */
  private allEventsByDay = new Map<string, Event[]>();

  calendars: GoogleCalendar[] = [];

  newEventStart: Date | null = null;

  /** Hover preview of a day's events (pointer devices only) */
  preview: { day: Day; events: Event[]; left: number; top: number; above: boolean } | null = null;
  private previewTimer?: number;
  private readonly canHover = matchMedia('(hover: hover)').matches;

  constructor(
    public authService: AuthService,
    public calendarService: CalendarService,
    private settingsService: SettingsService,
    public windowsService: WindowsService,
    public utilService: UtilService,
    private userService: UserService,
    private ngZone: NgZone,
    private cdr: ChangeDetectorRef,
    private sync: SyncService,
    public features: FeaturesService,
    public countdowns: CountdownsService,
    private router: Router,
    private notifications: NotificationsService,
    private weatherService: WeatherService,
    private statistics: StatisticsService
  ) {
    this.buildMonths();
    // The Yearly server is back, and with it the sign-in: load what couldn't be
    effect(() => {
      if (!this.server.down() && this.loadFailed) untracked(() => this.load());
    });
  }

  async ngOnInit() {
    this.sync.start();
    this.settings = this.settingsService.getSettings();
    this.countdowns.reload();

    const live = this.calendarService.getCalendars();
    live.catch(() => {}); // Handled by load
    // Last visit's copy (service worker cache) while Google answers; loadEventsIntoCalendars then refreshes it
    const cached = await this.calendarService.getCachedCalendars();
    if (cached) {
      const year = this.year;
      this.calendars = cached;
      const events = await this.fetchYear(year, true);
      if (events.length && year === this.year) this.setEvents(events);
    }

    await this.load(live);
  }

  /** The calendars, then the year's events; a failure keeps what's on screen, and refreshing tries again */
  private async load(calendars = this.calendarService.getCalendars()) {
    this.loadFailed = false;
    this.isLoading = true;
    try {
      this.calendars = await calendars;
      this.settings = this.settingsService.addCalendars(this.calendars);
    } catch (e) {
      console.error(e);
      this.loadFailed = true;
      this.isLoading = false;
      this.cdr.markForCheck();
      return;
    }
    await this.loadEventsIntoCalendars();
    await this.reopenUnsaved();
    this.openLinkedDay();
  }

  private openLinkedDay() {
    const day = this.linkedDay;
    this.linkedDay = null;
    // The user may have moved on while the year loaded
    if (!day || day.getFullYear() !== this.year || this.windowsService.anyWindowOpen()) return;
    this.jumpTo(moment(day).format('YYYY-MM-DD'));
    this.openDay(day, 'right');
  }

  /** An event that was being typed when the sign-in ran out */
  private async reopenUnsaved() {
    const unsaved = takeUnsavedEvent(this.calendars.find((c) => c.primary)?.id);
    if (!unsaved) return;
    const { event, original, isNewEvent } = unsaved;
    await this.jumpTo(original.startMoment.format('YYYY-MM-DD'));
    if (isNewEvent) this.openNewEvent(event, 'right', { original });
    else this.openEditor(event, original);
  }

  onDayHover(hover: DayHover | null) {
    clearTimeout(this.previewTimer);
    if (this.drag) return;
    this.focusEventLines(this.canHover && !this.calendarService.isAddingEvent ? hover?.events ?? [] : []);
    if (!this.canHover || this.calendarService.isAddingEvent || this.windowsService.anyWindowOpen()) {
      this.preview = null;
      return;
    }
    if (!hover) {
      // Stays a moment, so that moving to another day glides the same preview there instead of opening a new one
      this.previewTimer = window.setTimeout(() => {
        this.preview = null;
        this.cdr.markForCheck();
      }, 100);
      return;
    }
    const rect = hover.element.getBoundingClientRect();
    const width = 256; // matches .preview width in CSS
    const estimatedHeight = 52 + Math.min(hover.events.length, 5) * 30;
    const above = rect.bottom + 8 + estimatedHeight > innerHeight;
    this.preview = {
      day: hover.day,
      events: [...hover.events].sort((a, b) => a.startMoment.valueOf() - b.startMoment.valueOf()),
      // Whole pixels: text blurs between them
      left: Math.round(Math.min(Math.max(rect.left + rect.width / 2 - width / 2, 8), innerWidth - width - 8)),
      top: Math.round(above ? rect.top - 8 : rect.bottom + 8),
      above,
    };
  }

  private focusedLines: Element[] = [];

  /** Keeps every day's line of these events at full strength while the other lines fade (.lines-focus),
   *  so a multi-day event stands out as a whole.
   *  Done on the DOM: re-rendering ~365 day cells on every hover would be wasteful. */
  private focusEventLines(events: Event[]) {
    this.focusedLines.forEach((line) => line.classList.remove('focus'));
    this.focusedLines = events.flatMap((event) =>
      Array.from(document.querySelectorAll(`.line[data-event="${CSS.escape(event.id)}"]`))
    );
    this.focusedLines.forEach((line) => line.classList.add('focus'));
    document.body.classList.toggle('lines-focus', this.focusedLines.length > 0);
  }

  /** Shows the year of `value` (YYYY-MM-DD), then pulses and focuses that day */
  jumpTo(value: string): Promise<void> {
    const date = moment(value, 'YYYY-MM-DD', true);
    if (!date.isValid()) return Promise.resolve();

    const highlight = () => {
      const day = document.getElementById(`day-${date.date()}-${date.month()}-${date.year()}`);
      day?.scrollIntoView({ block: 'center', behavior: 'smooth' }); // phones scroll; no-op when it all fits
      day?.focus({ preventScroll: true });
      day?.animate(
        [
          { boxShadow: '0 0 0 0 rgb(37 99 235 / 0.55)' },
          { boxShadow: '0 0 0 8px rgb(37 99 235 / 0)' },
        ],
        { duration: 800, iterations: 3, easing: 'ease-out' }
      );
    };

    if (date.year() !== this.year) return this.changeYear(date.year()).then(highlight);
    highlight();
    return Promise.resolve();
  }

  previewTime(event: Event): string {
    const time = (m: moment.Moment) => m.format('HH:mm');
    if (isAllDay(event) || (!event.isFirstDay && !event.isLastDay)) return 'All day';
    if (event.isFirstDay && event.isLastDay) return `${time(event.startMoment)} – ${time(event.endMoment)}`;
    return event.isFirstDay ? `From ${time(event.startMoment)}` : `Until ${time(event.endMoment)}`;
  }

  ngAfterViewInit() {
    // Phones scroll through the months: start at today
    if (matchMedia('(max-width: 768px), (max-height: 500px)').matches)
      document.querySelector('app-day .today')?.scrollIntoView({ block: 'center' });

    // Scrolls come from whichever element scrolls, so listen in the capture phase; outside Angular so scrolling doesn't re-render
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => this.checkToday());
    };
    this.ngZone.runOutsideAngular(() => {
      addEventListener('scroll', onScroll, { capture: true, passive: true });
      addEventListener('resize', onScroll);
    });
    this.stopWatchingToday = () => {
      removeEventListener('scroll', onScroll, { capture: true });
      removeEventListener('resize', onScroll);
    };
    this.checkToday();

    // Events that end drop off the badge, and countdowns for later today tick down by the minute.
    // Outside Angular, so only the countdowns redraw.
    this.ngZone.runOutsideAngular(
      () =>
        (this.badgeTimer = window.setInterval(() => {
          this.checkNewDay();
          this.refreshQuietly(5 * 60_000);
          this.updateBadge();
          if (this.countdowns.active().length) this.cdr.detectChanges();
        }, 60_000))
    );
  }

  private badgeTimer = 0;

  ngOnDestroy() {
    clearTimeout(this.notifyTimer);
    clearTimeout(this.previewTimer);
    clearInterval(this.badgeTimer);
    this.stopWatchingToday?.();
  }

  /** Whether today's square is on screen (below the top bar); the Today button turns on when it isn't */
  todayInView = true;
  private stopWatchingToday?: () => void;

  goToToday() {
    this.jumpTo(moment().format('YYYY-MM-DD'));
  }

  private checkToday() {
    const rect = document.querySelector('app-day .today')?.getBoundingClientRect();
    const top = document.querySelector('app-home .topbar')?.getBoundingClientRect().bottom ?? 0;
    const inView = rect != null && rect.bottom > top && rect.top < innerHeight;
    if (inView !== this.todayInView)
      this.ngZone.run(() => {
        this.todayInView = inView;
        this.cdr.markForCheck();
      });
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: globalThis.Event) {
    // Escape in a dropdown, date picker or search only closes that
    if ((event.target as Element)?.closest?.('select, [popover], dialog')) return;
    // TODO: settings #6
    this.windowsService.backAllWindows();
  }

  /** The day the grid was built for */
  private builtFor = '';

  /** Left open past midnight (or woken from sleep days later): move the today marker and refresh the events */
  @HostListener('document:visibilitychange')
  checkNewDay() {
    if (document.visibilityState !== 'visible' || moment().format('YYYY-MM-DD') === this.builtFor) return;
    this.ngZone.run(() => {
      this.currentYear = new Date().getFullYear();
      this.buildMonths();
      this.loadEventsIntoCalendars();
      this.cdr.markForCheck();
    });
    requestAnimationFrame(() => this.checkToday());
  }

  /** When the year on screen last came from Google */
  private fetchedAt = 0;

  // Focus too: a desktop window left open on another screen stays "visible", so clicking back into it fires no visibilitychange
  @HostListener('document:visibilitychange')
  @HostListener('window:focus')
  refreshOnReturn() {
    this.refreshQuietly(60_000);
  }

  /**
   * Picks up changes made on other devices once the year on screen is older than maxAge: no loader, and never
   * under an open window or a drag, where swapping the events could drop an unsaved edit
   */
  private refreshQuietly(maxAge: number) {
    const busy = () =>
      this.isLoading || this.drag || this.calendarService.isAddingEvent || this.windowsService.anyWindowOpen();
    if (document.visibilityState !== 'visible' || !this.online || busy() || Date.now() - this.fetchedAt < maxAge) return;
    if (this.loadFailed) {
      this.load();
      return;
    }
    const year = this.year;
    this.fetchedAt = Date.now();
    this.fetchYear(year)
      .then((events) => {
        if (year === this.year && !busy()) this.ngZone.run(() => this.setEvents(events));
      })
      .catch(() => {});
  }

  buildMonths() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    this.builtFor = moment(today).format('YYYY-MM-DD');
    const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
    const dayLabel = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });

    this.months = Array.from({ length: 12 }, (_, monthNumber) => {
      const days: Day[] = [];
      const date = new Date(this.year, monthNumber, 1);
      for (; date.getMonth() === monthNumber; date.setDate(date.getDate() + 1)) {
        const day = new Date(date);
        days.push({
          iso: moment(day).format('YYYY-MM-DD'),
          number: day.getDate(),
          weekDay: (day.getDay() + 6) % 7,
          date: day,
          key: dayKey(day),
          label: dayLabel.format(day),
          isToday: day.getTime() === today.getTime(),
          isPast: day < today,
        });
      }
      return {
        name: monthName.format(new Date(this.year, monthNumber, 1)),
        number: monthNumber,
        isCurrent: this.year === today.getFullYear() && monthNumber === today.getMonth(),
        days,
      };
    });
  }

  private setEvents(events: Event[]) {
    this.events = events;
    // Keep local edits when coming back to this year
    this.yearCache.set(this.year, events);
    // Tasks and calendars kept out of the year view still show in the day panel
    const hidden = new Set(this.settings.calendars.filter((c) => c.hideInYear).map((c) => c.id));
    this.eventsByDay = bucketEventsByDay(events.filter((e) => !isTask(e) && !hidden.has(e.calendarId)), this.year);
    this.allEventsByDay = bucketEventsByDay(events, this.year);
    if (!this.drag) this.countdowns.refresh(events);
    this.updateBadge();
    this.scheduleNotifications();
    // Called after awaits and from other windows' callbacks, which OnPush doesn't notice by itself
    this.cdr.markForCheck();
  }

  private notifyTimer = 0;

  /**
   * Once the calendar settles, sends this device's alerts for the next few days to the Yearly server,
   * and saves the weather of upcoming events so it can be shown offline
   */
  private scheduleNotifications() {
    const notify = this.notifications.state === 'on';
    const weather = this.features.isOn('weather');
    if (!notify && !weather) return;
    clearTimeout(this.notifyTimer);
    this.notifyTimer = window.setTimeout(() => {
      if (!this.yearCache.has(this.currentYear)) return;
      const events = [this.currentYear, this.currentYear + 1]
        .flatMap((year) => this.yearCache.get(year) ?? [])
        .filter((e) => e.id !== TEMP_EVENT_ID);
      if (notify) this.notifications.update(events);
      if (weather) this.weatherService.prefetch(events, this.settingsService.getSettings().weatherDaysAhead);
    }, 5000);
  }

  /** Notifications stop on this device too: the next person to sign in here may be someone else */
  async logOut() {
    if (
      !navigator.onLine &&
      !confirm("You're offline. If you log out, you'll need an internet connection to log back in, and the events saved on this device will be removed.\n\nLog out anyway?")
    )
      return;
    await this.notifications.disable();
    this.authService.logOut();
  }

  /** How many of today's events are still on or to come, on the installed app's icon */
  // shortcut: only updates while Yearly is open (every minute), so a closed app keeps its last count; a custom service worker could refresh it on push
  private updateBadge() {
    if (!('setAppBadge' in navigator)) return;
    if (!this.features.isOn('app-badge')) {
      navigator.clearAppBadge().catch(() => {});
      return;
    }
    const events = this.yearCache.get(this.currentYear);
    if (!events) return;
    const now = moment();
    const tonight = now.clone().endOf('day');
    const left = events.filter(
      (e) => e.id !== TEMP_EVENT_ID && e.eventType !== 'workingLocation' && !isTask(e) && e.endMoment.isAfter(now) && e.startMoment.isBefore(tonight)
    ).length;
    (left ? navigator.setAppBadge(left) : navigator.clearAppBadge()).catch(() => {});
  }

  addEventsToCalendar(events: Event[]) {
    this.setEvents([...this.events, ...events]);
  }

  removeEventsFromCalendar(eventsId: string[]): void {
    this.setEvents(this.events.filter((event) => !eventsId.includes(event.id)));
  }

  /** Every enabled calendar's events for a year, with the calendar's filters */
  private fetchYear(year: number, cacheOnly = false): Promise<Event[]> {
    const [start, end] = [new Date(year, 0, 1), new Date(year, 11, 31, 23, 59, 59)];
    return this.calendarService.getEventsIn(this.calendars, this.settings.calendars, start, end, cacheOnly);
  }

  /** Shows the year from cache straight away, then refreshes it and prefetches its neighbours */
  async loadEventsIntoCalendars() {
    const year = this.year;
    const known = this.yearCache.has(year);
    this.setEvents(this.yearCache.get(year) ?? []);
    this.isLoading = true;
    this.loadFailed = false;
    let landed = false;
    // Not loaded this session: the last visit's copy (service worker cache) until the live one lands
    if (!known)
      this.fetchYear(year, true).then((events) => {
        if (!landed && events.length && year === this.year) this.setEvents(events);
      });
    try {
      // No calendars: they couldn't be loaded, so an empty year would be wrong
      if (!this.calendars.length) throw 'No calendars loaded';
      const events = await this.fetchYear(year);
      landed = true;
      this.fetchedAt = Date.now();
      this.yearCache.set(year, events);
      if (year === this.year) this.setEvents(events);
    } catch (e) {
      console.error(e);
      if (year === this.year) this.loadFailed = true;
      return;
    } finally {
      if (year === this.year) this.isLoading = false;
      this.cdr.markForCheck();
    }

    for (const neighbour of [year - 1, year + 1]) {
      if (!this.yearCache.has(neighbour))
        this.fetchYear(neighbour)
          .then((events) => {
            if (this.yearCache.has(neighbour)) return;
            this.yearCache.set(neighbour, events);
            this.scheduleNotifications();
          })
          .catch(() => {}); // Fetched again when it's opened
    }
  }

  /** Tracked for the year's refresh, which offline keeps what's on screen */
  online = navigator.onLine;

  @HostListener('window:online')
  @HostListener('window:offline')
  onConnectionChange() {
    this.online = navigator.onLine;
  }

  /** Fetches the events again: the year on screen now, and its neighbours (used by search and the map) too */
  refresh() {
    // Offline a calendar missing from the service worker's copy would come back empty: keep what's shown
    if (this.isLoading || !this.online) return;
    for (const year of [...this.yearCache.keys()]) if (year !== this.year) this.yearCache.delete(year);
    this.load();
  }

  changeYear(newYear: number): Promise<void> {
    const direction = newYear > this.year ? 'next' : newYear < this.year ? 'prev' : '';
    return withViewTransition(
      this.appRef,
      () => {
        this.preview = null;
        // A picked start day survives the year change, so events can span years (the end is picked in the new year)
        this.year = newYear;
        sessionStorage.setItem(YEAR_KEY, String(newYear));
        this.buildMonths();
        this.loadEventsIntoCalendars();
        this.cdr.detectChanges();
      },
      direction
    ).then(() => this.checkToday());
  }

  toggleAddEvent() {
    this.setAddingEvent(!this.calendarService.isAddingEvent);
  }

  private endAddBackStep: (() => void) | null = null;

  private setAddingEvent(on: boolean) {
    this.calendarService.isAddingEvent = on;
    this.endAddBackStep?.();
    // The back gesture leaves add mode rather than the app
    this.endAddBackStep = on ? pushBackStep(() => ((this.endAddBackStep = null), this.setAddingEvent(false))) : null;
    if (!on) this.cancelNewEvent();
  }

  private cancelNewEvent() {
    this.newEventStart = null;
    this.removeEventsFromCalendar([TEMP_EVENT_ID]);
  }

  private tempEvent(start: Date, end: Date): EventDisplayDetails {
    const calendar = this.calendars.find((c) => c.primary) ?? this.calendars[0];
    return {
      id: TEMP_EVENT_ID,
      title: '',
      colour: calendar?.backgroundColor ?? '#2563eb',
      eventType: 'default',
      creator: { email: this.userService.emailAddress },
      calendarId: calendar?.id,
      startMoment: moment(start),
      endMoment: moment(end),
      canEdit: true,
    } as EventDisplayDetails;
  }

  onDayClickEvent({ date, mouseEvent }: { date: Date; mouseEvent: MouseEvent }) {
    if (performance.now() < this.ignoreDayClicksUntil) return;
    this.preview = null;
    // If user clicks on the left side of the screen, open the window on the right side and vice versa
    const side = mouseEvent.clientX < window.innerWidth / 2 ? 'right' : 'left';

    if (this.calendarService.isAddingEvent) {
      this.pickNewEventDay(date, side);
      return;
    }
    this.openDay(date, side);
  }

  /** The day's panel, listing its events; `replace` puts it in the top window's place */
  private openDay(date: Date, side: 'left' | 'right', replace = false) {
    const parameters: EventsListParameters = {
      events: this.allEventsByDay.get(dayKey(date)) ?? [],
      date,
      onEventUpdated: (updated) =>
        this.setEvents([...this.events.filter((event) => event.id !== updated.id), updated]),
      onEventDeleted: (deleted) => this.removeEventsFromCalendar([deleted.id]),
      // The panel can move to other days: follow the one it's on
      onShowMap: () => this.openRouteMap(parameters.date, null),
      // Days of the year on screen; eventsByDay is keyed without the year
      eventsOn: (day) => (day.getFullYear() === this.year ? this.allEventsByDay.get(dayKey(day)) ?? [] : null),
    };
    // Every change in the panel reaches the calendar as it's saved, through the callbacks above
    if (replace) this.windowsService.replaceWindow('list-events', parameters);
    else this.windowsService.openWindow('list-events', parameters, side);
  }

  private pickNewEventDay(date: Date, side: 'left' | 'right') {
    if (this.newEventStart == null) {
      this.newEventStart = date;
      // Show the picked start day straight away
      const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const nextDay = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
      this.addEventsToCalendar([this.tempEvent(dayStart, nextDay)]);
      return;
    }

    let start = new Date(this.newEventStart);
    let end = new Date(date);
    if (end < start) [start, end] = [end, start];

    if (start.toDateString() !== end.toDateString()) {
      // Full day events end at midnight of the next day
      start.setHours(0, 0, 0, 0);
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 1);
    } else {
      // Add one hour to the end time for practicality
      end.setHours(end.getHours() + 1);
    }

    const newEvent = this.tempEvent(start, end);
    this.removeEventsFromCalendar([TEMP_EVENT_ID]);
    this.addEventsToCalendar([newEvent]);
    this.openNewEvent(newEvent, side);
  }

  /** Skips picking days: opens a new event with the plain-text box focused */
  typeNewEvent() {
    this.setAddingEvent(false);
    const start = moment().add(1, 'hour').startOf('hour');
    this.openNewEvent(this.tempEvent(start.toDate(), start.clone().add(1, 'hour').toDate()), 'right', { focusQuickAdd: true });
  }

  private openNewEvent(newEvent: EventDisplayDetails, side: 'left' | 'right', options: Partial<EditEventParameters> = {}) {
    const cleanUp = () => this.cancelNewEvent();
    this.windowsService.openWindow(
      'edit-event',
      { event: newEvent, isNewEvent: true, ...options } as EditEventParameters,
      side,
      (createdEvent: Event) => {
        cleanUp();
        if (!createdEvent) return;
        this.addEventsToCalendar([createdEvent]);
        // One event per trip into add mode
        this.setAddingEvent(false);
      },
      cleanUp
    );
  }

  // ---- Quick search ----

  @ViewChild(SearchComponent) private search?: SearchComponent;

  @HostListener('document:keydown', ['$event'])
  onShortcut(event: KeyboardEvent) {
    const typing = (event.target as Element)?.closest?.('input, textarea, select, [contenteditable], dialog');
    const ctrlK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (!ctrlK && (event.key !== '/' || typing)) return;
    if (!this.features.isOn('search') || this.windowsService.anyWindowOpen()) return;
    event.preventDefault();
    this.openSearch();
  }

  /** Searches every year loaded so far: the one on screen and the neighbours fetched alongside it */
  openSearch() {
    this.preview = null;
    const years = [...this.yearCache.keys()].sort((a, b) => a - b);
    const events = years.flatMap((year) => this.yearCache.get(year)!).filter((e) => e.id !== TEMP_EVENT_ID);
    const on = (id: string) => this.features.isOn(id);
    const commands: SearchCommand[] = [
      { label: 'Today', icon: this.todayIcon, run: () => this.goToToday() },
      { label: 'New event', icon: this.addEventIcon, run: () => this.calendarService.isAddingEvent || this.toggleAddEvent() },
      ...(on('text-events') ? [{ label: 'Type a new event', icon: this.typeIcon, run: () => this.typeNewEvent() }] : []),
      ...(on('leave-planner') ? [{ label: 'Leave planner', icon: this.leaveIcon, run: () => this.openLeavePlanner() }] : []),
      ...(on('year-review') ? [{ label: 'Year in review', icon: this.reviewIcon, run: () => this.openYearReview() }] : []),
      ...(on('route-map') ? [{ label: 'Where to be', icon: this.mapIcon, run: () => this.openRouteMap() }] : []),
      { label: 'Settings', icon: this.cogIcon, run: () => this.router.navigate(['/settings']) },
    ];
    const span = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : String(years[0] ?? this.year);
    this.search?.open(events, commands, span);
    this.statistics.count('search');
  }

  // ---- Countdowns ----

  countdownLabel(pin: Pin): string {
    return countdown(pin);
  }

  /** Shows the pinned event's day and opens its details (once its year has loaded) */
  async openPin(pin: Pin) {
    const date = moment(pin.start);
    const shown = this.jumpTo(date.format('YYYY-MM-DD'));
    const loaded = [...this.yearCache.values()].flat();
    const event = loaded.find((e) => e.id === pin.id);
    if (!event) {
      // A pinned day (or an event whose year hasn't loaded): its panel, once its year is on screen
      // shortcut: a year not fetched yet lists no events; wait for loadEventsIntoCalendars if that comes up
      await shown;
      this.openDay(date.toDate(), 'right');
      return;
    }
    this.openEditor({ ...event, canEdit: canEditEvent(event, this.userService.emailAddress) } as EventDisplayDetails);
  }

  /** The editor without a day panel behind it; original: see EditEventParameters */
  private openEditor(details: EventDisplayDetails, original?: Event) {
    const date = details.startMoment;
    const loaded = [...this.yearCache.values()].flat();
    const neighbours = loaded.filter((e) => e.id !== details.id && e.startMoment.isSame(date, 'day'));
    this.windowsService.openWindow(
      'edit-event',
      {
        date: date.toDate(),
        event: details,
        isNewEvent: false,
        original,
        neighbours,
        // No day panel behind it to offer Undo, so it asks first
        onDelete: () => confirm(`Delete "${details.title || 'this event'}"?`) && this.deletePinnedEvent((original as EventDisplayDetails) ?? details),
      } as EditEventParameters,
      'right',
      (updated?: EventDisplayDetails) => {
        if (!updated) return;
        // Follow the (possibly new) calendar's colour, unless the event has its own
        if (!updated.colorId) updated.colour = this.utilService.getCalendarColour(updated.calendarId, this.calendars);
        this.setEvents([...this.events.filter((e) => e.id !== updated.id), updated]);
      }
    );
  }

  private async deletePinnedEvent(event: EventDisplayDetails) {
    this.removeEventsFromCalendar([event.id]);
    try {
      await this.calendarService.deleteEvents([event]);
      this.countdowns.unpin(event.id);
    } catch (e) {
      console.error(e);
      this.addEventsToCalendar([event]);
      alert(`Couldn't delete it from Google Calendar.${this.authService.needsSignIn ? ' Your sign-in ran out.' : ''}`);
    }
  }

  // ---- Dragging on the grid (mouse and pen) ----

  /** In progress: dragging across days in add-event mode creates one; events move only from the edit view */
  private drag: { from: string; to: string; before: Event[] } | null = null;
  dragging = false;

  /** Touch: the tap that ends a drag isn't a pick (until then, a performance.now() time) */
  private ignoreDayClicksUntil = 0;

  onGridPointerDown(down: PointerEvent) {
    if (down.button !== 0 || !this.features.isOn('drag-events')) return;
    if (!this.calendarService.isAddingEvent || this.newEventStart) return; // newEventStart: halfway through picking days by clicking
    if (this.windowsService.anyWindowOpen()) return;
    const from = this.dateAt(down.target);
    if (!from) return;
    // Touch: a swipe scrolls and a tap picks a day; holding still on a day starts the drag
    if (down.pointerType === 'touch') this.holdToDrag(down, from);
    else this.startDrag(from);
  }

  private holdToDrag(down: PointerEvent, from: string) {
    const stop = () => {
      clearTimeout(timer);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
    };
    const move = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8) stop();
    };
    const timer = setTimeout(() => {
      stop();
      navigator.vibrate?.(15);
      this.ngZone.run(() => {
        this.startDrag(from, down.target as Element);
        this.dragTo(from); // Shows the day picked up
      });
    }, LONG_PRESS_MS);
    this.ngZone.runOutsideAngular(() => {
      addEventListener('pointermove', move);
      addEventListener('pointerup', stop);
      addEventListener('pointercancel', stop);
    });
  }

  /** touched: the day a long press started on, which gets the touch's moves (held back from scrolling there) */
  private startDrag(from: string, touched?: Element) {
    this.drag = { from, to: from, before: this.events };

    const move = (e: PointerEvent) => {
      // By position: a touch's events all go to the day it started on
      const to = this.dateAt(document.elementFromPoint(e.clientX, e.clientY));
      if (to && this.drag && to !== this.drag.to) this.ngZone.run(() => this.dragTo(to));
    };
    // Not a scroll, nor a year swipe (SwipeDirective skips a touch something prevented), nor the phone's menu
    const hold = (e: globalThis.Event) => e.preventDefault();
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      touched?.removeEventListener('touchmove', hold);
      removeEventListener('contextmenu', hold);
    };
    const up = (e: PointerEvent) => {
      stop();
      if (touched && this.drag && this.drag.to !== this.drag.from) this.ignoreDayClicksUntil = performance.now() + 500;
      this.ngZone.run(() => this.endDrag(e));
    };
    const cancel = () => {
      stop();
      this.ngZone.run(() => this.resetDrag());
    };
    this.ngZone.runOutsideAngular(() => {
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', cancel);
      touched?.addEventListener('touchmove', hold, { passive: false });
      if (touched) addEventListener('contextmenu', hold);
    });
  }

  private dateAt(target: EventTarget | null): string | null {
    return (target as Element | null)?.closest?.<HTMLElement>('[data-date]')?.dataset['date'] ?? null;
  }

  /** The days between both ends, as an all-day placeholder */
  private dragRange(): EventDisplayDetails {
    const [start, end] = [this.drag!.from, this.drag!.to].sort();
    return this.tempEvent(moment(start).toDate(), moment(end).add(1, 'day').toDate());
  }

  private dragTo(to: string) {
    const drag = this.drag!;
    drag.to = to;
    this.dragging = true;
    this.preview = null;
    this.focusEventLines([]);
    this.setEvents([...drag.before.filter((e) => e.id !== TEMP_EVENT_ID), this.dragRange()]);
  }

  /** Back to how it was; a release on the starting day stays a normal click */
  private resetDrag() {
    if (this.drag && this.events !== this.drag.before) this.setEvents(this.drag.before);
    this.drag = null;
    this.dragging = false;
    this.cdr.markForCheck();
  }

  private endDrag(up: PointerEvent) {
    const drag = this.drag;
    if (!drag || drag.to === drag.from) return this.resetDrag();
    this.drag = null;
    this.dragging = false;
    this.cdr.markForCheck();
    this.countdowns.refresh(this.events);
    const side = up.clientX < innerWidth / 2 ? 'right' : 'left';
    this.openNewEvent(this.events.find((e) => e.id === TEMP_EVENT_ID) as EventDisplayDetails, side);
  }

  openLeavePlanner() {
    this.windowsService.openWindow('leave-planner', { date: new Date(this.year, 0, 1) }, 'right');
  }

  /** shortcut: only the years loaded so far (as in search); days outside them show no events */
  openRouteMap(date = new Date(), side: 'left' | 'right' | null = 'right') {
    // An event over New Year is in both years' lists
    const byId = new Map([...this.yearCache.values()].flat().map((e) => [e.id, e]));
    byId.delete(TEMP_EVENT_ID);
    this.windowsService.openWindow('route-map', { date, events: [...byId.values()].filter((e) => !isTask(e)) }, side);
  }

  openYearReview() {
    const own = new Set(
      this.calendars.filter(isWritableCalendar).map((c) => c.id)
    );
    const events = this.events.filter((e) => e.id !== TEMP_EVENT_ID && !isTask(e) && own.has(e.calendarId));
    const calendars = this.calendars
      .filter((c) => own.has(c.id))
      .map((c) => ({ id: c.id, name: this.calendarService.getCalendarName(c), colour: c.backgroundColor }));
    const parameters: YearReviewParameters = {
      date: new Date(this.year, 0, 1),
      events,
      calendars,
      onPickDay: (date) => this.openDay(moment(date).toDate(), 'right', true),
    };
    this.windowsService.openWindow('year-review', parameters, 'right');
  }
}
