import { Injectable } from '@angular/core';
import { GoogleCalendar, GoogleCalendarEvent } from '../google/calendar.service';
import { Event } from '../../interfaces/event.interface';

@Injectable({ providedIn: 'root' })
export class MockCalendarService {
  isLoggedIn?: boolean;

  constructor() {}

  async getSettings() {}

  // Google's standard event palette
  async getEventColours(): Promise<Record<string, string>> {
    return {
      '1': '#a4bdfc', '2': '#7ae7bf', '3': '#dbadff', '4': '#ff887c',
      '5': '#fbd75b', '6': '#ffb878', '7': '#46d6db', '8': '#e1e1e1',
      '9': '#5484ed', '10': '#51b749', '11': '#dc2127',
    };
  }

  // A sample year for trying the app without Google, also used for the README screenshots (docs/screenshots/take.mjs)
  async getCalendars(): Promise<GoogleCalendar[]> {
    const cal = (id: string, summary: string, backgroundColor: string, accessRole: string, primary = false) =>
      ({ kind: 'calendar#calendarListEntry', id, summary, backgroundColor, foregroundColor: '#000', accessRole, primary, selected: true }) as unknown as GoogleCalendar;
    return [
      cal('alex@example.com', 'Personal', '#7986cb', 'owner', true),
      cal('work@example.com', 'Work', '#33b679', 'owner'),
      cal('family@group.calendar.google.com', 'Family', '#f6bf26', 'writer'),
      cal('en.uk#holiday@group.v.calendar.google.com', 'Holidays in United Kingdom', '#0b8043', 'reader'),
    ];
  }

