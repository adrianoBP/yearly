import moment from 'moment';
import { Event, EventDisplayDetails } from '../../interfaces/event.interface';
import { GoogleAuthService } from '../../services/google/auth.service';

/** An event being typed when the page left for Google's sign-in. Kept in this tab, and opened again once signed in */
export interface UnsavedEvent {
  event: EventDisplayDetails;
  /** As it is in Google, to tell what changed */
  original: Event;
  isNewEvent: boolean;
}

const KEY = 'unsavedEvent';

export function keepUnsavedEvent(unsaved: UnsavedEvent) {
  const account = localStorage.getItem(GoogleAuthService.LOGIN_HINT_KEY);
  sessionStorage.setItem(KEY, JSON.stringify({ ...unsaved, account }));
}

/** Takes it out, so it opens once; someone else signing in here doesn't get it */
export function takeUnsavedEvent(account?: string): UnsavedEvent | null {
  const stored = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  forgetUnsavedEvent();
  if (stored == null || stored.account !== account) return null;
  for (const event of [stored.event, stored.original]) {
    event.startMoment = moment(event.startMoment);
    event.endMoment = moment(event.endMoment);
  }
  return stored;
}

export function forgetUnsavedEvent() {
  sessionStorage.removeItem(KEY);
}
