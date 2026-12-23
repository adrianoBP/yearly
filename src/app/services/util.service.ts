import { Inject, Injectable, signal } from '@angular/core';
import moment from 'moment';
import { GoogleCalendar } from './google/calendar.service';
import { GoogleCalendarEvent, GoogleReminder } from './google/calendar.service';
import { Event } from '../interfaces/event.interface';

@Injectable()
export class UtilService {
  private _version: string;
  private _mockData: boolean;
  private _googleClientId: string;
  private _googleLoginScopes: string;
  private _serverUrl: string;

  constructor(
    @Inject('version') version: string,
    @Inject('mockData') mockData: boolean,
    @Inject('googleClientId') googleClientId: string,
    @Inject('googleLoginScopes') googleLoginScopes: string,
    @Inject('serverUrl') serverUrl: string
  ) {
    this._serverUrl = serverUrl.replace(/\/$/, '');
    // The docs' example address left in place would send requests nowhere: treat it as not set up
    if (/example\.com|your-domain/.test(this._serverUrl)) {
      console.warn(`serverUrl is still the example (${serverUrl}): set it to https://api.<your app's domain>`);
      this._serverUrl = '';
    }
    this._version = version;
    this._mockData = mockData;
    this._googleClientId = googleClientId;
    this._googleLoginScopes = googleLoginScopes;
  }

  get version() {
    return this._version;
  }

  get mockData() {
    return this._mockData;
  }

  get googleClientId() {
    return this._googleClientId;
  }

  get googleLoginScopes() {
    return this._googleLoginScopes;
  }

  /** Set by ServerService */
  readonly serverDown = signal(false);

  /** The Yearly server (server/yearly-server.mjs), without a trailing slash; empty when not set up, or while it's down */
  get serverUrl() {
    return this.serverDown() ? '' : this._serverUrl;
  }

  /** The Yearly server's address even while it's down; empty when not set up */
  get serverAddress() {
    return this._serverUrl;
  }

  getFormattedDate(date: Date, format: string = 'ddd, Do MMMM YYYY'): string {
    return moment(date).format(format); // Format: 'Mon, 1 January 2021'
  }

  googleEventToEvent(
    event: GoogleCalendarEvent,
    backgroundColor: string,
    calendarId: string,
    defaultReminders: GoogleReminder[] = [],
    canWrite = true
  ): Event {
    // dateTime carries its UTC offset, so moment parses it straight into local time
    const startMoment = moment(event.start.date ?? event.start.dateTime);
    const endMoment = moment(event.end.date ?? event.end.dateTime);

    return {
      id: event.id,
      title: event.summary,
      description: event.description,
      location: event.location,
      colour: backgroundColor,
      eventType: event.eventType,
      colorId: event.colorId,
      creator: event.creator,
      organizer: event.organizer,
      htmlLink: event.htmlLink,

      calendarId: calendarId,
      canWrite,
      reminders: popupMinutes(event.reminders?.useDefault === false ? event.reminders.overrides : defaultReminders),
      googleReminders: event.reminders,

      startMoment,
      endMoment,
    } as Event;
  }

  getCalendarColour(calendarId: string, calendars: GoogleCalendar[]): string {
    const calendar = calendars.find((c) => c.id === calendarId);
    return calendar ? calendar.backgroundColor : '';
  }
}

/** Minutes before the start of each popup reminder (email ones aren't notifications) */
export const popupMinutes = (reminders: GoogleReminder[] = []) =>
  reminders.filter((r) => r.method === 'popup').map((r) => r.minutes);

/** Google's "Make changes…" sharing levels; "See all event details" and "See only free/busy" are read-only */
export const isWritableCalendar = (calendar: { accessRole: string }) =>
  calendar.accessRole === 'owner' || calendar.accessRole === 'writer';

/** Only the user's own normal events, or events on shared group calendars, on calendars they may change */
export const canEditEvent = (event: Event, email: string) =>
  event.eventType === 'default' &&
  event.canWrite !== false &&
  // self: Google's own "that's you", which holds even when the email hasn't loaded (it loads in the background)
  !!(event.creator?.self || event.creator?.email === email || event.isGroupCalendar);

/** Google copies timed Google Tasks into the calendar as focus-time events that link back to the task */
export const isTask = (event: Pick<Event, 'eventType' | 'description'>) =>
  event.eventType === 'focusTime' && !!event.description?.includes('tasks.google.com/task/');
