import { Inject, Injectable, signal } from '@angular/core';
import moment from 'moment';
import { GoogleCalendar, GoogleCalendarEvent, GoogleReminder } from './google/calendar.service';
import { Event } from '../interfaces/event.interface';

@Injectable()
export class UtilService {
  /** The Yearly server's address even while it's down; empty when not set up */
  readonly serverAddress: string;

  constructor(
    @Inject('version') readonly version: string,
    @Inject('mockData') readonly mockData: boolean,
    @Inject('googleClientId') readonly googleClientId: string,
    @Inject('googleLoginScopes') readonly googleLoginScopes: string,
    @Inject('serverUrl') serverUrl: string
  ) {
    this.serverAddress = serverUrl.replace(/\/$/, '');
    // The docs' example address left in place would send requests nowhere: treat it as not set up
    if (/example\.com|your-domain/.test(this.serverAddress)) {
      console.warn(`serverUrl is still the example (${serverUrl}): set it to https://api.<your app's domain>`);
      this.serverAddress = '';
    }
  }

  /** Set by ServerService */
  readonly serverDown = signal(false);

  /** The Yearly server (server/yearly-server.mjs), without a trailing slash; empty when not set up, or while it's down */
  get serverUrl() {
    return this.serverDown() ? '' : this.serverAddress;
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
      hasGuests: event.attendees?.some((guest) => !guest.self) ?? false,
      repeats: event.recurringEventId != null,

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
