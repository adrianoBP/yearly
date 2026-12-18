import { ChangeDetectorRef, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import moment, { Moment } from 'moment';
import { WindowParameters, WindowsService } from '../windows.service';
import { Event, EventDisplayDetails } from '../../interfaces/event.interface';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import { LONG_PRESS_MS, SwipeDirective } from '../../shared/swipe/swipe.directive';
import { CalendarService } from '../../services/api/calendar.service';
import { UtilService, canEditEvent, isTask, isWritableCalendar } from '../../services/util.service';
import { CountdownsService, dayPinId } from '../../services/countdowns.service';
import { FeaturesService } from '../../services/features.service';
import { EditEventParameters } from '../event-edit/event-edit.component';
import { GoogleCalendar } from '../../services/google/calendar.service';
import { UserService } from '../../services/api/user.service';
import { DayTask, GoogleTasksService, NEEDS_TASKS_ACCESS, taskLinkId } from '../../services/google/tasks.service';
import { WeatherService } from '../../services/weather.service';
import { SettingsService } from '../../services/settings.service';
import { DayWeather, HourWeather, RAIN_SHOWN, Sky, hourSky, placesByHour, rainRuns } from '../../features/weather';

export interface EventsListParameters extends WindowParameters {
  events: Event[];
  /** Called as soon as an event is saved or created, so the calendar updates straight away */
  onEventUpdated?: (event: Event) => void;
  /** Called once an event is deleted from Google */
  onEventDeleted?: (event: Event) => void;
  /** Opens the map of where to be on this day */
  onShowMap?: () => void;
  /** Another day's events, for the previous/next arrows; null when that day isn't loaded (another year) */
  eventsOn?: (date: Date) => Event[] | null;
}

/** A timed event in the day's column, in minutes from midnight (cut to the day) */
interface Block {
  event: EventDisplayDetails;
  start: number;
  end: number;
  lane: number;
  lanes: number;
  /** Clicked into place, not in Google until it has a title */
  draft?: boolean;
  saving?: boolean;
}

interface Task {
  event: EventDisplayDetails;
  at: number;
  id: string | null;
  /** No event at its time, so its name shows beside the tick */
  fits?: boolean;
  /** Its place in a row of tasks at the same time, drawn side by side so none covers another */
  nth?: number;
  /** The time its row is drawn at: the first task's, so the ticks line up */
  row?: number;
}

/**
 * Overlapping events share the width side by side: sets each one's lane and how many lanes its cluster has.
 * minLength: the minutes an event takes up on screen at the least, so a short event drawn taller
 * than its time moves beside the next one rather than over it.
 */
export function layoutLanes(blocks: { start: number; end: number; lane: number; lanes: number }[], minLength = 0) {
  const drawnEnd = (block: { start: number; end: number }) => Math.max(block.end, block.start + minLength);
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: typeof blocks = [];
  let groupEnd = -1;
  const place = () => {
    const laneEnds: number[] = [];
    for (const block of group) {
      let lane = laneEnds.findIndex((end) => end <= block.start);
      if (lane < 0) lane = laneEnds.push(0) - 1;
      laneEnds[lane] = drawnEnd(block);
      block.lane = lane;
    }
    for (const block of group) block.lanes = laneEnds.length;
    group = [];
  };
  for (const block of sorted) {
    if (block.start >= groupEnd && group.length) place();
    group.push(block);
    groupEnd = Math.max(groupEnd, drawnEnd(block));
  }
  place();
}

/** Hours shown unless an event falls outside them, in minutes */
export function visibleRange(times: { start: number; end: number }[], from = 6 * 60, to = 22 * 60): [number, number] {
  for (const { start, end } of times) {
    from = Math.min(from, Math.floor(start / 60) * 60);
    to = Math.max(to, Math.ceil(end / 60) * 60);
  }
  return [from, to];
}

/** Tries a save up to three times, waiting a little longer each time, so a blip on mobile data doesn't lose a change */
export async function retry<T>(save: () => Promise<T>, tries = 3, wait = 600): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save();
    } catch (e) {
      // Missing Tasks access won't fix itself
      if (attempt >= tries || e === NEEDS_TASKS_ACCESS) throw e;
      await new Promise((r) => setTimeout(r, wait * attempt));
    }
  }
}

const DAY = 24 * 60;
/** Smallest event height, one line of small text: keep in step with .block's min height in the CSS (rem) */
const MIN_BLOCK_REM = 0.85;
/** Dragging moves and resizes in these steps (minutes) */
const SNAP = 15;
/** Zooming in stops when an hour is this tall (rem) */
const MAX_HOUR_REM = 10;

/** 'hidden' once the weather beside the hours is turned off on this device */
const WEATHER_KEY = 'dayWeather';
/** Every hour gets its weather once an hour is this tall (rem), else only the labelled ones */
const HOURLY_WEATHER_REM = 2;
/** Each sky's name, its icon by day and by night, and their colours (CSS classes) */
const SKY: Record<Sky, [string, lucide.IconNode, lucide.IconNode, string, string]> = {
  clear: ['Clear', lucide.Sun, lucide.Moon, 'sun', 'moon'],
  partly: ['Partly cloudy', lucide.CloudSun, lucide.CloudMoon, 'sun', 'moon'],
  cloudy: ['Cloudy', lucide.Cloud, lucide.Cloud, 'cloud', 'cloud'],
  fog: ['Fog', lucide.CloudFog, lucide.CloudFog, 'cloud', 'cloud'],
  drizzle: ['Drizzle', lucide.CloudDrizzle, lucide.CloudDrizzle, 'wet', 'wet'],
  // Two colours: a yellow sun (or the moon's) over a blue rain cloud
  showers: ['Showers', lucide.CloudSunRain, lucide.CloudMoonRain, 'shower', 'shower-night'],
  rain: ['Rain', lucide.CloudRain, lucide.CloudRain, 'wet', 'wet'],
  heavy: ['Heavy rain', lucide.CloudRainWind, lucide.CloudRainWind, 'wet', 'wet'],
  freezing: ['Freezing rain', lucide.CloudRain, lucide.CloudRain, 'wet', 'wet'],
  snow: ['Snow', lucide.CloudSnow, lucide.CloudSnow, 'snow', 'snow'],
  storm: ['Thunderstorms', lucide.CloudLightning, lucide.CloudLightning, 'storm', 'storm'],
};

