// Yearly server: a few small jobs for the Yearly web app, no dependencies (Node 18+).
//
// 1. Pass-through: forwards GET requests to free APIs that browsers can't call directly (no CORS).
//    It stores and logs nothing; each user's own key travels in their request.
//      GET /<host>/<path>?<query>   e.g. /api.football-data.org/v4/matches?dateFrom=2026-11-28&dateTo=2026-11-28
//    Needs the device's sign-in (X-Yearly-Session, see 3) when sign-ins are set up, so a bot farm can't get this
//    server blocked by those APIs.
//
// 2. Notifications: each device sends the alerts the app worked out for the next few days; each one goes out
//    as a Web Push notification when due, then is deleted. No API keys reach this server.
//      GET    /push/key                 this server's public key, which the app subscribes with
//      PUT    /push/devices/<id>        { subscription, alerts: [{ id, at, title, body, url? }] } replaces the device's alerts
//      POST   /push/devices/<id>/test   sends a test notification now
//      DELETE /push/devices/<id>        forgets the device
//    A device's first PUT sets its secret (Authorization: Bearer <token>); later calls must send the same one.
//    The first PUT also needs the device's sign-in (X-Yearly-Session: <session>, see 3) when sign-ins are set up:
//    one device per sign-in, so nobody can fill the table without as many Google sign-ins.
//
// 3. Staying signed in: Google's browser sign-in lasts an hour, and renewing it needs the app's client secret,
//    which can't live in a browser. The server swaps a sign-in code for Google's long-lived refresh token and gives
//    the device a session secret instead. The refresh token is kept encrypted with a key made from that secret,
//    which only the device has, so the data folder alone can't be used to reach anyone's calendar.
//      POST /auth/token     { code, redirectUri, codeVerifier } → { session, accessToken, expiresIn }, without a session when Google
//                            sends no refresh token
//      POST /auth/refresh   Authorization: Bearer <session> → { accessToken, expiresIn }
//      POST /auth/logout    Authorization: Bearer <session>; forgets the refresh token. Yearly's access stays granted at Google,
//                            so signing in again asks for nothing and other devices stay signed in
//    Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; without them these answer 503 and the app signs in for an hour.
//
// 4. Statistics, for the owner. Only totals per day and month are kept: no IP address, no user agent, nothing that ties
//    a visit to a device or a person. How a device answered the app's question travels as ?stats=yes or ?stats=no:
//      /auth/token, /auth/refresh   count the device as new or active, from the sign-ins kept anyway (3), unless it said
//                                   no; its country and type are looked at only if it said yes. &last=2026-12-22 says
//                                   when it was last counted, so logging out and in again doesn't count it twice
//      POST /stats/<name>           a landing page visit, a feature opened or a public transport lookup (each one, as
//                                   Transitous has a limit); the app sends these only after a yes
//    Countries come from DB-IP's free list, countries.csv next to this file (install.sh downloads it); without it
//    they're unknown. The dashboard is on its own port (PORT + 1), which Apache doesn't pass on: see README.md.
//
// Run: PORT=8787 ALLOWED_ORIGINS=https://your-yearly-domain DATA_DIR=/var/lib/yearly node yearly-server.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8787);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:4200').split(',').map((o) => o.trim());
// systemd's StateDirectory= sets STATE_DIRECTORY
const DATA_DIR = process.env.DATA_DIR ?? process.env.STATE_DIRECTORY ?? './data';

/** Only these hosts, and only these request headers are passed on */
const UPSTREAMS = ['api.football-data.org', 'app.ticketmaster.com'];
const FORWARDED_HEADERS = ['x-auth-token'];
/** Per-IP requests per minute; the APIs themselves allow fewer, this only stops abuse of the server */
const RATE_LIMIT = 60;
/** A whole IPv6 /48 (65,536 /64s, free from tunnel brokers) gets this many times more, as many people may share one */
const WIDE_RATE_LIMIT = 10 * RATE_LIMIT;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_DEVICES = 5000;
const MAX_ALERTS = 50;
/** Alerts further ahead are ignored; the app sends a fresh list each time it opens */
const MAX_AHEAD = 8 * DAY;
/** A device that hasn't sent its alerts for this long is forgotten */
const DEVICE_EXPIRY = 60 * DAY;
const MAX_BODY = 64 * 1024;
/** About 250 bytes each */
const MAX_SESSIONS = 50_000;
/** Sign-ins one network may make a day. Many people share one address on mobile networks, at work or at university */
const MAX_SIGN_INS_PER_DAY = 200;
/** Visits (and devices, when sign-ins aren't set up) one network may add a day, so nobody can fill the tables alone */
const MAX_NEW_PER_DAY = 20;
/** A session unused this long is forgotten; Google drops refresh tokens unused for six months anyway */
const SESSION_EXPIRY = 180 * DAY;
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Notifications only go to the browsers' own push services, so this server can't be used to post anywhere else */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];

const b64url = (data) => Buffer.from(data).toString('base64url');
const unb64url = (text) => Buffer.from(text, 'base64url');
const sha256 = (text) => crypto.createHash('sha256').update(text).digest();

