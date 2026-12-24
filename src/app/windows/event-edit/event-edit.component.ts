import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import moment from 'moment';
import { Event, EventDisplayDetails } from '../../interfaces/event.interface';
import { AuthService } from '../../services/api/auth.service';
import { CalendarService } from '../../services/api/calendar.service';
import { GoogleCalendar } from '../../services/google/calendar.service';
import { SettingsService } from '../../services/settings.service';
import { isWritableCalendar, popupMinutes } from '../../services/util.service';
import { WindowParameters, WindowsService } from '../windows.service';
import { DatePickerComponent } from '../../shared/date-picker/date-picker.component';
import { TimePickerComponent } from '../../shared/time-picker/time-picker.component';
import { EventExtrasComponent } from './event-extras/event-extras.component';
import { FeaturesService } from '../../services/features.service';
import { CountdownsService } from '../../services/countdowns.service';
import { isAllDay } from '../../features/all-day';
import { descriptionHtml } from '../../features/description';
import { mapsUrl } from '../../features/itinerary';
import { parseEventText } from '../../features/text-event';
import { keepUnsavedEvent } from './unsaved-event';

export interface EditEventParameters extends WindowParameters {
  isNewEvent: boolean;
  event: EventDisplayDetails;
  /** Opened from "Type it": start in the plain-text box */
  focusQuickAdd?: boolean;
  /** The other events of that day, for travel times between them */
  neighbours?: Event[];
  /** Deletes the event once the editor has closed; without it there's no Delete button */
  onDelete?: () => void;
  /** The event as it is in Google, when it comes back unsaved from signing in again (unsaved-event.ts) */
  original?: Event;
}

@Component({
  selector: 'app-event-edit',
  imports: [FormsModule, IconComponent, DatePickerComponent, TimePickerComponent, EventExtrasComponent],
  templateUrl: './event-edit.component.html',
  styleUrl: './event-edit.component.css',
})
export class EventEditComponent {
  closeIcon = lucide.X;
  bellIcon = lucide.Bell;
  plusIcon = lucide.Plus;
  clockIcon = lucide.Clock;
  calendarIcon = lucide.Calendar;
  lockIcon = lucide.Lock;
  locationIcon = lucide.MapPin;
  mapIcon = lucide.MapPinned;
  descriptionIcon = lucide.TextAlignStart;
  externalIcon = lucide.ExternalLink;
  pinIcon = lucide.Pin;
  trashIcon = lucide.Trash2;
  mapsUrl = mapsUrl;

  parameters: EditEventParameters;
  /** Redraws after the awaits below: OnPush only notices this view's own events */
  private cdr = inject(ChangeDetectorRef);

  // Properties
  calendars: GoogleCalendar[] = [];
  originalEvent: Event;
  isSaving: boolean = false;
  saveError = '';

  // Selection values. For all-day events eventEndDate is the last day (inclusive).
  isAllDay = false;
  eventStartDate: string | null = null;
  eventStartTime: string | null = null;
  eventEndDate: string | null = null;
  eventEndTime: string | null = null;
  selectedCalendar: GoogleCalendar | null = null;

