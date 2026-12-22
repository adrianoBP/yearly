// Takes the README screenshots: builds the app with its sample data (mockData), serves the build, drives headless
// Chrome over the DevTools protocol and saves sharp (2x) PNGs next to this file.
// Usage: node docs/screenshots/take.mjs         (set CHROME to Chrome's path if it isn't the Windows default)
//        node docs/screenshots/take.mjs guide   takes the About page's images instead (public/guide, for about.html)
// The README's sample countdowns and the day shots use mid-December dates: take them in December for them to make sense.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '../..');
const guide = process.argv[2] === 'guide';
const out = guide ? path.join(project, 'public/guide') : here;
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 4310;
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Build with mockData on, then put app.config.ts back whatever happens
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-build-'));
const config = path.join(project, 'src/app/app.config.ts');
const original = fs.readFileSync(config, 'utf8');
const mocked = original.replace("provide: 'mockData',\n      useValue: false,", "provide: 'mockData',\n      useValue: true,");
if (mocked === original) throw new Error("Couldn't switch mockData on in app.config.ts");
try {
  fs.writeFileSync(config, mocked);
  execSync(`npx ng build --output-path "${root}"`, { cwd: project, stdio: 'inherit' });
} finally {
  fs.writeFileSync(config, original);
}
const site = path.join(root, 'browser');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http
  .createServer((req, res) => {
    let file = path.join(site, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(site, 'index.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-shots-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank']);

let page;
for (let i = 0; i < 50 && !page; i++) {
  await sleep(200);
  page = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).then((t) => t.find((x) => x.type === 'page')).catch(() => null);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let nextId = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const run = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(`${expression}\n${exceptionDetails.exception?.description}`);
  return result.value;
};
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
const go = async (url, wait = 3500) => {
  await send('Page.navigate', { url });
  await sleep(wait);
};
/** clip: a part of the page as { x, y, width, height }; the whole page without it */
const shot = async (name, clip) => {
  const format = name.endsWith('.webp') ? { format: 'webp', quality: 82 } : { format: 'png' };
  const { data } = await send('Page.captureScreenshot', { ...format, ...(clip && { clip: { ...clip, scale: 1 } }) });
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'));
  console.log('saved', name);
};
/** Waits until the expression is true, up to a limit, so slow lookups make it into the shot */
const until = async (expression, ms = 60000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await run(expression)) return;
  console.warn('gave up waiting for', expression);
};
const year = new Date().getFullYear();
const home = () => go(`${BASE}/home`, 4500);
const openDay = async (date) => {
  await run(`document.querySelector('[data-date="${year}-${date}"]').click()`);
  await sleep(1500);
};
const openEvent = async (title) => {
  await run(`[...document.querySelectorAll('app-events-list .block')].find((b) => b.textContent.includes(${JSON.stringify(title)})).click()`);
  await sleep(5000); // place search and forecast
};
const more = async (item) => {
  await run(`document.querySelector('[aria-label="More"]').click()`);
  await sleep(400);
  await run(`[...document.querySelectorAll('#more-menu button')].find((b) => b.textContent.includes(${JSON.stringify(item)})).click()`);
};
const box = (selector) =>
  run(`(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x, y, width, height }; })()`);
