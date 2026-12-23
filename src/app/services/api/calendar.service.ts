import { Injectable, Injector, signal } from '@angular/core';
import {
  GoogleCalendar,
  GoogleCalendarEvent,
  GoogleCalendarService,
} from '../google/calendar.service';
import { MockCalendarService } from '../mock/calendar.service';
import { Event } from '../../interfaces/event.interface';
import { UtilService, isTask, isWritableCalendar } from '../util.service';
import { CalendarSettings } from '../settings.service';
import { UserService } from './user.service';

const isDeclined = (event: GoogleCalendarEvent) => event.attendees?.some((a) => a.self && a.responseStatus === 'declined') ?? false;

@Injectable()
export class CalendarService {
  constructor(
    private injector: Injector,
    private utilService: UtilService,
    private userService: UserService
  ) {
    this.calendarAPIService = utilService.mockData
      ? this.injector.get(MockCalendarService)
      : this.injector.get(GoogleCalendarService);
  }

  private calendars: GoogleCalendar[] = [];
  private calendarAPIService: GoogleCalendarService | MockCalendarService;

  // A signal behind a plain property, so OnPush templates showing it redraw when it changes
  private addingEvent = signal(false);
  get isAddingEvent() {
    return this.addingEvent();
  }
  set isAddingEvent(value: boolean) {
    this.addingEvent.set(value);
  }

  async getSettings() {
    return this.calendarAPIService.getSettings();
  }

  private eventColours: Promise<Record<string, string>> | null = null;

  /** Cached; on failure events fall back to their calendar colour and the next call retries */
  getEventColours(): Promise<Record<string, string>> {
    this.eventColours ??= this.calendarAPIService.getEventColours().catch((e) => {
      console.warn('Could not load event colours', e);
      this.eventColours = null;
      return {};
    });
    return this.eventColours;
  }

  /** The service worker's copies from the last visit, shown while Google answers: null (or []) when there are none */
  private get cache(): GoogleCalendarService | null {
    return this.calendarAPIService instanceof GoogleCalendarService ? this.calendarAPIService : null;
  }

  async getCachedCalendars(): Promise<GoogleCalendar[] | null> {
    const calendars = await this.cache?.getCalendars(true).catch(() => null);
    return calendars?.sort((a, b) => this.getCalendarName(a).localeCompare(this.getCalendarName(b))) ?? null;
  }

  async getCachedEvents(start: Date, end: Date, calendarId: string): Promise<GoogleCalendarEvent[]> {
    return (await this.cache?.getEvents(start, end, calendarId, true).catch(() => null)) ?? [];
  }

  async getCachedEventColours(): Promise<Record<string, string>> {
    return (await this.cache?.getEventColours(true).catch(() => null)) ?? {};
  }

  async getCalendars(): Promise<GoogleCalendar[]> {
    if (this.calendars.length == 0) {
      const calendars = await this.calendarAPIService.getCalendars();
      this.calendars = calendars;
    }

    this.calendars.sort((a, b) => this.getCalendarName(a).localeCompare(this.getCalendarName(b)));

    return this.calendars;
  }

  async getEvents(start: Date, end: Date, calendarId: string): Promise<GoogleCalendarEvent[]> {
    return this.calendarAPIService.getEvents(start, end, calendarId);
  }

  /**
   * Every allowed calendar's events in a date range, in parallel, filtered by its settings.
   * cacheOnly: the service worker's copy from the last visit instead of the network (see getCachedEvents).
   * A calendar that fails is left out; throws when they all do, which isn't the same as an empty year
   */
  async getEventsIn(calendars: GoogleCalendar[], settings: CalendarSettings[], start: Date, end: Date, cacheOnly = false): Promise<Event[]> {
    const perCalendar = await Promise.allSettled(
      calendars
        .filter((calendar) => settings.find((cal) => cal.id === calendar.id)?.allowed ?? false)
        .map((calendar) => this.getCalendarEvents(calendar, settings, start, end, cacheOnly))
    );
    const failed = perCalendar.filter((result) => result.status === 'rejected');
    failed.forEach((result) => console.warn('Could not load a calendar', result.reason));
    if (failed.length && failed.length === perCalendar.length) throw failed[0].reason;
    return perCalendar.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  }

  private async getCalendarEvents(
    calendar: GoogleCalendar,
    settings: CalendarSettings[],
    start: Date,
    end: Date,
    cacheOnly: boolean
  ): Promise<Event[]> {
    const calendarSettings = settings.find((cal) => cal.id === calendar.id);

    // The colour palette is cached and shared, so it loads alongside the events
    const [googleEvents, eventColours] = await Promise.all([
      cacheOnly ? this.getCachedEvents(start, end, calendar.id) : this.getEvents(start, end, calendar.id),
      cacheOnly ? this.getCachedEventColours() : this.getEventColours(),
    ]);

    return googleEvents
      // remove recurring and declined events; tasks stay (recurring ones too), as they only show in the day panel
      .filter(
        (event) =>
          (event.recurringEventId == null ||
            isTask(event) ||
            (calendarSettings?.allowRecurring && // Show recurring if enabled
              (event.eventType != 'birthday' || calendarSettings?.allowBirthdays))) && // Show birthdays if enabled (birthdays are recurring)
          (calendarSettings?.showDeclinedEvents || !isDeclined(event))
      )
      .map((event) =>
        this.utilService.googleEventToEvent(
          event,
          (event.colorId && eventColours[event.colorId]) || calendar.backgroundColor,
          calendar.id,
          calendar.defaultReminders,
          isWritableCalendar(calendar)
        )
      );
  }

  async deleteEvents(events: Event[]): Promise<void> {
    return this.calendarAPIService.deleteEvents(events);
  }

  async createEvent(event: Event): Promise<Event> {
    const gcalEvent = await this.calendarAPIService.createEvent(event);
    const defaults = this.calendars.find((c) => c.id === event.calendarId)?.defaultReminders;
    return this.utilService.googleEventToEvent(gcalEvent, event.colour, event.calendarId, defaults);
  }

  async updateEvent(event: Event): Promise<void> {
    await this.calendarAPIService.updateEvent(event);
  }

  async updateEvents(events: Event[]): Promise<void> {
    return this.calendarAPIService.updateEvents(events);
  }

  async moveEvent(event: Event, originalCalendarId: string): Promise<GoogleCalendarEvent | void> {
    return this.calendarAPIService.moveEvent(event, originalCalendarId);
  }

  // Util
  getCalendarName(calendar: GoogleCalendar): string {
    const calendarName = calendar.summaryOverride || calendar.summary;
    return calendarName == this.userService.emailAddress ? '⭐ Events' : calendarName;
  }
}
