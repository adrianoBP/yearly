import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as lucide from 'lucide';
import moment from 'moment';
import { parseEventText } from '../src/app/features/text-event';
import { Event } from '../src/app/interfaces/event.interface';
import { CalendarService } from '../src/app/services/api/calendar.service';
import { CountdownsService } from '../src/app/services/countdowns.service';
import { DatePickerComponent } from '../src/app/shared/date-picker/date-picker.component';
import { IconComponent } from '../src/app/shared/icon/icon.component';
import { TimePickerComponent } from '../src/app/shared/time-picker/time-picker.component';

/** A new event filled in from text, to check and save to the main calendar */
@Component({
  selector: 'app-event-form',
  imports: [FormsModule, DatePickerComponent, IconComponent, TimePickerComponent],
  templateUrl: './event-form.component.html',
  styleUrl: './event-form.component.css',
})
export class EventFormComponent implements OnInit {
  text = input.required<string>();
  /** The saved event, or null when the user went back */
  closed = output<Event | null>();

  private calendar = inject(CalendarService);
  private countdowns = inject(CountdownsService);
  backIcon = lucide.ArrowLeft;
  loadingIcon = lucide.LoaderCircle;
  clockIcon = lucide.Clock;
  placeIcon = lucide.MapPin;
  pinIcon = lucide.Pin;

  title = signal('');
  location = signal('');
  allDay = signal(false);
  startDate = signal(moment().format('YYYY-MM-DD'));
  /** The last day, for all-day events too */
  endDate = signal(moment().format('YYYY-MM-DD'));
  startTime = signal('09:00');
  endTime = signal('10:00');
  pin = signal(true);

  dateFound = signal(true);
  error = signal('');
  saving = signal(false);

  ngOnInit() {
    const parsed = parseEventText(this.text());
    this.title.set(parsed?.title || this.text().trim());
    setTimeout(() => document.getElementById('title')?.focus());
    this.dateFound.set(parsed != null);
    if (!parsed) return;
    const start = moment(parsed.start);
    const end = moment(parsed.end);
    this.location.set(parsed.location ?? '');
    this.allDay.set(parsed.allDay);
    this.startDate.set(start.format('YYYY-MM-DD'));
    // All-day events end at midnight after the last day
    this.endDate.set((parsed.allDay ? end.clone().subtract(1, 'day') : end).format('YYYY-MM-DD'));
    if (parsed.allDay) return;
    this.startTime.set(start.format('HH:mm'));
    this.endTime.set(end.format('HH:mm'));
  }

  setStartDate(date: string) {
    this.startDate.set(date);
    if (this.endDate() < date) this.endDate.set(date);
  }

  async save() {
    const startMoment = moment(`${this.startDate()} ${this.allDay() ? '00:00' : this.startTime()}`);
    const endMoment = this.allDay() ? moment(this.endDate()).add(1, 'day') : moment(`${this.endDate()} ${this.endTime()}`);
    this.error.set(endMoment.isAfter(startMoment) ? '' : 'The end must be after the start.');
    if (this.error() || this.saving()) return;
    this.saving.set(true);
    try {
      const event = await this.calendar.createEvent({
        title: this.title().trim(),
        location: this.location().trim(),
        calendarId: 'primary', // Google's name for the main calendar
        colour: 'var(--primary)', // Until the calendar's own loads
        startMoment,
        endMoment,
      } as Event);
      if (this.pin()) this.countdowns.toggle(event);
      this.closed.emit(event);
    } catch (e) {
      console.error(e);
      this.error.set("Couldn't save to Google Calendar. Try again.");
    } finally {
      this.saving.set(false);
    }
  }
}
