import { TestBed } from '@angular/core/testing';
import moment from 'moment';
import { Subject } from 'rxjs';
import { EventDisplayDetails } from '../../interfaces/event.interface';
import { AuthService } from '../../services/api/auth.service';
import { CalendarService } from '../../services/api/calendar.service';
import { CountdownsService } from '../../services/countdowns.service';
import { FeaturesService } from '../../services/features.service';
import { SettingsService } from '../../services/settings.service';
import { WindowsService } from '../windows.service';
import { EditEventParameters, EventEditComponent } from './event-edit.component';
import { takeUnsavedEvent } from './unsaved-event';

describe('EventEditComponent when the page leaves for signing in again', () => {
  const calendars = ['me@example.com', 'work'].map((id) => ({ id, primary: id === 'me@example.com', accessRole: 'owner' }));
  const updateEvent = vi.fn().mockResolvedValue({});
  const moveEvent = vi.fn().mockResolvedValue({});
  let leaving: Subject<void>;

  const open = async (parameters: Partial<EditEventParameters>) => {
    leaving = new Subject();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { leaving, needsSignIn: true } },
        { provide: CalendarService, useValue: { getCalendars: async () => calendars, updateEvent, moveEvent } },
        { provide: WindowsService, useValue: { getOpenedWindow: () => ({ parameters }), closeWindow: () => {} } },
        { provide: SettingsService, useValue: { getSettings: () => ({ calendars: [] }) } },
        { provide: FeaturesService, useValue: { isOn: () => false } },
        { provide: CountdownsService, useValue: {} },
      ],
    }).overrideComponent(EventEditComponent, { set: { template: '', imports: [] } });
    const { componentInstance } = TestBed.createComponent(EventEditComponent);
    await componentInstance.ngOnInit();
    return componentInstance;
  };
  const lunch = () =>
    ({ id: 'e', title: 'Lunch', calendarId: 'me@example.com', canEdit: true, startMoment: moment('2026-12-24T12:00'), endMoment: moment('2026-12-24T13:00') }) as EventDisplayDetails;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.setItem('googleLoginHint', 'me@example.com');
  });
  afterEach(() => localStorage.clear());

  it('brings back what was typed, and saves it against the event as it is in Google', async () => {
    const editor = await open({ event: lunch(), isNewEvent: false });
    editor.parameters.event.title = 'Long lunch';
    editor.eventEndTime = '15:30';
    editor.selectedCalendar = editor.calendars.find((c) => c.id === 'work')!;
    leaving.next();

    const { event, original, isNewEvent } = takeUnsavedEvent('me@example.com')!;
    const again = await open({ event, original, isNewEvent });
    expect([event.title, again.eventStartTime, again.eventEndTime, again.selectedCalendar?.id]).toEqual(['Long lunch', '12:00', '15:30', 'work']);
    expect(again.saveError).toContain("isn't saved yet");
    await again.saveChanges();
    expect(updateEvent.mock.lastCall![0]).toMatchObject({ title: 'Long lunch', calendarId: 'me@example.com' });
    expect(moveEvent.mock.lastCall![1]).toBe('me@example.com');
  });

  it('keeps a new event, but not one that was only being read', async () => {
    await open({ event: lunch(), isNewEvent: false });
    leaving.next();
    expect(takeUnsavedEvent('me@example.com')).toBeNull();

    await open({ event: { ...lunch(), calendarId: '' }, isNewEvent: true });
    leaving.next();
    expect(takeUnsavedEvent('me@example.com')?.event).toMatchObject({ title: 'Lunch', calendarId: 'me@example.com' });
    expect(takeUnsavedEvent('me@example.com')).toBeNull();
  });

  it("doesn't show it to someone else signing in", async () => {
    await open({ event: lunch(), isNewEvent: true });
    leaving.next();
    expect(takeUnsavedEvent('other@example.com')).toBeNull();
    expect(sessionStorage.getItem('unsavedEvent')).toBeNull();
  });

  it('says why saving failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    updateEvent.mockRejectedValueOnce('Your sign-in ran out.');
    const editor = await open({ event: lunch(), isNewEvent: false });
    await editor.saveChanges();
    expect(editor.saveError).toContain('sign-in ran out');
    vi.restoreAllMocks();
  });
});
