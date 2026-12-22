// Takes the README screenshots: builds the app with its sample data (mockData), serves the build, drives headless
// Chrome over the DevTools protocol and saves sharp (2x) PNGs next to this file.
// Usage: node docs/screenshots/take.mjs         (set CHROME to Chrome's path if it isn't the Windows default)
//        node docs/screenshots/take.mjs guide   takes the About page's images instead (public/guide, for about.html)
//        node docs/screenshots/take.mjs listing makes the Google Workspace Marketplace and GitHub images (docs/listing)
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
const listing = process.argv[2] === 'listing';
const out = guide ? path.join(project, 'public/guide') : listing ? path.join(project, 'docs/listing') : here;
fs.mkdirSync(out, { recursive: true });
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
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--disable-lcd-text', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank']);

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

/** The calendar, as soon as its events are in */
const loadedHome = async () => {
  await go(`${BASE}/home`, 300);
  await until(`!!document.querySelector('.line') && !document.querySelector('.progress')`);
  await sleep(700); // entrances
};

/** Opens each tool in turn; save(name, box) gets the box its panel is in */
const toolShots = async (save) => {
  await loadedHome();
  await run(`[...document.querySelectorAll('.actions .btn')].find((b) => b.textContent.includes('New event')).click()`);
  await sleep(300);
  await run(`document.querySelector('.type-it').click()`);
  await sleep(1000);
  await fill('#quick-add', "dinner Friday 8pm at Rosie's");
  await run(`document.querySelector('.quick-add .btn').click()`);
  await sleep(800);
  await fill('#quick-add', "dinner Friday 8pm at Rosie's");
  await run(`document.activeElement.blur()`);
  await until(`!document.querySelector('.window').textContent.includes('Checking weather')`, 15000);
  await sleep(300);
  await save('new-event', { ...(await box('.window')), height: 520 });

  await loadedHome();
  await openDay('12-17');
  await save('day', await box('.window'));

  await loadedHome();
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
  await sleep(600);
  await fill('app-search input', 'rome');
  await sleep(800);
  await save('search', await box('app-search .panel'));

  await loadedHome();
  await more('Leave planner');
  await until(`document.querySelector('app-leave-planner').textContent.includes('days off')`); // bank holidays
  await sleep(600);
  await save('leave-planner', { ...(await box('.window')), height: 520 });

  await loadedHome();
  await more('Year in review');
  await sleep(2500);
  await save('year-review', await box('.window'));

  await loadedHome();
  await openDay('12-17');
  await run(`document.querySelector('[aria-label="Map of this day"]').click()`);
  await until(`!!document.querySelector('app-route-map .map-cover.gone')`);
  await sleep(5000); // map tiles
  await save('where-to-be', await box('.window.full'));
};

/** The About page's images: panels on their own, so the page can move them over the year like the app does */
const guideShots = async () => {
  await loadedHome();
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

  await toolShots((name, clip) => shot(`${name}.webp`, clip));

  await size(1000, 900);
  await go(`${BASE}/settings`, 1500);
  await shot('calendars.webp', await box('main .card'));

  await size(390, 780);
  await loadedHome();
  await shot('phone.webp');
};

/** Marketplace sizes: developers.google.com/workspace/marketplace/create-listing. GitHub's social preview: 1280x640. */
const listingShots = async () => {
  await size(1280, 800); // saved at 2x: 2560x1600, the largest it takes
  await loadedHome();
  await shot('screenshot-year.png');
  await toolShots((name) => shot(`screenshot-${name}.png`));

  const picture = async (name, width, height, html) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await run(`document.head.innerHTML = '<style>* { margin: 0; box-sizing: border-box } body { height: 100vh; overflow: hidden; background: none; font-family: "Segoe UI", system-ui, sans-serif; letter-spacing: -0.03em }</style>';
      document.body.innerHTML = ${JSON.stringify(html)}; Promise.all([...document.images].map((image) => image.decode()))`);
    await shot(name);
  };
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }); // round corners stay see-through
  for (const side of [32, 48, 96, 128]) await picture(`icon-${side}.png`, side, side, `<img src="/yearly-icon.svg" style="display:block;width:100%">`);

  // Event lines on a week's grid, as in the icon: [left, width] in days, row, colour
  const lines = [[0, 3, 0, '#fff'], [3.5, 3.5, 0, '#fbbf24'], [1, 5, 1, '#93b4f7'], [0, 2, 2, '#fbbf24'], [3, 4, 2, '#fff']]
    .map(([left, width, row, colour]) => `<i style="position:absolute;left:${left * 26 + 19}px;top:${row * 14 + 88}px;width:${width * 26 - 4}px;height:7px;border-radius:9px;background:${colour}"></i>`)
    .join('');
  await picture('card-banner.png', 220, 140, `<div style="position:relative;height:100%;color:#fff;background:#2563eb"><b style="position:absolute;left:18px;top:16px;font-size:28px;line-height:1">Yearly</b><span style="position:absolute;left:19px;top:52px;font-size:13px;letter-spacing:0">Your whole year on one page</span>${lines}</div>`);
  await picture('github-social-preview.png', 1280, 640, `<div style="position:relative;height:100%;background:#f6f7f9;color:#111827">
    <img src="/yearly-icon.svg" style="position:absolute;left:80px;top:84px;width:72px">
    <b style="position:absolute;left:80px;top:190px;width:470px;font-size:68px;line-height:1.05">Your whole year on one page</b>
    <span style="position:absolute;left:80px;top:432px;width:430px;font-size:28px;line-height:1.4;letter-spacing:-0.01em;color:#4b5563">A year view for Google Calendar. Free and open source.</span>
    <img src="/guide/year.webp" style="position:absolute;left:600px;top:84px;width:1000px;border-radius:14px;box-shadow:0 24px 60px rgb(16 24 40 / .22)"></div>`);
};

try {
  if (guide || listing) {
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
    if (${guide || listing}) localStorage.setItem('pinnedEvents', JSON.stringify([
      { id: 'alex@example.com-${year}-2', title: 'Lisbon', start: new Date('${year}-05-01T00:00:00').toISOString(), end: new Date('${year}-05-06T00:00:00').toISOString(), colour: '#7986cb' },
      { id: 'family@group.calendar.google.com-${year}-1', title: 'Summer holiday: Crete', start: new Date('${year}-07-18T00:00:00').toISOString(), end: new Date('${year}-08-02T00:00:00').toISOString(), colour: '#f6bf26' },
    ]));
    localStorage.setItem('statistics', 'no'); // or its question covers a corner
    sessionStorage.setItem('yearly.year', '${year}');
  })()`);
  if (guide) await guideShots();
  else if (listing) await listingShots();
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
