import { Injectable } from '@angular/core';
import moment from 'moment';
import { DailyForecast, DayWeather, OpenMeteoForecast, dayWeather, namesPlace, toForecast, upcomingLocations, withoutRepeatedStreet, withoutStreetAddress } from '../features/weather';
import { Event } from '../interfaces/event.interface';
import { IntegrationsService } from './integrations.service';

export interface Place {
  lat: number;
  lon: number;
  /** ISO 3166-1 alpha-2, upper case */
  country: string;
}

/** Open-Meteo forecasts reach 16 days ahead */
export const FORECAST_DAYS = 16;
const DAY = 24 * 60 * 60 * 1000;
/** Places whose forecast is saved ahead of time per load */
const MAX_PREFETCH = 20;
/** Only events this close have a new place looked up before they're opened, unless Settings says otherwise */
export const LOOK_UP_DAYS = 3;
/** The choices in Settings; no more than 10, as OpenStreetMap discourages background lookups */
export const LOOK_UP_CHOICES = [3, 5, 7, 10];
/** Places don't move */
const PLACE_TTL = 30 * DAY;
// shortcut: spaces out this device's searches only, while OpenStreetMap's limit of one a second counts all users together;
// with many thousands of daily users, send them through the Yearly server with one shared queue and cache
const SEARCH_GAP = 1000;
/** After OpenStreetMap refuses a search (its limit) or doesn't answer, how long Photon is asked instead */
const SEARCH_BREAK = 10 * 60 * 1000;

/** Places (OpenStreetMap Nominatim) and forecasts (Open-Meteo): both free, no key */
@Injectable()
export class WeatherService {
  constructor(private integrations: IntegrationsService) {}

  async geocode(location: string): Promise<Place | null> {
    const query = this.query(location);
    if (!query) return null;
    const found = await this.search(query);
    if (found) return found;
    // A place's name with its street address, which Nominatim can't find together: the name alone, before Photon,
    // which matches such an address to a namesake street across town ("142 High St, Edinburgh" in Portobello)
    const named = withoutStreetAddress(query);
    const place = named && (await this.search(named));
    if (place) return place;
    // Nominatim wants exact names ("Nando's"); Photon, on the same OpenStreetMap data, forgives typos
    const photon = await this.integrations.fetchCached<{
      features: { geometry: { coordinates: [number, number] }; properties: { countrycode?: string } }[];
    }>('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(query), `photon:${query.toLowerCase()}`, PLACE_TTL);
    const [feature] = photon.features ?? [];
    if (!feature) {
      // Streets missing from the map ("6 Merchants Walk, …"): a UK postcode alone still pins the right street
      const postcode = query.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i)?.[0].toUpperCase();
      const fallback = postcode && `${postcode}, UK`;
      return fallback && fallback !== query ? this.geocode(fallback) : null;
    }
    const [lon, lat] = feature.geometry.coordinates;
    return { lat, lon, country: (feature.properties.countrycode ?? '').toUpperCase() };
  }

  /** What to search for: meeting links ("https://zoom.us/j/…") aren't places, and are private */
  private query(location: string) {
    return withoutRepeatedStreet(location.replace(/https?:\/\/\S+/gi, '').trim());
  }

  /** Whether the place was searched for in the last month, so finding it again asks OpenStreetMap nothing */
  private isSaved(query: string) {
    return Date.now() - (this.integrations.cachedAt(`place:${query.toLowerCase()}`) ?? 0) < PLACE_TTL;
  }

  /** Settles once the next search may go out */
  private nextSearch: Promise<unknown> = Promise.resolve();
  private breakUntil = 0;

