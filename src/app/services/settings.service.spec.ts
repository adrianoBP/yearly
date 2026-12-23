import { GoogleCalendar } from './google/calendar.service';
import { SettingsService } from './settings.service';

const calendar = (id: string, extra: Partial<GoogleCalendar> = {}) => ({ id, ...extra }) as GoogleCalendar;
const shown = () => new SettingsService().getSettings().calendars.filter((c) => c.allowed).map((c) => c.id);

describe('SettingsService.addCalendars', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("starts a new account with the calendars ticked in Google Calendar, so its year isn't empty", () => {
    new SettingsService().addCalendars([calendar('me', { primary: true }), calendar('team', { selected: true }), calendar('hidden')]);
    expect(shown()).toEqual(['me', 'team']);
  });

  it('leaves choices alone, and a calendar added later starts off', () => {
    const settings = new SettingsService();
    settings.addCalendars([calendar('me', { selected: true }), calendar('team', { selected: true })]);
    const { calendars, ...rest } = settings.getSettings();
    settings.setSettings({ ...rest, calendars: calendars.map((c) => ({ ...c, allowed: false })) });
    settings.addCalendars([calendar('me', { selected: true }), calendar('team', { selected: true }), calendar('new', { selected: true })]);
    expect(shown()).toEqual([]);
  });

  it('treats another account on the same browser as new', () => {
    new SettingsService().addCalendars([calendar('first', { selected: true })]);
    new SettingsService().addCalendars([calendar('second', { selected: true })]);
    expect(shown()).toEqual(['first', 'second']);
  });
});
