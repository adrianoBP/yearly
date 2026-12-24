import moment from 'moment';
import { Event } from '../interfaces/event.interface';
import { mergeSync } from '../services/sync';
import { findFlight } from './flight';
import { findBridges, holidaysFor } from './leave-planner';
import { parseEventText } from './text-event';
import { dayWeather, hourSky, namesPlace, placesByHour, rainRuns, upcomingLocations, weatherWarnings, withoutRepeatedStreet, withoutStreetAddress } from './weather';
import { isTrip, tripNights, yearStats } from './year-review';
import { parseAviationstack } from './flight-status';
import { bufferVerdict, decodePolyline, distanceKm, geohash, neighbours, routeSummary, routeTtlMs, transitRoute, travelTime, directionsUrl } from './travel';
import { footballCandidates, leaveBy, ticketmasterNearby } from './crowd';
import { dateQuery, searchEvents } from './search';
import { activePins, badgeText, countdown } from './countdowns';
import { buildAlerts, reminderAlerts } from './alerts';
import { itinerary } from './itinerary';

const ref = new Date(2026, 10, 25, 10); // Wed 25 Nov 2026

describe('parseEventText', () => {
  it('reads title, time and location', () => {
    const parsed = parseEventText("dinner Friday 8pm at Rosie's", ref, 'en-GB')!;
    expect(parsed.title).toBe('Dinner');
    expect(parsed.location).toBe("Rosie's");
    expect(parsed.allDay).toBe(false);
    expect(parsed.start).toEqual(new Date(2026, 10, 27, 20));
    expect(parsed.end).toEqual(new Date(2026, 10, 27, 21));
  });

  it('makes all-day events end at midnight after the last day', () => {
    const parsed = parseEventText('Trip to Rome 20 Dec - 28 Dec', ref, 'en-GB')!;
    expect(parsed.title).toBe('Trip to Rome');
    expect(parsed.allDay).toBe(true);
    expect(parsed.start).toEqual(new Date(2026, 11, 20));
    expect(parsed.end).toEqual(new Date(2026, 11, 29));
  });

  it('reads day-first dates outside the US, and returns null without a date', () => {
    expect(parseEventText('Theatre at Kings Theatre 3/12 7:30pm', ref, 'en-GB')!.start).toEqual(new Date(2026, 11, 3, 19, 30));
    expect(parseEventText('call mum', ref, 'en-GB')).toBeNull();
  });
});

describe('findFlight', () => {
  it('finds a known airline and airports', () => {
    const flight = findFlight('Flight to Rome FR 1234 STN → CIA')!;
    expect(flight.flight).toBe('FR 1234');
    expect(flight.airline).toBe('Ryanair');
    expect(flight.from?.name).toBe('London Stansted');
    expect(flight.to?.code).toBe('CIA');
    expect(flight.trackUrl).toBe('https://www.flightradar24.com/data/flights/fr1234');
  });

  it('reads a dashed route, layovers included', () => {
    expect(findFlight('RK1132 BOH-EDI')!.route.map((a) => a.code)).toEqual(['BOH', 'EDI']);
    const layover = findFlight('KL 1234 BOH – AMS – EDI')!;
    expect(layover.route.map((a) => a.code)).toEqual(['BOH', 'AMS', 'EDI']);
    expect([layover.from?.code, layover.to?.code]).toEqual(['BOH', 'EDI']);
    // Not every code an airport: not a route, so the loose codes count
    expect(findFlight('FR 12 MON-FRI STN CIA')!.route.map((a) => a.code)).toEqual(['STN', 'CIA']);
  });

  it('finds airports by name when there are no codes, "to" one last', () => {
    const codes = (text: string) => findFlight(text)!.route.map((a) => a.code);
    expect(codes('Flight to Edinburgh RK1132 Bournemouth Airport')).toEqual(['BOH', 'EDI']);
    expect(codes('RK1132 Bournemouth to Edinburgh')).toEqual(['BOH', 'EDI']);
    expect(codes('FR 1 to Edinburgh from London Stansted via Dublin')).toEqual(['STN', 'EDI']);
    expect(codes('Have a nice flight FR 1')).toEqual([]);
    // Only where it lands is known
    const to = findFlight('Flight to Edinburgh [RK1132]')!;
    expect([to.from?.code, to.to?.code]).toEqual([undefined, 'EDI']);
    const from = findFlight('Flight from Edinburgh [RK1132]')!;
    expect([from.from?.code, from.to?.code]).toEqual(['EDI', undefined]);
    // Codes still win
    expect(codes('FR 1 to Edinburgh BOH-GLA')).toEqual(['BOH', 'GLA']);
  });

  it('ignores lower-case look-alikes unless the text says flight', () => {
    expect(findFlight('dinner at 7')).toBeNull();
    expect(findFlight('flight ba2490 home')!.flight).toBe('BA 2490');
    expect(findFlight('Room XX 12')).toBeNull();
  });
});

