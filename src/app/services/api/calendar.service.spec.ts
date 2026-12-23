import { Injector } from '@angular/core';
import { GoogleCalendar } from '../google/calendar.service';
import { CalendarSettings } from '../settings.service';
import { UtilService } from '../util.service';
import { CalendarService } from './calendar.service';
import { UserService } from './user.service';

describe('CalendarService.getEventsIn', () => {
  const calendars = ['a', 'b'].map((id) => ({ id, accessRole: 'owner' }) as GoogleCalendar);
  const settings = calendars.map(({ id }) => ({ id, allowed: true }) as CalendarSettings);
  const event = { id: 'e', summary: 'Lunch', eventType: 'default', start: { date: '2026-01-02' }, end: { date: '2026-01-03' } };
  const load = (getEvents: (start: Date, end: Date, id: string) => Promise<unknown[]>) => {
    const api = { getEvents, getEventColours: async () => ({}) };
    const util = new UtilService('1', false, 'id', 'scopes', '');
    const service = new CalendarService({ get: () => api } as unknown as Injector, util, {} as UserService);
    return service.getEventsIn(calendars, settings, new Date(2026, 0, 1), new Date(2026, 11, 31));
  };

  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('leaves out a calendar that fails', async () => {
    const events = await load(async (_, __, id) => (id === 'a' ? Promise.reject('Not Found') : [event]));
    expect(events.map((e) => e.title)).toEqual(['Lunch']);
  });

  it("throws when they all fail, so an outage doesn't look like an empty year", async () => {
    await expect(load(() => Promise.reject('Unauthorized'))).rejects.toBe('Unauthorized');
  });
});
