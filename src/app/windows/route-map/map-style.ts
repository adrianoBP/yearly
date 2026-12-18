import type * as maplibre from 'maplibre-gl';

/** The map's looks, all free with no key; the service worker keeps the tiles that have been seen, for offline (ngsw-config.json) */
export const STYLES = [
  { id: 'positron', label: 'Light' },
  { id: 'liberty', label: 'Detailed' },
  { id: 'bright', label: 'Bright' },
  { id: 'dark', label: 'Dark' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'terrain', label: 'Terrain' },
] as const;
export type StyleId = (typeof STYLES)[number]['id'];
export const STYLE_KEY = 'routeMapStyle';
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
