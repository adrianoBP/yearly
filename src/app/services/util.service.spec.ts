import { Event } from '../interfaces/event.interface';
import { GoogleCalendarEvent } from './google/calendar.service';
import { UtilService, canEditEvent, isWritableCalendar } from './util.service';

describe('googleEventToEvent', () => {
  it('knows what undoing a deletion would lose', () => {
    const util = new UtilService('1', false, 'id', 'scopes', '');
    const lost = (extra: object) => {
      const event = util.googleEventToEvent({ start: { date: '2026-12-23' }, end: { date: '2026-12-24' }, ...extra } as GoogleCalendarEvent, '', '');
      return [event.hasGuests, event.repeats];
    };
    const me = { email: 'me@example.com', self: true };
    expect(lost({ attendees: [me] })).toEqual([false, false]);
    expect(lost({ attendees: [me, { email: 'sam@example.com' }] })).toEqual([true, false]);
    expect(lost({ recurringEventId: 'series' })).toEqual([false, true]);
  });
});

describe('canEditEvent', () => {
  const me = 'me@example.com';
  const ev = (extra: object) => ({ eventType: 'default', creator: { email: me }, ...extra }) as Event;

  it('only lets writer and owner calendars be changed', () => {
    expect(['owner', 'writer'].every((accessRole) => isWritableCalendar({ accessRole }))).toBe(true);
    expect(['reader', 'freeBusyReader'].some((accessRole) => isWritableCalendar({ accessRole }))).toBe(false);
  });

  it('blocks events on read-only calendars, even group ones', () => {
    expect(canEditEvent(ev({ canWrite: true }), me)).toBe(true);
    expect(canEditEvent(ev({ canWrite: false }), me)).toBe(false);
    expect(canEditEvent(ev({ canWrite: false, creator: { email: 'x' }, isGroupCalendar: true }), me)).toBe(false);
    expect(canEditEvent(ev({ canWrite: true, creator: { email: 'x' }, isGroupCalendar: true }), me)).toBe(true);
  });

  it("knows your own events before your email has loaded, from Google's self flag", () => {
    expect(canEditEvent(ev({ creator: { email: me, self: true } }), '')).toBe(true);
    expect(canEditEvent(ev({ creator: { email: 'x' } }), '')).toBe(false);
  });
});