/** Two touches: how far apart they are, and the height halfway between them */
const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const middle = (t: TouchList) => (t[0].clientY + t[1].clientY) / 2;

@Component({
  selector: 'app-events-list',
  imports: [IconComponent, SwipeDirective],
  templateUrl: './events-list.component.html',
  styleUrl: './events-list.component.css',
})
export class EventsListComponent implements OnInit, OnDestroy {
  closeIcon = lucide.X;
  pinIcon = lucide.Pin;
  mapIcon = lucide.MapPin;
  prevIcon = lucide.ChevronLeft;
  nextIcon = lucide.ChevronRight;
  trashIcon = lucide.Trash2;
  openIcon = lucide.SquarePen;
  checkIcon = lucide.Check;
  undoIcon = lucide.Undo2;
  expandIcon = lucide.ChevronsUpDown;
  foldIcon = lucide.ChevronsDownUp;
  weatherIcon = lucide.CloudSun;
  dropIcon = lucide.Droplet;
  rainShown = RAIN_SHOWN;
  dayPinId = '';
  hours = Array.from({ length: 25 }, (_, h) => h);
  /** Minutes shown, from and to: 6:00 to 22:00, stretched to the day's events, or all of it when expanded */
  shown: [number, number] = [6 * 60, 22 * 60];
  fullDay = false;
  /** Zoomed, the hours are this tall (px); below the panel's height they just fill it */
  zoomHeight = 0;
  /** Two fingers down: how far apart, the hours' height then, and where between them (0 to 1 down the hours) */
  private pinch: { distance: number; height: number; at: number } | null = null;

  parameters: EventsListParameters;
  events: EventDisplayDetails[] = [];
  allDay: EventDisplayDetails[] = [];
  blocks: Block[] = [];
  tasks: Task[] = [];
  /** Ticked or not, by task link id; tasks Google Tasks doesn't know stay out */
  taskDone = new Map<string, boolean>();
  /** Due today in Google Tasks with no calendar copy: no time, or repeating (Google copies neither) */
  untimedTasks: DayTask[] = [];
  /** Expanded by a first click, so the next one ticks it (tasks whose name doesn't fit beside them) */
  openTask: Task | null = null;
  /** Just ticked: shows its name a moment longer, without holding up the next click like an open one does */
  flashedTask: Task | null = null;

  selected: Block | null = null;
  editing: Block | null = null;
  editTitle = '';
  dragging: Block | null = null;
  draggingTask: Task | null = null;
  /** Being drawn by pressing and dragging on free time */
  creating: Block | null = null;
  /** Minutes since midnight when the day is today, for the now line */
  now: number | null = null;
  /** Which way the day slid in, re-run by dayKey */
  slide: 'next' | 'prev' | '' = '';
  dayKey = '';
  /** ok: something was saved (shown with a tick) */
  message: { text: string; action?: { label: string; run: () => void }; ok?: boolean } | null = null;

  /** Hour by hour (0–23), the weather where the day's events are; null where there's none */
  weather: (HourWeather | null)[] = [];
  /** Sunrise and sunset there, in minutes */
  sunTimes: { at: number; rise: boolean }[] = [];
  /** Stretches of likely rain, in minutes: shown even with the weather turned off */
  rain: { start: number; end: number }[] = [];
  showWeather = localStorage.getItem(WEATHER_KEY) !== 'hidden';
  /** The day and places the weather was loaded for, so it reloads only when they change */
  private weatherFor = '';
  /** How tall an hour is drawn (rem) */
  private hourRem = 0;

  availableCalendars: GoogleCalendar[] = [];
  private clock?: ReturnType<typeof setInterval>;
  private messageTimer?: ReturnType<typeof setTimeout>;
  /** Event heights depend on the panel's, so the layout follows it (and runs once the panel is first drawn) */
  private resize = new ResizeObserver(() => this.ngZone.run(() => this.layout()));
  /** The click that ends a drag isn't a click */
  private dragged = false;

