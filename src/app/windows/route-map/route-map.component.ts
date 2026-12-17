import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';
import type * as maplibre from 'maplibre-gl';
import * as lucide from 'lucide';
import moment from 'moment';
import { Subscription } from 'rxjs';
import { findFlight } from '../../features/flight';
import { itinerary, mapsUrl } from '../../features/itinerary';
import { directionsUrl, LonLat, Route, TransitPlan, TravelMode, transitRoute, travelTime } from '../../features/travel';
import { Event } from '../../interfaces/event.interface';
import { SyncService } from '../../services/sync.service';
import { WeatherService } from '../../services/weather.service';
import { DatePickerComponent, toDateKey } from '../../shared/date-picker/date-picker.component';
import { IconComponent } from '../../shared/icon/icon.component';
import { WindowParameters, WindowsService } from '../windows.service';

export interface RouteMapParameters extends WindowParameters {
  /** Every event loaded so far; the window picks the ones in the chosen days */
  events: Event[];
}

interface Stop {
  event: Event;
  /** The event's id (route choices are saved under it); a flight's later airports add ':1', ':2'… */
  key: string;
  /** Where it is: the event's location, or one of a flight's airports */
  place?: string;
  /** Beside its time: take-off or landing, for a flight's first and last airports */
  icon?: lucide.IconNode;
  /** The day it's on in the view (the first day for one that started earlier), whose route choices its leg follows */
  day: string;
  when: string;
  /** Its pin's number; events without a place are only in the list */
  n?: number;
  /** [lon, lat]; null while looking it up, undefined when there's no place or it wasn't found */
  at?: LonLat | null;
  /** How to get here from the pin before, when picked for this leg alone */
  mode?: TravelMode;
  /** The road or rail way here from the pin before, and how long it takes; a straight line when unset */
  route?: Route;
  /** Its path is being looked up: the old line fades meanwhile */
  loading?: boolean;
}

/** Routes don't change: asked once per visit here, and kept across visits by the service worker (ngsw-config.json) */
const paths = new Map<string, Promise<Route | null>>();

