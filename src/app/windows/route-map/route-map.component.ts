import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';
import type * as maplibre from 'maplibre-gl';
import * as lucide from 'lucide';
import moment from 'moment';
import { itinerary, mapsUrl } from '../../features/itinerary';
import { Event } from '../../interfaces/event.interface';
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
  when: string;
  /** Its pin's number; events without a place are only in the list */
  n?: number;
  /** [lon, lat]; null while looking it up, undefined when there's no place or it wasn't found */
  at?: [number, number] | null;
}

/** OpenFreeMap: free vector tiles, no key; the service worker keeps what's been seen for offline (ngsw-config.json) */
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const PRIMARY = '#2563eb';
/** Pins grow with the zoom, so a zoomed-out map isn't buried under them */
const byZoom = (...stops: number[]): maplibre.ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops];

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
  mapsUrl = mapsUrl;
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
    if (this.ready && !this.framed) this.ngZone.run(() => this.frame());
  });
  /** Bumped on every change of days, so a slow lookup for old days doesn't draw */
  private run = 0;

  constructor(
    public windowsService: WindowsService,
    private weatherService: WeatherService,
    private ngZone: NgZone
  ) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as RouteMapParameters;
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
        style: STYLE,
        center: [-0.12, 51.5],
        zoom: 9,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      }));
      map.touchZoomRotate.disableRotation();
      this.popup = new lib.Popup({ closeButton: false, offset: 14, maxWidth: '16rem' });
      this.loaded = map.once('load').then(() => {
        map.addSource('route', { type: 'geojson', data: this.route() });
        map.addSource('stops', { type: 'geojson', data: this.pins() });
        map.addLayer({
          id: 'route',
          type: 'line',
          source: 'route',
          paint: { 'line-color': PRIMARY, 'line-width': byZoom(3, 1.5, 14, 3.5), 'line-dasharray': [2, 2] },
        });
        map.addLayer({
          id: 'stops',
          type: 'circle',
          source: 'stops',
          paint: {
            'circle-color': PRIMARY,
            'circle-radius': byZoom(3, 3.5, 8, 7, 13, 11, 17, 15),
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
            'text-field': ['to-string', ['get', 'n']],
            'text-font': ['Noto Sans Bold'],
            'text-size': byZoom(6, 8, 13, 12, 17, 15),
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: { 'text-color': '#fff' },
        });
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

  ngOnDestroy() {
    this.destroyed = true;
    this.resizer.disconnect();
    this.map?.remove();
  }

  setRange({ from, to }: { from: string; to: string }) {
    this.from = from;
    this.to = to;
    this.load();
  }

  focus(stop: Stop) {
    if (!stop.at || !this.map) return;
    this.map.flyTo({ center: stop.at, zoom: Math.max(this.map.getZoom(), 15) });
    this.showPopup(stop);
  }

  private showPopup(stop: Stop) {
    if (stop.at && this.map) this.popup?.setLngLat(stop.at).setDOMContent(popupContent(stop)).addTo(this.map);
  }

  private async load() {
    const run = ++this.run;
    const oneDay = this.from === this.to;
    this.framed = false;
    this.popup?.remove();
    let pin = 0;
    this.stops = itinerary(this.parameters.events, this.from, this.to).map((event) => {
      const placed = !!event.location?.trim();
      return { event, when: this.when(event, oneDay), n: placed ? ++pin : undefined, at: placed ? null : undefined };
    });
    this.draw();

    // One at a time: OpenStreetMap's geocoder asks for no more than a request a second (lookups are cached)
    for (const stop of this.stops.filter((s) => s.n)) {
      const place = await this.weatherService.geocode(stop.event.location!).catch(() => null);
      if (run !== this.run) return;
      stop.at = place ? [place.lon, place.lat] : undefined;
      if (place) this.draw();
    }
  }

  /** Pins and the dashed line through them in order, and the view fitted around them */
  private async draw() {
    await this.loaded;
    (this.map?.getSource('stops') as maplibre.GeoJSONSource | undefined)?.setData(this.pins());
    (this.map?.getSource('route') as maplibre.GeoJSONSource | undefined)?.setData(this.route());
    this.frame();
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

  private pins(): maplibre.GeoJSONSourceSpecification['data'] {
    return {
      type: 'FeatureCollection',
      features: this.stops.flatMap((s) =>
        s.at ? [{ type: 'Feature' as const, properties: { n: s.n }, geometry: { type: 'Point' as const, coordinates: s.at } }] : []
      ),
    };
  }

  private route(): maplibre.GeoJSONSourceSpecification['data'] {
    const coordinates = this.stops.flatMap((s) => (s.at ? [s.at] : []));
    return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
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

/** Built as nodes, so titles and places from the calendar are never read as HTML */
function popupContent(stop: Stop) {
  const box = document.createElement('div');
  box.className = 'stop-popup';
  for (const [tag, text] of [['strong', stop.when], ['div', stop.event.title], ['div', stop.event.location!]]) {
    const el = document.createElement(tag);
    el.textContent = text;
    box.append(el);
  }
  const link = Object.assign(document.createElement('a'), {
    href: mapsUrl(stop.event.location!),
    target: '_blank',
    rel: 'noopener noreferrer',
    textContent: 'Open in Google Maps',
  });
  box.append(link);
  return box;
}
