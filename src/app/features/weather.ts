import moment from 'moment';
import { Event } from '../interfaces/event.interface';

export interface DailyForecast {
  /** YYYY-MM-DD */
  date: string;
  /** WMO weather code */
  code: number;
  max: number;
  min: number;
  /** Highest chance of rain that day, % */
  rain: number;
  /** Strongest wind, km/h */
  wind: number;
}

/** Open-Meteo's daily block, as requested by WeatherService */
export interface OpenMeteoDaily {
  time: string[];
  weather_code: number[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  precipitation_probability_max: (number | null)[];
  wind_speed_10m_max: number[];
}

export function toForecast(daily: OpenMeteoDaily): DailyForecast[] {
  return daily.time.map((date, i) => ({
    date,
    code: daily.weather_code[i],
    max: Math.round(daily.temperature_2m_max[i]),
    min: Math.round(daily.temperature_2m_min[i]),
    rain: daily.precipitation_probability_max[i] ?? 0,
    wind: Math.round(daily.wind_speed_10m_max[i]),
  }));
}

/** WMO code → short description and emoji */
export function describeWeather(code: number): { label: string; icon: string } {
  if (code === 0) return { label: 'Clear', icon: '☀️' };
  if (code <= 2) return { label: 'Partly cloudy', icon: '⛅' };
  if (code === 3) return { label: 'Cloudy', icon: '☁️' };
  if (code <= 48) return { label: 'Fog', icon: '🌫️' };
  if (code <= 57) return { label: 'Drizzle', icon: '🌦️' };
  if (code <= 67 || (code >= 80 && code <= 82)) return { label: 'Rain', icon: '🌧️' };
  if (code <= 77 || code === 85 || code === 86) return { label: 'Snow', icon: '🌨️' };
  return { label: 'Thunderstorms', icon: '⛈️' };
}

export function weatherWarnings(day: DailyForecast): string[] {
  const warnings: string[] = [];
  if (day.code >= 95) warnings.push('Thunderstorms');
  else if ((day.code >= 71 && day.code <= 77) || day.code === 85 || day.code === 86) warnings.push('Snow');
  if (day.rain >= 60) warnings.push(`Rain likely (${day.rain}%)`);
  if (day.wind >= 50) warnings.push(`Strong wind (${day.wind} km/h)`);
  if (day.max >= 30) warnings.push(`Hot (${day.max}°)`);
  if (day.min <= -5) warnings.push(`Freezing (${day.min}°)`);
  return warnings;
}

/** Distinct places of events not yet over and starting within the next `days` days, soonest first, at most `max` */
export function upcomingLocations(events: Event[], now: moment.Moment, days: number, max: number): string[] {
  const until = now.clone().startOf('day').add(days, 'days');
  const upcoming = events
    .filter((e) => e.location?.trim() && e.endMoment.isAfter(now) && e.startMoment.isBefore(until))
    .sort((a, b) => a.startMoment.valueOf() - b.startMoment.valueOf());
  return [...new Set(upcoming.map((e) => e.location!.trim()))].slice(0, max);
}

const words = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Whether a found place carries the query's name (the part before the first comma), every word of it */
export function namesPlace(query: string, displayName: string): boolean {
  const found = new Set(words(displayName));
  return words(query.split(',')[0]).every((w) => found.has(w));
}

/**
 * A named place followed by its street address ("New Assembly Close, 142 High Street, Edinburgh"), which the place
 * search can't find as a whole: the name and the rest without the address; null when there's no such address
 */
export function withoutStreetAddress(location: string): string | null {
  const parts = location.split(',').map((p) => p.trim());
  const address = parts.findIndex((p, i) => i > 0 && /^\d+[a-z]?\s+\p{L}/iu.test(p));
  return address > 0 ? parts.filter((_, i) => i !== address).join(', ') : null;
}

/** Google Maps repeats a street in short form ("Circus Lane, Circus Ln, Edinburgh, UK"), which the place search can't find: drops the repeat */
export function withoutRepeatedStreet(location: string): string {
  const parts = location.split(',').map((p) => p.trim());
  const [name, next] = [words(parts[0]), words(parts[1] ?? '')];
  const [last, short] = [name.at(-1) ?? '', next.at(-1) ?? ''];
  const repeat =
    parts.length > 2 &&
    name.length > 1 &&
    name.length === next.length &&
    name.slice(0, -1).join(' ') === next.slice(0, -1).join(' ') &&
    short.length < last.length &&
    short[0] === last[0];
  return repeat ? [parts[0], ...parts.slice(2)].join(', ') : location;
}