async function fetchPath(url: string, read: (response: any) => Route | null): Promise<Route | null> {
  if (!paths.has(url)) {
    const path = fetch(url, { signal: AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => (json ? read(json) : null))
      .catch(() => null);
    paths.set(url, path);
    // Failures (offline, timeout) are asked again next time
    path.then((p) => p || paths.delete(url));
  }
  return paths.get(url)!;
}

/** The map's looks, all free with no key; the service worker keeps the tiles that have been seen, for offline (ngsw-config.json) */
const STYLES = [
  { id: 'positron', label: 'Light' },
  { id: 'liberty', label: 'Detailed' },
  { id: 'bright', label: 'Bright' },
  { id: 'dark', label: 'Dark' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'terrain', label: 'Terrain' },
] as const;
type StyleId = (typeof STYLES)[number]['id'];
const STYLE_KEY = 'routeMapStyle';
const OPENFREEMAP = 'https://tiles.openfreemap.org';

/** Esri's World Imagery aerial photos, with their credit on the map */
const SATELLITE: maplibre.StyleSpecification = {
  version: 8,
  // The pins' numbers are drawn in OpenFreeMap's fonts
  glyphs: `${OPENFREEMAP}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    satellite: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
};

/** OpenFreeMap's vector looks; Terrain is the detailed one with hills shaded on (addHillshade) */
const styleFor = (id: StyleId) => (id === 'satellite' ? SATELLITE : `${OPENFREEMAP}/styles/${id === 'terrain' ? 'liberty' : id}`);

/** Hills shaded from the open elevation tiles on AWS (Mapzen Terrarium), under the map's labels and roads */
function addHillshade(map: maplibre.Map) {
  map.addSource('elevation', {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom: 15,
    attribution: 'Elevation © Mapzen and others',
  });
  // Over the land colours (woods, fields, water), under the first roads and buildings
  const below = map.getStyle().layers.find((l) => /^(tunnel|road|bridge|building)/.test(l.id))?.id;
  map.addLayer({ id: 'hills', type: 'hillshade', source: 'elevation', paint: { 'hillshade-exaggeration': 0.5 } }, below);
}
const PRIMARY = '#2563eb';
/** Pins grow with the zoom, so a zoomed-out map isn't buried under them */
const byZoom = (...stops: (number | maplibre.ExpressionSpecification)[]): maplibre.ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops,
];
const hovered: maplibre.ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false];
/** A pin holding several stops' numbers is drawn bigger, by its 'scale' */
const scaled = (size: number | maplibre.ExpressionSpecification): maplibre.ExpressionSpecification => ['*', ['get', 'scale'], size];
/** A pin's size at a zoom; the one under the pointer in the list a little bigger */
const pinSize = (size: number) => scaled(['case', hovered, size * 1.35, size]);

let library: Promise<typeof maplibre> | undefined;

/** MapLibre and its stylesheet load with the first map, not with the calendar; both are served next to the app (angular.json assets) */
function loadMapLibre() {
  return (library ??= (async () => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/maplibre-gl.css';
    const cssLoaded = new Promise((done) => (css.onload = css.onerror = done));
    document.head.append(css);
    const [lib] = await Promise.all([import('maplibre-gl'), cssLoaded]);
    // The bundle can't find its worker from its own URL
    lib.setWorkerUrl('/maplibre-gl-worker.mjs');
    return lib;
  })());
}

@Component({
  selector: 'app-route-map',
  imports: [IconComponent, DatePickerComponent],
  templateUrl: './route-map.component.html',
  styleUrl: './route-map.component.css',
})
export class RouteMapComponent implements AfterViewInit, OnDestroy {
  closeIcon = lucide.X;
  mapIcon = lucide.MapPinned;
  pinIcon = lucide.MapPin;
  routeIcon = lucide.Route;
  chevronIcon = lucide.ChevronDown;
  prevIcon = lucide.ChevronLeft;
  nextIcon = lucide.ChevronRight;
  todayIcon = lucide.CalendarDays;
  checkIcon = lucide.Check;
  layersIcon = lucide.Layers;
  directionsIcon = lucide.Navigation;
  syncIcons = { synced: lucide.CloudCheck, syncing: lucide.CloudUpload, local: lucide.CloudOff };
  styles = STYLES;
  mapStyle: StyleId = STYLES.find((s) => s.id === localStorage.getItem(STYLE_KEY))?.id ?? 'positron';
  /** The leg whose menu is open */
  menuStop?: Stop;
  modes: { id: TravelMode; label: string; icon: lucide.IconNode }[] = [
    { id: 'line', label: 'Straight', icon: lucide.MoveUpRight },
    { id: 'foot', label: 'Walk', icon: lucide.Footprints },
    { id: 'transit', label: 'Transit', icon: lucide.TramFront },
    { id: 'car', label: 'Car', icon: lucide.Car },
  ];
  /** Each day's way of travelling, for every leg not picked on its own */
  private dayModes: Record<string, TravelMode> = {};
  /** Looking up the paths between pins */
  routing = false;
  mapsUrl = mapsUrl;
  travelTime = travelTime;
  @ViewChild('map', { static: true }) mapElement!: ElementRef<HTMLElement>;

  from: string;
  to: string;
  stops: Stop[] = [];
  /** The view is on these days' pins; until then a loading cover hides the map's default place */
  framed = false;

  private parameters: RouteMapParameters;
  private lib = loadMapLibre();
  private map?: maplibre.Map;
  private popup?: maplibre.Popup;
  private loaded?: Promise<unknown>;
  private ready = false;
  private destroyed = false;
  private resizer = new ResizeObserver(() => {
    this.map?.resize();
    // A fit asked for while the panel was still growing in was skipped: retry now there's room
    if (this.ready && !this.framed)
      this.ngZone.run(() => {
        this.frame();
        this.cdr.markForCheck();
      });
  });
  /** Bumped on every change of days, so a slow lookup for old days doesn't draw */
  private run = 0;
  /** Same, for a change of travel mode */
  private routeRun = 0;
  /** The pin lit up from the list */
  private hoveredPin?: number;
  /** When each day's shown route choices were saved, here or on another device */
  private choicesAt: Record<string, number> = {};
  private synced: Subscription;

  constructor(
    public windowsService: WindowsService,
    private weatherService: WeatherService,
    private sync: SyncService,
    private ngZone: NgZone,
    /** Places, paths and the map arrive after awaits, which OnPush doesn't notice by itself */
    private cdr: ChangeDetectorRef
  ) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as RouteMapParameters;
    // Choices for these days arriving from another device while the map is open replace the ones shown, if newer
    this.synced = this.sync.routesSynced.subscribe(() => {
      const newer = this.days().filter((day) => (this.sync.routesFor(day)?.at ?? 0) > (this.choicesAt[day] ?? 0));
      newer.forEach((day) => this.applyChoices(day));
      if (newer.length && !this.finding()) this.findPaths();
      this.cdr.markForCheck();
    });
    this.from = this.to = toDateKey(this.parameters.date);
  }

  async ngAfterViewInit() {
    const lib = await this.lib;
    if (this.destroyed) return;
    // Outside Angular: the map redraws every frame while moving, which needn't check the page each time
    this.ngZone.runOutsideAngular(() => {
      // No zoom buttons: pinch, scroll or double-click to zoom. OpenStreetMap's licence wants its credit on the map: a small ⓘ that opens it
      const map = (this.map = new lib.Map({
        container: this.mapElement.nativeElement,
        style: styleFor(this.mapStyle),
        center: [-0.12, 51.5],
        zoom: 9,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      }));
      map.touchZoomRotate.disableRotation();
      this.popup = new lib.Popup({ closeButton: false, offset: 18, maxWidth: '18rem', className: 'stop-popup-box' });
      // Pins and lines go on every look of the map: a new style starts bare
      map.on('style.load', () => {
        if (this.mapStyle === 'terrain') addHillshade(map);
        this.addOverlay(map);
      });
      this.loaded = map.once('load').then(() => {
        map.on('click', 'stops', (e) => {
          const stop = this.stops.find((s) => s.n === e.features?.[0]?.properties['n']);
          if (stop) this.showPopup(stop);
        });
        map.on('mouseenter', 'stops', () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', 'stops', () => (map.getCanvas().style.cursor = ''));
        // The compact credit starts open until the first drag: fold it to its ⓘ straight away
        map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
        this.ready = true;
      });
      // The panel grows in, so the map's size is only final once it has
      this.resizer.observe(this.mapElement.nativeElement);
    });
    this.load();
  }

  private addOverlay(map: maplibre.Map) {
    map.addSource('route', { type: 'geojson', data: this.route() });
    map.addSource('stops', { type: 'geojson', data: this.pins() });
    // Straight legs dashed (a guess at the way), routed legs solid
    map.addLayer({
      id: 'route',
      type: 'line',
      source: 'route',
      filter: ['!', ['get', 'routed']],
      paint: {
        'line-color': PRIMARY,
        'line-width': byZoom(3, 1.5, 14, 3.5),
        'line-dasharray': [2, 2],
        'line-opacity': ['case', ['get', 'loading'], 0.3, 1],
        'line-opacity-transition': { duration: 300 },
      },
    });
    map.addLayer({
      id: 'route-path',
      type: 'line',
      source: 'route',
      filter: ['get', 'routed'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': PRIMARY,
        'line-width': byZoom(3, 2, 14, 5),
        // Kept to the right of the way, like the arcs, so a road taken there and back shows as two lines
        'line-offset': byZoom(3, 1, 14, 3),
        'line-opacity': ['case', ['get', 'loading'], 0.3, 0.8],
        'line-opacity-transition': { duration: 300 },
      },
    });
    // A soft ring round the pin whose event is under the pointer in the list
    map.addLayer({
      id: 'stops-halo',
      type: 'circle',
      source: 'stops',
      paint: {
        'circle-color': PRIMARY,
        'circle-radius': byZoom(3, scaled(9), 8, scaled(15), 13, scaled(22), 17, scaled(28)),
        'circle-opacity': ['case', hovered, 0.25, 0],
      },
    });
    map.addLayer({
      id: 'stops',
      type: 'circle',
      source: 'stops',
      paint: {
        'circle-color': PRIMARY,
        'circle-radius': byZoom(3, pinSize(3.5), 8, pinSize(7), 13, pinSize(11), 17, pinSize(15)),
        'circle-stroke-color': '#fff',
        'circle-stroke-width': byZoom(3, 1, 13, 2),
      },
    });
    map.addLayer({
      id: 'stop-numbers',
      type: 'symbol',
      source: 'stops',
      // Numbers only once the pins are big enough to hold them
      minzoom: 6,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Bold'],
        'text-size': byZoom(6, 8, 13, 12, 17, 15),
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#fff' },
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.synced.unsubscribe();
    this.resizer.disconnect();
    this.map?.remove();
  }

  setRange({ from, to }: { from: string; to: string }) {
    this.from = from;
    this.to = to;
    this.load();
  }

  /** Moves the days in view back or forward by their own length: one day at a time, a week a week at a time */
  shiftRange(direction: 1 | -1) {
    const days = (moment(this.to).diff(this.from, 'days') + 1) * direction;
    const move = (key: string) => toDateKey(moment(key).add(days, 'days').toDate());
    this.setRange({ from: move(this.from), to: move(this.to) });
  }

  goToToday() {
    const today = toDateKey(new Date());
    this.setRange({ from: today, to: today });
  }

  isToday() {
    return this.from === this.to && this.from === toDateKey(new Date());
  }

  focus(stop: Stop) {
    if (!stop.at || !this.map) return;
    this.map.flyTo({ center: stop.at, zoom: Math.max(this.map.getZoom(), 15) });
    this.showPopup(stop);
  }

  private showPopup(stop: Stop) {
    if (stop.at && this.map) this.popup?.setLngLat(stop.at).setDOMContent(popupContent(this.atSamePlace(stop))).addTo(this.map);
  }

  private async load() {
    const run = ++this.run;
    const oneDay = this.from === this.to;
    this.framed = false;
    this.popup?.remove();
    let pin = 0;
    const at = (time: moment.Moment, what: string) => `${oneDay ? '' : time.format('ddd D MMM') + ', '}${time.format('HH:mm')} · ${what}`;
    this.stops = itinerary(this.parameters.events, this.from, this.to).flatMap((event): Stop[] => {
      const start = toDateKey(event.startMoment.toDate());
      const day = start < this.from ? this.from : start;
      // A flight with its route is a pin per airport (take-off, any layovers, landing); the lines between them are the flight
      const flight = findFlight(`${event.title} ${event.location ?? ''} ${event.description ?? ''}`);
      const route = flight?.route ?? [];
      if (flight && (route.length > 1 || flight.to)) {
        // Where it left from unknown ("Flight to Edinburgh"): its one airport is a later one, reached by the flight
        const offset = flight.from ? 0 : 1;
        return route.map((airport, i) => ({
          event,
          key: i + offset ? `${event.id}:${i + offset}` : event.id,
          day,
          // Only the event's start and end are known: layovers say where, not when
          when:
            airport === flight.from ? at(event.startMoment, `Departs ${airport.code}`)
            : airport === flight.to ? at(event.endMoment, `Lands ${airport.code}`)
            : `Via ${airport.code}`,
          icon: airport === flight.from ? lucide.PlaneTakeoff : airport === flight.to ? lucide.PlaneLanding : undefined,
          place: `${airport.name} Airport`,
          n: ++pin,
          at: null,
        }));
      }
      const place = event.location?.trim() || undefined;
      return [{ event, key: event.id, day, when: this.when(event, oneDay), place, n: place ? ++pin : undefined, at: place ? null : undefined }];
    });
    // Each day's route choices as last saved here or on another device; straight lines until something is picked
    this.dayModes = {};
    this.choicesAt = {};
    this.days().forEach((day) => this.applyChoices(day));
    this.draw();

    // One at a time: OpenStreetMap's geocoder asks for no more than a request a second (lookups are cached)
    for (const stop of this.stops.filter((s) => s.n)) {
      const place = await this.weatherService.geocode(stop.place!).catch(() => null);
      if (run !== this.run) return;
      stop.at = place ? [place.lon, place.lat] : undefined;
      this.cdr.markForCheck();
      if (place) this.draw();
    }
    this.findPaths();
  }

  /** Every leg the same way */
  setMode(mode: TravelMode) {
    this.dayModes[this.from] = mode;
    this.stops.forEach((s) => (s.mode = undefined));
    this.saveRoutes(this.from);
    if (!this.finding()) this.findPaths();
  }

  /** One leg its own way, e.g. a walk between two train rides */
  setLegMode(stop: Stop, mode: TravelMode) {
    stop.mode = mode;
    this.saveRoutes(stop.day);
    if (!this.finding()) this.findPaths();
  }

  /** Kept for the day, and synced to the user's other devices; legs of the day not in view (e.g. of an event started the day before) are kept */
  private saveRoutes(day: string) {
    const legs = { ...this.sync.routesFor(day)?.legs };
    for (const s of this.stops.filter((s) => s.day === day)) {
      if (s.mode) legs[s.key] = s.mode;
      else delete legs[s.key];
    }
    this.sync.saveRoutes(day, { mode: this.dayModes[day] ?? 'line', legs });
    this.choicesAt[day] = this.sync.routesFor(day)!.at;
  }

  /** Whether this day's route choices have reached the user's other devices; null for several days or nothing picked */
  syncState() {
    return this.from === this.to ? this.sync.routeSyncState(this.from) : null;
  }

  syncError() {
    return this.sync.error;
  }

  /** The days that have stops in view */
  private days() {
    return [...new Set(this.stops.map((s) => s.day))];
  }

  private applyChoices(day: string) {
    const saved = this.sync.routesFor(day);
    this.dayModes[day] = saved?.mode ?? 'line';
    this.stops.filter((s) => s.day === day).forEach((s) => (s.mode = saved?.legs[s.key]));
    if (saved) this.choicesAt[day] = saved.at;
  }

  /** Opens the shared leg menu under this leg's button */
  openLegMenu(stop: Stop, event: MouseEvent, menu: HTMLElement) {
    this.menuStop = stop;
    placeMenu(menu, event, 'left');
  }

  openStyleMenu(event: MouseEvent, menu: HTMLElement) {
    placeMenu(menu, event, 'right');
  }

  styleLabel() {
    return STYLES.find((s) => s.id === this.mapStyle)!.label;
  }

  setMapStyle(id: StyleId) {
    if (id === this.mapStyle) return;
    this.mapStyle = id;
    localStorage.setItem(STYLE_KEY, id);
    this.hoveredPin = undefined;
    // A full reload, not a diff, so 'style.load' fires and the pins go back on
    this.map?.setStyle(styleFor(id), { diff: false });
  }

  /** Lights up a stop's pin while its list entry is pointed at or focused; null puts it out */
  highlight(stop: Stop | null) {
    if (!this.ready || !this.map) return;
    if (this.hoveredPin) this.map.setFeatureState({ source: 'stops', id: this.hoveredPin }, { hover: false });
    this.hoveredPin = stop?.at ? this.atSamePlace(stop)[0].n : undefined;
    if (this.hoveredPin) this.map.setFeatureState({ source: 'stops', id: this.hoveredPin }, { hover: true });
  }

  modeOf(id: TravelMode) {
    return this.modes.find((m) => m.id === id)!;
  }

  legMode(stop: Stop) {
    return stop.mode ?? this.dayModes[stop.day] ?? 'line';
  }

  /** A day button is on when every leg goes that way; with legs picked differently none is */
  isDayMode(mode: TravelMode) {
    const legs = this.stops.filter((s) => this.hasLeg(s));
    return legs.length ? legs.every((s) => this.legMode(s) === mode) : (this.dayModes[this.from] ?? 'line') === mode;
  }

  /**
   * A pin with a pin before it on its own day, as that day alone would show it: the pin before's event still runs then
   * (a hotel from the night before). A night's jump between two days stays a straight line, and so does a flight
   * between its two airports.
   */
  hasLeg(stop: Stop) {
    const placed = this.stops.filter((s) => s.at);
    const before = placed[placed.indexOf(stop) - 1];
    return !!stop.at && !!before && before.event !== stop.event && before.event.endMoment.isAfter(moment(stop.day));
  }

  /** Google Maps directions for the leg that ends at this stop */
  legDirections(stop: Stop) {
    const placed = this.stops.filter((s) => s.at);
    const from = placed[placed.indexOf(stop) - 1];
    return directionsUrl(from.place!, stop.place!, this.legMode(stop));
  }

  /**
   * Paths between consecutive pins of each day, one at a time so the free routers aren't flooded.
   * A leg keeps its old line until its new one arrives; paths already found come back at once from memory.
   */
  private async findPaths() {
    const run = ++this.routeRun;
    const placed = this.stops.filter((s) => s.at);
    const modes = placed.map((s) => (this.hasLeg(s) ? this.legMode(s) : 'line'));
    placed.forEach((s, i) => (s.loading = i > 0 && modes[i] !== 'line'));
    this.routing = placed.some((s) => s.loading);
    this.drawPaths();
    for (let i = 1; i < placed.length; i++) {
      const route = modes[i] === 'line' ? null : await this.path(placed[i - 1], placed[i], modes[i]);
      if (run !== this.routeRun) return;
      placed[i].route = route ?? undefined;
      placed[i].loading = false;
      this.drawPaths();
    }
    this.routing = false;
    this.cdr.markForCheck();
  }

  /**
   * Null when there's no way by this mode (across a sea, no transit timetable that day) or the leg starts with a flight
   * pinned at one place, or ends at a flight's later airport (a key past the event's id: it's flown to);
   * from a flight's landing airport onwards is an ordinary way
   */
  private path(from: Stop, to: Stop, mode: TravelMode): Promise<Route | null> {
    if (to.key !== to.event.id) return Promise.resolve(null);
    if (from.key === from.event.id && findFlight(`${from.event.title} ${from.event.location ?? ''}`)) return Promise.resolve(null);
    const [a, b] = [from.at!, to.at!];
    if (mode === 'transit') {
      // Leaving when the earlier event ends (or the next starts, after an all-day one)
      const leave = moment.min(from.event.endMoment, to.event.startMoment).toISOString();
      return fetchPath(
        `https://api.transitous.org/api/v1/plan?fromPlace=${a[1]},${a[0]}&toPlace=${b[1]},${b[0]}&time=${leave}`,
        (plan: TransitPlan) => transitRoute(plan)
      );
    }
    // FOSSGIS's OSRM servers, which openstreetmap.org's own directions use: free, no key
    const profile = mode === 'foot' ? 'routed-foot/route/v1/foot' : 'routed-car/route/v1/driving';
    return fetchPath(
      `https://routing.openstreetmap.de/${profile}/${a.join(',')};${b.join(',')}?overview=full&geometries=geojson`,
      // OSRM durations are in seconds
      (r: { routes?: { duration: number; geometry: { coordinates: LonLat[] } }[] }) => {
        const route = r.routes?.[0];
        return route ? { path: route.geometry.coordinates, minutes: Math.round(route.duration / 60) } : null;
      }
    );
  }

  /** Only the lines: the view stays where it is */
  private async drawPaths() {
    await this.loaded;
    (this.map?.getSource('route') as maplibre.GeoJSONSource | undefined)?.setData(this.route());
    this.cdr.markForCheck();
  }

  /** Pins and the dashed line through them in order, and the view fitted around them */
  private async draw() {
    await this.loaded;
    (this.map?.getSource('stops') as maplibre.GeoJSONSource | undefined)?.setData(this.pins());
    (this.map?.getSource('route') as maplibre.GeoJSONSource | undefined)?.setData(this.route());
    this.frame();
    this.cdr.markForCheck();
  }

  /** Fits the view around the found pins; MapLibre silently skips a fit while the map is smaller than its padding */
  private frame() {
    const points = this.stops.flatMap((s) => (s.at ? [s.at] : []));
    if (!this.map || !points.length) return;
    const [lons, lats] = [points.map((p) => p[0]), points.map((p) => p[1])];
    const bounds: maplibre.LngLatBoundsLike = [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ];
    const options = { padding: 60, maxZoom: 15 };
    if (!this.map.cameraForBounds(bounds, options)) return;
    // The first fit jumps, so the cover lifts on the right place; later pins glide the view along
    this.map.fitBounds(bounds, { ...options, duration: this.framed ? 600 : 0 });
    this.framed = true;
  }

  /** Still loading the map or looking up places, as opposed to having none to show */
  finding() {
    return !this.ready || this.stops.some((s) => s.at === null);
  }

  /**
   * Done looking and no place was found. Not merely "done looking": the cover is still fading out (or waiting for
   * room to fit the pins) after the last place is found, and must keep saying it's loading meanwhile.
   */
  nothingToShow() {
    return !this.finding() && !this.stops.some((s) => s.at);
  }

  /** The found stops at the same spot as this one, in order: they share one pin, named after the first */
  private atSamePlace(stop: Stop) {
    return this.stops.filter((s) => s.at && s.at.join() === stop.at?.join());
  }

  /** One pin per spot, numbered with every stop there ("2·5", "1–3") and grown to hold them */
  private pins(): maplibre.GeoJSONSourceSpecification['data'] {
    const spots = new Map<string, Stop[]>();
    for (const s of this.stops) if (s.at) spots.set(s.at.join(), [...(spots.get(s.at.join()) ?? []), s]);
    return {
      type: 'FeatureCollection',
      features: [...spots.values()].map((here) => {
        const label = pinLabel(here.map((s) => s.n!));
        return {
          type: 'Feature' as const,
          id: here[0].n,
          // About a digit's width per character: a lone number fits the plain pin
          properties: { n: here[0].n, label, scale: Math.max(1, 0.3 + 0.3 * label.length) },
          geometry: { type: 'Point' as const, coordinates: here[0].at! },
        };
      }),
    };
  }

  /**
   * One line per leg within a day (or from a stay that runs into it): its path when found, else a gentle arc,
   * bent further for each earlier leg between the same two pins so overlapping legs show apart
   */
  private route(): maplibre.GeoJSONSourceSpecification['data'] {
    const placed = this.stops.filter((s) => s.at);
    const seen: Record<string, number> = {};
    return {
      type: 'FeatureCollection',
      features: placed.slice(1).flatMap((to, i) => {
        const from = placed[i];
        if (from.day !== to.day && !this.hasLeg(to)) return [];
        const pair = [from.at!.join(), to.at!.join()].sort().join('|');
        const repeat = (seen[pair] = (seen[pair] ?? -1) + 1);
        return [{
          type: 'Feature' as const,
          properties: { routed: !!to.route, loading: !!to.loading },
          geometry: { type: 'LineString' as const, coordinates: to.route?.path ?? arc(from.at!, to.at!, 0.15 * (1 + repeat)) },
        }];
      }),
    };
  }

  private when(event: Event, oneDay: boolean) {
    const day = oneDay ? '' : event.startMoment.format('ddd D MMM') + ', ';
    const allDay = event.startMoment.format('HH:mm') === '00:00' && event.endMoment.format('HH:mm') === '00:00';
    if (allDay) return day + 'All day';
    const sameDay = event.startMoment.isSame(event.endMoment, 'day');
    return `${day}${event.startMoment.format('HH:mm')}–${event.endMoment.format(sameDay ? 'HH:mm' : 'ddd D MMM HH:mm')}`;
  }

  dayRange() {
    const from = moment(this.from);
    return this.from === this.to ? from.format('dddd D MMMM') : `${from.format('D MMM')} – ${moment(this.to).format('D MMM YYYY')}`;
  }
}

