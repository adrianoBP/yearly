import { LonLat } from '../../features/travel';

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
