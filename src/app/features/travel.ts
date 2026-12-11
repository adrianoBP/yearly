import { Event } from '../interfaces/event.interface';

export interface Point {
  lat: number;
  lon: number;
}

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Geohash, which Ticketmaster takes as its search point (latlong is deprecated there) */
export function geohash(lat: number, lon: number, precision = 7): string {
  const base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
  const range = { lat: [-90, 90], lon: [-180, 180] };
  let hash = '';
  let bits = 0;
  let value = 0;
  let even = true;
  while (hash.length < precision) {
    const [axis, coordinate] = even ? (['lon', lon] as const) : (['lat', lat] as const);
    const mid = (range[axis][0] + range[axis][1]) / 2;
    value <<= 1;
    if (coordinate >= mid) {
      value |= 1;
      range[axis][0] = mid;
    } else {
      range[axis][1] = mid;
    }
    even = !even;
    if (++bits === 5) {
      hash += base32[value];
      bits = 0;
      value = 0;
    }
  }
  return hash;
}

function isTimed(e: Event) {
  return !(e.startMoment.format('HH:mm') === '00:00' && e.endMoment.format('HH:mm') === '00:00');
}

/** The timed events with a place right before and after this one on the same day */
export function neighbours(event: Pick<Event, 'id' | 'startMoment' | 'endMoment'>, others: Event[]) {
  const sameDay = others.filter(
    (e) => e.id !== event.id && isTimed(e) && !!e.location?.trim() && e.startMoment.isSame(event.startMoment, 'day')
  );
  const before = sameDay
    .filter((e) => !e.endMoment.isAfter(event.startMoment))
    .sort((a, b) => b.endMoment.valueOf() - a.endMoment.valueOf())[0];
  const after = sameDay
    .filter((e) => !e.startMoment.isBefore(event.endMoment))
    .sort((a, b) => a.startMoment.valueOf() - b.startMoment.valueOf())[0];
  return { before, after };
}

export type Verdict = 'ok' | 'tight' | 'late';

/** Late when the trip is longer than the gap; tight when less than 10 minutes would be left over */
export function bufferVerdict(gapMinutes: number, travelMinutes: number): Verdict {
  if (travelMinutes > gapMinutes) return 'late';
  return gapMinutes - travelMinutes < 10 ? 'tight' : 'ok';
}

/** TomTom Calculate Route response, the part used here */
export interface TomTomRoute {
  routes?: { summary: { travelTimeInSeconds: number; trafficDelayInSeconds?: number; lengthInMeters: number } }[];
}

export function routeSummary(response: TomTomRoute) {
  const summary = response.routes?.[0]?.summary;
  if (!summary) return null;
  return {
    minutes: Math.round(summary.travelTimeInSeconds / 60),
    trafficMinutes: Math.round((summary.trafficDelayInSeconds ?? 0) / 60),
    km: Math.round(summary.lengthInMeters / 100) / 10,
  };
}

const MINUTE = 60 * 1000;

/**
 * How long a driving time stays good, from how far off the departure is: days ahead TomTom only has the usual
 * traffic for that hour, which barely changes; close to leaving it's live traffic. A quarter of the wait, 5 min to 12 h.
 */
export function routeTtlMs(msUntilDeparture: number): number {
  return Math.min(12 * 60 * MINUTE, Math.max(5 * MINUTE, msUntilDeparture / 4));
}

/** How the map's lines go from pin to pin: straight, or along a route for that way of travelling */
export type TravelMode = 'line' | 'foot' | 'transit' | 'car';
export type LonLat = [number, number];

/** A way between two places and how long it takes */
export interface Route {
  path: LonLat[];
  minutes: number;
  /** What a transit trip rides, e.g. "Bus 29 → Tram"; "Walk" when there's no ride */
  via?: string;
}

/** "25 min", "1 h", "1 h 20 min" */
export function travelTime(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), Math.round(minutes % 60)];
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${Math.max(1, m)} min`;
}

/** Google Maps directions between two places, by this way of travelling (Google picks one for a straight line) */
export function directionsUrl(from: string, to: string, mode: TravelMode): string {
  const travelmode = { line: '', foot: 'walking', transit: 'transit', car: 'driving' }[mode];
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from.trim())}&destination=${encodeURIComponent(to.trim())}` +
    (travelmode ? `&travelmode=${travelmode}` : '')
  );
}

/** Encoded polyline (Google's format; Transitous sends precision 7) to [lon, lat] pairs */
export function decodePolyline(encoded: string, precision = 5): LonLat[] {
  const factor = 10 ** precision;
  const points: LonLat[] = [];
  let [i, lat, lon] = [0, 0, 0];
  // Plain arithmetic, not bit operators: at precision 7 the values outgrow 32 bits
  const next = () => {
    let [value, scale, byte] = [0, 1, 0];
    do {
      byte = encoded.charCodeAt(i++) - 63;
      value += (byte % 32) * scale;
      scale *= 32;
    } while (byte >= 32);
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  while (i < encoded.length) {
    lat += next();
    lon += next();
    points.push([lon / factor, lat / factor]);
  }
  return points;
}

/** Transitous (MOTIS) plan response, the part used here */
export interface TransitPlan {
  itineraries?: {
    duration: number;
    legs: { mode: string; routeShortName?: string; legGeometry: { points: string; precision: number } }[];
  }[];
  /** Walking only, when that's the sensible way */
  direct?: TransitPlan['itineraries'];
}

const RIDES: Record<string, string> = { BUS: 'Bus', COACH: 'Coach', TRAM: 'Tram', SUBWAY: 'Metro', METRO: 'Metro', FERRY: 'Ferry' };

/**
 * The first transit trip, walks to and from stops included, even when walking all the way would be as quick:
 * Transit means riding. The plain walk only when there's no ride at all; null when there's neither.
 */
export function transitRoute(plan: TransitPlan): Route | null {
  const trip = plan.itineraries?.[0] ?? plan.direct?.[0];
  if (!trip) return null;
  const rides = trip.legs
    .filter((leg) => leg.mode !== 'WALK')
    .map((leg) => {
      // Rail comes in many kinds (RAIL, REGIONAL_RAIL, SUBURBAN…): all trains to a rider
      const name = RIDES[leg.mode] ?? (/RAIL|SUBURBAN|LONG_DISTANCE/.test(leg.mode) ? 'Train' : leg.mode[0] + leg.mode.slice(1).toLowerCase());
      return leg.routeShortName ? `${name} ${leg.routeShortName}` : name;
    });
  // MOTIS durations are in seconds
  const path = trip.legs.flatMap((leg) => decodePolyline(leg.legGeometry.points, leg.legGeometry.precision));
  return { path, minutes: Math.round(trip.duration / 60), via: rides.join(' → ') || 'Walk' };
}
