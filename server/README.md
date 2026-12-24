# Yearly server

One small Node file with no dependencies, for four jobs the browser can't do alone:

- **Pass-through:** a few free APIs (football-data.org, sometimes Ticketmaster) don't allow calls from a browser.
  The server forwards those requests unchanged. It stores nothing and logs no keys.
- **Notifications:** when Yearly opens on a device with notifications on, it works out the alerts for the next
  few days (leave early, weather, not enough time between events) and sends them here. The server sends each
  one as a push notification when it's due, then deletes it. It never sees API keys.
- **Staying signed in:** Google's browser sign-in lasts an hour, and renewing it needs the client secret, which can't
  live in a browser. The server keeps Google's long-lived sign-in token, encrypted with a key only the signed-in
  device has, and hands that device a fresh hour-long token when it asks. Google only sends that token with its permission
  screen, which it skips when everything was granted before (on another device, say). The sign-in then lasts an hour, and
  the app offers to stay signed in, which shows that screen once.
- **Statistics:** it counts how many devices use Yearly and, on devices that allow it, from where, on what and with which
  features, and draws them on a private [dashboard](#statistics).

It always runs at `api.` followed by the app's own domain: for an app at `https://yearly.your-domain.com`, the server is
`https://api.yearly.your-domain.com`. The app stays on Firebase; only the `api` name points at your VPS. (Firebase
Hosting can't forward requests to another server: it only forwards to Google's paid Cloud Functions or Cloud Run.)

> **`yearly.your-domain.com` stands for your app's real domain.** Replace it everywhere below. The install script
> refuses the example address, and the app ignores a server address that still contains it.

## Install

**The easy way: let GitHub do it.** Once the server [secrets](../README.md#secrets) are set, every deploy installs or
updates the server over SSH, from the first install (Apache, Node.js, HTTPS certificate included) onwards. See
[Deploying](../README.md#deploying) for the setup and what the first deploy does.

**By hand**, on a Debian 12 or Ubuntu 24.04 VPS:

1. **DNS:** where your domain's DNS is managed (the same place as the Firebase records), add an `A` record named
   `api.yearly` with the VPS's IPv4 address, and an `AAAA` record with its IPv6 address if it has one. Leave the
   Firebase records as they are. On Cloudflare, set the new record to DNS only (grey cloud).
   Wait until `dig +short api.yearly.your-domain.com` shows the VPS address.

2. **On the VPS:**

   ```sh
   git clone https://github.com/adrianoBP/yearly && cd yearly
   sudo bash server/install.sh https://yearly.your-domain.com
   ```

   Give the app's address exactly as people open it (https, no path). The script puts the server at `api.` plus that
   domain. If the app is also opened from other addresses, such as Firebase's own, add them after a comma, your own
   domain first: `https://yearly.your-domain.com,https://your-project.web.app,https://your-project.firebaseapp.com`.

   The script:
   - installs what's missing: Apache, Node.js and certbot;
   - copies the server to `/opt/yearly` and runs it as the `yearly` service on port 8787 (local only);
   - adds the Apache site `api.yearly.your-domain.com`, which passes every request to that service, and checks Apache
     accepts it before reloading;
   - gets a free Let's Encrypt certificate, which also makes HTTP redirect to HTTPS and renews by itself. Certbot asks
     for an email address and for you to accept the Let's Encrypt terms, unless `LETSENCRYPT_EMAIL` is set
     (`sudo LETSENCRYPT_EMAIL=you@… bash server/install.sh …`). Until a certificate exists, every run tries again;
   - checks that `https://api.yearly.your-domain.com` answers.

3. **App:** add `https://api.yearly.your-domain.com` as the `SERVER_URL` secret in GitHub and deploy again
   (see [Deploying](../README.md#deploying)). The address never goes in the repository.

The notification keys are made on first start. To keep users signed in, the server also needs the Google client
secret: the GitHub deploy sends it from the `GOOGLE_CLIENT_SECRET` secret. By hand, put a `google.env` file next to
`install.sh` before running it, with the lines `GOOGLE_CLIENT_ID=<the app's client ID>` and
`GOOGLE_CLIENT_SECRET=<its secret>`. The script moves it to `/etc/yearly/google.env`, readable by root only.
Without it, sign-ins last an hour.

To update by hand: `git pull && sudo bash server/install.sh https://yearly.your-domain.com`. Later runs leave the
Apache site and certificate alone and update the server and its allowed addresses.

## Check it

- `curl -H "Origin: https://yearly.your-domain.com" https://api.yearly.your-domain.com/push/key` shows the public key.
- Logs: `journalctl -u yearly`, and `/var/log/apache2/error.log` for Apache.

### Get an email when it's down

[Better Stack](https://betterstack.com/uptime) checks the app and the server, free for personal projects. Add two monitors:

| Monitor | Address | Alert when the status code isn't |
|---|---|---|
| Yearly app | `https://yearly.your-domain.com` | 200 |
| Yearly server | `https://api.yearly.your-domain.com/push/key` | 403 |

403 is the right answer: the server refuses anyone but the app, so it proves the server is running. When it isn't, Apache
answers 503. This doesn't check the Google sign-in.

For a public status page on your own domain, linked from the landing page and Settings as **Service status**:

1. In Better Stack, create a status page with both monitors, and enter `status.yearly.your-domain.com` as its custom
   domain.
2. In your domain's DNS, add a `CNAME` record from `status.yearly` to `statuspage.betteruptime.com`.
3. Check that `https://status.yearly.your-domain.com` opens. A new record and its certificate can take a while.

Running your own copy? Change the link in `landing.component.html` and `settings.component.html`.

## Statistics

The dashboard is never on the internet: it's on the VPS's own port 8788, which Apache doesn't pass on, so you reach it
through SSH. On Windows, double-click [`statistics.cmd`](statistics.cmd): it asks for the server, your username and your
password for the VPS, then opens the dashboard in your browser. Closing its window closes the way in. It remembers the
server and username in `.yearly-statistics` in your user folder, never the password.

Anywhere else, with your usual login to the VPS, run this and leave it open:

```sh
ssh -N -L 8788:localhost:8788 <user>@<your VPS>
```

Then open <http://localhost:8788>. Ctrl+C in the terminal closes the way in. Anything else running on the VPS can also read
the page, which holds only totals.

The buttons at the top choose how far back it looks: 3, 7, 10 or 14 days, or 1, 3 or 6 months (30, 90 or 180 days), today
included. **Month by month** at the bottom always shows the last 12 months.

- **Active and new devices** come from the sign-ins the server keeps anyway, so they cover every device except those that
  said no and those signed in for only an hour. They're devices, not people: a phone and a laptop count as two, and logging out and in again
  counts as new, unless the device allowed statistics (it then remembers the day it was last counted).
- **Countries, device types, features and landing page visits** need a yes to the question the app asks once on each
  device, as EU rules want, so they cover only part of the visitors. Visits and features count once a day per device.
- **Public transport lookups** ("Where to be") are counted each time, also only after a yes, so the real number is higher.
  [Transitous](https://transitous.org/api/), which answers them, asks apps to get in touch above 720 a day.
- Countries come from DB-IP's free list, which each install or update downloads again to `/opt/yearly/countries.csv`.

## Against bots and floods

- There's no password to guess: Google does the sign-in, and a made-up sign-in code or session is refused.
- Each visitor (an IPv4 address or an IPv6 /64) gets 60 requests a minute and 200 sign-ins a day. An IPv6 /48 gets 600
  requests a minute. More get a 429. Landing page visits stop counting at 20 a day per visitor.
- New notification devices and forwarded requests need a signed-in device, so bots can't fill the device list or get
  this server blocked by the free APIs.
- The tables have a maximum size, and request bodies stop at 64 KB.

This stops a script or a small bot farm. It can't stop a flood bigger than the VPS's connection or more connections than
Apache can hold: that takes your host's own DDoS protection, or a proxy such as Cloudflare in front. Don't just switch
on Cloudflare's proxy (orange cloud) for the `api.` name: its free certificate only covers one level below your domain,
not `api.yearly.your-domain.com`, and the server would see Cloudflare's addresses instead of the visitors', so everyone
would share a few rate limits.

## What it keeps

`/var/lib/yearly` holds:

- `vapid.json`: the server's notification keys. Deleting it stops notifications on every device until each opens Yearly again.
- `devices.json`: each device's push address, a hash of its secret, a hash of the sign-in that turned notifications on
  (a sign-in keeps one device, so nobody can fill the list without as many Google sign-ins), and its upcoming alerts
  (title, time, short text). Alerts are deleted once sent, and a device that hasn't opened Yearly for 60 days is forgotten.
  Changes to existing devices and sessions are written every 30 seconds and when the service stops; new ones at once.
- `sessions.json`: for each signed-in device, a hash of its session secret and Google's refresh token, encrypted with
  a key made from that secret. The server never stores the secret, so this file alone can't reach anyone's calendar.
  Logging out deletes the token without revoking it at Google, which would sign out every device and bring back Google's
  permission screen. A session unused for 180 days is forgotten.
- `stats.json`: the statistics, as totals per day and month. No IP address, user agent or device is in it.

## Uninstall

```sh
sudo a2dissite yearly-api yearly-api-le-ssl && sudo systemctl reload apache2
sudo certbot delete --cert-name api.yearly.your-domain.com
sudo systemctl disable --now yearly
sudo rm -r /etc/yearly /etc/systemd/system/yearly.service /etc/apache2/sites-available/yearly-api*.conf /opt/yearly /var/lib/private/yearly
```

## Run it on your computer

```powershell
npm run server
```

Sign-ins last an hour unless the server has the Google client ID and secret: put them once in `server/google.env`
(ignored by git), the same file `install.sh` takes:

```
GOOGLE_CLIENT_ID=<the app's client ID>
GOOGLE_CLIENT_SECRET=<its secret>
```

The statistics dashboard is then at <http://localhost:8788>.

It allows requests from `http://localhost:4200`; for another address, set `$env:ALLOWED_ORIGINS` first.

It listens on `http://localhost:8787`, where the app looks for it when opened on `localhost`, and keeps its data in
`./data` (ignored by git). Notifications also need the app's service worker, so run the app with
`npx ng serve --configuration production`.

Tests: `node --test server/yearly-server.test.mjs`.