describe('weatherWarnings', () => {
  it('flags rain, wind, heat, cold and storms', () => {
    expect(weatherWarnings({ date: '', code: 61, max: 12, min: 5, rain: 80, wind: 20 })).toEqual(['Rain likely (80%)']);
    expect(weatherWarnings({ date: '', code: 95, max: 31, min: -6, rain: 10, wind: 55 })).toEqual([
      'Thunderstorms',
      'Strong wind (55 km/h)',
      'Hot (31°)',
      'Freezing (-6°)',
    ]);
    expect(weatherWarnings({ date: '', code: 1, max: 20, min: 10, rain: 0, wind: 10 })).toEqual([]);
  });
});

describe('dayWeather', () => {
  // Tokyo (UTC+9), seen from a day starting at midnight UTC on 19 Dec
  const forecast = {
    utc_offset_seconds: 9 * 3600,
    daily: {
      time: ['2026-12-19', '2026-12-20'],
      weather_code: [0, 0],
      temperature_2m_max: [10, 10],
      temperature_2m_min: [2, 2],
      precipitation_probability_max: [0, 0],
      wind_speed_10m_max: [5, 5],
      sunrise: ['2026-12-19T06:45', '2026-12-20T06:46'],
      sunset: ['2026-12-19T16:30', '2026-12-20T16:31'],
    },
    hourly: {
      time: ['2026-12-19T08:00', '2026-12-19T09:00', '2026-12-19T10:00', '2026-12-20T08:00', '2026-12-20T09:00'],
      weather_code: [3, 61, 61, 0, 0],
      temperature_2m: [4.4, 5.6, 6, 3, 3],
      precipitation_probability: [10, 70, null, 0, 0],
    },
  };
  const dayStart = Date.UTC(2026, 11, 19);

  it("lays the place's local hours over the viewer's day", () => {
    const day = dayWeather(forecast, dayStart);
    // 09:00 in Tokyo is 00:00 UTC
    expect(day.hours[0]).toEqual({ code: 61, temp: 6, rain: 70 });
    expect(day.hours[1]).toEqual({ code: 61, temp: 6, rain: 0 });
    expect(day.hours[23]).toEqual({ code: 0, temp: 3, rain: 0 });
    expect(day.hours[5]).toBeNull();
  });

  it('finds the sunrise and sunset that fall in the day', () => {
    // 16:30 on the 19th and 06:46 on the 20th in Tokyo are 07:30 and 21:46 UTC on the 19th
    expect(dayWeather(forecast, dayStart)).toEqual(expect.objectContaining({ sunrise: 21 * 60 + 46, sunset: 7 * 60 + 30 }));
  });
});

describe('placesByHour', () => {
  it("follows the events' places through the day", () => {
    const places = placesByHour([
      { location: 'Lowdown Coffee', start: 9 * 60, end: 10.5 * 60, allDay: false },
      { location: '', start: 11 * 60, end: 12 * 60, allDay: false },
      { location: 'Ox and Finch, Glasgow', start: 19.5 * 60, end: 22 * 60, allDay: false },
    ]);
    expect(places[7]).toBe('Lowdown Coffee'); // before the first: its place
    expect(places[11]).toBe('Lowdown Coffee'); // no place on the 11:00 call: still there
    expect(places[19]).toBe('Ox and Finch, Glasgow'); // dinner starts within the hour
    expect(places[23]).toBe('Ox and Finch, Glasgow');
  });

  it("uses an all-day event's place when no timed one has one", () => {
    expect(placesByHour([{ location: 'Paris', start: 0, end: 1440, allDay: true }])[12]).toBe('Paris');
    // Flying out: at the airport until the flight lands, then on the trip
    const flying = placesByHour([
      { location: 'Glasgow Airport', start: 8 * 60, end: 12 * 60 + 5, allDay: false },
      { location: 'Rome', start: 0, end: 1440, allDay: true },
    ]);
    expect([flying[6], flying[12], flying[13]]).toEqual(['Glasgow Airport', 'Glasgow Airport', 'Rome']);
    expect(placesByHour([{ start: 600, end: 660, allDay: false }])[12]).toBeNull();
  });
});