  constructor(
    public calendarService: CalendarService,
    public windowsService: WindowsService,
    private settingsService: SettingsService,
    public features: FeaturesService,
    public countdowns: CountdownsService,
    public auth: AuthService
  ) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as EditEventParameters;
    // Make a copy of the event to allow for cancelling changes
    this.originalEvent = this.parameters.original ?? { ...this.parameters.event };
    if (this.parameters.original) this.saveError = "This isn't saved yet: your sign-in ran out. Check it, then save.";
    auth.leaving.pipe(takeUntilDestroyed()).subscribe(() => this.keepUnsaved());
  }

  async ngOnInit() {
    const { startMoment, endMoment } = this.parameters.event;
    this.isAllDay = isAllDay(this.parameters.event) && endMoment.isAfter(startMoment);

    this.eventStartDate = startMoment.format('YYYY-MM-DD');
    // Google all-day events end at midnight after the last day; show the last day instead
    this.eventEndDate = (this.isAllDay ? endMoment.clone().subtract(1, 'day') : endMoment).format(
      'YYYY-MM-DD'
    );
    this.eventStartTime = startMoment.format('HH:mm');
    this.eventEndTime = endMoment.format('HH:mm');

    this.calendars = await this.getCalendars();
    this.selectedCalendar =
      this.calendars.find((calendar) => calendar.id === this.parameters.event.calendarId) ||
      (this.parameters.isNewEvent && (this.calendars.find((calendar) => calendar.primary) || this.calendars[0])) ||
      null;
    this.cdr.markForCheck();

    // A new event starts with typing its title; an existing one is mostly read, so no field (and no phone keyboard) jumps up
    if (this.parameters.isNewEvent) document.getElementById(this.parameters.focusQuickAdd ? 'quick-add' : 'event-title')?.focus();
  }

  /** Signing in again leaves the page: what's typed here opens again afterwards (HomeComponent) */
  private keepUnsaved() {
    this.applyQuickAdd();
    const { isNewEvent } = this.parameters;
    const event = { ...this.parameters.event, calendarId: this.selectedCalendar?.id || this.parameters.event.calendarId };
    const { start, end } = this.getRange();
    if (start.isValid() && end.isValid()) [event.startMoment, event.endMoment] = [start, end];
    if (isNewEvent || JSON.stringify(event) !== JSON.stringify(this.originalEvent))
      keepUnsavedEvent({ event, original: this.originalEvent, isNewEvent });
  }

  /** Countdowns are for what's still to come */
  canPin(): boolean {
    return !this.parameters.isNewEvent && this.features.isOn('countdowns') && this.originalEvent.endMoment.isAfter();
  }

  /** Unsaved changes are dropped (back), then the opener deletes it, with its own undo */
  delete() {
    this.windowsService.back();
    this.parameters.onDelete!();
  }

  async getCalendars(): Promise<GoogleCalendar[]> {
    const settings = this.settingsService.getSettings();
    const allowedCalendars = settings.showDisabledCalendars
      ? []
      : settings.calendars.filter((cal) => cal.allowed).map((cal) => cal.id);
    return (await this.calendarService.getCalendars()).filter(
      (calendar) =>
        (allowedCalendars.length == 0 || allowedCalendars.includes(calendar.id)) &&
        isWritableCalendar(calendar)
    );
  }

  toggleAllDay() {
    this.isAllDay = !this.isAllDay;
    // Coming from all-day, give the event a sensible one-hour slot
    if (!this.isAllDay && this.eventStartTime === '00:00' && this.eventEndTime === '00:00') {
      this.eventStartTime = '09:00';
      this.eventEndTime = '10:00';
    }
  }

  // Keep the end from landing before the start when the start date moves
  onStartDateChange() {
    if (this.eventStartDate && this.eventEndDate && this.eventEndDate < this.eventStartDate)
      this.eventEndDate = this.eventStartDate;
  }

  /** Start and end as Google expects them: all-day events end at midnight after the last day */
  private getRange(): { start: moment.Moment; end: moment.Moment } {
    if (this.isAllDay) {
      return {
        start: moment(this.eventStartDate, 'YYYY-MM-DD', true),
        end: moment(this.eventEndDate, 'YYYY-MM-DD', true).add(1, 'day'),
      };
    }
    return {
      start: moment(`${this.eventStartDate} ${this.eventStartTime}`, 'YYYY-MM-DD HH:mm', true),
      end: moment(`${this.eventEndDate} ${this.eventEndTime}`, 'YYYY-MM-DD HH:mm', true),
    };
  }

  quickText = '';
  quickNote = '';

  /** Fills the fields from text like "dinner Friday 8pm at Rosie's" */
  applyQuickAdd() {
    const text = this.quickText.trim();
    if (!text) return;
    const parsed = parseEventText(text);
    if (parsed == null) {
      this.parameters.event.title = text;
      this.quickNote = "Couldn't find a date in that. Set it below.";
      return;
    }
    const start = moment(parsed.start);
    const end = moment(parsed.end);
    this.parameters.event.title = parsed.title || this.parameters.event.title;
    if (parsed.location) this.parameters.event.location = parsed.location;
    this.isAllDay = parsed.allDay;
    this.eventStartDate = start.format('YYYY-MM-DD');
    this.eventEndDate = (parsed.allDay ? end.clone().subtract(1, 'day') : end).format('YYYY-MM-DD');
    if (!parsed.allDay) {
      this.eventStartTime = start.format('HH:mm');
      this.eventEndTime = end.format('HH:mm');
    }
    this.quickText = '';
    this.quickNote = 'Filled in below. Check it, then save.';
  }

  editingDescription = false;

  get formattedDescription(): string {
    return descriptionHtml(this.parameters.event.description);
  }

  editDescription() {
    this.editingDescription = true;
    setTimeout(() => document.getElementById('event-description')?.focus());
  }

  /** Links open in a new tab; a click anywhere else on the text starts editing */
  onDescriptionClick(e: MouseEvent) {
    const link = (e.target as HTMLElement).closest('a');
    if (link) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else if (this.parameters.event.canEdit) {
      this.editDescription();
    }
  }

  /** For the extras section: plain strings so change detection sees no change until the dates do */
  get rangeStart(): string {
    const { start, end } = this.getRange();
    return start.isValid() && end.isValid() ? start.format() : '';
  }

  get rangeEnd(): string {
    const { start, end } = this.getRange();
    return start.isValid() && end.isValid() ? end.format() : '';
  }

  // ---- Notifications (Google's popup reminders) ----

  /** The add-notification choices are showing */
  choosingReminder = false;

  /** The event's own, or for an untouched new event its calendar's defaults */
  get reminders(): number[] {
    return this.parameters.event.reminders ?? popupMinutes(this.selectedCalendar?.defaultReminders);
  }

  /** Google allows 5 reminders, email ones included */
  get canAddReminder(): boolean {
    return this.reminders.length + this.emailReminders().length < 5;
  }

  get reminderChoices(): number[] {
    // All-day reminders count back from midnight: 900 is the day before at 09:00
    const choices = this.isAllDay ? [0, 900, 2340, 9540] : [0, 5, 10, 15, 30, 60, 120, 180, 1440, 2880, 10080];
    return choices.filter((minutes) => !this.reminders.includes(minutes));
  }

  reminderLabel(minutes: number): string {
    if (this.isAllDay) {
      const days = Math.ceil(minutes / 1440);
      const time = moment().startOf('day').add(days * 1440 - minutes, 'minutes').format('HH:mm');
      return `${days === 0 ? 'On the day' : days === 1 ? '1 day before' : `${days} days before`} at ${time}`;
    }
    if (minutes === 0) return 'At start';
    const [n, unit] =
      minutes % 10080 === 0 ? [minutes / 10080, 'week'] : minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
    return `${n} ${unit}${n === 1 ? '' : 's'} before`;
  }

  addReminder(minutes: number) {
    this.setReminders([...this.reminders, minutes]);
    this.choosingReminder = false;
  }

  removeReminder(minutes: number) {
    this.setReminders(this.reminders.filter((m) => m !== minutes));
  }

  /** Email reminders aren't shown, but are kept when the popup ones change */
  private emailReminders() {
    const raw = this.parameters.event.googleReminders;
    const current = raw?.useDefault === false ? raw.overrides : this.selectedCalendar?.defaultReminders;
    return (current ?? []).filter((r) => r.method === 'email');
  }

  private setReminders(minutes: number[]) {
    const popups = [...new Set(minutes)].sort((a, b) => a - b);
    this.parameters.event.reminders = popups;
    this.parameters.event.googleReminders = {
      useDefault: false,
      overrides: [...popups.map((m) => ({ method: 'popup' as const, minutes: m })), ...this.emailReminders()],
    };
  }

  async saveChanges(): Promise<void> {
    if (!this.canSave || this.isSaving) return;
    this.isSaving = true;
    this.saveError = '';

    const { start, end } = this.getRange();
    this.parameters.event.startMoment = start;
    this.parameters.event.endMoment = end;

    let event = this.parameters.event;
    this.parameters.event.calendarId = this.selectedCalendar?.id || '';

    try {
      if (this.parameters.isNewEvent) {
        event = { ...(await this.createEvent()) };
      } else {
        await this.updateEvent();
      }
    } catch (e) {
      // Keep the panel open with the user's input so they can retry
      console.error(e);
      this.saveError = this.auth.needsSignIn
        ? "This isn't saved yet: your sign-in ran out. Sign in again, and it will still be here."
        : "Couldn't save to Google Calendar. Try again.";
      return;
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }

    this.windowsService.closeWindow(event);
  }

  private async createEvent(): Promise<EventDisplayDetails> {
    const event = (await this.calendarService.createEvent(this.parameters.event)) as EventDisplayDetails;
    event.colour = this.selectedCalendar?.backgroundColor || event.colour;
    return event;
  }

  private async updateEvent() {
    // Update the event using the original calendar ID
    await this.calendarService.updateEvent({
      ...this.parameters.event,
      calendarId: this.originalEvent.calendarId,
    });

    // Move the event if the calendar has changed
    if (this.parameters.event.calendarId !== this.originalEvent.calendarId) {
      await this.calendarService.moveEvent(this.parameters.event, this.originalEvent.calendarId);
    }
  }

  /** Who organised the event, when it was someone else (group calendars only have an id) */
  get organiser(): string | null {
    const organizer = this.parameters.event.organizer;
    if (!organizer?.email || organizer.self || organizer.email.endsWith('calendar.google.com')) return null;
    return organizer.email;
  }

  get canSave(): boolean {
    if (this.selectedCalendar == null || !this.parameters.event.title?.trim()) return false;
    const { start, end } = this.getRange();
    return start.isValid() && end.isValid() && end.isAfter(start);
  }
}
