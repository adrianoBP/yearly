import { Event } from '../interfaces/event.interface';

/** Google's all-day events, once parsed: midnight to midnight */
export const isAllDay = (event: Pick<Event, 'startMoment' | 'endMoment'>) =>
  event.startMoment.format('HH:mm') === '00:00' && event.endMoment.format('HH:mm') === '00:00';