describe('placesByHour with a home', () => {
  const home = 'Leith Walk, Edinburgh';
  const dinner = { location: 'Ox and Finch, Glasgow', start: 19 * 60, end: 22 * 60, allDay: false };

  it('starts and ends the day at home', () => {
    const places = placesByHour([dinner], home);
    expect([places[8], places[19], places[22]]).toEqual([home, 'Ox and Finch, Glasgow', home]);
  });

  it('shows home on a day with no places, but a one-day all-day place wins', () => {
    expect(placesByHour([], home)[12]).toBe(home);
    expect(placesByHour([{ location: 'Conference, London', start: 0, end: 1440, allDay: true }], home)[12]).toBe('Conference, London');
  });

  it('keeps a trip over home at the ends it covers', () => {
    const flight = { location: 'Glasgow Airport', start: 8 * 60, end: 12 * 60, allDay: false };
    // Flying out: home first, the trip once landed
    const out = placesByHour([flight, { location: 'Rome', start: 0, end: 1440, allDay: true, endsAfter: true }], home);
    expect([out[6], out[13]]).toEqual([home, 'Rome']);
    // Mid-trip: the trip at both ends
    const mid = placesByHour([dinner, { location: 'Rome', start: 0, end: 1440, allDay: true, startsBefore: true, endsAfter: true }], home);
    expect([mid[9], mid[23]]).toEqual(['Rome', 'Rome']);
    // Flying back: the trip first, home after
    const back = placesByHour([flight, { location: 'Rome', start: 0, end: 1440, allDay: true, startsBefore: true }], home);
    expect([back[6], back[13]]).toEqual(['Rome', home]);
  });
});

describe('hourSky', () => {
  const sky = (code: number, rain: number) => hourSky({ code, temp: 5, rain });
  it('grades rain from drizzle to heavy', () => {
    expect([sky(51, 40), sky(61, 60), sky(63, 70), sky(65, 90), sky(80, 50), sky(81, 60), sky(82, 90)]).toEqual([
      'drizzle', 'rain', 'rain', 'heavy', 'showers', 'showers', 'heavy',
    ]);
    expect([sky(56, 50), sky(67, 50), sky(73, 80), sky(95, 80)]).toEqual(['freezing', 'freezing', 'snow', 'storm']);
  });

  it('shows rain only from a 30% chance', () => {
    expect([sky(51, 24), sky(61, 29), sky(80, 10), sky(61, 30)]).toEqual(['cloudy', 'cloudy', 'cloudy', 'rain']);
    // Not rain: kept whatever the chance
    expect([sky(0, 0), sky(2, 5), sky(73, 10)]).toEqual(['clear', 'partly', 'snow']);
  });
});

describe('rainRuns', () => {
  it('joins hours of likely rain', () => {
    const hours = Array.from({ length: 24 }, (_, h) => ({ code: 61, temp: 5, rain: [16, 17, 19].includes(h) ? 70 : 20 }));
    expect(rainRuns(hours)).toEqual([
      { start: 960, end: 1080 },
      { start: 1140, end: 1200 },
    ]);
    expect(rainRuns([null, null])).toEqual([]);
  });
});

describe('leave planner', () => {
  const easter = [
    { date: '2026-04-03', name: 'Good Friday' },
    { date: '2026-04-06', name: 'Easter Monday' },
  ];

  it('bridges Easter with four days of leave for ten days off', () => {
    const bridges = findBridges(2026, easter);
    // The week before and the week after Easter are equally good; only one can be picked
    expect(bridges.length).toBe(1);
    const [best] = bridges;
    expect(best.totalDays).toBe(10);
    expect(best.leaveDays.length).toBe(4);
    expect(best.holidays.map((h) => h.name)).toContain('Good Friday');
    expect(['2026-03-28', '2026-04-03']).toContain(best.start);
  });

  it('never returns overlapping bridges or ones without a holiday', () => {
    const bridges = findBridges(2026, [...easter, { date: '2026-12-25', name: 'Christmas' }, { date: '2026-12-28', name: 'Boxing Day (substitute)' }]);
    for (let i = 1; i < bridges.length; i++) expect(bridges[i].start > bridges[i - 1].end).toBe(true);
    expect(bridges.every((b) => b.holidays.length > 0 && b.leaveDays.length <= 4)).toBe(true);
  });

  it('keeps national holidays plus the chosen region only', () => {
    const all = [
      { date: '2026-01-01', localName: "New Year's Day", name: '', global: true, counties: null },
      { date: '2026-01-02', localName: '2 January', name: '', global: false, counties: ['GB-SCT'] },
    ];
    expect(holidaysFor(all, null).length).toBe(1);
    expect(holidaysFor(all, 'GB-SCT').length).toBe(2);
  });
});

const event = (title: string, start: string, end: string, extra: Partial<Event> = {}) =>
  ({ id: title, title, startMoment: moment(start), endMoment: moment(end), calendarId: 'me', ...extra }) as Event;

