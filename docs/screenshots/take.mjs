// Takes the README screenshots: builds the app with its sample data (mockData), serves the build, drives headless
// Chrome over the DevTools protocol and saves sharp (2x) PNGs next to this file.
// Usage: node docs/screenshots/take.mjs   (set CHROME to Chrome's path if it isn't the Windows default)
// The sample countdowns and the day shots use mid-December dates: take them in December for them to make sense.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(out, '../..');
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
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'));
  console.log('saved', name);
};
/** Waits until the expression is true, up to a limit, so slow lookups make it into the shot */
const until = async (expression, ms = 60000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) if (await run(expression)) return;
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

try {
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
    sessionStorage.setItem('yearly.year', '${year}');
  })()`);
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
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
