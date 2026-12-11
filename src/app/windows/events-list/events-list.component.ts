import { Component } from '@angular/core';
import moment from 'moment';
import { WindowParameters, WindowsService } from '../windows.service';


import { Event, EventDisplayDetails } from '../../interfaces/event.interface';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import { CalendarService } from '../../services/api/calendar.service';
import { UtilService, canEditEvent, isTask } from '../../services/util.service';
import { CountdownsService, dayPinId } from '../../services/countdowns.service';
import { FeaturesService } from '../../services/features.service';
import { EditEventParameters } from '../event-edit/event-edit.component';
import { GoogleCalendar } from '../../services/google/calendar.service';
import { AuthService } from '../../services/api/auth.service';
import { UserService } from '../../services/api/user.service';

export interface EventsListParameters extends WindowParameters {
  events: Event[];
  /** Called as soon as an edited event is saved, so the calendar updates without another Save */
  onEventUpdated?: (event: Event) => void;
  /** Opens the map of where to be on this day */
  onShowMap?: () => void;
  /** Another day's events, for the previous/next arrows; null when that day isn't loaded (another year) */
  eventsOn?: (date: Date) => Event[] | null;
}

@Component({
  selector: 'app-events-list',
  imports: [IconComponent],
  templateUrl: './events-list.component.html',
  styleUrl: './events-list.component.css',
})
export class EventsListComponent {
  trashIcon = lucide.Trash2;
  closeIcon = lucide.X;
  lockIcon = lucide.Lock;
  pinIcon = lucide.Pin;
  mapIcon = lucide.MapPin;
  prevIcon = lucide.ChevronLeft;
  nextIcon = lucide.ChevronRight;
  dayPinId = '';

  // Properties
  parameters: EventsListParameters;
  events: EventDisplayDetails[] = [];
  eventsToDelete: Event[] = [];
  isSaving: boolean = false;

  availableCalendars: GoogleCalendar[] = [];

  constructor(
    public utilService: UtilService,
    public windowsService: WindowsService,
    private calendarService: CalendarService,
    public authService: AuthService,
    public userService: UserService,
    public countdowns: CountdownsService,
    public features: FeaturesService
  ) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as EventsListParameters;
  }

  hasPlaces() {
    return this.events.some((e) => !!e.location?.trim());
  }

  async ngOnInit(): Promise<void> {
    this.showDay();
    this.availableCalendars = await this.calendarService.getCalendars();
  }

  private showDay() {
    this.dayPinId = dayPinId(this.parameters.date);
    this.events = this.parameters.events.map(this.eventToDisplayEvent.bind(this));
    this.sortEvents();
  }

  private dayAfter(days: number): Date {
    const d = this.parameters.date;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
  }

  canSwitchDay(days: number): boolean {
    return !!this.parameters.eventsOn?.(this.dayAfter(days));
  }

  /** Moves the panel a day back or forward; events marked for deletion stay marked */
  switchDay(days: number) {
    const date = this.dayAfter(days);
    const events = this.parameters.eventsOn?.(date);
    if (!events) return;
    this.parameters.date = date;
    this.parameters.events = events.filter((e) => !this.eventsToDelete.some((d) => d.id === e.id));
    this.showDay();
  }

  get taskCount(): number {
    return this.events.filter(isTask).length;
  }

  /** Tasks are sorted last; the first one opens their section */
  startsTasks(index: number): boolean {
    return isTask(this.events[index]) && (index === 0 || !isTask(this.events[index - 1]));
  }

  sortEvents(): void {
    // Tasks after events, then by start time, if same, by end time
    this.events.sort((a, b) => {
      const taskDiff = Number(isTask(a)) - Number(isTask(b));
      if (taskDiff) return taskDiff;
      const startDiff = a.startMoment.diff(b.startMoment);
      if (startDiff == 0) return a.endMoment.diff(b.endMoment) || a.startMoment.diff(b.startMoment);
      return startDiff;
    });
  }

  eventToDisplayEvent(event: Event): EventDisplayDetails {
    const startsAtMidnight = event.startMoment.hour() === 0 && event.startMoment.minute() === 0;
    const endsAtMidnight = event.endMoment.hour() === 0 && event.endMoment.minute() === 0;
    const endsTonightAtMidnight =
      endsAtMidnight &&
      event.endMoment.clone().subtract(1, 'day').isSame(this.parameters.date, 'day');

    const startsBeforeDate = event.startMoment.isBefore(this.parameters.date, 'day');
    const endsAfterDate =
      event.endMoment.isAfter(this.parameters.date, 'day') && !endsTonightAtMidnight;

    const isAllDay = (startsBeforeDate || startsAtMidnight) && (endsAfterDate || endsAtMidnight);

    return {
      ...event,
      isAllDay,
      startsBefore: startsBeforeDate,
      endsAfter: endsAfterDate,
      canEdit: canEditEvent(event, this.userService.emailAddress),
    };
  }

  /** Countdowns are for what's still to come */
  canPin(event: Event): boolean {
    return this.features.isOn('countdowns') && event.endMoment.isAfter();
  }

  /** Today or later: a day that's over has nothing to count down to */
  canPinDay(): boolean {
    return this.features.isOn('countdowns') && !moment(this.parameters.date).isBefore(moment(), 'day');
  }

  getTime(event: EventDisplayDetails): string {
    if (event.isAllDay) return 'All day';

    if (event.startsBefore) return `→ ${event.endMoment.format("HH:mm")}`;
    if (event.endsAfter) return `${event.startMoment.format("HH:mm")} →`;

    return `${event.startMoment.format("HH:mm")} – ${event.endMoment.format("HH:mm")}`;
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
      } as EditEventParameters,
      null,
      (updatedEvent: EventDisplayDetails) => {
        // on SAVE
        if (updatedEvent) {
          // Follow the (possibly new) calendar's colour, unless the event has its own
          if (!updatedEvent.colorId)
            updatedEvent.colour = this.utilService.getCalendarColour(
              updatedEvent.calendarId,
              this.availableCalendars
            );

          // Update time display
          const { isAllDay, startsBefore, endsAfter } = this.eventToDisplayEvent(updatedEvent);
          updatedEvent.isAllDay = isAllDay;
          updatedEvent.startsBefore = startsBefore;
          updatedEvent.endsAfter = endsAfter;

          // Already saved to Google by the editor; show it in the calendar now
          this.parameters.onEventUpdated?.(updatedEvent);
          this.sortEvents();
        }
      },
      () => {
        // on BACK
        Object.assign(event, originalEvent);
      }
    );
  }

  calendarName(event: Event): string {
    const calendar = this.availableCalendars.find((c) => c.id === event.calendarId);
    return calendar ? this.calendarService.getCalendarName(calendar) : '';
  }

  tryOpenEvent(event: EventDisplayDetails): void {
    if (event.htmlLink) window.open(event.htmlLink, '_blank');
  }

  removeEvent(event: Event): void {
    this.eventsToDelete.push(event);
    this.events = this.events!.filter((e) => e.id !== event.id);
  }

  async saveChanges(): Promise<void> {
    this.isSaving = true;
    await this.calendarService.deleteEvents(this.eventsToDelete);
    this.isSaving = false;
    this.countdowns.unpin(...this.eventsToDelete.map((event) => event.id));

    this.windowsService.closeWindow({
      deletedEvents: this.eventsToDelete,
      updatedEvents: [],
    });
  }
}
