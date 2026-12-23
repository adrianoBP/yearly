import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import moment from 'moment';
import { Event } from '../interfaces/event.interface';
import { Feature, ProviderId, canToggle, featureStatus, missingKeys, periodKey, periodResetDate } from './integrations';
import { IntegrationsService } from './integrations.service';
import { UtilService } from './util.service';
import { WeatherService } from './weather.service';

const feature = (keys: ProviderId[][], extra: Partial<Feature> = {}): Feature => ({
  id: 'f',
  name: 'F',
  description: '',
  keys,
  available: true,
  ...extra,
});

describe('featureStatus', () => {
  const has = (...ids: ProviderId[]) => (id: ProviderId) => ids.includes(id);

  it('needs every group but only one key per group', () => {
    const crowd = feature([['ticketmaster'], ['tomtom']]);
    expect(featureStatus(crowd, true, has('tomtom'))).toBe('needs-key');
    expect(missingKeys(crowd, has('tomtom'))).toEqual([['ticketmaster']]);
    expect(featureStatus(crowd, true, has('tomtom', 'ticketmaster'))).toBe('ready');
    expect(featureStatus(feature([['ticketmaster', 'footballdata']]), true, has('footballdata'))).toBe('ready');
  });

  it('runs in basic form without optional keys, and reports off and coming soon first', () => {
    const flights = feature([], { optionalKeys: [['aviationstack']], basic: 'basic' });
    expect(featureStatus(flights, true, has())).toBe('basic');
    expect(featureStatus(flights, true, has('aviationstack'))).toBe('ready');
    const crowd = feature([['ticketmaster']], { optionalKeys: [['tomtom']], basic: 'basic' });
    expect(featureStatus(crowd, true, has('tomtom'))).toBe('needs-key');
    expect(featureStatus(crowd, true, has('ticketmaster'))).toBe('basic');
    expect(featureStatus(flights, false, has('aviationstack'))).toBe('off');
    expect(featureStatus({ ...flights, available: false }, true, has('aviationstack'))).toBe('soon');
    expect(featureStatus(feature([]), true, has())).toBe('ready');
  });

  it('locks features whose keys are missing, even when switched off', () => {
    const ask = feature([['tomtom']]);
    expect(featureStatus(ask, false, has())).toBe('needs-key');
    expect(canToggle('needs-key')).toBe(false);
    expect(canToggle('soon')).toBe(false);
    expect(featureStatus(ask, false, has('tomtom'))).toBe('off');
    expect(canToggle('off')).toBe(true);
    expect(canToggle('basic')).toBe(true);
  });
});