/** What one visitor controls: an IPv4 address, or a whole IPv6 /64 (every home and server gets one); prefix 48 for a /48 */
export function network(ip, prefix = 64) {
  if (!ip.includes(':') || ip.includes('.')) return ip; // IPv4, or IPv4 written as IPv6
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return `${groups.slice(0, prefix / 16).map((group) => parseInt(group, 16).toString(16)).join(':')}::/${prefix}`;
}

/** Makes room in a full table by dropping the entry least recently used */
function dropOldest(table, field) {
  const oldest = Object.keys(table).reduce((a, b) => (table[a][field] <= table[b][field] ? a : b));
  delete table[oldest];
}

// ---- Statistics ----

/** DB-IP's rows (first address, last address, country) as one Buffer; null when it isn't installed */
export function loadCountries(file = new URL('countries.csv', import.meta.url)) {
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

/** An address as a number that sorts like DB-IP's list: IPv4 first, then IPv6 */
function addressNumber(ip) {
  if (!ip.includes(':')) return BigInt(ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0));
  const groups = network(ip, 128).split('::')[0].split(':');
  return 2n ** 32n + BigInt(`0x${groups.map((group) => group.padStart(4, '0')).join('')}`);
}

/** The address's country code, ZZ when unknown; the list has a row for every address, so the last row starting at or before it is its own */
export function countryOf(ip, countries) {
  const address = ip.replace(/^::ffff:(?=.*\.)/, '');
  if (!countries?.length || !isIP(address)) return 'ZZ';
  const target = addressNumber(address);
  // Binary search between two row starts; low's row always starts at or before the address
  let low = 0;
  let high = countries.length;
  while (true) {
    const middle = (low + high) >> 1;
    let row = countries.lastIndexOf('\n', middle - 1) + 1;
    if (row <= low) row = countries.indexOf('\n', middle) + 1 || high;
    if (row >= high) break;
    if (addressNumber(countries.toString('latin1', row, countries.indexOf(',', row))) <= target) low = row;
    else high = row;
  }
  const code = countries.toString('latin1', low, low + 100).split(/[,\r\n]/)[2] ?? '';
  return /^[A-Z]{2}$/.test(code) ? code : 'ZZ';
}

/** The order matters: Edge, Opera and Samsung's browser also say Chrome, everyone says Safari, Android says Linux */
const SYSTEMS = [['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Windows', /Windows/], ['ChromeOS', /CrOS/], ['Mac', /Macintosh/], ['Linux', /Linux/]];
const BROWSERS = [['Edge', /Edg/], ['Opera', /OPR\//], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]];

/** "Android, Chrome" from a user agent. An iPad usually says it's a Mac */
export function deviceType(userAgent = '') {
  const name = (list) => list.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? 'Other';
  return `${name(SYSTEMS)}, ${name(BROWSERS)}`;
}

/** What the app may count besides sign-ins, by name in /stats/<name>, with the dashboard's label */
const FEATURE_NAMES = {
  'list-events': 'Day panel',
  'edit-event': 'Event details',
  task: 'Task details',
  search: 'Search',
  'leave-planner': 'Leave planner',
  'year-review': 'Year in review',
  'route-map': 'Where to be (map)',
};

const total = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const formatDate = (period, options) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(period));

/**
 * Counts over time as a smooth line over a fading area, with an invisible column per day or month for the labels.
 * Hovering a day or month shows its value in the corner.
 */
function timeChart(title, points) {
  const peak = Math.max(...points.map((point) => point.value));
  const peakIndex = points.findIndex((point) => point.value === peak);
  const height = (value) => (peak ? (value / peak) * 100 : 0);
  // Each point sits in the middle of its column; flat tangents keep the curve from passing the values
  const curve = points
    .map(({ value }, i) => (i ? `C${i} ${100 - height(points[i - 1].value)} ${i} ${100 - height(value)} ` : 'M') + `${i + 0.5} ${100 - height(value)}`)
    .join('');
  const line = `<svg viewBox="0 0 ${points.length} 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a78d6" stop-opacity="0.35"/><stop offset="1" stop-color="#2a78d6" stop-opacity="0"/></linearGradient></defs><path d="${curve}V100H0.5Z" fill="url(#fade)"/><path class="stroke" d="${curve}"/></svg>`;
  const column = ({ name, tick, value }, i) => {
    const label = peak && i === peakIndex ? `<span class="peak">${value}</span>` : '';
    const dot = `<div class="dot${i === points.length - 1 ? ' last' : ''}"></div>`;
    return `<div class="column"><div class="track"><div class="stack" style="height:${height(value)}%">${label}${dot}</div></div><span class="tick">${tick}</span><span class="tip"><b>${value}</b> ${name}</span></div>`;
  };
  return `<figure class="card"><figcaption>${title}</figcaption>
<div class="plot" role="img" aria-label="${title}. ${points.map((point) => `${point.name}: ${point.value}`).join(', ')}">${line}<div class="columns">${points.map(column).join('')}</div></div></figure>`;
}

/** The biggest counts as bars, the rest added up in one */
function rowChart(title, note, counts, name) {
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([key, value]) => [name(key), value]);
  const rows = sorted.length > 10 ? [...sorted.slice(0, 9), ['All others', sorted.slice(9).reduce((sum, row) => sum + row[1], 0)]] : sorted;
  const peak = Math.max(...rows.map((row) => row[1]));
  return `<figure class="card"><figcaption>${title}</figcaption><p class="muted">${note}</p><ul class="rows">${rows
    .map(([label, value]) => `<li><span>${label}</span><span class="row-track"><span class="bar" style="width:${(value / peak) * 85}%"></span>${value}</span></li>`)
    .join('')}</ul></figure>`;
}