  async getEvents(start: Date, end: Date, calendarId: string): Promise<GoogleCalendarEvent[]> {
    const y = start.getFullYear() === end.getFullYear() ? start.getFullYear() : end.getFullYear();
    const pad = (n: number) => String(n).padStart(2, '0');
    const day = (m: number, d: number, yy = y) => `${yy}-${pad(m)}-${pad(d)}`;
    const next = (m: number, d: number) => { const t = new Date(y, m - 1, d + 1); return day(t.getMonth() + 1, t.getDate(), t.getFullYear()); };
    let n = 0;
    const me = { email: 'alex@example.com', self: true };
    const allDay = (title: string, m: number, d: number, m2 = m, d2 = d, location?: string) =>
      ({ id: `${calendarId}-${y}-${n++}`, summary: title, location, creator: me, organizer: me, start: { date: day(m, d) }, end: { date: next(m2, d2) }, eventType: 'default' });
    const timed = (title: string, m: number, d: number, from: string, to: string, location?: string) =>
      ({ id: `${calendarId}-${y}-${n++}`, summary: title, location, creator: me, organizer: me,
         start: { dateTime: new Date(`${day(m, d)}T${from}:00`).toISOString() }, end: { dateTime: new Date(`${day(m, d)}T${to}:00`).toISOString() }, eventType: 'default' });
    const task = (title: string, m: number, d: number, at: string, taskId: string) => ({
      ...timed(title, m, d, at, at.replace(/:\d\d/, ':30')),
      eventType: 'focusTime',
      description: `https://tasks.google.com/task/${taskId}`,
    });
    const weekly = (title: string, firstMonth: number, lastMonth: number, weekday: number, from: string, to: string, location?: string) => {
      const out = [];
      for (let t = new Date(y, firstMonth - 1, 1); t.getMonth() <= lastMonth - 1 && t.getFullYear() === y; t.setDate(t.getDate() + 1))
        if (t.getDay() === weekday) out.push(timed(title, t.getMonth() + 1, t.getDate(), from, to, location));
      return out;
    };
    const events: Record<string, any[]> = {
      'alex@example.com': [
        allDay('Ski trip', 2, 7, 2, 14, 'Chamonix'),
        timed('Dentist', 3, 6, '09:00', '09:30', 'Smile Dental, Glasgow'),
        allDay('Lisbon', 5, 1, 5, 5, 'Lisbon'),
        allDay("Sam & Jo's wedding", 6, 13),
        timed("Dinner at Rosie's", 9, 18, '19:30', '22:00', "Rosie's, Glasgow"),
        allDay('Edinburgh Fringe', 8, 14, 8, 16, 'Edinburgh'),
        timed('Theatre: Hamilton', 12, 17, '19:30', '22:00', 'Theatre Royal, Glasgow'),
        timed('Drinks with Chris', 12, 17, '22:15', '23:30', 'The Pot Still, Glasgow'),
        {
          ...timed('Flight FR 1234 to Rome', 12, 20, '08:10', '12:05', 'Glasgow Airport'),
          description: 'Booking ref K7Q2ZP, GLA-FCO, seat 14A\n\n## Before leaving\n- [x] Online check-in\n- [ ] Pack the adapter\n- [ ] Euros for the taxi',
        },
        allDay('Rome', 12, 20, 12, 28, 'Rome'),
        timed('Hampden: Scotland v Norway', 10, 10, '19:45', '21:45', 'Hampden Park, Glasgow'),
        ...weekly('Yoga', 1, 4, 2, '18:00', '19:00', 'Yoga Hub, Glasgow'),
        ...weekly('Five-a-side', 9, 12, 4, '19:00', '20:00', 'Toryglen, Glasgow'),
        timed('Lunch with Sam', 12, 17, '12:30', '13:30', 'Buchanan Street, Glasgow'),
        task('Collect theatre tickets', 12, 17, '17:00', 'demo-tickets'),
        task('Call the plumber', 12, 17, '09:00', 'demo-plumber'),
      ],
      'work@example.com': [
        timed('Quarterly planning', 1, 12, '10:00', '12:00', 'Office'),
        timed('Quarterly planning', 4, 13, '10:00', '12:00', 'Office'),
        timed('Quarterly planning', 7, 6, '10:00', '12:00', 'Office'),
        timed('Quarterly planning', 10, 5, '10:00', '12:00', 'Office'),
        allDay('Team offsite', 4, 15, 4, 17, 'Loch Lomond'),
        allDay('Web Summit', 11, 10, 11, 13, 'Lisbon'),
        allDay('Release week', 3, 23, 3, 27),
        allDay('Release week', 9, 21, 9, 25),
        timed('Client visit', 6, 3, '13:00', '16:00', 'London'),
        timed('Design review', 12, 17, '10:00', '11:30', 'George Square, Glasgow'),
        timed('1:1 with Priya', 12, 17, '15:00', '15:30'),
      ],
      'family@group.calendar.google.com': [
        allDay("Mum's birthday", 3, 22),
        allDay('Summer holiday: Crete', 7, 18, 8, 1, 'Crete'),
        timed('School concert', 6, 24, '18:30', '20:00', 'Hillhead Primary, Glasgow'),
        allDay('Grandparents visit', 10, 17, 10, 25),
        allDay("Christmas at Mum's", 12, 24, 12, 26, 'Aberdeen'),
      ],
      'en.uk#holiday@group.v.calendar.google.com': [
        allDay("New Year's Day", 1, 1), allDay('2nd January', 1, 2), allDay('Good Friday', 4, 3), allDay('Early May bank holiday', 5, 4),
        allDay('Spring bank holiday', 5, 25), allDay('Summer bank holiday', 8, 3), allDay("St Andrew's Day", 11, 30),
        allDay('Christmas Day', 12, 25), allDay('Boxing Day', 12, 28),
      ],
    };
    return (events[calendarId] ?? []).filter(
      (e) => new Date(e.end.date ?? e.end.dateTime) > start && new Date(e.start.date ?? e.start.dateTime) < end
    ) as GoogleCalendarEvent[];
  }

  async createEvent(event: Event): Promise<GoogleCalendarEvent> {
    const time = (m: Event['startMoment']) =>
      m.format('HH:mm') === '00:00' ? { date: m.format('YYYY-MM-DD') } : { dateTime: m.toISOString() };
    return {
      id: `mock-${Date.now()}`,
      summary: event.title,
      description: event.description,
      location: event.location,
      creator: event.creator,
      organizer: event.creator,
      start: time(event.startMoment),
      end: time(event.endMoment),
      eventType: 'default',
    } as unknown as GoogleCalendarEvent; // Google sends either date or dateTime
  }

  async deleteEvent(event: Event): Promise<void> {
    return;
  }

  async deleteEvents(events: Event[]): Promise<void> {
    for (const event of events) {
      await this.deleteEvent(event);
    }
  }

  async updateEvent(event: Event): Promise<void> {}

  async updateEvents(events: Event[]): Promise<void> {}

  async moveEvent(event: Event, originalCalendarId: string): Promise<void> {}

  async moveEvents(events: Event[], originalCalendarId: string): Promise<void> {}
}
