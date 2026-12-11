import moment from 'moment';
import { Event } from '../interfaces/event.interface';

/** Events that touch the days from..to (YYYY-MM-DD, both included), earliest first */
export function itinerary(events: Event[], from: string, to: string): Event[] {
  const start = moment(from).startOf('day');
  const end = moment(to).add(1, 'day').startOf('day');
  return events
    .filter((e) => e.startMoment.isBefore(end) && e.endMoment.isAfter(start))
    .sort((a, b) => a.startMoment.valueOf() - b.startMoment.valueOf());
}

/** Google Maps for a place: a new tab on computers, the Maps app on phones that have it */
export function mapsUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
}