describe('trips', () => {
  it('counts nights for all-day and timed trips', () => {
    expect(tripNights(event('a', '2026-12-20', '2026-12-29'))).toBe(8);
    expect(tripNights(event('b', '2026-12-20T10:00', '2026-12-22T18:00'))).toBe(2);
    expect(isTrip(event('c', '2026-12-20', '2026-12-21', { location: 'Rome' }))).toBe(false);
    expect(isTrip(event('d', '2026-12-20', '2026-12-22', { location: 'Rome' }))).toBe(true);
  });
});

describe('yearStats', () => {
  const stats = yearStats(
    [
      event('Rome', '2026-12-20', '2026-12-29', { location: 'Rome, Italy', calendarId: 'travel' }),
      event('Flight FR 1234', '2026-12-20T10:00', '2026-12-20T12:00'),
      event('Dinner', '2026-03-06T19:00', '2026-03-06T21:00', { location: 'Rome' }),
      event('New year trip', '2025-12-30', '2026-01-03'),
      event('Old', '2025-05-01', '2025-05-02'),
    ],
    2026,
    [
      { id: 'me', name: 'Events', colour: '#b99aff' },
      { id: 'travel', name: 'Travels', colour: '#9fe1e7' },
    ]
  );

  it('summarises only the given year', () => {
    expect(stats.events).toBe(3);
    expect(stats.trips).toBe(1);
    expect(stats.nightsAway).toBe(8);
    expect(stats.flights).toBe(1);
    expect(stats.busiestMonth?.name).toBe('December');
    expect(stats.places.map((p) => [p.label, p.value])).toEqual([['Rome', 2]]);
    expect(stats.longest?.title).toBe('Rome');
  });

  it('fills the chart series', () => {
    expect(stats.days.length).toBe(365);
    // The trip from last year still marks 1–2 January as busy
    expect(stats.days[0].count).toBe(1);
    expect(stats.days.find((d) => d.date === '2026-12-20')!.count).toBe(2);
    expect(stats.busiestDays[0]).toEqual(expect.objectContaining({ date: '2026-12-20', count: 2 }));
    expect(stats.months.map((m) => m.value)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(stats.weekdays.length).toBe(7);
    expect(stats.hours[5].value).toBe(1); // 10:00 flight
    expect(stats.hours[9].value).toBe(1); // 19:00 dinner
    expect(stats.lengths.find((l) => l.label === 'A week or more')!.value).toBe(1);
    expect(stats.nightsByMonth[11].value).toBe(8);
    expect(stats.calendars.map((c) => [c.label, c.value, c.colour])).toEqual([
      ['Events', 2, '#b99aff'],
      ['Travels', 1, '#9fe1e7'],
    ]);
  });
});

describe('mergeSync', () => {
  it('keeps the newest key and each device its own usage', () => {
    const local = { keys: { tomtom: { value: 'new', at: 2 }, aviationstack: { value: '', at: 5 } }, usage: { phone: { tomtom: { period: '2026-11-25', count: 3 } } } };
    const remote = {
      keys: { tomtom: { value: 'old', at: 1 }, aviationstack: { value: 'g', at: 9 }, ticketmaster: { value: 't', at: 1 } },
      usage: { phone: { tomtom: { period: '2026-11-25', count: 1 } }, laptop: { tomtom: { period: '2026-11-25', count: 7 } } },
    };
    const merged = mergeSync(local, remote, 'phone');
    expect(merged.keys.tomtom!.value).toBe('new');
    expect(merged.keys.aviationstack!.value).toBe('g');
    expect(merged.keys.ticketmaster!.value).toBe('t');
    expect(merged.usage['phone'].tomtom!.count).toBe(3);
    expect(merged.usage['laptop'].tomtom!.count).toBe(7);
    expect(mergeSync(local, null, 'phone').keys).toEqual(local.keys);
  });

  it('keeps the newest route choice per day', () => {
    const day = (mode: 'foot' | 'car', at: number) => ({ mode, legs: {}, at });
    const local = { keys: {}, usage: {}, routes: { '2026-12-19': day('foot', 5), '2026-12-20': day('foot', 1) } };
    const remote = { keys: {}, usage: {}, routes: { '2026-12-20': day('car', 2), '2026-12-21': day('car', 1) } };
    const merged = mergeSync(local, remote, 'phone');
    expect(merged.routes).toEqual({ '2026-12-19': day('foot', 5), '2026-12-20': day('car', 2), '2026-12-21': day('car', 1) });
    // Files from before routes were synced
    expect(mergeSync(local, { keys: {}, usage: {} }, 'phone').routes).toEqual(local.routes);
  });
});

describe('flight status', () => {
  const response = {
    data: [
      { flight_date: '2026-11-27', flight_status: 'landed', departure: { scheduled: '2026-11-27T07:00:00+00:00' }, arrival: {} },
      {
        flight_date: '2026-11-28',
        flight_status: 'scheduled',
        departure: { iata: 'STN', terminal: '1', gate: '42', delay: 25, scheduled: '2026-11-28T07:00:00+00:00', estimated: '2026-11-28T07:25:00+00:00' },
        arrival: { iata: 'CIA', baggage: '3', scheduled: '2026-11-28T10:30:00+00:00' },
      },
    ],
  };

  it('picks the right day and reads local times as written', () => {
    const status = parseAviationstack(response, '2026-11-28')!;
    expect(status.label).toBe('Delayed 25 min');
    expect(status.tone).toBe('warn');
    expect(status.departure).toEqual(expect.objectContaining({ gate: '42', terminal: '1', scheduled: '07:00', estimated: '07:25' }));
    expect(status.arrival.baggage).toBe('3');
    expect(parseAviationstack(response, '2026-11-27')!.label).toBe('Landed');
  });

  it("never shows another day's flight, and surfaces API errors", () => {
    expect(parseAviationstack(response, '2026-11-29')).toBeNull();
    expect(() => parseAviationstack({ error: { message: 'Monthly limit reached.' } }, '2026-11-28')).toThrow('Monthly limit reached.');
  });
});

describe('travel', () => {
  it('measures distance and encodes geohashes', () => {
    expect(distanceKm({ lat: 51.5074, lon: -0.1278 }, { lat: 48.8566, lon: 2.3522 })).toBeCloseTo(344, -1);
    expect(geohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
  });

  it('finds the timed events with a place before and after, on the same day', () => {
    const others = [
      event('Lunch', '2026-11-28T12:00', '2026-11-28T13:00', { location: 'Cafe' }),
      event('Coffee', '2026-11-28T09:00', '2026-11-28T10:00', { location: 'Bar' }),
      event('Call', '2026-11-28T14:00', '2026-11-28T14:30'),
      event('Dinner', '2026-11-28T19:00', '2026-11-28T21:00', { location: 'Rosie' }),
      event('Holiday', '2026-11-28', '2026-11-29', { location: 'Rome' }),
      event('Tomorrow', '2026-11-29T09:00', '2026-11-29T10:00', { location: 'Office' }),
    ];
    const { before, after } = neighbours(event('Gym', '2026-11-28T15:00', '2026-11-28T16:00'), others);
    expect(before?.title).toBe('Lunch');
    expect(after?.title).toBe('Dinner');
  });

  it('judges the gap against the drive', () => {
    expect(bufferVerdict(20, 35)).toBe('late');
    expect(bufferVerdict(40, 35)).toBe('tight');
    expect(bufferVerdict(60, 35)).toBe('ok');
    expect(routeSummary({ routes: [{ summary: { travelTimeInSeconds: 1530, trafficDelayInSeconds: 300, lengthInMeters: 12345 } }] })).toEqual({
      minutes: 26,
      trafficMinutes: 5,
      km: 12.3,
    });
    expect(routeSummary({})).toBeNull();
  });
});

describe('crowds', () => {
  const eventStart = new Date('2026-11-28T19:30:00Z');

  it("keeps nearby Ticketmaster events in the window, minus the user's own show", () => {
    const tm = {
      _embedded: {
        events: [
          { name: 'Hamlet', dates: { start: { dateTime: '2026-11-28T19:30:00Z' } }, _embedded: { venues: [{ name: 'Kings Theatre' }] } },
          {
            name: 'Big Concert',
            dates: { start: { dateTime: '2026-11-28T20:00:00Z' } },
            classifications: [{ segment: { name: 'Music' } }],
            _embedded: { venues: [{ name: 'Guildhall' }] },
          },
          { name: 'Matinee', dates: { start: { dateTime: '2026-11-28T14:00:00Z' } }, _embedded: { venues: [{ name: 'Guildhall' }] } },
        ],
      },
    };
    const found = ticketmasterNearby(tm, eventStart, 'Kings Theatre, Southsea Theatre night');
    expect(found.map((e) => [e.name, e.kind])).toEqual([['Big Concert', 'Music']]);
  });

  it('keeps matches in the country and window that have a venue', () => {
    const fd = {
      matches: [
        {
          utcDate: '2026-11-28T19:45:00Z',
          venue: 'Fratton Park',
          area: { code: 'ENG' },
          competition: { name: 'Championship' },
          homeTeam: { shortName: 'Portsmouth' },
          awayTeam: { shortName: 'Leeds' },
        },
        { utcDate: '2026-11-28T19:45:00Z', venue: 'San Siro', area: { code: 'ITA' }, homeTeam: { name: 'Milan' }, awayTeam: { name: 'Inter' } },
        { utcDate: '2026-11-28T12:30:00Z', venue: 'Anfield', area: { code: 'ENG' }, homeTeam: { name: 'Liverpool' }, awayTeam: { name: 'Everton' } },
        { utcDate: '2026-11-28T20:00:00Z', venue: null, area: { code: 'ENG' }, homeTeam: { name: 'A' }, awayTeam: { name: 'B' } },
      ],
    };
    expect(footballCandidates(fd, eventStart, 'GB').map((m) => m.name)).toEqual(['Portsmouth v Leeds']);
  });

  it('adds time for crowds when saying when to leave', () => {
    expect(leaveBy(eventStart, 25, false).toISOString()).toBe('2026-11-28T18:55:00.000Z');
    expect(leaveBy(eventStart, 25, true).toISOString()).toBe('2026-11-28T18:35:00.000Z');
  });
});

describe('searchEvents', () => {
  const now = moment(ref);
  const events = [
    event('Dentist', '2026-03-06T09:00', '2026-03-06T09:30'),
    event('Dentist check-up', '2027-01-12T10:00', '2027-01-12T10:30'),
    event('Football', '2026-12-01T19:00', '2026-12-01T21:00', { location: 'Hampden Park' }),
    event('Dentist', '2026-03-06T09:00', '2026-03-06T09:30'), // same event loaded with the next year
  ];

  it('matches every word in title or place, upcoming first, without duplicates', () => {
    expect(searchEvents('dentist', events, now).map((e) => e.startMoment.format('YYYY-MM-DD'))).toEqual(['2027-01-12', '2026-03-06']);
    expect(searchEvents('football hampden', events, now).map((e) => e.title)).toEqual(['Football']);
    expect(searchEvents('  ', events, now)).toEqual([]);
  });

  it('treats a query as a date only when all of it is one', () => {
    expect(dateQuery('5 dec', ref, 'en-GB')).toEqual(new Date(2026, 11, 5, 12));
    expect(dateQuery('dentist', ref, 'en-GB')).toBeNull();
    expect(dateQuery('dinner friday', ref, 'en-GB')).toBeNull();
  });
});

describe('countdowns', () => {
  const now = moment(ref);
  const pin = (start: string, end: string) => ({ id: start, title: 'Trip', start, end, colour: '#000' });

  it('counts calendar days to the start', () => {
    expect(countdown(pin('2026-12-18T09:00', '2026-12-20T00:00'), now)).toBe('in 23 days');
    expect(countdown(pin('2026-11-26T08:00', '2026-11-26T09:00'), now)).toBe('tomorrow');
    expect(countdown(pin('2026-11-25T18:00', '2026-11-25T19:00'), now)).toBe('in 8h');
    expect(countdown(pin('2026-11-25T13:20', '2026-11-25T14:00'), now)).toBe('in 3h 20m');
    expect(countdown(pin('2026-11-25T10:45', '2026-11-25T11:00'), now)).toBe('in 45m');
    expect(countdown(pin('2026-11-25T10:00:30', '2026-11-25T11:00'), now)).toBe('in 1m');
    expect(countdown(pin('2026-11-24T00:00', '2026-11-27T00:00'), now)).toBe('now');
  });

  it('fits a toolbar badge', () => {
    expect(badgeText(pin('2026-12-18T09:00', '2026-12-20T00:00'), now)).toBe('23d');
    expect(badgeText(pin('2026-11-26T00:00', '2026-11-27T00:00'), now)).toBe('1d');
    expect(badgeText(pin('2026-11-25T13:20', '2026-11-25T14:00'), now)).toBe('4h');
    expect(badgeText(pin('2026-11-24T00:00', '2026-11-27T00:00'), now)).toBe('now');
  });

  it('drops ended pins and sorts the rest soonest first', () => {
    const pins = [pin('2026-12-18T09:00', '2026-12-20T00:00'), pin('2026-11-01T00:00', '2026-11-02T00:00'), pin('2026-11-30T00:00', '2026-12-01T00:00')];
    expect(activePins(pins, now).map((p) => p.start)).toEqual(['2026-11-30T00:00', '2026-12-18T09:00']);
  });
});

describe('buildAlerts', () => {
  const now = new Date(2026, 10, 25, 10); // Wed 25 Nov, 10:00
  const theatre = { id: 't', title: 'Theatre', start: new Date(2026, 10, 26, 19, 30) };
  const match = { name: 'Rangers v Celtic', venue: 'Ibrox', start: new Date(2026, 10, 26, 19, 45), kind: 'Football', distanceKm: 1.2 };

  it('warns only when something is wrong', () => {
    expect(buildAlerts([{ ...theatre, home: { minutes: 25, trafficMinutes: 2, leaveBy: new Date(2026, 10, 26, 18, 55) } }], now)).toEqual([]);
    expect(buildAlerts([{ ...theatre, weather: [] }], now)).toEqual([]);
  });

  it('says when to leave, why, and sends it 15 minutes earlier', () => {
    const [alert] = buildAlerts([{ ...theatre, crowds: [match], home: { minutes: 25, trafficMinutes: 2, leaveBy: new Date(2026, 10, 26, 18, 35) } }], now);
    expect(alert.title).toBe('Leave by 18:35 for Theatre');
    expect(alert.body).toBe('25 min drive; Rangers v Celtic is on nearby at 19:45.');
    expect(alert.at).toBe(new Date(2026, 10, 26, 18, 20).getTime());
  });

  it('falls back to a crowd warning without a home address, and warns about weather and gaps', () => {
    const alerts = buildAlerts(
      [{ ...theatre, crowds: [match], weather: ['Rain likely (80%)'], next: { title: 'Drinks', minutes: 30, gap: 20, verdict: 'late' } }],
      now
    );
    expect(alerts.map((a) => [a.id, moment(a.at).format('ddd HH:mm')])).toEqual([
      ['weather:t', 'Wed 19:00'],
      ['buffer:t', 'Thu 08:00'],
      ['crowd:t', 'Thu 17:30'],
    ]);
    expect(alerts[1].title).toBe('Not enough time to get to Drinks');
  });

  it('leaves out alerts whose time has passed', () => {
    const late = new Date(2026, 10, 25, 20);
    expect(buildAlerts([{ ...theatre, weather: ['Snow'] }], late)).toEqual([]);
  });
});

describe('upcomingLocations', () => {
  it('lists distinct places of events not yet over within the window, soonest first', () => {
    const now = moment('2026-11-26T12:00:00');
    const events = [
      event('Later', '2026-12-05T10:00', '2026-12-05T11:00', { location: 'Rome' }),
      event('Over', '2026-11-26T08:00', '2026-11-26T09:00', { location: 'Paris' }),
      event('Ongoing', '2026-11-26T11:00', '2026-11-26T13:00', { location: ' London ' }),
      event('Again', '2026-11-28T10:00', '2026-11-28T11:00', { location: 'London' }),
      event('Too far', '2026-12-20T10:00', '2026-12-20T11:00', { location: 'Oslo' }),
      event('Nowhere', '2026-11-27T10:00', '2026-11-27T11:00', { location: '  ' }),
    ];
    expect(upcomingLocations(events, now, 16, 20)).toEqual(['London', 'Rome']);
    expect(upcomingLocations(events, now, 16, 1)).toEqual(['London']);
  });
});

describe('routeTtlMs', () => {
  const MIN = 60 * 1000;
  it('reuses a driving time for a quarter of the wait, between 5 minutes and 12 hours', () => {
    expect(routeTtlMs(2 * 60 * MIN)).toBe(30 * MIN);
    expect(routeTtlMs(10 * MIN)).toBe(5 * MIN);
    expect(routeTtlMs(3 * 24 * 60 * MIN)).toBe(12 * 60 * MIN);
  });
});

describe('reminderAlerts', () => {
  const event = (reminders: number[], start = moment(ref).add(1, 'day').hour(14).startOf('hour')) =>
    ({ id: 'e1', title: 'Dentist', location: 'High St', startMoment: start, endMoment: start.clone().add(1, 'hour'), reminders }) as unknown as Event;

  it('sends each reminder its own time before the start, once per event', () => {
    const alerts = reminderAlerts([event([180, 10]), event([180])], ref);
    expect(alerts.map((a) => a.id)).toEqual(['remind:e1:180', 'remind:e1:10']);
    expect(alerts[0].at).toBe(new Date(2026, 10, 26, 11).getTime());
    expect(alerts[0].body).toBe('Starts in 3 hours, at 14:00 · High St');
  });

  it('skips reminders already past or more than a week away', () => {
    expect(reminderAlerts([event([60], moment(ref).add(30, 'minutes'))], ref)).toEqual([]);
    expect(reminderAlerts([event([0], moment(ref).add(10, 'days'))], ref)).toEqual([]);
  });
});

describe('itinerary', () => {
  const at = (title: string, start: string, end: string, location = 'Somewhere') =>
    ({ id: title, title, location, startMoment: moment(start), endMoment: moment(end) }) as Event;

  it('keeps the events that touch the range, earliest first', () => {
    const events = [
      at('Dinner', '2026-12-12T19:00', '2026-12-12T21:00'),
      at('Lunch', '2026-12-12T12:00', '2026-12-12T13:00'),
      at('No place', '2026-12-12T09:00', '2026-12-12T10:00', ' '),
      at('Next day', '2026-12-13T09:00', '2026-12-13T10:00'),
      at('Trip', '2026-12-10', '2026-12-13'), // all day 10-12, ends at midnight
      at('Before', '2026-12-11T09:00', '2026-12-11T10:00'),
    ];
    expect(itinerary(events, '2026-12-12', '2026-12-12').map((e) => e.title)).toEqual(['Trip', 'No place', 'Lunch', 'Dinner']);
    expect(itinerary(events, '2026-12-12', '2026-12-13').map((e) => e.title)).toEqual(['Trip', 'No place', 'Lunch', 'Dinner', 'Next day']);
  });
});

describe('withoutStreetAddress', () => {
  it("drops a named place's street address", () => {
    expect(withoutStreetAddress('New Assembly Close, 142 High Street')).toBe('New Assembly Close');
    expect(withoutStreetAddress('New Assembly Close, 142 High St, Edinburgh, UK')).toBe('New Assembly Close, Edinburgh, UK');
    expect(withoutStreetAddress('The Dome, 14A George St, Edinburgh')).toBe('The Dome, Edinburgh');
  });

  it('leaves places with no address after their name', () => {
    expect(withoutStreetAddress('142 High Street, Edinburgh')).toBeNull();
    expect(withoutStreetAddress('British Museum, London')).toBeNull();
    expect(withoutStreetAddress('Calton Hill, Edinburgh EH7 5AA')).toBeNull();
  });
});

describe('withoutRepeatedStreet', () => {
  it("drops Google Maps' short repeat of the street", () => {
    expect(withoutRepeatedStreet('Circus Lane, Circus Ln, Edinburgh, UK')).toBe('Circus Lane, Edinburgh, UK');
    expect(withoutRepeatedStreet('Victoria Street, Victoria St, Edinburgh, UK')).toBe('Victoria Street, Edinburgh, UK');
  });

  it('keeps places that only share a word', () => {
    expect(withoutRepeatedStreet('Hotel Du Vin, Hotel Road, Edinburgh')).toBe('Hotel Du Vin, Hotel Road, Edinburgh');
    expect(withoutRepeatedStreet('British Museum, London')).toBe('British Museum, London');
  });
});

describe('namesPlace', () => {
  it("rejects a namesake that doesn't carry the place's name", () => {
    const farm = 'London Farm, 6511, Dyke Road, Gilmore, Richmond, British Columbia, V7E 2H8, Canada';
    expect(namesPlace('British Museum, London', farm)).toBe(false);
    expect(namesPlace('British Museum, London', 'British Museum, Great Russell Street, London, WC1B 3DG')).toBe(true);
  });

  it('ignores case, punctuation and accents', () => {
    expect(namesPlace("nando's", "Nando's, Kings Way, Stevenage")).toBe(true);
    expect(namesPlace('Cafe Rouge', 'Café Rouge, High Street')).toBe(true);
    expect(namesPlace('6 Merchants Walk, Bath', '6, Merchants Walk, Bath, BA1 1AA')).toBe(true);
  });
});

describe('route paths', () => {
  it('decodes polylines', () => {
    // Google's documented example
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });

  it('takes the first transit trip, even when walking is as quick, and the walk only without one', () => {
    const leg = (mode: string, points: string, routeShortName?: string) => ({ mode, routeShortName, legGeometry: { points, precision: 5 } });
    const ride = { duration: 1140, legs: [leg('WALK', '_p~iF~ps|U'), leg('BUS', '_flwFn`faV', '29'), leg('REGIONAL_RAIL', '_p~iF~ps|U')] };
    const walk = { duration: 960, legs: [leg('WALK', '_p~iF~ps|U')] };
    expect(transitRoute({ itineraries: [ride], direct: [walk] })).toEqual({
      path: [
        [-120.2, 38.5],
        [-120.95, 40.7],
        [-120.2, 38.5],
      ],
      minutes: 19,
      via: 'Bus 29 → Train',
    });
    expect(transitRoute({ itineraries: [], direct: [walk] })).toEqual({ path: [[-120.2, 38.5]], minutes: 16, via: 'Walk' });
    expect(transitRoute({ itineraries: [] })).toBeNull();
  });

  it('says how long a trip takes', () => {
    expect(travelTime(0.4)).toBe('1 min');
    expect(travelTime(25)).toBe('25 min');
    expect(travelTime(60)).toBe('1 h');
    expect(travelTime(80)).toBe('1 h 20 min');
  });

  it('links to directions by the chosen way', () => {
    expect(directionsUrl('Trafalgar Square', 'British Museum', 'foot')).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=Trafalgar%20Square&destination=British%20Museum&travelmode=walking'
    );
    expect(directionsUrl('A', 'B', 'line')).not.toContain('travelmode');
  });
});