  /** OpenStreetMap's place search, keeping only a hit that carries the query's name; null as well while it isn't answering */
  private async search(query: string): Promise<Place | null> {
    const url =
      'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=' + encodeURIComponent(query);
    const request = () =>
      this.integrations.fetchCached<{ lat: string; lon: string; display_name?: string; address?: { country_code?: string } }[]>(
        url,
        `place:${query.toLowerCase()}`,
        PLACE_TTL
      );
    let answer: ReturnType<typeof request>;
    if (this.isSaved(query)) answer = request();
    else {
      // One at a time and a second apart, whichever window asks
      answer = this.nextSearch.then(async () => {
        if (Date.now() < this.breakUntil) return [];
        return request().catch(() => {
          // Offline isn't its fault: it's asked again as soon as there's a connection
          if (navigator.onLine) this.breakUntil = Date.now() + SEARCH_BREAK;
          return [];
        });
      });
      const pause = () => new Promise((resolve) => setTimeout(resolve, navigator.onLine && Date.now() >= this.breakUntil ? SEARCH_GAP : 0));
      this.nextSearch = answer.then(pause);
    }
    const results = await answer;
    // Nominatim's best hit can be a namesake far away ("British Museum, London" gives a London Farm in Canada)
    const result = results.find((r) => namesPlace(query, r.display_name ?? ''));
    return result ? { lat: +result.lat, lon: +result.lon, country: (result.address?.country_code ?? '').toUpperCase() } : null;
  }

  /** Daily forecast for the part of [start, end) that's within reach; null when none of it is */
  async forecast(place: Place, start: moment.Moment, end: moment.Moment): Promise<DailyForecast[] | null> {
    const today = moment().startOf('day');
    const from = moment.max(start.clone().startOf('day'), today);
    // end is exclusive: an all-day event ending at midnight doesn't include that day
    const to = moment.min(end.clone().subtract(1, 'ms').startOf('day'), today.clone().add(FORECAST_DAYS - 1, 'days'));
    if (to.isBefore(from)) return null;

    const response = await this.fetchForecast(place);
    const [first, last] = [from.format('YYYY-MM-DD'), to.format('YYYY-MM-DD')];
    const days = toForecast(response.daily).filter((day) => day.date >= first && day.date <= last);
    return days.length ? days : null;
  }

  /** The place's weather hour by hour over the day starting at dayStart; null when the forecast doesn't reach it */
  async day(place: Place, dayStart: moment.Moment): Promise<DayWeather | null> {
    const today = moment().startOf('day');
    if (dayStart.isBefore(today) || !dayStart.isBefore(today.clone().add(FORECAST_DAYS, 'days'))) return null;
    return dayWeather(await this.fetchForecast(place), dayStart.valueOf());
  }

  /**
   * The place's whole forecast, daily and hourly: every event and day there shares one saved copy,
   * which an offline device still finds on later days (the stale fallback in fetchCached)
   */
  private fetchForecast(place: Place): Promise<OpenMeteoForecast> {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.lat.toFixed(3)}&longitude=${place.lon.toFixed(3)}` +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset' +
      '&hourly=weather_code,temperature_2m,precipitation_probability' +
      `&timezone=auto&forecast_days=${FORECAST_DAYS}`;
    return this.integrations.fetchCached<OpenMeteoForecast>(url, `forecast:${url}`, 60 * 60 * 1000);
  }

  private prefetching = false;

  /**
   * Saves the forecast of upcoming events' places, so opening one offline still shows its weather.
   * Past the next few days, only for places already looked up: the others are when their event is opened or gets close
   */
  async prefetch(events: Event[], lookUpDays = LOOK_UP_DAYS) {
    if (this.prefetching || !navigator.onLine) return;
    this.prefetching = true;
    const today = moment().startOf('day');
    const soon = upcomingLocations(events, moment(), lookUpDays, MAX_PREFETCH);
    try {
      for (const location of upcomingLocations(events, moment(), FORECAST_DAYS, MAX_PREFETCH)) {
        if (!soon.includes(location) && !this.isSaved(this.query(location))) continue;
        try {
          const place = await this.geocode(location);
          if (place) await this.forecast(place, today, today.clone().add(FORECAST_DAYS, 'days'));
        } catch {
          // That place just has no saved forecast
        }
      }
    } finally {
      this.prefetching = false;
    }
  }
}