/** Presses, moves or releases the mouse in the middle of a day */
const mouse = async (type, date) => {
  const day = await box(`[data-date="${year}-${date}"]`);
  await send('Input.dispatchMouseEvent', { type, x: day.x + day.width / 2, y: day.y + day.height / 2, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
};
const fill = (selector, text) =>
  run(`(() => { const input = document.querySelector('${selector}'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** The About page's images: panels on their own, so the page can move them over the year like the app does */
const guideShots = async () => {
  fs.mkdirSync(out, { recursive: true });
  const home = async () => {
    await go(`${BASE}/home`, 300);
    await until(`!!document.querySelector('.line') && !document.querySelector('.progress')`);
    await sleep(700); // entrances
  };
  await home();
  await shot('year.webp');
  // The same year without its events, which the page draws in
  await run(`document.head.insertAdjacentHTML('beforeend', '<style id="bare">.lanes, .day .icon, .day .more, .countdowns { visibility: hidden }</style>')`);
  await shot('year-empty.webp');
  await run(`document.getElementById('bare').remove()`);

  // Dragging across days for a new event, before and after: June and what's around it
  const june = { x: 364, y: 330, width: 560, height: 420 };
  await run(`[...document.querySelectorAll('.actions .btn')].find((b) => b.textContent.includes('New event')).click()`);
  await sleep(600);
  await mouse('mouseMoved', '06-15');
  await sleep(300);
  await shot('drag-start.webp', june);
  await mouse('mousePressed', '06-15');
  for (const date of ['06-16', '06-17', '06-18', '06-19']) await mouse('mouseMoved', date);
  await sleep(300);
  await shot('drag-end.webp', june);

  await home();
  await run(`[...document.querySelectorAll('.actions .btn')].find((b) => b.textContent.includes('New event')).click()`);
  await sleep(300);
  await run(`document.querySelector('.type-it').click()`);
  await sleep(1000);
  await fill('#quick-add', "dinner Friday 8pm at Rosie's");
  await run(`document.querySelector('.quick-add .btn').click()`);
  await sleep(800);
  await fill('#quick-add', "dinner Friday 8pm at Rosie's");
  await run(`document.activeElement.blur()`);
  await sleep(300);
  await shot('new-event.webp', { ...(await box('.window')), height: 520 });

  await home();
  await openDay('12-17');
  await shot('day.webp', await box('.window'));

  await home();
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
  await sleep(600);
  await fill('app-search input', 'rome');
  await sleep(800);
  await shot('search.webp', await box('app-search .panel'));

  await home();
  await more('Leave planner');
  await until(`document.querySelector('app-leave-planner').textContent.includes('days off')`); // bank holidays
  await sleep(600);
  await shot('leave-planner.webp', { ...(await box('.window')), height: 520 });

  await home();
  await more('Year in review');
  await sleep(2500);
  await shot('year-review.webp', await box('.window'));

  await home();
  await openDay('12-17');
  await run(`document.querySelector('[aria-label="Map of this day"]').click()`);
  await until(`!!document.querySelector('app-route-map .map-cover.gone')`);
  await sleep(5000); // map tiles
  await shot('where-to-be.webp', await box('.window.full'));

  await size(1000, 900);
  await go(`${BASE}/settings`, 1500);
  await shot('calendars.webp', await box('main .card'));

  await size(390, 780);
  await home();
  await shot('phone.webp');
};

try {
  if (guide) {
    // Early in the year, whenever they're taken: days gone by are faded, and most of this year should be bright
    const shift = new Date(`${year}-03-10T10:00:00`) - Date.now();
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `{ const Real = Date; globalThis.Date = class extends Real { constructor(...args) { args.length ? super(...args) : super(Real.now() + ${shift}); } static now() { return Real.now() + ${shift}; } }; }`,
    });
  }
  await size(1440, 900);
  await go(`${BASE}/`);
  // The sample account: every calendar on, two countdowns pinned, this year on screen
  await run(`(() => {
    const ids = ['alex@example.com', 'work@example.com', 'family@group.calendar.google.com', 'en.uk#holiday@group.v.calendar.google.com'];
    localStorage.setItem('settings', JSON.stringify({ calendars: ids.map((id) => ({ id, allowed: true, allowRecurring: true, allowBirthdays: true, showDeclinedEvents: false })) }));
    localStorage.setItem('pinnedEvents', JSON.stringify([
      { id: 'alex@example.com-${year}-6', title: 'Theatre: Hamilton', start: new Date('${year}-12-17T19:30:00').toISOString(), end: new Date('${year}-12-17T22:00:00').toISOString(), colour: '#7986cb' },
      { id: 'alex@example.com-${year}-9', title: 'Rome', start: new Date('${year}-12-20T00:00:00').toISOString(), end: new Date('${year}-12-29T00:00:00').toISOString(), colour: '#7986cb' },
    ]));
    if (${guide}) localStorage.setItem('pinnedEvents', JSON.stringify([
      { id: 'alex@example.com-${year}-2', title: 'Lisbon', start: new Date('${year}-05-01T00:00:00').toISOString(), end: new Date('${year}-05-06T00:00:00').toISOString(), colour: '#7986cb' },
      { id: 'family@group.calendar.google.com-${year}-1', title: 'Summer holiday: Crete', start: new Date('${year}-07-18T00:00:00').toISOString(), end: new Date('${year}-08-02T00:00:00').toISOString(), colour: '#f6bf26' },
    ]));
    localStorage.setItem('statistics', 'no'); // or its question covers a corner
    sessionStorage.setItem('yearly.year', '${year}');
  })()`);
  if (guide) await guideShots();
  else {
    await home();
    await shot('home.png');

    await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
    await sleep(600);
    await run(`(() => { const input = document.querySelector('app-search input'); input.value = 'rome'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(800);
    await shot('search.png');

    await home();
    await openDay('12-17');
    await shot('day.png');
    await run(`document.querySelector('[aria-label="Map of this day"]').click()`);
    await until(`!!document.querySelector('app-route-map .map-cover.gone')`); // the map needs WebGL: swiftshader above
    await sleep(5000); // map tiles
    await shot('where-to-be.png');

    await home();
    await openDay('12-17');
    await openEvent('Theatre');
    await shot('event.png');

    await home();
    await openDay('12-20');
    await openEvent('Flight');
    await shot('flight.png');

    await home();
    await more('Year in review');
    await sleep(2500);
    await shot('year-review.png');

    await home();
    await more('Leave planner');
    await sleep(4000); // bank holidays
    await shot('leave-planner.png');

    await size(1000, 1100);
    await go(`${BASE}/settings`);
    await shot('settings.png');
  }
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
