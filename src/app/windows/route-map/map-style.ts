import type * as maplibre from 'maplibre-gl';

// Set when building for release, like the server's address (app.config.ts); without a key there's no Satellite
declare const YEARLY_SATELLITE_KEY: string | undefined;
declare const YEARLY_SATELLITE_KEY_EXPIRES: string | undefined;
const SATELLITE_KEY = typeof YEARLY_SATELLITE_KEY !== 'undefined' ? YEARLY_SATELLITE_KEY : '';
const SATELLITE_KEY_EXPIRES = typeof YEARLY_SATELLITE_KEY_EXPIRES !== 'undefined' ? YEARLY_SATELLITE_KEY_EXPIRES : '';

/** Whether Esri still takes the key, which lasts a year at most; `expires` as 2027-12-23 */
export const keyWorks = (key: string, expires: string, now = new Date()) => !!key && now < new Date(expires);

const ALL_STYLES = [
  { id: 'positron', label: 'Light' },
  { id: 'liberty', label: 'Detailed' },
  { id: 'bright', label: 'Bright' },
  { id: 'dark', label: 'Dark' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'terrain', label: 'Terrain' },
] as const;
export type StyleId = (typeof ALL_STYLES)[number]['id'];
/**
 * The map's looks, all free; only Satellite needs a key, and is left out without one. The service worker keeps the
 * tiles that have been seen, for offline (ngsw-config.json), except the satellite ones.
 */
export const STYLES = ALL_STYLES.filter((s) => s.id !== 'satellite' || keyWorks(SATELLITE_KEY, SATELLITE_KEY_EXPIRES));
export const STYLE_KEY = 'routeMapStyle';
const OPENFREEMAP = 'https://tiles.openfreemap.org';

/**
 * Esri's World Imagery aerial photos, through its ArcGIS Location Platform: 2 million tiles a month are free, then they
 * stop. The credit is Esri's condition, and it doesn't want them saved for offline, so they're online only.
 */
const SATELLITE: maplibre.StyleSpecification = {
  version: 8,
  // The pins' numbers are drawn in OpenFreeMap's fonts
  glyphs: `${OPENFREEMAP}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    satellite: {
      type: 'raster',
      tiles: [`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(SATELLITE_KEY)}`],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Powered by Esri | Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    },
  },
  layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
};

/** The look last picked; satellite only with a connection */
export function savedStyle(online: boolean): StyleId {
  const saved = STYLES.find((s) => s.id === localStorage.getItem(STYLE_KEY))?.id;
  return saved && (online || saved !== 'satellite') ? saved : 'positron';
}

/** OpenFreeMap's vector looks; Terrain is the detailed one with hills shaded on (addHillshade) */
export const styleFor = (id: StyleId) => (id === 'satellite' ? SATELLITE : `${OPENFREEMAP}/styles/${id === 'terrain' ? 'liberty' : id}`);

/** Hills shaded from the open elevation tiles on AWS (Mapzen Terrarium), under the map's labels and roads */
export function addHillshade(map: maplibre.Map) {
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
/** The credits the place search and the routers ask for: Transitous its sources, FOSSGIS a way to report map errors */
const link = (url: string, text: string) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
export const ROUTE_CREDIT =
  `Places and routes © ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors ` +
  `(${link('https://www.openstreetmap.org/fixthemap', 'report a map error')}), ` +
  `routes by ${link('https://transitous.org/sources/', 'Transitous')} and ${link('https://routing.openstreetmap.de/about.html', 'FOSSGIS')}`;
export const PRIMARY = '#2563eb';
/** Pins grow with the zoom, so a zoomed-out map isn't buried under them */
export const byZoom = (...stops: (number | maplibre.ExpressionSpecification)[]): maplibre.ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops,
];
export const hovered: maplibre.ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false];
/** A pin holding several stops' numbers is drawn bigger, by its 'scale' */
export const scaled = (size: number | maplibre.ExpressionSpecification): maplibre.ExpressionSpecification => ['*', ['get', 'scale'], size];
/** A pin's size at a zoom; the one under the pointer in the list a little bigger */
export const pinSize = (size: number) => scaled(['case', hovered, size * 1.35, size]);

let library: Promise<typeof maplibre> | undefined;

/** MapLibre and its stylesheet load with the first map, not with the calendar; both are served next to the app (angular.json assets) */
export function loadMapLibre() {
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