  constructor(
    public utilService: UtilService,
    public windowsService: WindowsService,
    private calendarService: CalendarService,
    public userService: UserService,
    public countdowns: CountdownsService,
    public features: FeaturesService,
    private tasksService: GoogleTasksService,
    private weatherService: WeatherService,
    private settingsService: SettingsService,
    private host: ElementRef<HTMLElement>,
    private ngZone: NgZone,
    private cdr: ChangeDetectorRef
  ) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as EventsListParameters;
  }

  async ngOnInit(): Promise<void> {
    this.showDay();
    this.clock = setInterval(() => this.tickClock(), 30_000);
    this.resize.observe(this.host.nativeElement);
    // Outside Angular, so only a zoom re-renders, not every scroll; not passive, so the page itself doesn't zoom
    this.ngZone.runOutsideAngular(() => {
      const el = this.host.nativeElement;
      el.addEventListener('wheel', this.onWheel, { passive: false });
      el.addEventListener('touchstart', this.onTouchStart, { passive: true });
      el.addEventListener('touchmove', this.onTouchMove, { passive: false });
      el.addEventListener('touchend', this.onTouchEnd, { passive: true });
      el.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
      document.addEventListener('pointerdown', this.closeTask, true);
      document.addEventListener('click', this.closeTask, true);
    });
    // Phones: the column may be taller than the panel, so start where the day is happening
    setTimeout(() => this.host.nativeElement.querySelector('.now, .block')?.scrollIntoView({ block: 'center' }));
    this.availableCalendars = await this.calendarService.getCalendars();
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.resize.disconnect();
    clearInterval(this.clock);
    clearTimeout(this.messageTimer);
    document.removeEventListener('pointerdown', this.closeTask, true);
    document.removeEventListener('click', this.closeTask, true);
  }

  /** While a task is open, a press anywhere else only closes it: nothing under it opens, ticks or starts */
  private closeTask = (e: PointerEvent) => {
    if (!this.openTask || (e.target as Element).closest?.('.task.open')) return;
    e.stopPropagation();
    e.preventDefault();
    // Closed on the click, so the click that follows the press is swallowed too
    if (e.type !== 'click') return;
    this.openTask = null;
    this.ngZone.run(() => this.cdr.markForCheck());
  };

  private get dayStart(): Moment {
    return moment(this.parameters.date).startOf('day');
  }

  private showDay() {
    this.dayPinId = dayPinId(this.parameters.date);
    this.dayKey = this.dayStart.format('YYYY-MM-DD');
    this.selected = this.editing = null;
    this.events = this.parameters.events.map((e) => this.eventToDisplayEvent(e));
    this.rebuild();
    this.tickClock();
    this.loadTasks();
  }

  /** Sorts the day's events into the all-day row, the column and the tasks */
  private rebuild() {
    const drafts = this.blocks.filter((b) => b.draft);
    const onDay = this.events.filter((e) => e.endMoment.isAfter(this.dayStart) && e.startMoment.isBefore(this.dayStart.clone().add(1, 'day')));
    this.allDay = onDay.filter((e) => e.isAllDay && !isTask(e));
    this.tasks = onDay.filter(isTask).map((event) => ({ event, at: this.minutes(event.startMoment), id: taskLinkId(event) }));
    this.blocks = [
      ...onDay
        .filter((e) => !e.isAllDay && !isTask(e))
        .map((event) => ({ event, start: this.minutes(event.startMoment), end: this.minutes(event.endMoment), lane: 0, lanes: 1 })),
      ...drafts,
    ];
    this.loadWeather(onDay.filter((e) => !isTask(e)));
    // The new blocks replace the old ones: keep the same event selected
    const selected = this.selected;
    this.selected = selected && (selected.draft ? selected : this.blocks.find((b) => b.event.id === selected.event.id) ?? null);
    this.layout();
  }

  private minutes(m: Moment): number {
    return Math.min(DAY, Math.max(0, m.diff(this.dayStart, 'minutes')));
  }

  /** Picks the hours shown, then places the events and decides which task names fit */
  private layout() {
    // Not while dragging: the hours would shift under the pointer
    if (!this.dragging && !this.creating && !this.draggingTask)
      this.shown = this.fullDay ? [0, DAY] : visibleRange([...this.blocks, ...this.tasks.map((t) => ({ start: t.at, end: t.at + 1 }))]);
    const column = this.host.nativeElement.querySelector<HTMLElement>('.lanes');
    const perMinute = (column?.clientHeight ?? 0) / (this.shown[1] - this.shown[0]);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    // Before the first render there's no height to measure; the ResizeObserver lays out again once there is
    const minLength = perMinute ? (MIN_BLOCK_REM * rem + 2) / perMinute : 0;
    this.hourRem = (perMinute * 60) / rem;
    layoutLanes(this.blocks, minLength);
    // A name fits where no event is drawn within 10 minutes of the task
    for (const task of this.tasks)
      task.fits = !this.blocks.some((b) => task.at >= b.start - 10 && task.at <= Math.max(b.end, b.start + minLength) + 10);
    // Tasks closer than a tick's height go side by side; only the last of a row keeps its name, which would cover the others
    const tick = perMinute ? (1.3 * rem) / perMinute : 0;
    let previous: Task | undefined;
    for (const task of [...this.tasks].sort((a, b) => a.at - b.at)) {
      const joins = previous && task.at - previous.row! <= tick;
      task.nth = joins ? previous!.nth! + 1 : 0;
      task.row = joins ? previous!.row : task.at;
      if (task.nth) previous!.fits = false;
      previous = task;
    }
    // Runs from pointer listeners, the ResizeObserver and finished saves, which OnPush doesn't notice by itself
    this.cdr.markForCheck();
  }

  /** Every 2 hours (3 for a long day), and always the first and last hour shown, which change with the expand */
  labelled(h: number): boolean {
    const [from, to] = this.shown;
    const m = h * 60;
    if (m === from || m === to) return true;
    return m > from + 60 && m < to - 60 && h % (to - from > 1080 ? 3 : 2) === 0;
  }

  // ---- Weather ----

  /** The weather where you'll be in each hour: by the events' places, and home at either end of the day */
  private async loadWeather(events: EventDisplayDetails[]) {
    const places = placesByHour(
      events.map((e) => ({
        location: e.location,
        start: this.minutes(e.startMoment),
        end: this.minutes(e.endMoment),
        allDay: e.isAllDay,
        startsBefore: e.startsBefore,
        endsAfter: e.endsAfter,
      })),
      this.settingsService.getSettings().homeAddress
    );
    const key = this.dayKey + places.join('|');
    if (key === this.weatherFor) return;
    this.weatherFor = key;
    this.weather = [];
    this.sunTimes = [];
    this.rain = [];
    if (!this.features.isOn('weather') || !places.some(Boolean)) return;
    const days = new Map<string, DayWeather | null>();
    for (const place of new Set(places.filter((p) => p !== null))) {
      const day = await this.weatherService
        .geocode(place)
        .then((found) => found && this.weatherService.day(found, this.dayStart))
        // That place just has no weather
        .catch(() => null);
      days.set(place, day);
    }
    // Moved to another day, or the places changed, while this one loaded
    if (key !== this.weatherFor) return;
    this.weather = places.map((place, h) => (place ? days.get(place)?.hours[h] : null) ?? null);
    // Each place's sunrise and sunset, where you're at that place then
    this.sunTimes = [...days].flatMap(([place, day]) =>
      [
        { at: day?.sunrise ?? null, rise: true },
        { at: day?.sunset ?? null, rise: false },
      ].filter((sun): sun is { at: number; rise: boolean } => sun.at !== null && places[Math.floor(sun.at / 60)] === place)
    );
    this.rain = rainRuns(this.weather);
    this.cdr.markForCheck();
  }

  /** Stronger blue the likelier the rain, hour by hour down the bar */
  rainFill(run: { start: number; end: number }): string {
    const hours = this.weather.slice(run.start / 60, run.end / 60);
    const blue = (i: number) => `rgb(59 130 246 / ${(hours[i]?.rain ?? 0) / 100})`;
    const stops = hours.map((_, i) => `${blue(i)} ${(((i + 0.5) / hours.length) * 100).toFixed(1)}%`);
    return `linear-gradient(${blue(0)} 0%, ${stops.join(', ')}, ${blue(hours.length - 1)} 100%)`;
  }

  hasWeather(): boolean {
    return this.weather.some(Boolean);
  }

  /** The hour's weather where it's drawn: every hour once the hours are tall enough, else the labelled ones */
  weatherAt(h: number): HourWeather | null {
    const hour = this.weather[h] ?? null;
    return hour && (this.hourRem >= HOURLY_WEATHER_REM || this.labelled(h)) ? hour : null;
  }

  /** Its icon (a moon in the dark), colour and name */
  sky(hour: HourWeather, h: number): { icon: lucide.IconNode; tone: string; label: string } {
    const [label, day, night, dayTone, nightTone] = SKY[hourSky(hour)];
    const [rise, set] = [this.sunTimes.find((s) => s.rise)?.at ?? 0, this.sunTimes.find((s) => !s.rise)?.at ?? DAY];
    const mid = h * 60 + 30;
    const dark = mid < rise || mid > set;
    return dark ? { icon: night, tone: nightTone, label } : { icon: day, tone: dayTone, label };
  }

  toggleWeather() {
    this.showWeather = !this.showWeather;
    localStorage.setItem(WEATHER_KEY, this.showWeather ? 'shown' : 'hidden');
  }

  toggleFullDay() {
    this.fullDay = !this.fullDay;
    this.layout();
  }

  // ---- Zoom ----

  private grid() {
    return this.host.nativeElement.querySelector<HTMLElement>('.grid');
  }

  /** Desktop: Ctrl + wheel (a touchpad pinch comes as one too) zooms around the pointer */
  private onWheel = (e: WheelEvent) => {
    const box = e.ctrlKey && this.grid()?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    // Firefox may count in lines
    const dy = e.deltaMode ? e.deltaY * 40 : e.deltaY;
    this.zoomTo(box.height * Math.exp(-dy / 400), (e.clientY - box.top) / box.height, e.clientY);
  };

  /** Not while something is being dragged: its times come from the height it started with */
  private onTouchStart = (e: TouchEvent) => {
    const box = e.touches.length === 2 && !this.dragging && !this.creating && !this.draggingTask && this.grid()?.getBoundingClientRect();
    this.pinch = box ? { distance: Math.max(1, spread(e.touches)), height: box.height, at: (middle(e.touches) - box.top) / box.height } : null;
  };

  private onTouchMove = (e: TouchEvent) => {
    if (!this.pinch || e.touches.length !== 2) return;
    e.preventDefault();
    this.zoomTo((this.pinch.height * spread(e.touches)) / this.pinch.distance, this.pinch.at, middle(e.touches));
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length < 2) this.pinch = null;
  };

  /** Makes the hours `height` px tall (MAX_HOUR_REM an hour at most), keeping the point `at` (0 to 1 down them) at clientY */
  private zoomTo(height: number, at: number, clientY: number) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    this.zoomHeight = Math.min(height, ((this.shown[1] - this.shown[0]) / 60) * MAX_HOUR_REM * rem);
    this.cdr.detectChanges();
    const grid = this.grid();
    const box = grid?.getBoundingClientRect();
    const scroller = grid?.closest<HTMLElement>('.day');
    if (box && scroller) scroller.scrollTop += box.top + at * box.height - clientY;
    // Events' least lengths and the task names that fit depend on the height
    this.layout();
    this.cdr.detectChanges();
  }

  private tickClock() {
    const now = moment();
    this.now = now.isSame(this.parameters.date, 'day') ? this.minutes(now) : null;
    this.cdr.markForCheck();
  }

  // ---- Day navigation ----

  hasPlaces() {
    return this.events.some((e) => !!e.location?.trim());
  }

  private dayAfter(days: number): Date {
    const d = this.parameters.date;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
  }

  canSwitchDay(days: number): boolean {
    return !!this.parameters.eventsOn?.(this.dayAfter(days));
  }

  switchDay(days: number) {
    const date = this.dayAfter(days);
    const events = this.parameters.eventsOn?.(date);
    if (!events) return;
    this.blocks = [];
    this.untimedTasks = [];
    this.parameters.date = date;
    this.parameters.events = events;
    this.slide = days > 0 ? 'next' : 'prev';
    this.showDay();
  }

  /** Today or later: a day that's over has nothing to count down to */
  canPinDay(): boolean {
    return this.features.isOn('countdowns') && !moment(this.parameters.date).isBefore(moment(), 'day');
  }

  /** Countdowns are for what's still to come */
  canPin(event: Event): boolean {
    return this.features.isOn('countdowns') && event.endMoment.isAfter();
  }

  eventToDisplayEvent(event: Event): EventDisplayDetails {
    const startsAtMidnight = event.startMoment.hour() === 0 && event.startMoment.minute() === 0;
    const endsAtMidnight = event.endMoment.hour() === 0 && event.endMoment.minute() === 0;
    const endsTonightAtMidnight =
      endsAtMidnight && event.endMoment.clone().subtract(1, 'day').isSame(this.parameters.date, 'day');

    const startsBeforeDate = event.startMoment.isBefore(this.parameters.date, 'day');
    const endsAfterDate = event.endMoment.isAfter(this.parameters.date, 'day') && !endsTonightAtMidnight;

    const isAllDay = (startsBeforeDate || startsAtMidnight) && (endsAfterDate || endsAtMidnight);

    return {
      ...event,
      isAllDay,
      startsBefore: startsBeforeDate,
      endsAfter: endsAfterDate,
      canEdit: canEditEvent(event, this.userService.emailAddress),
    };
  }

  // ---- Showing blocks ----

  time(minutes: number): string {
    return this.dayStart.add(minutes, 'minutes').format('HH:mm');
  }

  range(block: Block): string {
    return `${block.event.startsBefore ? '…' : this.time(block.start)} – ${block.event.endsAfter ? '…' : this.time(block.end)}`;
  }

  canMove(block: Block): boolean {
    return (block.draft || block.event.canEdit) && !block.event.startsBefore && !block.event.endsAfter && !block.saving;
  }

  canResize(block: Block): boolean {
    return (block.draft || block.event.canEdit) && !block.event.endsAfter && !block.saving;
  }

  private say(text: string, action?: { label: string; run: () => void }, ok = false) {
    this.message = { text, action, ok };
    this.cdr.markForCheck();
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => {
      this.message = null;
      this.cdr.markForCheck();
    }, action ? 8000 : 3000);
  }

  // ---- Undo ----

  /**
   * Every change made since the panel opened, newest last; each puts its change back on screen at once (before its
   * first await), then in Google. Undo takes them off one at a time.
   */
  undos: { text: string; run: () => Promise<unknown> }[] = [];
  /** Saves run one after another, so an undo never lands in Google before the change it undoes */
  private saving: Promise<unknown> = Promise.resolve();

  /** Says what changed and adds it to the header's Undo (and Ctrl+Z) */
  private saved(text: string, run: () => Promise<unknown>) {
    this.undos.push({ text, run });
    this.say(text, undefined, true);
  }

  async runUndo() {
    const undo = this.undos.pop();
    if (!undo) return;
    const saved = undo.run();
    // Named, as the change may be on another day than the one shown
    this.say(`Undone: ${undo.text}`, undefined, true);
    try {
      await saved;
    } catch (e) {
      this.failed(e, "Couldn't undo it in Google.");
    }
  }

  /** Saves in the background, after the saves before it; if it still fails after retrying, puts the screen back */
  private sync<T>(save: () => Promise<T>, putBack: () => void): Promise<T> {
    const run = this.saving
      .catch(() => {})
      .then(() => retry(save))
      .catch((e) => {
        putBack();
        throw e;
      });
    this.saving = run;
    return run;
  }

  /** A change shown at once and saved in the background, with Undo; save sends whatever is on screen when it runs */
  private change(text: string, apply: () => void, revert: () => void, save: () => Promise<unknown>, error: string) {
    apply();
    this.sync(save, revert).catch((e) => this.failed(e, error));
    this.saved(text, async () => {
      revert();
      await this.sync(save, apply);
    });
  }

  private failed(e: unknown, error: string) {
    console.error(e);
    if (e === NEEDS_TASKS_ACCESS) this.askForTasksAccess();
    else this.say(`${error} Try again.`);
  }

  /** Sends an event as it is now to Google, and to the calendar behind */
  private saveEvent(event: EventDisplayDetails) {
    return () => this.calendarService.updateEvent(event).then(() => this.parameters.onEventUpdated?.(event));
  }

  @HostListener('document:keydown', ['$event'])
  undoKey(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || !this.undos.length) return;
    // Not while typing (the box has its own undo), nor under the editor opened over this panel
    if ((e.target as Element)?.closest?.('input, textarea, [contenteditable]')) return;
    if (this.windowsService.getOpenedWindow()?.parameters !== this.parameters) return;
    e.preventDefault();
    this.runUndo();
  }

  // ---- Dragging (move and resize) ----

  dragStart(down: PointerEvent, block: Block, mode: 'move' | 'resize') {
    // A new event can be moved and stretched while its title is being typed; a saved one waits until it's renamed
    if (down.button !== 0 || (this.editing === block && !block.draft)) return;
    if (mode === 'move' ? !this.canMove(block) : !this.canResize(block)) return;
    const target = down.currentTarget as HTMLElement;
    // Touch: a tap opens it and a swipe scrolls the panel; holding still picks it up (a selected one drags straight away)
    if (down.pointerType === 'touch' && this.selected !== block)
      return this.onHold(down, target, () => {
        this.dragging = this.selected = block;
        this.drag(down, block, mode, target, true);
      });
    down.preventDefault();
    down.stopPropagation();
    this.drag(down, block, mode, target);
  }

  /** Touch: runs lift once the finger has stayed still a moment; moving or letting go first is a scroll or a tap */
  private onHold(down: PointerEvent, target: HTMLElement, lift: () => void) {
    const stop = () => {
      clearTimeout(timer);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
    };
    const move = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8) stop();
    };
    const timer = setTimeout(() => {
      stop();
      // A pinch with one finger held still isn't a long press
      if (this.pinch) return;
      navigator.vibrate?.(15);
      this.ngZone.run(() => {
        lift();
        this.cdr.markForCheck();
      });
    }, LONG_PRESS_MS);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  }

  /** lifted: by a long press, which the browser had already taken as the start of a scroll, so it's held back here */
  private drag(down: PointerEvent, block: Block, mode: 'move' | 'resize', target: HTMLElement, lifted = false) {
    // preventDefault (no text selection while dragging) also stops the focus, which Delete and Enter need
    // Not while typing the title: leaving the box would save it
    if (this.editing !== block) (target.closest('.block') as HTMLElement).focus({ preventScroll: true });
    const column = target.closest('.lanes') as HTMLElement;
    const [from, to] = this.shown;
    const perMinute = column.getBoundingClientRect().height / (to - from);
    const [start0, end0] = [block.start, block.end];
    let moved = false;
    target.setPointerCapture(down.pointerId);

    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientY - down.clientY) / perMinute / SNAP) * SNAP;
      if (!moved && Math.abs(e.clientY - down.clientY) < 4) return;
      moved = true;
      this.dragging = this.selected = block;
      if (mode === 'move') {
        const length = end0 - start0;
        block.start = Math.min(Math.max(from, start0 + delta), to - length);
        block.end = block.start + length;
      } else {
        block.end = Math.min(to, Math.max(block.start + SNAP, end0 + delta));
      }
      this.layout();
    };
    // Not a scroll (nor a day swipe: SwipeDirective skips a touch something prevented)
    const hold = (e: TouchEvent) => e.preventDefault();
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('touchmove', hold);
      this.dragging = null;
      this.cdr.markForCheck();
      if (!moved && !lifted) return;
      // The click that ends a drag or a long press isn't a click (and when none comes, the next one is)
      // A phone's click can come a little after the release
      this.dragged = true;
      setTimeout(() => (this.dragged = false), 400);
      if (!moved) return;
      this.layout();
      // Back to the title box once a new event is the right length
      if (this.editing === block) this.host.nativeElement.querySelector<HTMLInputElement>('.title-input')?.focus();
      if (block.start !== start0 || block.end !== end0) this.saveTimes(block, start0, end0);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    if (lifted) target.addEventListener('touchmove', hold, { passive: false });
  }

  private saveTimes(block: Block, start0: number, end0: number) {
    const { event } = block;
    const before = [event.startMoment, event.endMoment];
    const after = [this.dayStart.add(block.start, 'minutes'), this.dayStart.add(block.end, 'minutes')];
    const set = ([start, end]: Moment[]) => {
      [event.startMoment, event.endMoment] = [start, end];
      this.rebuild();
    };
    if (block.draft) {
      [event.startMoment, event.endMoment] = after;
      return;
    }
    const text = block.start === start0 ? `Now ends at ${this.time(block.end)}` : `Moved to ${this.range(block)}`;
    this.change(text, () => set(after), () => set(before), this.saveEvent(event), "Couldn't move it in Google Calendar.");
  }

  // ---- Selecting and renaming ----

  /** Opens the details, where pin and delete are too */
  blockClick(block: Block) {
    this.openTask = null;
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    if (block.draft) return this.openDraft(block);
    this.openDetails(block);
  }

  blockKey(e: KeyboardEvent, block: Block) {
    if (e.target !== e.currentTarget) return; // Typing in the title box
    if (e.key === 'Enter') {
      e.preventDefault();
      if (block.draft) this.openDraft(block);
      else this.openDetails(block);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && block.event.canEdit && !block.draft) {
      this.deleteEvent(block.event);
    } else if (e.key === 'Escape' && this.selected) {
      e.stopPropagation();
      this.selected = null;
    }
  }

  startEdit(block: Block) {
    if (!(block.draft || block.event.canEdit) || block.saving) return;
    this.selected = this.editing = block;
    this.editTitle = block.event.title ?? '';
    setTimeout(() => {
      const input = this.host.nativeElement.querySelector<HTMLInputElement>('.title-input');
      input?.focus();
      input?.select();
    });
  }

  cancelEdit() {
    const block = this.editing;
    this.editing = null;
    if (block?.draft) this.removeDraft(block);
  }

  /** Enter or leaving the box saves; an untitled new event goes away */
  async commitTitle() {
    const block = this.editing;
    if (!block) return; // Already cancelled with Escape
    this.editing = null;
    const title = this.editTitle.trim();
    if (block.draft) {
      if (title) await this.createDraft(block, title);
      else this.removeDraft(block);
      return;
    }
    if (!title || title === block.event.title) return;
    const { event } = block;
    const before = event.title;
    this.change(
      'Renamed',
      () => (event.title = title),
      () => (event.title = before),
      this.saveEvent(event),
      "Couldn't rename it in Google Calendar."
    );
  }

  // ---- Creating ----

  /** Skips the click that follows a press handled by columnPointerDown */
  private pressed = false;
  /** Touch: the tap pressed while something was selected or being typed, so it only lets go */
  private letGo = false;

  /** Phones don't leave a text box when tapping outside it: leave it here, which saves the title (an empty new event goes) */
  @HostListener('document:pointerdown', ['$event'])
  leaveTitle(down: PointerEvent) {
    const input = this.editing && this.host.nativeElement.querySelector<HTMLInputElement>('.title-input');
    if (input && !input.closest('.block')?.contains(down.target as Node)) input.blur();
  }

  /** The minute at a height in the column, in SNAP steps (rounded down, or to the nearest) */
  private minuteAt(column: HTMLElement, clientY: number, round: (n: number) => number = Math.floor): number {
    const [from, to] = this.shown;
    const y = (clientY - column.getBoundingClientRect().top) / column.clientHeight;
    return Math.min(to, Math.max(from, round((from + y * (to - from)) / SNAP) * SNAP));
  }

  /**
   * Pressing on free time and dragging draws an event that long (at least SNAP minutes); a plain click makes it an
   * hour. Touch: a tap is left to columnClick and a swipe scrolls; holding still first draws from there.
   */
  columnPointerDown(down: PointerEvent) {
    if (down.target !== down.currentTarget || down.button !== 0) return;
    const column = down.currentTarget as HTMLElement;
    // Touch: the click decides, but whether it only lets go of something is known now (leaveTitle closes it next)
    if (down.pointerType === 'touch') {
      this.letGo = !!(this.selected || this.editing);
      if (!this.letGo) this.onHold(down, column, () => this.draw(down, column, true));
      return;
    }
    this.pressed = true;
    // The first click away from a selected event only lets go of it (and saves a title being typed)
    if (this.selected || this.editing) {
      this.selected = this.openTask = null;
      return;
    }
    down.preventDefault();
    this.draw(down, column);
  }

  /** lifted: by a long press, which shows the hour a tap would make straight away; moving then reshapes it */
  private draw(down: PointerEvent, column: HTMLElement, lifted = false) {
    const calendar = this.newEventCalendar();
    if (!calendar) return this.say('No calendar here takes new events.');
    let from = this.minuteAt(column, down.clientY);
    let block: Block | null = null;
    if (lifted) {
      block = this.creating = this.addHourDraft(calendar, from);
      from = block.start;
      this.layout();
    }
    column.setPointerCapture(down.pointerId);

    const move = (e: PointerEvent) => {
      if (!block && Math.abs(e.clientY - down.clientY) < 5) return;
      const to = this.minuteAt(column, e.clientY, Math.round);
      let [start, end] = [Math.min(from, to), Math.max(from, to)];
      if (end - start < SNAP) [start, end] = end + SNAP > this.shown[1] ? [end - SNAP, end] : [start, start + SNAP];
      block ??= this.creating = this.addDraft(calendar, start, end);
      [block.start, block.end] = [start, end];
      this.layout();
    };
    // Not a scroll, nor a day swipe (SwipeDirective skips a touch something prevented)
    const hold = (e: TouchEvent) => e.preventDefault();
    const up = () => {
      column.removeEventListener('pointermove', move);
      column.removeEventListener('pointerup', up);
      column.removeEventListener('pointercancel', up);
      column.removeEventListener('touchmove', hold);
      this.creating = null;
      block ??= this.addHourDraft(calendar, from);
      this.layout();
      this.startEdit(block);
      if (!lifted) return;
      // The phone's click after the release (when one comes, a little later) isn't a tap for another event
      this.pressed = true;
      setTimeout(() => (this.pressed = false), 400);
    };
    column.addEventListener('pointermove', move);
    column.addEventListener('pointerup', up);
    column.addEventListener('pointercancel', up);
    if (lifted) column.addEventListener('touchmove', hold, { passive: false });
  }

  /** Touch: a tap on free time starts a one-hour event there, its title ready to type */
  columnClick(click: MouseEvent) {
    if (this.pressed) {
      this.pressed = false;
      return;
    }
    if (click.target !== click.currentTarget) return;
    if (this.letGo || this.selected || this.editing) {
      this.letGo = false;
      this.selected = this.openTask = null;
      return;
    }
    const calendar = this.newEventCalendar();
    if (!calendar) return this.say('No calendar here takes new events.');
    this.startEdit(this.addHourDraft(calendar, this.minuteAt(click.currentTarget as HTMLElement, click.clientY)));
  }

  /** An hour from the half hour clicked, kept inside the hours shown */
  private addHourDraft(calendar: GoogleCalendar, at: number): Block {
    const start = Math.max(this.shown[0], Math.min(this.shown[1] - 60, Math.floor(at / 30) * 30));
    return this.addDraft(calendar, start, Math.min(this.shown[1], start + 60));
  }

  private addDraft(calendar: GoogleCalendar, start: number, end: number): Block {
    const event = {
      id: `draft-${Date.now()}`,
      title: '',
      colour: calendar.backgroundColor ?? '#2563eb',
      eventType: 'default',
      creator: { email: this.userService.emailAddress },
      calendarId: calendar.id,
      canEdit: true,
    } as EventDisplayDetails;
    const block: Block = { event, start, end, lane: 0, lanes: 1, draft: true };
    this.blocks = [...this.blocks, block];
    this.layout();
    return block;
  }

  private newEventCalendar(): GoogleCalendar | undefined {
    const writable = this.availableCalendars.filter(isWritableCalendar);
    return writable.find((c) => c.primary) ?? writable[0];
  }

  private removeDraft(block: Block) {
    this.blocks = this.blocks.filter((b) => b !== block);
    if (this.selected === block) this.selected = null;
    this.layout();
  }

  /** Shown as made at once; it can't be moved or renamed until Google gives it an id */
  private createDraft(block: Block, title: string) {
    block.event.title = title;
    block.event.startMoment = this.dayStart.add(block.start, 'minutes');
    block.event.endMoment = this.dayStart.add(block.end, 'minutes');
    block.saving = true;
    let undone = false;
    /** What's on screen once made: later steps change this object (an undone delete gives it a new id) */
    let shown: Event | undefined;
    const made = this.sync(() => this.calendarService.createEvent(block.event), () => {});
    made.then(
      (created) => !undone && (shown = this.addCreated(block, created)),
      (e) => {
        if (undone) return;
        block.saving = false;
        this.failed(e, "Couldn't create it in Google Calendar.");
        this.startEdit(block);
      }
    );
    this.saved('Event created', async () => {
      undone = true;
      this.removeDraft(block);
      const created = shown ?? (await made.catch(() => null));
      if (!created) return;
      this.forget(created);
      await this.sync(
        () => this.calendarService.deleteEvents([created]),
        () => this.show(this.eventToDisplayEvent(created))
      );
    });
  }

  /** The draft becomes the event Google made */
  private addCreated(block: Block, created: Event): EventDisplayDetails {
    created.colour ||= block.event.colour;
    const display = this.eventToDisplayEvent(created);
    this.blocks = this.blocks.filter((b) => b !== block);
    this.events = [...this.events, display];
    this.parameters.onEventUpdated?.(created);
    this.rebuild();
    this.selected = this.blocks.find((b) => b.event.id === created.id) ?? null;
    return display;
  }

  // ---- Details, pinning, deleting ----

  @ViewChild('eventMenu') private eventMenu!: ElementRef<HTMLElement>;
  /** The event the right-click menu is for */
  menuEvent: EventDisplayDetails | null = null;

  /** Right-click on desktop; touch has no menu (a long press drags), its actions are in the editor */
  openMenu(e: MouseEvent, event: EventDisplayDetails | null) {
    e.preventDefault();
    if (!event || (e as PointerEvent).pointerType === 'touch') return;
    this.menuEvent = event;
    this.cdr.detectChanges(); // Its items, so its size is known before placing it
    const menu = this.eventMenu.nativeElement;
    menu.showPopover();
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(e.clientX, innerWidth - width - 8)}px`;
    menu.style.top = `${Math.min(e.clientY, innerHeight - height - 8)}px`;
  }

  /** Drafts never get here: their toolbar shows once they're saved */
  openDetails(block: Block) {
    this.openEvent(block.event);
  }

  /** A new event in the full editor, with the times drawn and any title typed; saving there creates it, Cancel drops it */
  private openDraft(block: Block) {
    if (block.saving) return;
    const { event } = block;
    if (this.editing === block) event.title = this.editTitle.trim();
    event.startMoment = this.dayStart.add(block.start, 'minutes');
    event.endMoment = this.dayStart.add(block.end, 'minutes');
    // Leaving the title box now mustn't save or drop the draft (commitTitle skips once nothing is being edited)
    this.editing = null;
    this.windowsService.openWindow(
      'edit-event',
      { date: this.parameters.date, event, isNewEvent: true, neighbours: this.events } as EditEventParameters,
      null,
      (created: Event) => {
        if (!created) return this.removeDraft(block);
        this.addCreated(block, created);
        this.say('Event created', undefined, true);
      },
      () => this.removeDraft(block)
    );
  }

  openEvent(event: EventDisplayDetails): void {
    const originalEvent = { ...event };
    this.windowsService.openWindow(
      'edit-event',
      {
        date: this.parameters.date,
        event,
        isNewEvent: false,
        neighbours: this.events,
        onDelete: () => this.deleteEvent(event),
      } as EditEventParameters,
      null,
      (updatedEvent: EventDisplayDetails) => {
        if (!updatedEvent) return;
        // Follow the (possibly new) calendar's colour, unless the event has its own
        if (!updatedEvent.colorId)
          updatedEvent.colour = this.utilService.getCalendarColour(updatedEvent.calendarId, this.availableCalendars);
        Object.assign(updatedEvent, this.eventToDisplayEvent(updatedEvent));
        // Already saved to Google by the editor; show it in the calendar now
        this.parameters.onEventUpdated?.(updatedEvent);
        this.rebuild();
        this.say('Saved', undefined, true);
      },
      () => Object.assign(event, originalEvent)
    );
  }

  /** From the editor, the right-click menu, the Delete key or an all-day event's chip */
  deleteEvent(event: EventDisplayDetails) {
    this.selected = null;
    this.forget(event);
    const gone = this.sync(() => this.calendarService.deleteEvents([event]), () => this.show(event)).then(
      () => (this.countdowns.unpin(event.id), true),
      (e) => (this.failed(e, "Couldn't delete it from Google Calendar."), false)
    );
    // shortcut: undo makes a new event from the deleted one's title, times, place, notes and reminders; guests and
    // repeats aren't brought back (Google's trash can't be reached through the API). Restore from Google if that matters.
    this.saved('Event deleted', async () => {
      this.show(event);
      if (!(await gone)) return; // Never left Google
      const again = await this.sync(() => this.calendarService.createEvent(event), () => this.forget(event));
      const old = { ...event };
      // The same object takes the copy's new id, so older undo steps that hold it change the copy
      Object.assign(event, this.eventToDisplayEvent({ ...again, colour: again.colour || event.colour }));
      // The calendar behind swaps the old one for it
      this.parameters.onEventDeleted?.(old);
      this.parameters.onEventUpdated?.(event);
      this.rebuild();
    });
  }

  /** Takes an event off this panel and the calendar behind */
  private forget(event: Event) {
    this.events = this.events.filter((e) => e.id !== event.id);
    this.parameters.onEventDeleted?.(event);
    this.rebuild();
  }

  /** Puts an event back on this panel and the calendar behind (once, however often it's asked) */
  private show(event: EventDisplayDetails) {
    if (!this.events.some((e) => e.id === event.id)) this.events = [...this.events, event];
    this.parameters.onEventUpdated?.(event);
    this.rebuild();
  }

  // ---- Tasks ----

  /** Ticks for the calendar's tasks, and the day's tasks it has no copy of (no time, or repeating) */
  private async loadTasks() {
    const day = this.dayKey;
    try {
      const dayTasks = await this.tasksService.day(this.parameters.date);
      if (day !== this.dayKey) return;
      const copied = new Set(this.tasks.map((t) => t.id));
      this.untimedTasks = dayTasks.filter((t) => !copied.has(t.id));
      this.taskDone = new Map([
        ...this.tasks.filter((t) => t.id).map((t) => [t.id!, !!this.tasksService.isDone(t.id!)] as const),
        ...this.untimedTasks.map((t) => [t.id, t.done] as const),
      ]);
    } catch (e) {
      if (e === NEEDS_TASKS_ACCESS) this.askForTasksAccess();
      else console.warn('Could not load tasks', e);
    } finally {
      this.cdr.markForCheck();
    }
  }

  isDone(task: { id: string | null }): boolean {
    return !!task.id && !!this.taskDone.get(task.id);
  }

  /** Two clicks when the name is hidden: the first shows it, the second ticks */
  taskClick(task: Task) {
    this.selected = null;
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    if (!task.fits && this.openTask !== task) this.openTask = task;
    else this.toggleTask(task);
  }

  /** Google lets the calendar copy of your own task move (it's a focus-time event, on your own calendar) */
  canMoveTask(task: Task): boolean {
    const { canWrite, creator, organizer } = task.event;
    return canWrite !== false && !!(creator?.self || organizer?.self || creator?.email === this.userService.emailAddress);
  }

  /**
   * Dragging a task's tick up or down moves it, in SNAP steps; a press without moving is still a click.
   * Touch: a long press lifts it, like an event, so a swipe over the gutter still scrolls the panel.
   */
  taskDragStart(down: PointerEvent, task: Task) {
    if (down.button !== 0 || !this.canMoveTask(task)) return;
    const el = down.currentTarget as HTMLElement;
    if (down.pointerType === 'touch') return this.onHold(down, el, () => this.dragTask(down, task, el, true));
    down.preventDefault();
    this.dragTask(down, task, el);
  }

  /** lifted: by a long press, which the browser had already taken as the start of a scroll, so it's held back here */
  private dragTask(down: PointerEvent, task: Task, el: HTMLElement, lifted = false) {
    const column = this.host.nativeElement.querySelector('.lanes') as HTMLElement;
    const [from, to] = this.shown;
    const perMinute = column.getBoundingClientRect().height / (to - from);
    const at0 = task.at;
    let moved = false;
    // Followed on the window, not by capturing the pointer: capturing would send a plain click to the row, not the tick
    const target = window;

    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId || (!moved && Math.abs(e.clientY - down.clientY) < 4)) return;
      moved = true;
      this.draggingTask = task;
      const delta = Math.round((e.clientY - down.clientY) / perMinute / SNAP) * SNAP;
      task.at = Math.min(to, Math.max(from, at0 + delta));
      this.cdr.markForCheck();
    };
    // Not a scroll (nor a day swipe: SwipeDirective skips a touch something prevented)
    const hold = (e: TouchEvent) => e.preventDefault();
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      el.removeEventListener('touchmove', hold);
      this.draggingTask = null;
      this.cdr.markForCheck();
      if (!moved && !lifted) return;
      // The click that ends the drag may land on the row rather than the tick: only skip it if it comes straight away
      // (a phone's, after a long press, can come a little later)
      this.dragged = true;
      setTimeout(() => (this.dragged = false), lifted ? 400 : 0);
      if (!moved) return;
      this.openTask = null;
      if (task.at === at0) return this.layout();
      this.saveTaskTime(task, at0);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    if (!lifted) return;
    this.draggingTask = task; // Shows it lifted, name and time, before it moves
    el.addEventListener('touchmove', hold, { passive: false });
  }

  // shortcut: moves the task's calendar copy; whether Google Tasks takes the new time from it isn't documented
  private saveTaskTime(task: Task, at0: number) {
    const { event } = task;
    const length = event.endMoment.diff(event.startMoment, 'minutes');
    const before = [event.startMoment, event.endMoment];
    const after = [this.dayStart.add(task.at, 'minutes'), this.dayStart.add(task.at + length, 'minutes')];
    const set = ([start, end]: Moment[]) => {
      [event.startMoment, event.endMoment] = [start, end];
      this.rebuild();
    };
    task.at = at0; // set() rebuilds the tasks from the event's times
    this.change(
      `Task moved to ${this.time(after[0].diff(this.dayStart, 'minutes'))}`,
      () => set(after),
      () => set(before),
      this.saveEvent(event),
      "Couldn't move the task in Google Calendar."
    );
  }

  toggleTask(task: Task | DayTask) {
    const id = task.id;
    if (!id) return;
    const done = !this.isDone(task);
    this.openTask = null;
    if ('event' in task) {
      this.flashedTask = task;
      setTimeout(() => {
        if (this.flashedTask === task) this.flashedTask = null;
        this.cdr.markForCheck();
      }, 1300);
    }
    const date = this.parameters.date;
    this.change(
      done ? 'Task done' : 'Task not done',
      () => this.taskDone.set(id, done),
      () => this.taskDone.set(id, !done),
      () => this.tasksService.setDone(id, date, !!this.taskDone.get(id)),
      "Couldn't update the task in Google Tasks."
    );
  }

  private askForTasksAccess() {
    this.say('Ticking tasks needs access to Google Tasks.', { label: 'Allow', run: () => this.tasksService.allowAccess() });
  }
}