/** What the dashboard can look back over, today included, by its days in ?days= */
const RANGES = { 3: '3 days', 7: '7 days', 10: '10 days', 14: '14 days', 30: '1 month', 90: '3 months', 180: '6 months' };

/**
 * The dashboard for the last days ("7"; a month when not given or unknown).
 * `countedAt` is when each signed-in device was last counted: days' totals can't be added up to devices, as one used daily is in all of them.
 */
export function dashboardPage(stats, wanted, today, countedAt = []) {
  const length = Object.hasOwn(RANGES, wanted) ? +wanted : 30;
  const isoDay = (ago) => new Date(Date.parse(today) - ago * DAY).toISOString().slice(0, 10);
  const firstDay = Object.keys(stats).filter((period) => period.length === 10).sort()[0];
  let content = '<p class="card">Nothing counted yet. The first sign-in shows up here.</p>';
  let picker = '';
  if (firstDay) {
    picker = `<nav aria-label="Period">${Object.entries(RANGES)
      .map(([days, label]) => `<a href="?days=${days}"${+days === length ? ' aria-current="page"' : ''}>${label}</a>`)
      .join('')}</nav>`;

    // Days before the counting began would look like days without visitors
    const daysBack = (from) => Array.from({ length }, (_, i) => isoDay(from + length - 1 - i)).filter((day) => day >= firstDay);
    const [days, daysBefore] = [daysBack(0), daysBack(length)];
    const sum = (list, field) => list.reduce((all, day) => all + (stats[day]?.[field] ?? 0), 0);
    const merged = (field) => {
      const counts = {};
      for (const day of days) for (const [key, value] of Object.entries(stats[day]?.[field] ?? {})) counts[key] = (counts[key] ?? 0) + value;
      return counts;
    };
    const date = (day) => formatDate(day, { day: 'numeric', month: 'long', year: 'numeric' });
    const period = days[0] === isoDay(length - 1) ? `${date(days[0])} to ${date(today)}` : `Since ${date(days[0])}, when the counting began`;

    const tile = (label, value, note) => `<div class="card tile"><span>${label}</span><strong>${value.toLocaleString('en-GB')}</strong><span class="muted">${note}</span></div>`;
    const added = (label, field) =>
      tile(label, sum(days, field), daysBefore.length === length ? `${sum(daysBefore, field).toLocaleString('en-GB')} in the ${RANGES[length]} before` : 'Nothing to compare with yet');
    // A device that logged out has no sign-in left, but its day's total still has it
    const active = Math.max(countedAt.filter((time) => time >= Date.parse(days[0])).length, ...days.map((day) => stats[day]?.active ?? 0));
    const average = (sum(days, 'active') / days.length).toLocaleString('en-GB', { maximumFractionDigits: 1 });

    const tickEvery = Math.ceil(days.length / 6);
    const daily = (field) =>
      days.map((day, i) => ({
        name: formatDate(day, { weekday: 'short', day: 'numeric', month: 'short' }),
        tick: i % tickEvery ? '' : formatDate(day, { day: 'numeric', month: 'short' }),
        value: stats[day]?.[field] ?? 0,
      }));
    const months = Object.keys(stats).filter((key) => key.length === 7).sort().slice(-12);
    const monthly = (field) =>
      months.map((month) => ({ name: formatDate(month, { month: 'long', year: 'numeric' }), tick: formatDate(month, { month: 'short' }), value: stats[month][field] }));
    const country = new Intl.DisplayNames('en', { type: 'region' });
    const devices = merged('devices');
    const share = Math.round((total(devices) / (sum(days, 'active') || 1)) * 100);
    const onceADay = `Once a day per device that allowed it (${share}% of use)`;
    content = `<p class="muted">${period}</p>
<section class="tiles">${tile('Active devices', active, `${average} a day on average`)}${added('New devices', 'new')}${added('Landing page visits', 'visits')}${tile('Active today', stats[today]?.active ?? 0, formatDate(today, { day: 'numeric', month: 'long' }))}</section>
<h2>Day by day</h2><section class="wide">${timeChart('Active devices', daily('active'))}${timeChart('New devices', daily('new'))}${timeChart('Landing page visits', daily('visits'))}</section>
<h2>Who and what</h2><section>${rowChart('Countries', onceADay, merged('countries'), (code) => (code === 'ZZ' ? 'Unknown' : country.of(code)))}${rowChart('Devices', onceADay, devices, (device) => device)}${rowChart('Features', onceADay, merged('features'), (name) => FEATURE_NAMES[name] ?? name)}</section>
<h2>Public transport lookups</h2><p class="muted">Only from devices that allowed it (${share}% of use), so the real number is higher. Transitous asks apps that send more than 720 a day to <a href="https://transitous.org/api/">get in touch</a>.</p><section class="wide">${timeChart('Lookups a day', daily('transit'))}</section>
<h2>Month by month</h2><section>${timeChart('Active devices', monthly('active'))}${timeChart('New devices', monthly('new'))}${timeChart('Landing page visits', monthly('visits'))}</section>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Yearly statistics</title><style>
:root { color-scheme: light; --text: #111827; --muted: #6b7280; --border: #e4e7ec; --series: #2a78d6; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { max-width: 76rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; font: 15px/1.4 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: var(--text); background: #f6f7f9; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
h2 + .muted { margin: -0.5rem 0 0.75rem; }
header { justify-content: space-between; margin-bottom: 0.75rem; }
main > .muted:first-child { margin-bottom: 0.75rem; }
nav { display: flex; flex-wrap: wrap; gap: 0.15rem; padding: 0.2rem; background: #e9ecf1; border-radius: 10px; }
nav a { padding: 0.35rem 0.75rem; font-size: 0.85rem; font-weight: 500; color: var(--muted); text-decoration: none; border-radius: 8px; transition: color 0.15s, background-color 0.15s; }
nav a:hover { color: var(--text); }
nav a[aria-current] { color: var(--text); background: #fff; box-shadow: 0 1px 2px rgb(17 24 39 / 0.15); }
h1 { font-size: 1.5rem; letter-spacing: -0.03em; }
h2 { margin: 1.75rem 0 0.75rem; font-size: 1.05rem; }
.muted, footer { font-size: 0.8rem; color: var(--muted); }
section { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 0.75rem; }
.wide { grid-template-columns: repeat(auto-fit, minmax(min(100%, 30rem), 1fr)); }
.tiles { grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); }
.card { position: relative; padding: 1rem 1.1rem; background: #fff; border: 1px solid var(--border); border-radius: 12px; }
.tile { display: flex; flex-direction: column; }
.tile strong { font-size: 2rem; line-height: 1.25; letter-spacing: -0.03em; }
figcaption { font-size: 0.9rem; font-weight: 600; }
.plot { display: grid; }
.plot > * { grid-area: 1 / 1; }
.columns { display: flex; height: 10rem; }
/* The line fills the columns' tracks: below the peak label's room, above the tick labels */
svg { width: 100%; height: calc(10rem - 2.5rem - 1px); margin-top: 1.4rem; overflow: visible; animation: reveal 0.9s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.stroke { fill: none; stroke: var(--series); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.dot { position: absolute; top: -5px; width: 10px; height: 10px; background: var(--series); border: 2px solid #fff; border-radius: 50%; opacity: 0; }
.dot.last, .column:hover .dot { opacity: 1; }
.column:hover .track { background: linear-gradient(var(--border), var(--border)) center / 1px 100% no-repeat; }
.column { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.track { display: flex; flex: 1; align-items: flex-end; justify-content: center; padding-top: 1.4rem; border-bottom: 1px solid var(--border); }
.stack { position: relative; display: flex; justify-content: center; width: min(100% - 2px, 24px); }
.bar { background: var(--series); transition: background-color 0.15s; }
.peak { position: absolute; bottom: calc(100% + 0.35rem); font-size: 0.72rem; font-weight: 600; }
.tick { display: flex; justify-content: center; height: 1.1rem; font-size: 0.68rem; white-space: nowrap; color: var(--muted); }
.tip { position: absolute; top: 0.7rem; right: 0.8rem; padding: 0.25rem 0.5rem; font-size: 0.75rem; color: #fff; background: rgb(17 24 39 / 0.92); border-radius: 6px; opacity: 0; pointer-events: none; }
.column:hover .tip { opacity: 1; }
.rows li:hover .bar { background: #1c5cab; }
.rows { display: grid; gap: 0.35rem; margin-top: 0.6rem; font-size: 0.82rem; list-style: none; }
.rows li { display: grid; grid-template-columns: 9rem 1fr; align-items: center; gap: 0.6rem; }
.row-track { display: flex; align-items: center; gap: 0.4rem; }
.rows .bar { height: 14px; min-width: 2px; border-radius: 0 4px 4px 0; transform-origin: left; animation: right 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
footer { margin-top: 1.75rem; }
@keyframes reveal { from { clip-path: inset(-10px 100% -10px 0); } to { clip-path: inset(-10px 0 -10px 0); } }
@keyframes right { from { transform: scaleX(0); } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
</style></head><body><header><h1>Yearly statistics</h1>${picker}</header><main>${content}</main>
<footer>A phone and a laptop count as two devices. Logging out and in again counts as a new device, unless it allowed statistics. Devices that said no aren't counted at all, and
visits only count once a day per browser that allowed it. Days are in UTC. IP geolocation by <a href="https://db-ip.com">DB-IP</a>.</footer></body></html>`;
}

// ---- Pass-through ----

export function upstreamUrl(path) {
  const match = path.match(/^\/([^/]+)(\/.*)?$/);
  if (!match || !UPSTREAMS.includes(match[1])) return null;
  return `https://${match[1]}${match[2] ?? '/'}`;
}

async function passThrough(req, res) {
  const target = upstreamUrl(req.url ?? '');
  if (target == null) return res.writeHead(404).end();
  const headers = {};
  for (const name of FORWARDED_HEADERS) if (req.headers[name]) headers[name] = req.headers[name];
  try {
    // A redirect isn't followed: it could lead anywhere, this machine's own network included
    const upstream = await fetch(target, { headers, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' });
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    res.writeHead(502).end();
  }
}

// ---- Web Push: RFC 8291 (encryption) and RFC 8292 (VAPID) ----

/** Encrypts a payload for one subscription as a single aes128gcm record. Tests pass asPrivate and salt. */
export function encrypt(payload, keys, { asPrivate, salt = crypto.randomBytes(16) } = {}) {
  const uaPublic = unb64url(keys.p256dh);
  const ecdh = crypto.createECDH('prime256v1');
  if (asPrivate) ecdh.setPrivateKey(asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const hkdf = (salt, ikm, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(unb64url(keys.auth), ecdh.computeSecret(uaPublic), keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // 0x02 marks the last (and only) record
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, body]);
}

/** This server's key pair, made on first start and kept in the data folder */
export function loadVapid(dir) {
  const file = path.join(dir, 'vapid.json');
  let jwk;
  try {
    jwk = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
    writeJson(file, jwk);
  }
  return {
    privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }),
    publicKey: b64url(Buffer.concat([Buffer.from([4]), unb64url(jwk.x), unb64url(jwk.y)])),
  };
}

/** Signed proof, per push service, that the notification comes from this server */
export function vapidAuthorization(endpoint, vapid, subject, now = Date.now()) {
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key: vapid.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${vapid.publicKey}`;
}

/** Sends one notification; resolves to the push service's status code */
export async function sendPush(subscription, payload, vapid, subject) {
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidAuthorization(subscription.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      // Alerts are about the next hour; one that can't be delivered by then is no use
      TTL: '3600',
      Urgency: 'high',
    },
    body: encrypt(JSON.stringify(payload), subscription.keys),
    signal: AbortSignal.timeout(15_000),
  });
  return response.status;
}

/** The shape Angular's service worker shows as a notification; a tap opens Yearly at url */
export function notificationPayload(alert) {
  return {
    notification: {
      title: alert.title,
      body: alert.body,
      icon: '/icons/icon-192x192.png',
      tag: alert.id,
      data: { onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: alert.url } } },
    },
  };
}

// ---- Validation at the boundary ----

export function validSubscription(subscription) {
  try {
    const url = new URL(subscription.endpoint);
    return (
      url.protocol === 'https:' &&
      PUSH_HOSTS.some((host) => host.test(url.hostname)) &&
      url.port === '' &&
      url.username === '' &&
      url.password === '' &&
      unb64url(subscription.keys.p256dh).length === 65 &&
      unb64url(subscription.keys.auth).length === 16
    );
  } catch {
    return false;
  }
}

/** The alerts to keep, trimmed; null when the list is malformed */
export function cleanAlerts(alerts, now) {
  if (!Array.isArray(alerts) || alerts.length > MAX_ALERTS) return null;
  const clean = [];
  for (const alert of alerts) {
    const { id, at, title, body, url } = alert ?? {};
    if (typeof id !== 'string' || typeof title !== 'string' || typeof body !== 'string' || !Number.isFinite(at)) return null;
    if (at <= now || at > now + MAX_AHEAD) continue;
    // Browsers read "/\" like "//", the start of another site's address
    const path = typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url.slice(0, 200) : '/home';
    clean.push({ id: id.slice(0, 100), at, title: title.slice(0, 100), body: body.slice(0, 300), url: path });
  }
  return clean.sort((a, b) => a.at - b.at);
}

// ---- Sessions: refresh tokens encrypted with a key only the device's session secret gives ----

const sessionKey = (session) => Buffer.from(crypto.hkdfSync('sha256', unb64url(session), Buffer.alloc(0), 'yearly session', 32));

export function sealToken(refreshToken, session) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', sessionKey(session), iv);
  const sealed = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
  return b64url(Buffer.concat([iv, cipher.getAuthTag(), sealed]));
}

/** null when the secret doesn't match */
export function openToken(sealed, session) {
  try {
    const data = unb64url(sealed);
    const decipher = crypto.createDecipheriv('aes-256-gcm', sessionKey(session), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Posts a form to Google's token endpoint; resolves to { status, body } */
async function googleTokenRequest(url, params) {
  const response = await fetch(url, { method: 'POST', body: new URLSearchParams(params), signal: AbortSignal.timeout(15_000) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

function writeJson(file, data) {
  // Write then rename, so a crash never leaves half a file
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw 413;
      chunks.push(chunk);
    }
  } catch (error) {
    // The client hung up mid-body: callers answer with what's thrown, so it must be a status
    throw typeof error === 'number' ? error : 400;
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw 400;
  }
}

// ---- Server ----

/** The server plus its once-a-minute tick; tests pass their own folder, clock and sender */
export function createServer({
  dataDir = DATA_DIR,
  origins = ALLOWED_ORIGINS,
  subject = process.env.VAPID_SUBJECT ?? origins.find((o) => o.startsWith('https://')) ?? 'mailto:yearly@localhost',
  send = sendPush,
  now = Date.now,
  google = { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET },
  googleRequest = googleTokenRequest,
  countries = loadCountries(),
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const vapid = loadVapid(dataDir);
  const readJson = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {}; // First start
    }
  };
  const devicesFile = path.join(dataDir, 'devices.json');
  const devices = readJson(devicesFile);
  /** sha256(session secret) → { sealed refresh token, usedAt, countedAt?, detailedAt? (its use, and its country and type, last counted) } */
  const sessionsFile = path.join(dataDir, 'sessions.json');
  const sessions = readJson(sessionsFile);
  /** "2026-12-22" and "2026-12" → totals only (see count). Well under 1 MB a year, so all are kept */
  const statsFile = path.join(dataDir, 'stats.json');
  const stats = readJson(statsFile);
  // A new device or sign-in is written at once, so a crash never loses it; other changes wait for the next tick
  // (flush), so a busy server doesn't rewrite every file on every request
  const unsaved = { devices: false, sessions: false, stats: false };
  const save = () => {
    unsaved.devices = false;
    writeJson(devicesFile, devices);
  };
  const saveSessions = () => {
    unsaved.sessions = false;
    writeJson(sessionsFile, sessions);
  };
  const flush = () => {
    if (unsaved.devices) save();
    if (unsaved.sessions) saveSessions();
    if (unsaved.stats) {
      unsaved.stats = false;
      writeJson(statsFile, stats);
    }
  };
  const isoDate = () => new Date(now()).toISOString().slice(0, 10);
  const increase = (counts, key) => (counts[key] = (counts[key] ?? 0) + 1);
  /** Adds to today's and this month's totals, leaving out a period that `since` (when it was last counted) is already in */
  const count = (since, add) => {
    for (const period of [isoDate(), isoDate().slice(0, 7)]) {
      if (since !== undefined && new Date(since).toISOString().startsWith(period)) continue;
      add((stats[period] ??= { active: 0, new: 0, visits: 0, countries: {}, devices: {}, features: {} }));
      unsaved.stats = true;
    }
  };
  /** Counts a signed-in device's use, as far as its answer allows */
  const countDevice = (req, ip, session, isNew) => {
    const query = new URLSearchParams(req.url.split('?')[1]);
    const answer = query.get('stats');
    if (answer === 'no') return;
    // Logging out deletes the session, so only the device itself still knows it was counted before
    const last = isNew ? Date.parse(query.get('last') ?? '') : NaN;
    if (!Number.isNaN(last)) {
      session.countedAt = session.detailedAt = last;
      isNew = false;
    }
    // Not usedAt: a device may have been used today without being counted, after a no
    count(session.countedAt, (totals) => {
      totals.active++;
      if (isNew) totals.new++;
    });
    session.countedAt = now();
    if (answer !== 'yes') return;
    // On its own date, as a device may say yes after it was already counted as active
    count(session.detailedAt, (totals) => {
      increase(totals.countries, countryOf(ip, countries));
      increase(totals.devices, deviceType(req.headers['user-agent']));
    });
    session.detailedAt = now();
  };
  const keepsSignIns = !!(google.clientId && google.clientSecret);
  /** The sha256 key of the signed-in session the request names in X-Yearly-Session, or null */
  const signedIn = (req) => {
    const session = req.headers['x-yearly-session'] ?? '';
    const key = /^[A-Za-z0-9_-]{43}$/.test(session) && sha256(session).toString('hex');
    return key && Object.hasOwn(sessions, key) ? key : null;
  };

  const hits = new Map();
  setInterval(() => hits.clear(), MINUTE).unref();
  /** network → devices and sessions it added today */
  const added = new Map();
  setInterval(() => added.clear(), DAY).unref();
  const mayAdd = (net, limit = MAX_NEW_PER_DAY) => {
    added.set(net, (added.get(net) ?? 0) + 1);
    return added.get(net) <= limit;
  };

  /** Delivers one alert; a subscription the push service no longer knows is forgotten */
  async function deliver(id, alert) {
    const device = devices[id];
    let status = 0;
    try {
      status = await send(device.subscription, notificationPayload(alert), vapid, subject);
    } catch {
      // Network error: status stays 0
    }
    if ((status === 404 || status === 410) && devices[id] === device) delete devices[id];
    return status;
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const time = now();
      let changed = false;
      for (const [id, device] of Object.entries(devices)) {
        if (time - device.updatedAt > DEVICE_EXPIRY) {
          delete devices[id];
          changed = true;
          continue;
        }
        const due = device.alerts.filter((alert) => alert.at <= time);
        if (!due.length) continue;
        device.alerts = device.alerts.filter((alert) => alert.at > time);
        changed = true;
        for (const alert of due) {
          // Missed while the server was down: too late to help
          if (alert.at < time - HOUR) continue;
          // shortcut: a failed send isn't retried; add retries if push services turn out to be flaky
          await deliver(id, alert);
          if (!devices[id]) break;
        }
      }
      if (changed) unsaved.devices = true;
      const stale = Object.keys(sessions).filter((key) => time - sessions[key].usedAt > SESSION_EXPIRY);
      for (const key of stale) delete sessions[key];
      if (stale.length) unsaved.sessions = true;
      flush();
    } finally {
      ticking = false;
    }
  }

  const end = (res, status, data) => {
    if (data === undefined) return res.writeHead(status).end();
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  };

  async function push(req, res, pathname, net) {
    if (pathname === '/push/key' && req.method === 'GET') return end(res, 200, { publicKey: vapid.publicKey });

    const match = pathname.match(/^\/push\/devices\/([A-Za-z0-9_-]{16,64})(\/test)?$/);
    if (!match) return end(res, 404);
    const [, id, test] = match;
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return end(res, 401);
    // Own entries only: an id like "__defineGetter__" would otherwise find Object.prototype's
    const device = Object.hasOwn(devices, id) ? devices[id] : undefined;
    if (device && !crypto.timingSafeEqual(Buffer.from(device.tokenHash, 'hex'), sha256(token))) return end(res, 403);

    if (req.method === 'PUT' && !test) {
      let body;
      try {
        body = await readBody(req);
      } catch (status) {
        return end(res, status);
      }
      const alerts = cleanAlerts(body?.alerts, now());
      if (!validSubscription(body?.subscription) || alerts == null) return end(res, 400);
      let owner = device?.owner;
      if (!device) {
        // Each new device costs a Google sign-in, and a sign-in keeps one device; without sign-ins set up, each
        // network may add a few a day
        owner = signedIn(req);
        if (keepsSignIns && !owner) return end(res, 401);
        if (!keepsSignIns && !mayAdd(net)) return end(res, 429);
        for (const other of Object.keys(devices)) if (owner && devices[other].owner === owner) delete devices[other];
        // The dropped device comes back by itself: the app sends its alerts again each time it opens
        if (Object.keys(devices).length >= MAX_DEVICES) dropOldest(devices, 'updatedAt');
      }
      const { endpoint, keys } = body.subscription;
      devices[id] = {
        tokenHash: device?.tokenHash ?? sha256(token).toString('hex'),
        owner,
        subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
        alerts,
        updatedAt: now(),
      };
      if (device) unsaved.devices = true;
      else save();
      return end(res, 204);
    }

    if (!device) return end(res, 404);

    if (req.method === 'POST' && test) {
      const status = await deliver(id, {
        id: 'yearly-test',
        title: 'Notifications are on',
        body: 'Yearly will warn you here when an event needs you to leave early or the weather turns.',
        url: '/settings',
      });
      if (!devices[id]) unsaved.devices = true;
      return end(res, status >= 200 && status < 300 ? 204 : 502, status >= 200 && status < 300 ? undefined : { status });
    }

    if (req.method === 'DELETE' && !test) {
      delete devices[id];
      unsaved.devices = true;
      return end(res, 204);
    }

    return end(res, 405);
  }

  async function auth(req, res, pathname, origin, net, ip) {
    if (req.method !== 'POST') return end(res, 405);
    if (!keepsSignIns) return end(res, 503, { error: 'not_configured' });
    const client = { client_id: google.clientId, client_secret: google.clientSecret };

    if (pathname === '/auth/token') {
      let body;
      try {
        body = await readBody(req);
      } catch (status) {
        return end(res, status);
      }
      const { code, redirectUri, codeVerifier } = body ?? {};
      // Only the app's own pages may finish a sign-in, and Google checks the same address against its list
      if (typeof code !== 'string' || code.length > 1000 || redirectUri !== `${origin}/`) return end(res, 400);
      if (typeof codeVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) return end(res, 400);
      if (!mayAdd(net, MAX_SIGN_INS_PER_DAY)) return end(res, 429);
      let answer;
      try {
        answer = await googleRequest(GOOGLE_TOKEN_URL, {
          ...client,
          code,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });
      } catch {
        return end(res, 502);
      }
      if (answer.status !== 200) return end(res, 400, { error: answer.body.error ?? 'google_refused' });
      const tokens = { accessToken: answer.body.access_token, expiresIn: answer.body.expires_in };
      // Google leaves it out when everything was granted before: the sign-in then lasts an hour, and the app offers to stay
      if (!answer.body.refresh_token) return end(res, 200, tokens);
      const session = b64url(crypto.randomBytes(32));
      // Full: the device that went longest without opening Yearly signs in again next time
      if (Object.keys(sessions).length >= MAX_SESSIONS) dropOldest(sessions, 'usedAt');
      const key = sha256(session).toString('hex');
      sessions[key] = { sealed: sealToken(answer.body.refresh_token, session), usedAt: now() };
      countDevice(req, ip, sessions[key], true);
      saveSessions();
      return end(res, 200, { session, ...tokens });
    }

    const session = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(session)) return end(res, 401);
    const key = sha256(session).toString('hex');
    const refreshToken = sessions[key] && openToken(sessions[key].sealed, session);

    if (pathname === '/auth/refresh') {
      if (!refreshToken) return end(res, 401);
      let answer;
      try {
        answer = await googleRequest(GOOGLE_TOKEN_URL, { ...client, refresh_token: refreshToken, grant_type: 'refresh_token' });
      } catch {
        return end(res, 502);
      }
      // Revoked at Google or expired: the device has to sign in again
      if (answer.body.error === 'invalid_grant') {
        delete sessions[key];
        unsaved.sessions = true;
        return end(res, 401);
      }
      if (answer.status !== 200) return end(res, 502);
      countDevice(req, ip, sessions[key], false);
      sessions[key].usedAt = now();
      unsaved.sessions = true;
      return end(res, 200, { accessToken: answer.body.access_token, expiresIn: answer.body.expires_in });
    }

    if (pathname === '/auth/logout') {
      if (refreshToken) {
        delete sessions[key];
        unsaved.sessions = true;
      }
      return end(res, 204);
    }

    return end(res, 404);
  }

  function countFeature(req, res, name, net) {
    if (req.method !== 'POST') return end(res, 405);
    if (name === 'visit') {
      // Nobody is signed in yet, so one network may only add so many a day
      if (!mayAdd(`visits ${net}`)) return end(res, 429);
      count(undefined, (totals) => totals.visits++);
    } else {
      const isTransit = name === 'transit-request';
      if (!isTransit && !Object.hasOwn(FEATURE_NAMES, name)) return end(res, 404);
      if (keepsSignIns && !signedIn(req)) return end(res, 401);
      count(undefined, (totals) => (isTransit ? increase(totals, 'transit') : increase(totals.features, name)));
    }
    return end(res, 204);
  }

  async function handle(req, res) {
    const origin = req.headers.origin ?? '';
    if (origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE');
      res.setHeader('Access-Control-Allow-Headers', [...FORWARDED_HEADERS, 'authorization', 'content-type', 'x-yearly-session'].join(', '));
      res.setHeader('Access-Control-Max-Age', '86400');
      return end(res, 204);
    }
    const pathname = (req.url ?? '').split('?')[0];
    const isPush = pathname.startsWith('/push/');
    const isAuth = pathname.startsWith('/auth/');
    const isStats = pathname.startsWith('/stats/');
    if (!isPush && !isAuth && !isStats && req.method !== 'GET') return end(res, 405);
    if (!origins.includes(origin)) return end(res, 403);

    // Behind Apache every request comes from this machine; Apache adds the visitor's address last in X-Forwarded-For
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    const ip = (local && req.headers['x-forwarded-for']?.split(',').pop()?.trim()) || req.socket.remoteAddress || '';
    const net = network(ip);
    const wide = network(ip, 48);
    const hit = (key) => hits.set(key, (hits.get(key) ?? 0) + 1).get(key);
    if (hit(net) > RATE_LIMIT || (wide !== net && hit(wide) > WIDE_RATE_LIMIT)) return end(res, 429);

    if (isAuth) return auth(req, res, pathname, origin, net, ip);
    if (isPush) return push(req, res, pathname, net);
    if (isStats) return countFeature(req, res, pathname.slice('/stats/'.length), net);
    if (upstreamUrl(req.url ?? '') && keepsSignIns && !signedIn(req)) return end(res, 401, { message: 'Choose “Stay signed in” in Yearly first.' });
    return passThrough(req, res);
  }

  // A mistake in one request (or a full disk) answers 500 instead of stopping the server for everyone
  const server = http.createServer((req, res) =>
    handle(req, res).catch((error) => {
      console.error(error);
      if (res.headersSent) res.destroy();
      else end(res, 500);
    })
  );

  /** The owner's dashboard: listen on this machine only, and never through Apache */
  const dashboard = http.createServer((req, res) => {
    // Another site can point its own name at this machine and read the page through the owner's browser; the name gives it away
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return end(res, 403);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    });
    const countedAt = Object.values(sessions).map((session) => session.countedAt);
    res.end(dashboardPage(stats, new URLSearchParams(req.url.split('?')[1]).get('days'), isoDate(), countedAt));
  });

  return { server, dashboard, tick, flush, vapid, devices: () => devices, sessions: () => sessions, stats: () => stats };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const { server, dashboard, tick, flush } = createServer();
  setInterval(tick, 30_000);
  // systemd stops the service with SIGTERM (each deploy restarts it); Ctrl+C locally. Changes since the last tick are kept
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, () => {
      flush();
      process.exit(0);
    });
  // Local only: visitors come through Apache, with HTTPS
  server.listen(PORT, '127.0.0.1', () => console.log(`Yearly server on :${PORT} for ${ALLOWED_ORIGINS.join(', ')}, data in ${path.resolve(DATA_DIR)}`));
  // The app matters more than its statistics: a port already in use only costs the dashboard
  dashboard.on('error', (error) => console.error('No dashboard:', error.message));
  dashboard.listen(PORT + 1, '127.0.0.1', () => console.log(`Dashboard on http://localhost:${PORT + 1}`));
}
