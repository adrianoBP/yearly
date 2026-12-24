# Yearly: a year view for Google Calendar

**See all twelve months of your Google Calendar on one page, with every event as a coloured line under its days.**
Free, open source, and nothing to install or import.

**[Open Yearly](https://yearly.adrianobp.dev)** · [What it's for and how to use it](https://yearly.adrianobp.dev/about) ·
[Get help](https://github.com/adrianoBP/yearly/issues)

[![A year in Yearly: twelve months side by side, with trips, work and family events as coloured lines](docs/screenshots/home.png)](https://yearly.adrianobp.dev/about)

- **Your real calendar:** your events in their calendars' colours. What you change in Yearly is saved in Google Calendar.
- **Made for planning ahead:** spot busy stretches and free weeks, count down to trips, and find the best days to book off
  around public holidays.
- **Quick to use:** drag across days or type "dinner Friday 8pm at Rosie's" to add an event, and search with Ctrl+K.
- **Up close when you need it:** a day view with your Google Tasks, a map of where to be, weather, flight details and a
  year in review.
- **Private:** your browser gets your calendar straight from Google, and [no copy is kept on a server](#privacy).

Yearly is an Angular app hosted on Firebase. A small optional server on your own VPS keeps you signed in, and adds
notifications and a few APIs that browsers can't call. You can [run your own copy](#set-up-your-own-copy).

If Yearly is useful to you, you can support it on [GitHub Sponsors](https://github.com/sponsors/adrianoBP) or
[Ko-fi](https://ko-fi.com/adrianobp) (also on the landing page, and in the app's **More** menu and Settings; **Settings → Preferences → Show sponsor
links** hides them).

- [Features](#features)
- [Settings and API keys](#settings-and-api-keys)
- [Privacy](#privacy)
- [Set up your own copy](#set-up-your-own-copy)
- [The Yearly server (optional)](#the-yearly-server-optional)
- [Development](#development)

## Features

Every feature can be switched off in **Settings → Features**. A feature that needs an API key stays off until you add
one, and a missing key only turns off the features that need it.

### The year at a glance

- All 12 months on one screen on a computer. On a phone the months scroll, and the app opens on today.
- Each event is a coloured line under its days, in the calendar's colour. Multi-day events run across their days
  without a break. Days with a flight, train, ferry or bus show its icon. Hover over a day (with a mouse) to preview
  its events, click it to open the [day view](#the-day-view).
- **Today** jumps back to today, and lights up when today isn't on screen. ‹ › change the year, and 📅 goes to any date.
- Click the year to fetch the latest events. Offline, Yearly shows the events it saved last
  time.
- **New event:** pick the first and last day, or with a mouse **drag across days** (on a touch screen, hold a day,
  then drag).
- **Type it:** describe an event in words, such as "dinner Friday 8pm at Rosie's", and the form fills itself in.
  This runs on your device, without AI.

### The day view

Click a day to see it hour by hour. Events that overlap sit side by side, all-day events sit at the top, and a red
line marks the time now. Quiet early and late hours fold away; ⇕ shows the whole day, and ‹ › go to the day before or
after.

- **Make an event:** click free time for an hour-long event, or drag over the time you want, then type its name.
- **Change one:** drag it to another time, or drag its edge to make it longer or shorter. Click it to open all its
  details. Changes save in the background, and **Undo** (or Ctrl+Z) takes back the last one.
- 📍 opens [Where to be](#where-to-be) for the day, and 📌 pins the day as a [countdown](#countdowns).

![The day view, with two Google Tasks](docs/screenshots/day.png)

### Google Tasks

Tasks from Google Tasks show in the day view, each with a tick box: timed ones at their time, and those with no time
(or that repeat) at the top. Ticking one completes it in Google Tasks, and unticking reopens it. Deleting one in
Yearly deletes it in Google Tasks too, and **Undo** brings it back. Tasks stay out of the year view, so they don't
crowd it.

### Quick search

Press **Ctrl+K** (or **/**), or the 🔍 button. Search finds events by title or place in the years loaded so far,
upcoming ones first. Type a date such as "5 march" or "next friday" to jump to it, or the name of a tool to open it.
Everything runs on your device.

![Quick search](docs/screenshots/search.png)

### Countdowns

Pin an event with 📌 (or a whole day from the day view), and a chip at the top shows the days left, for example
"Ski trip · in 12 days". Click it to jump to the event. Pins stay on this device and go once the event ends.

### Today badge

When Yearly is installed as an app, its icon shows how many of today's events (not tasks) are still on or to come. It updates
while the app is open (every minute), and keeps its last count once it's closed.

- **Computers:** Chrome or Edge.
- **iPhone and iPad** (iOS 16.4 or newer): Yearly on the Home Screen, once its notifications are on
  ([Notifications](#notifications)), as iOS only shows badges for apps allowed to notify.
- **Android:** not available. Chrome on Android doesn't support icon badges for web apps.

### Event details

Opening an event shows its description formatted as in Google Calendar: headings, lists, links and
checklists. Typed Markdown (`## Heading`, `- [ ] to do`, `**bold**`) is formatted too. Click the description to edit it.

Extra details show underneath when they apply:

- **Weather warnings:** the forecast for events with a place, up to 16 days ahead, with a warning for thunderstorms,
  snow, likely rain, strong wind, heat or freezing cold (Open-Meteo, no key). It's saved for offline use for events in
  the next 3 days (up to 10, in **Settings → Features**), and for later ones at a place you've already looked at.
- **Travel buffers:** the driving time from the previous event and to the next, with a warning when it's tight or
  late (free TomTom key).
- **Crowd and traffic alerts:** concerts, shows and matches near the venue around the same time (free Ticketmaster
  or football-data.org key), and with your home address and a TomTom key, when to leave.

![Event details](docs/screenshots/event.png)

### Flight details

A flight number in an event (such as "FR 1234") shows the airline, the route and a link to follow it on
Flightradar24. The route comes from airport codes in the event, such as "GLA-FCO" in a booking email pasted into the
description. Live gate, delay and status need a free Aviationstack key and show only around the day of the flight.

![Flight details](docs/screenshots/flight.png)

### Where to be

A map of where your events are, numbered in the order you'll get to them, for one day or a few. For each step between
two places, choose a straight line, walking, public transport or driving, and open the directions in Google Maps. The
map can be light, detailed, bright, dark, satellite (online only) or terrain. Route choices sync between your devices.

Open it from ••• More, or 📍 in the day view. Places come from OpenStreetMap, routes from OpenStreetMap's routing and
Transitous, and the map from OpenFreeMap: none needs a key. Only the satellite photos, from Esri, do: without
[yours](#satellite-photos), the map leaves that look out.

![Where to be](docs/screenshots/where-to-be.png)

### Leave planner

From ••• More: the public holidays for your country (and region, for holidays only some regions have), and the
best days to book off around them, such as "10 days off for 4 days of leave".

![Leave planner](docs/screenshots/leave-planner.png)

### Year in review

From ••• More: charts of your year from your own calendars. Events, busy days, trips, nights away, flights and the
longest event, a map of busy days, the busiest months and weekdays, when events start and how long they last, and more.

![Year in review](docs/screenshots/year-review.png)

### Notifications

With the [Yearly server](#the-yearly-server-optional) set up, turn on **Settings → Notifications on this device**.
Each time Yearly opens on that device, it looks at your next 3 days and sends the server any warnings:

| Alert | Sent | Needs |
|---|---|---|
| Leave by 18:35 for Theatre (match nearby or heavy traffic) | 15 minutes before the leave-by time | Crowd alerts, home address, TomTom key |
| Busy near Theatre (match or concert nearby) | 2 hours before the event | Crowd alerts (without a home address) |
| Weather for BBQ tomorrow | 19:00 the evening before | Weather warnings |
| Not enough time to get to Drinks | 08:00 that day | Travel buffers |

A normal day sends nothing. **Send a test** checks that notifications arrive. On iPhone and iPad, Yearly must first
be added to the Home Screen (iOS 16.4 or newer).

If the test doesn't appear, the device is usually hiding it: on Windows, check **Settings → System →
Notifications** for Do not disturb and that your browser's notifications have **banners** turned on (otherwise they
only go to the notification centre, Win+N). In Chrome, `chrome://gcm-internals` shows whether the notification
reached the browser.

Alerts are as fresh as the last time Yearly opened on that device: a change made only in Google Calendar reaches the
alerts the next time Yearly opens.

## Settings and API keys

![Settings](docs/screenshots/settings.png)

**Settings** has:

- **Calendars:** which calendars to show, and per calendar whether to include repeating events, birthdays and
  declined events. The first time you sign in, the calendars ticked in Google Calendar are on, without those extras.
- **Features:** a switch and a status for each feature, your home address (for travel times), and notifications for
  this device.
- **API keys:** for each service, where to get a free key and how, a Test button, and how much of the free allowance
  is used. Keys and counts sync between your devices through a hidden app folder in your own Google Drive.

All the services have free plans that need no card:

| Service | Used for | Get a key |
|---|---|---|
| TomTom | Travel buffers, leave-by times | [developer.tomtom.com](https://developer.tomtom.com) |
| Ticketmaster | Crowd alerts (concerts, shows) | [developer.ticketmaster.com](https://developer.ticketmaster.com) |
| football-data.org | Crowd alerts (matches); needs the Yearly server | [football-data.org](https://www.football-data.org/client/register) |
| Aviationstack | Live flight status | [aviationstack.com](https://aviationstack.com) |

Weather (Open-Meteo), places (OpenStreetMap) and bank holidays (Nager.Date) need no key.

## Privacy

- Google Calendar and Google Tasks are read and changed straight from your browser with your own Google sign-in. It
  lasts an hour, and nothing about it is kept on the server, unless the user picks **Continue and stay signed in**, or
  **Stay signed in** later in the app. The Yearly server then holds Google's long-lived sign-in token, encrypted with a key only your device has. Logging
  out deletes it; the permission given at Google stays until it's removed in the Google Account, which signs out every
  device. During an hour-long sign-in, the warning icon in the header (in the More menu on small phones) says what's off.
  Five minutes before the end, the app offers another hour or to stay signed in, and opening it after the end renews the
  sign-in without showing a Google screen. If the server can't be reached when logging out, the token stays there without its key, so
  nobody can use it, until it's deleted after 180 days.
- The app checks that the Yearly server answers when it opens and when you return to it. The check carries no data.
- API keys stay in your browser and your own Google Drive. Requests go from your device to each service, except
  football-data.org (and Ticketmaster when the browser can't reach it), which pass through the Yearly server without
  being stored or logged.
- For weather and maps, your browser sends an event's place (never its title) to OpenStreetMap and the other free services
  named in the privacy policy. Each of these features can be switched off in Settings.
- Logging out removes your API keys, home address and saved calendar data from that browser.
- With notifications on, the Yearly server keeps each upcoming alert (event title, time, short message) until it's
  sent, then deletes it. Logging out or turning notifications off deletes the device.
- The Yearly server counts how many devices sign in and are used each day and month. Countries, device types, landing page
  visits, features used and the number of public transport lookups are counted only on devices that allow it: the app asks
  once. It keeps only totals and sets no
  cookies. IP geolocation by [DB-IP](https://db-ip.com).

The full privacy policy is in the app at `/privacy-policy`.

## Set up your own copy

You need a Google account, a Firebase project and Node.js 22 (22.22.3 or newer) or 24 (24.15 or newer).

1. **Google Cloud project** (the one Firebase creates is fine):
   1. Enable the **Google Calendar API**, the **Google Tasks API** and the **Google Drive API**.
   2. In **Google Auth Platform**, set up the consent screen and add these scopes under **Data Access**:
      `calendar.readonly`, `calendar.events`, `tasks` and `drive.appdata`.
   3. Create an **OAuth client ID** of type **Web application**. Add each address the app is opened from (your
      domain, Firebase's `web.app` and `firebaseapp.com` ones, and `http://localhost:4200` for development) to
      **Authorised JavaScript origins**, and the same addresses with a `/` on the end, such as
      `https://yearly.your-domain.com/`, to **Authorised redirect URIs**: sign-in comes back there.
   4. Copy the client's **secret** into the `GOOGLE_CLIENT_SECRET` secret on GitHub (see [Secrets](#secrets)). It
      lets the Yearly server keep you signed in; without it, each sign-in lasts an hour.
   5. Under **Audience**, publish the app. While it's in **Testing**, Google ends sign-ins after 7 days.
2. In `src/app/app.config.ts`, set `googleClientId` to your client ID.
3. Set up [deploying from GitHub](#deploying).

## Deploying

Every push to `main` deploys by itself, through GitHub Actions ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).
Two jobs run side by side:

- **App:** runs the tests, works out the new version, builds the app, deploys it to Firebase Hosting, and tags the
  commit with the version.
- **Server:** copies the [Yearly server](#the-yearly-server-optional) to your VPS over SSH and installs or updates it.
  It's skipped while the `VPS_HOST` secret isn't set.

Pushes that only change documentation (`*.md`, `docs/`) don't deploy. To deploy by hand, open
**Actions → Deploy → Run workflow** on GitHub.

### Secrets

Set them on GitHub in the repository's **Settings → Secrets and variables → Actions → New repository secret**. Secrets
stay out of the repository and are hidden in the public logs.

| Secret | Needed for | Value |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_YEARLY_2024` | The app | Made for you by `npx firebase-tools init hosting:github` (see below) |
| `SERVER_URL` | The server's features in the app, the server, and the address search engines list (without it, the `web.app` one) | `https://api.` + your app's domain, such as `https://api.yearly.your-domain.com` with your real domain |
| `VPS_HOST` | The server | The VPS's IP address, such as `203.0.113.10` |
| `VPS_USER` | The server | The user GitHub logs in as: `root`, or a user allowed to run `sudo` without a password. Defaults to `root` |
| `VPS_SSH_KEY` | The server | The private SSH key GitHub logs in with (see below) |
| `VPS_HOST_KEY` | The server (recommended) | The VPS's own public key, so GitHub knows it's talking to your VPS and not an impostor (see step 3.6 below). Without it, each deploy trusts whatever key answers |
| `LETSENCRYPT_EMAIL` | The server's first deploy | Your email address, for the free HTTPS certificate. Setting it means you accept the [Let's Encrypt terms](https://letsencrypt.org/repository/) |
| `GOOGLE_CLIENT_SECRET` | Staying signed in | The OAuth client's secret, from Google Auth Platform → Clients (see [setup](#set-up-your-own-copy)) |
| `SATELLITE_KEY` | The map's satellite look | An ArcGIS API key (see [below](#satellite-photos)) |
| `SATELLITE_KEY_EXPIRES` | The map's satellite look | The day that key expires, such as `2027-12-23` |

Without the server secrets, the app still deploys, with the features that need the server switched off.

### Satellite photos

Optional. Esri's photos are free up to 2 million map tiles a month. Don't add a payment method to the account: without
one, the photos stop at the limit instead of costing anything.

1. Create a free [ArcGIS Location Platform](https://location.arcgis.com/) account.
2. Under **Content → My content → New item → Developer credentials → API key credentials**, make a key with only the
   privilege **Location services → Basemaps → Static basemap tiles**, your app's address as its referrer (the key can be
   seen in the app, so this limits where it works), and the latest expiry date it allows, a year.
3. Set the two secrets above, then deploy.

From the day the key expires, the app leaves Satellite out. To renew it, generate the second key of the same credentials
while the first still works, change both secrets, and run **Actions → Deploy → Run workflow**.

### One-time setup

1. **Let GitHub deploy to Firebase:** run `npx firebase-tools init hosting:github` and pick this repository. It creates
   a service account and saves its key as `FIREBASE_SERVICE_ACCOUNT_YEARLY_2024`. Answer **No** to both questions
   about setting up workflows: the repository already has its own. (For your own Firebase project, change `projectId`
   and the secret's name in `deploy.yml`, the Firebase addresses in its server job, and the project in `.firebaserc`.)
2. **DNS for the server:** next to your Firebase records, add an `A` record named `api.yearly` (that is, `api.` + your
   app's domain) with the VPS's IP address, and an `AAAA` record if it has IPv6. On Cloudflare, make it DNS only.
3. **Let GitHub log in to the VPS** with a user and key just for deploying. Below, `203.0.113.10` stands for your
   VPS's IP address, and you log in to the VPS as you normally do (here `root`).
   1. **Make the key** on your computer (PowerShell or a terminal). When it asks for a passphrase, press Enter twice:
      GitHub has to use the key without one.

      ```sh
      ssh-keygen -t ed25519 -C "yearly deploy" -f yearly-deploy
      ```

      This makes `yearly-deploy` (the private half) and `yearly-deploy.pub` (the public half).
   2. **Make the user** on the VPS. It has no password, so it can only log in with the key, and may use `sudo`
      without one, which the install needs:

      ```sh
      adduser --disabled-password --gecos "" yearly-deploy
      echo 'yearly-deploy ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/yearly-deploy
      chmod 440 /etc/sudoers.d/yearly-deploy && visudo -c
      ```

   3. **Give the user the public half**, from your computer:

      ```sh
      cat yearly-deploy.pub | ssh root@203.0.113.10 "install -d -m 700 -o yearly-deploy -g yearly-deploy /home/yearly-deploy/.ssh && cat >> /home/yearly-deploy/.ssh/authorized_keys && chown yearly-deploy: /home/yearly-deploy/.ssh/authorized_keys && chmod 600 /home/yearly-deploy/.ssh/authorized_keys"
      ```

   4. **Check it:** `ssh -i yearly-deploy yearly-deploy@203.0.113.10 "sudo -n true && echo ready"` prints `ready`.
   5. **Secrets:** set `VPS_USER` to `yearly-deploy`, and paste the whole of `yearly-deploy` (the private half,
      including its `BEGIN` and `END` lines) into `VPS_SSH_KEY`. Then delete both key files from your computer.
   6. **Pin the VPS's own key** in `VPS_HOST_KEY`, so a deploy never sends the Google client secret to a machine
      posing as your VPS. Ask the VPS, the API server at `api.` + your app's domain, not the app's domain itself:
      that one is Firebase Hosting, which doesn't answer SSH, so `ssh-keyscan` prints nothing for it.

      ```sh
      ssh-keyscan -t ed25519 api.yearly.your-domain.com
      ```

      It prints one line: `api.yearly.your-domain.com ssh-ed25519 AAAA…`. If it prints nothing, the VPS isn't
      reachable on port 22 from where you are (add `-v` to see why). Then check that the key really is your VPS's.
      The VPS shows a fingerprint (`SHA256:…`), not the key itself, so turn the key into one too before comparing:

      ```sh
      ssh-keyscan -t ed25519 api.yearly.your-domain.com | ssh-keygen -lf -   # on your computer
      ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub                       # on the VPS, over your usual login
      ```

      Both print the same `SHA256:…` when it's genuine.

      For the secret, the line must start with the address in `VPS_HOST`. List both the IP and the name, separated by
      a comma, and it works whichever `VPS_HOST` holds:

      ```
      203.0.113.10,api.yearly.your-domain.com ssh-ed25519 AAAA…
      ```

      If you ever rebuild or replace the VPS, its key changes, and deploys stop with "Host key verification failed"
      until you redo this step.

   Since the install needs root, this user can do anything root can. Its advantage over logging in as `root` is that
   you can remove it, or its key, without touching your own login. To use `root` instead, skip step 2, give the key
   to `root` in step 3 (`ssh-copy-id -i yearly-deploy.pub root@203.0.113.10` on Mac or Linux), and leave `VPS_USER` empty.
4. **The other secrets** from the table, then run **Actions → Deploy → Run workflow**.

### What the first deploy does

The app job deploys the app as usual. The server job, once `dig +short api.yearly.your-domain.com` shows the VPS:

1. logs in to the VPS and copies the server there;
2. installs what's missing: Apache, Node.js and certbot (on Debian 12 or Ubuntu 24.04, whose Node.js is new enough);
3. runs the server as the `yearly` service, and adds the Apache site `api.yearly.your-domain.com` that passes requests to it;
4. gets the free HTTPS certificate, which certbot then renews by itself, and makes plain HTTP redirect to HTTPS;
5. checks that `https://api.yearly.your-domain.com` answers.

So there's nothing to set up in Apache by hand. Port 80 must be reachable for the certificate (and 443 for HTTPS). If
DNS isn't ready yet, the job fails with a message saying so; the next deploy tries again. Later deploys only update the
server.

### Versions

Each deploy gets the next version from the commits since the last release tag, read from their gitmoji: 💥 (or
`BREAKING`) is a major change, ✨ or 🎉 a new feature (minor), anything else a fix (patch). For example, after `1.4.0`,
a push with a ✨ commit is released as `1.5.0`. The tag is pushed to GitHub, and Settings shows the version. A copy
built on your computer shows `0.0.0-dev`. The `version` in `package.json` is only the starting point before the first
tag.

While Yearly is on screen, it looks for a new version every 2 minutes, and whenever you come back to it. Once one is
downloaded, a card offers to reload. After **Later**, the new version is used the next time Yearly opens.

### Deploying from your computer

Only if GitHub can't, since the build needs the version and server address:

```sh
npx ng build --define "YEARLY_VERSION='1.4.0'" --define "YEARLY_SERVER_URL='https://api.yearly.your-domain.com'"
npx firebase-tools deploy --only hosting
```

For the server, see [server/README.md](server/README.md).

## The Yearly server (optional)

Notifications and football-data.org need a small server: one Node file with no dependencies, which runs on your own
VPS behind Apache. What it keeps: [server/README.md](server/README.md#what-it-keeps).

The server always lives at `api.` followed by the app's own domain: for an app at `https://yearly.your-domain.com`,
it's `https://api.yearly.your-domain.com`. The app stays on Firebase, and only the new name points at the VPS (Firebase
Hosting can't forward requests to another server).

> **`yearly.your-domain.com` stands for your app's real domain.** Replace it everywhere. The install script refuses
> the example address, and the app ignores a server address that still contains it.

GitHub installs and updates it with every deploy once its [secrets](#secrets) are set. To install it by hand instead,
and for checking, uninstalling and what it stores, see [server/README.md](server/README.md).

The calendar works without it. While the server can't be reached, the app says so and turns off what needs it:
notifications, football matches in crowd alerts, and staying signed in. Google sign-ins then last an hour, and renewing one
is a short trip to Google's page. Everything comes back by itself once the server answers: the app checks when it opens,
when you return to it, and every minute during an outage. After you hide the notice, the warning icon in the header (in the
More menu on small phones) brings it back.

## Development

```sh
npm start                                         # http://localhost:4200
npx ng test --watch=false                         # Vitest, in Node (jsdom); no browser needed
node --test server/yearly-server.test.mjs
npx ng build
```

- [AGENTS.md](AGENTS.md) says which components and styles to use, and what to keep to, for AI agents and people alike.
- Set `mockData` to `true` in `src/app/app.config.ts` to try the app with a sample year and no Google sign-in.
  Remember to set it back.
- `node docs/screenshots/take.mjs` retakes the README screenshots from that sample year, in headless Chrome. It
  switches `mockData` on only for its own build. Its countdowns and days are in mid-December, so take them in December.
  `node docs/screenshots/take.mjs guide` retakes the images of the `/about` page ([public/about.html](public/about.html))
  instead, at any time of year, and `node docs/screenshots/take.mjs listing` the Google Workspace Marketplace and GitHub
  images ([docs/listing](docs/listing/README.md)).
- On `localhost`, the app looks for the Yearly server at `http://localhost:8787`. Start it with
  `$env:ALLOWED_ORIGINS = 'http://localhost:4200'; node server/yearly-server.mjs` (PowerShell).
- The service worker, and so notifications, only runs in the production configuration. To try notifications locally,
  run the app with `npx ng serve --configuration production` (still on port 4200). Reload the page twice after a
  change: the service worker serves the previous version first.
- [extension](extension/README.md) is a Chrome extension, not published yet: add an event from any page, and see a countdown
  on the toolbar. `npm run extension` builds it.
- Versions and deploys are automatic: see [Deploying](#deploying).