describe('usage periods', () => {
  const date = new Date(Date.UTC(2026, 11, 31, 23, 30));

  it('keys and resets by UTC day and month', () => {
    expect(periodKey('day', date)).toBe('2026-12-31');
    expect(periodKey('month', date)).toBe('2026-12');
    expect(periodResetDate('day', date).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(periodResetDate('month', date).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('IntegrationsService', () => {
  let service: IntegrationsService;
  let http: HttpTestingController;
  let now: Date;

  let serverUrl = '';

  beforeEach(() => {
    localStorage.clear();
    serverUrl = '';
    TestBed.configureTestingModule({
      providers: [
        IntegrationsService,
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: UtilService, useValue: { get serverUrl() { return serverUrl; } } },
      ],
    });
    service = TestBed.inject(IntegrationsService);
    http = TestBed.inject(HttpTestingController);
    now = new Date(Date.UTC(2026, 10, 25, 12));
    service.now = () => now;
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('stores trimmed keys and removes empty ones', () => {
    service.setKey('tomtom', '  abc ');
    expect(service.getKey('tomtom')).toBe('abc');
    service.setKey('tomtom', ' ');
    expect(service.hasKey('tomtom')).toBe(false);
  });

  it('counts only network requests and reuses fresh cache', async () => {
    const first = service.request('aviationstack', '/flight', { cacheKey: 'FR1:2026-11-25', ttlMs: 3_600_000 });
    http.expectOne('/flight').flush({ status: 'scheduled' });
    expect(await first).toEqual({ status: 'scheduled' });

    now = new Date(now.getTime() + 30 * 60_000);
    expect(await service.request('aviationstack', '/flight', { cacheKey: 'FR1:2026-11-25', ttlMs: 3_600_000 })).toEqual({
      status: 'scheduled',
    });
    expect(service.usage('aviationstack').count).toBe(1);
  });

  it('resets the count in a new period', async () => {
    const req = service.request('tomtom', '/route');
    http.expectOne('/route').flush({});
    await req;
    now = new Date(Date.UTC(2026, 10, 26, 0, 1));
    expect(service.usage('tomtom').count).toBe(0);
  });

  it('marks the limit on 429, serves stale cache, and stops sending', async () => {
    const seed = service.request('aviationstack', '/flight', { cacheKey: 'k', ttlMs: 0 });
    http.expectOne('/flight').flush({ status: 'old' });
    await seed;

    const limited = service.request('aviationstack', '/flight', { cacheKey: 'k', ttlMs: 0 });
    http.expectOne('/flight').flush({}, { status: 429, statusText: 'Too Many Requests' });
    expect(await limited).toEqual({ status: 'old' });
    expect(service.usage('aviationstack').limitReached).toBe(true);

    expect(await service.request('aviationstack', '/flight', { cacheKey: 'k', ttlMs: 0 })).toEqual({ status: 'old' });
    await expect(service.request('aviationstack', '/other')).rejects.toEqual('Free limit reached for this period.');
    expect(service.usage('aviationstack').count).toBe(2);
  });

  it('treats a per-minute 429 as a wait, not a used-up day', async () => {
    const request = service.request('tomtom', '/ask');
    const body = { error: { details: [{ violations: [{ quotaId: 'GenerateContentInputTokensPerModelPerMinute-FreeTier' }] }, { retryDelay: '37s' }] } };
    http.expectOne('/ask').flush(body, { status: 429, statusText: 'Too Many Requests' });
    await expect(request).rejects.toEqual('Too many requests this minute. Try again in 37 seconds.');
    expect(service.usage('tomtom').limitReached).toBe(false);
  });

  it('lets a test through after the limit and clears it on success', async () => {
    service.setKey('tomtom', 'k1');
    const limited = service.request('tomtom', '/route');
    http.expectOne('/route').flush({}, { status: 429, statusText: 'Too Many Requests' });
    await expect(limited).rejects.toBeDefined();

    const test = service.test('tomtom');
    http.expectOne((r) => r.url.startsWith('https://api.tomtom.com/') && r.url.includes('key=k1')).flush({});
    await test;
    expect(service.usage('tomtom').limitReached).toBe(false);
  });

  it('explains rejected keys and providers that cannot be tested', async () => {
    service.setKey('ticketmaster', 'bad');
    const test = service.test('ticketmaster');
    http.expectOne((r) => r.url.includes('apikey=bad')).flush({}, { status: 401, statusText: 'Unauthorized' });
    await expect(test).rejects.toEqual('The key was rejected.');
    await expect(service.test('aviationstack')).rejects.toEqual('Add a key first.');

    const rejected = service.request('tomtom', '/models');
    http.expectOne('/models').flush({ error: { message: 'API key not valid.' } }, { status: 400, statusText: 'Bad Request' });
    await expect(rejected).rejects.toEqual('API key not valid. (400)');
  });

  it('sends server-only services through the pass-through, and only when it is set up', async () => {
    service.setKey('footballdata', 't');
    expect(service.canUse('footballdata')).toBe(false);
    await expect(service.request('footballdata', 'https://api.football-data.org/v4/matches')).rejects.toEqual(
      expect.stringContaining('Yearly server')
    );

    serverUrl = 'https://proxy.example';
    expect(service.canUse('footballdata')).toBe(true);
    localStorage.setItem('googleSession', 's');
    const viaServer = service.request('footballdata', 'https://api.football-data.org/v4/matches', { headers: { 'X-Auth-Token': 't' } });
    const req = http.expectOne('https://proxy.example/api.football-data.org/v4/matches');
    expect(req.request.headers.get('X-Auth-Token')).toBe('t');
    expect(req.request.headers.get('X-Yearly-Session')).toBe('s');
    req.flush({ matches: [] });
    expect(await viaServer).toEqual({ matches: [] });
  });

  it('retries blocked fallback services through the pass-through, and POSTs bodies', async () => {
    serverUrl = 'https://proxy.example';
    const tm = service.request('ticketmaster', 'https://app.ticketmaster.com/discovery/v2/events.json?apikey=k');
    http.expectOne('https://app.ticketmaster.com/discovery/v2/events.json?apikey=k').error(new ProgressEvent('error'), { status: 0 });
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('https://proxy.example/app.ticketmaster.com/discovery/v2/events.json?apikey=k').flush({ ok: true });
    expect(await tm).toEqual({ ok: true });

    const post = service.request('tomtom', '/generate', { body: { q: 1 } });
    const req = http.expectOne('/generate');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ q: 1 });
    req.flush({});
    await post;
  });
});

describe('WeatherService.geocode', () => {
  it('falls back to Photon when Nominatim finds nothing', async () => {
    const responses: Record<string, unknown> = {
      place: [],
      photon: { features: [{ geometry: { coordinates: [-1.35, 50.97] }, properties: { countrycode: 'gb' } }] },
    };
    const integrations = { cachedAt: () => undefined, fetchCached: async (_url: string, key: string) => responses[key.split(':')[0]] };
    const service = new WeatherService(integrations as unknown as IntegrationsService);
    expect(await service.geocode('Nandos eastligh')).toEqual({ lat: 50.97, lon: -1.35, country: 'GB' });
    responses['photon'] = { features: [] };
    expect(await service.geocode('nowhere at all')).toBeNull();
  });

  it('falls back to a UK postcode when the street is not on the map', async () => {
    const asked: string[] = [];
    const integrations = {
      cachedAt: () => undefined,
      fetchCached: async (_url: string, key: string) => {
        asked.push(key);
        if (key === 'place:so14 2as, uk') return [{ lat: '50.898', lon: '-1.407', display_name: 'Southampton, SO14 2AS, United Kingdom', address: { country_code: 'gb' } }];
        return key.startsWith('photon:') ? { features: [] } : [];
      },
    };
    const service = new WeatherService(integrations as unknown as IntegrationsService);
    expect(await service.geocode('6 Merchants Walk, Southampton so14 2as, UK')).toEqual({ lat: 50.898, lon: -1.407, country: 'GB' });
    expect(asked).toContain('place:so14 2as, uk');
    asked.length = 0;
    expect(await service.geocode('SO14 2ZZ, UK')).toBeNull(); // already just a postcode: no endless retry
    expect(asked.length).toBe(2);
  });
});

describe('WeatherService and OpenStreetMap', () => {
  /** Remembers which places were searched for, and when */
  function setUp(saved: string[] = []) {
    vi.useFakeTimers({ now: new Date('2026-11-26T12:00:00') });
    const cache = new Map(saved.map((place) => [`place:${place}`, Date.now()]));
    const searches: { place: string; at: number }[] = [];
    const forecasts: string[] = [];
    const service = new WeatherService({
      cachedAt: (key: string) => cache.get(key),
      fetchCached: async (url: string, key: string) => {
        if (key.startsWith('forecast:')) return void forecasts.push(url);
        if (!cache.has(key)) searches.push({ place: key.slice('place:'.length), at: Date.now() });
        cache.set(key, Date.now());
        return [{ lat: '1', lon: '2', display_name: key.slice('place:'.length) }];
      },
    } as unknown as IntegrationsService);
    return { service, searches, forecasts };
  }
  const at = (location: string, day: string) =>
    ({ location, startMoment: moment(`${day}T18:00`), endMoment: moment(`${day}T19:00`) }) as Event;

  afterEach(() => vi.useRealTimers());

  it('searches a second apart whoever asks, and answers saved places at once', async () => {
    const { service, searches } = setUp(['oslo']);
    const start = Date.now();
    const all = Promise.all(['Rome', 'Paris', 'Rome'].map((place) => service.geocode(place)));
    expect(await service.geocode('Oslo')).toMatchObject({ lat: 1, lon: 2 });
    await vi.runAllTimersAsync();
    expect((await all).every(Boolean)).toBe(true);
    expect(searches.map((s) => [s.place, s.at - start])).toEqual([['rome', 0], ['paris', 1000]]);
  });

  it('looks up only the next days ahead of time, and saves the forecast of later places it knows', async () => {
    const { service, searches, forecasts } = setUp(['oslo']);
    const done = service.prefetch([at('Rome', '2026-11-27'), at('Paris', '2026-12-03'), at('Oslo', '2026-12-04')]);
    await vi.runAllTimersAsync();
    await done;
    expect(searches.map((s) => s.place)).toEqual(['rome']);
    expect(forecasts.length).toBe(2);
  });

  it('looks further ahead when asked to', async () => {
    const { service, searches } = setUp();
    const done = service.prefetch([at('Rome', '2026-11-27'), at('Paris', '2026-12-03'), at('Oslo', '2026-12-08')], 10);
    await vi.runAllTimersAsync();
    await done;
    expect(searches.map((s) => s.place)).toEqual(['rome', 'paris']);
  });

  it('asks Photon for a while when OpenStreetMap refuses, and says so when neither answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const asked: string[] = [];
    let photonWorks = true;
    const service = new WeatherService({
      cachedAt: () => undefined,
      fetchCached: async (_url: string, key: string) => {
        asked.push(key);
        if (key.startsWith('place:') || !photonWorks) throw 'Too Many Requests (429).';
        return { features: [{ geometry: { coordinates: [2, 1] }, properties: { countrycode: 'it' } }] };
      },
    } as unknown as IntegrationsService);
    const found = { lat: 1, lon: 2, country: 'IT' };
    expect(await service.geocode('Rome')).toEqual(found);
    expect(await service.geocode('Milan')).toEqual(found);
    expect(asked).toEqual(['place:rome', 'photon:rome', 'photon:milan']);
    photonWorks = false;
    await expect(service.geocode('Turin')).rejects.toBeTruthy();
    vi.advanceTimersByTime(10 * 60 * 1000);
    photonWorks = true;
    await service.geocode('Genoa');
    expect(asked).toContain('place:genoa');
  });

  it('never sends a meeting link', async () => {
    const { service, searches } = setUp();
    expect(await service.geocode('https://zoom.us/j/123?pwd=secret')).toBeNull();
    await service.geocode('City Hall https://zoom.us/j/123?pwd=secret');
    expect(searches.map((s) => s.place)).toEqual(['city hall']);
  });
});