/** Puts a popover menu under the button that opens it (above when there's no room), lined up with its left or right edge; the button's popovertarget then shows it */
/** Pin numbers as one label: "2·5", with three or more in a row as "1–3" */
export function pinLabel(ns: number[]) {
  const runs: number[][] = [];
  for (const n of ns) {
    const run = runs.at(-1);
    if (run && n === run.at(-1)! + 1) run.push(n);
    else runs.push([n]);
  }
  return runs.map((r) => (r.length > 2 ? `${r[0]}–${r.at(-1)}` : r.join('·'))).join('·');
}

/**
 * A curve from a to b bowed to the right of the way by `bend` × its length, so a leg back the other way bows to the
 * other side. shortcut: bends in plain lon/lat, so it squashes a little far from the equator; fine for an arc's look.
 */
export function arc(a: LonLat, b: LonLat, bend: number, steps = 16): LonLat[] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const control: LonLat = [(a[0] + b[0]) / 2 + dy * bend, (a[1] + b[1]) / 2 - dx * bend];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const [u, v, w] = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2];
    return [u * a[0] + v * control[0] + w * b[0], u * a[1] + v * control[1] + w * b[1]] as LonLat;
  });
}

function placeMenu(menu: HTMLElement, event: MouseEvent, align: 'left' | 'right') {
  const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const below = button.bottom + 4 + 190 < window.innerHeight;
  Object.assign(menu.style, {
    left: align === 'left' ? `${button.left}px` : '',
    right: align === 'right' ? `${window.innerWidth - button.right}px` : '',
    top: below ? `${button.bottom + 4}px` : '',
    bottom: below ? '' : `${window.innerHeight - button.top + 4}px`,
    transformOrigin: `${below ? 'top' : 'bottom'} ${align}`,
  });
}

/** Every stop at one pin, then their place once. Built as nodes, so titles and places from the calendar are never read as HTML */
function popupContent(stops: Stop[]) {
  const node = (tag: string, className: string, ...children: (Node | string)[]) => {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...children);
    return el;
  };
  // Lucide's own builder, sized to the text like the app's [appIcon]
  const icon = (shape: lucide.IconNode, className = '') =>
    lucide.createElement(shape, { width: '1em', height: '1em', class: className, 'aria-hidden': 'true' });
  const place = stops[0].place!;
  const link = Object.assign(node('a', '', icon(lucide.MapPinned, 'i-drop'), 'Open in Google Maps'), {
    href: mapsUrl(place),
    target: '_blank',
    rel: 'noopener noreferrer',
  });
  return node(
    'div',
    'stop-popup',
    ...stops.map((s) =>
      node(
        'div',
        'stop',
        node('span', 'number', String(s.n)),
        node('div', 'details', node('div', 'when', ...(s.icon ? [icon(s.icon, 'i-still')] : []), s.when), node('div', 'title', s.event.title))
      )
    ),
    node('div', 'place', icon(lucide.MapPin), place),
    link
  );
}
