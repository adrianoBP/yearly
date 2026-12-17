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
  /** Local times at the place, "2026-12-19T08:42" */
  sunrise: string[];
  sunset: string[];
}

/** Open-Meteo's hourly block, as requested by WeatherService */
export interface OpenMeteoHourly {
  /** Local times at the place, "2026-12-19T09:00" */
  time: string[];
  weather_code: number[];
  temperature_2m: number[];
  precipitation_probability: (number | null)[];
}

export interface OpenMeteoForecast {
  /** The place's offset from UTC, which its local times are in */
  utc_offset_seconds: number;
  daily: OpenMeteoDaily;
  hourly: OpenMeteoHourly;
}

export interface HourWeather {
  /** WMO weather code */
  code: number;
  temp: number;
  /** Chance of rain, % */
  rain: number;
}

/** One place's weather over one day of the viewer's calendar */
export interface DayWeather {
  /** By the viewer's hour of the day, 0–23; null where the forecast doesn't reach */
  hours: (HourWeather | null)[];
  /** Minutes from the day's start, null when the sun doesn't rise or set in it */
  sunrise: number | null;
  sunset: number | null;
}

const HOUR = 60 * 60 * 1000;

/**
 * The forecast laid over the viewer's day starting at dayStart (ms), which can be in another time zone than the place.
 * shortcut: one UTC offset for the whole forecast, so hours drift by one after a clock change at the place within it.
 */
export function dayWeather(forecast: OpenMeteoForecast, dayStart: number): DayWeather {
  const at = (local: string) => Date.parse(local + 'Z') - forecast.utc_offset_seconds * 1000;
  const hours: (HourWeather | null)[] = Array(24).fill(null);
  const { hourly, daily } = forecast;
  hourly.time.forEach((time, i) => {
    const hour = Math.floor((at(time) - dayStart) / HOUR);
    if (hour >= 0 && hour < 24)
      hours[hour] = { code: hourly.weather_code[i], temp: Math.round(hourly.temperature_2m[i]), rain: hourly.precipitation_probability[i] ?? 0 };
  });
  const minutes = (times: string[]) => {
    const found = times.map(at).find((t) => t >= dayStart && t < dayStart + 24 * HOUR);
    return found === undefined ? null : Math.round((found - dayStart) / 60_000);
  };
  return { hours, sunrise: minutes(daily.sunrise), sunset: minutes(daily.sunset) };
}

export interface PlacedEvent {
  location?: string;
  /** Minutes from the day's start, cut to the day */
  start: number;
  end: number;
  allDay: boolean;
  /** Began on an earlier day */
  startsBefore?: boolean;
  /** Goes on past this day */
  endsAfter?: boolean;
}

/**
 * Where you'll be in each hour of the day (0–23), going by the events with a place:
 * - in an event: its place (the later one when two share the hour); between two: the last one's
 * - before the first and after the last: home, as you leave from it and come back, unless an all-day event with a
 *   place (a trip) goes on from the day before / into the next; without a home, the first / last event's place
 * - a day with no timed event that has a place: an all-day event's place, else home
 */
export function placesByHour(events: PlacedEvent[], home?: string): (string | null)[] {
  const located = events.filter((e) => e.location?.trim());
  const timed = located.filter((e) => !e.allDay).sort((a, b) => a.start - b.start);
  const trip = located.find((e) => e.allDay);
  const place = (e?: PlacedEvent) => e?.location!.trim() ?? null;
  home = home?.trim() || undefined;
  if (!timed.length) return Array(24).fill(place(trip) ?? home ?? null);
  const [first, lastEnd] = [timed[0], Math.max(...timed.map((e) => e.end))];
  return Array.from({ length: 24 }, (_, h) => {
    const [from, to] = [h * 60, h * 60 + 60];
    const during = timed.filter((e) => e.start < to && e.end > from).at(-1);
    if (during) return place(during);
    if (to <= first.start) return trip?.startsBefore ? place(trip) : (home ?? place(first));
    if (from >= lastEnd) return trip?.endsAfter ? place(trip) : (home ?? place(trip) ?? place(timed.at(-1)));
    return place(timed.filter((e) => e.start < from).at(-1));
  });
}

/** From this chance of rain (%), the day view shows it: the rain bar, the chance under the hour, rain icons */
export const RAIN_SHOWN = 30;

export type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'showers' | 'rain' | 'heavy' | 'freezing' | 'snow' | 'storm';
const RAINY: Sky[] = ['drizzle', 'showers', 'rain', 'heavy', 'freezing'];

/**
 * The picture for an hour: rain graded from drizzle to heavy, but only when the chance of rain is 30% or more,
 * since the forecast's single best guess can show drizzle in an hour most of its scenarios keep dry
 */
export function hourSky(hour: HourWeather): Sky {
  const sky = skyOf(hour.code);
  return RAINY.includes(sky) && hour.rain < RAIN_SHOWN ? 'cloudy' : sky;
}

/** WMO code → sky */
function skyOf(code: number): Sky {
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code <= 48) return 'fog';
  if (code <= 55) return 'drizzle';
  if (code <= 57 || code === 66 || code === 67) return 'freezing';
  if (code === 65 || code === 82) return 'heavy';
  if (code <= 67) return 'rain';
  if (code <= 77 || code === 85 || code === 86) return 'snow';
  if (code <= 81) return 'showers';
  return 'storm';
}

/** Runs of hours with a chance of rain, in minutes from the day's start */
export function rainRuns(hours: (HourWeather | null)[], min = RAIN_SHOWN): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = [];
  hours.forEach((hour, h) => {
    if ((hour?.rain ?? 0) < min) return;
    const last = runs.at(-1);
    if (last?.end === h * 60) last.end += 60;
    else runs.push({ start: h * 60, end: h * 60 + 60 });
  });
  return runs;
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
