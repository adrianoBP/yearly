import { Event } from '../interfaces/event.interface';
import { canEditEvent, isWritableCalendar } from './util.service';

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
