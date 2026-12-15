# Yearly: security report (2026-12-15)

Scope: `server/yearly-server.mjs`, `server/install.sh`, GitHub workflows, the Angular frontend (`src/`), dependencies and git history.
The server was attacked in a sandbox: a copy of it in a scratch folder, with a throwaway data folder, listening only on 127.0.0.1, and with Google's token endpoint and the push sender mocked. The real VPS, its data and the repository were not touched.

> Don't commit this file while the High items are open: the repository is public, and this file explains how to take the server down.

## Status: all fixed in the working tree (not committed or deployed yet)

| # | Fix | Checked by |
|---|-----|-----------|
| 1 | `readBody` only throws status codes; a last-resort catch answers 500 instead of exiting; systemd never stops restarting | sandbox: both abort attacks, server keeps answering; new test |
| 2 | `install.sh` adds `CustomLog /dev/null common` to both the HTTP and HTTPS vhosts, including ones already installed | the edit run twice on sample vhosts in WSL: one line added, safe to repeat |
| 3, 4 | At most 20 new devices or sessions per network per day (IPv6: per /64); a full table drops its least recently used entry instead of refusing | sandbox: one network is stopped after 20; an attacker on 1000 networks no longer locks out a real user; new test |
| 5 | Angular 19.1.4 → 22.3.3, TypeScript 6.0 | `npm audit --omit=dev`: 0 vulnerabilities; 114 unit tests pass; production build |
| 6, 8 | CSP and security headers in `firebase.json`; the deploy fills in the server address; critical-CSS inlining off, so there are no inline scripts | browser, sample-data build served with those headers: calendar, map (all styles), routes, settings and privacy page, with no CSP violations; a remote tracking image is blocked |
| 7 | Server listens on 127.0.0.1 only | code |
| 9 | `@angular/fire` removed, `moment` 2.31 | `npm audit` |
| 10 | Link filter refuses `/\` | sandbox and test |
| 11 | Actions pinned by commit SHA, `contents: write` only for the deploy job, optional `VPS_HOST_KEY` secret pins the VPS key | YAML parses |
| 12 | Privacy policy wording corrected, date updated | — |
| 13 | Rate limit counts IPv6 per /64 | test |

Still to do by hand: add the `VPS_HOST_KEY` secret. After the first deploy, delete the old Apache logs on the VPS that hold API keys (`/var/log/apache2/other_vhosts_access.log*`). The dev-only advisories are gone too: the build now uses `@angular/build` (no webpack, terser or proxy middleware), and the tests run on Vitest instead of the deprecated Karma, so `npm audit` reports 0 vulnerabilities overall.

## Summary

| # | Severity | Finding | Proven in sandbox |
|---|----------|---------|-------------------|
| 1 | **High** | One unauthenticated request crashes the server | ✅ yes, on `/push/devices/*` and `/auth/token` |
| 2 | **High** | Apache logs every visitor IP and the Ticketmaster API keys, which contradicts the privacy policy | from the code and config (Apache logs by default on Debian/Ubuntu) |
| 3 | **Medium** | Anyone can use up all 1000 sign-in slots, after which no new user can sign in | ✅ yes (Google mocked) |
| 4 | **Medium** | Anyone can use up all 1000 notification slots, which blocks notifications for 60 days | ✅ yes, 1000 fake devices in 2 s |
| 5 | **Medium** | Angular 19.1.4 is end-of-life and has 8 high XSS advisories | `npm audit` |
| 6 | **Medium** | No CSP or other security headers on the site, while the 180-day session secret sits in `localStorage` | from the config |
| 7 | **Medium** | The Node server listens on every network interface, not only on localhost | from the code |
| 8 | Low | Calendar invites can include remote images (tracking pixels) | ✅ renderer passes `<img>` through |
| 9 | Low | Unused `@angular/fire` pulls in 2 critical and several high advisories | `npm audit` |
| 10 | Low | The notification link filter lets `/\evil.com` through, which opens evil.com | ✅ yes (only the device owner can set it) |
| 11 | Low | CI: actions pinned by tag, `contents: write` for every job, SSH host key trusted on first use | from the config |
| 12 | Low | Some privacy policy wording is inaccurate | from the text |
| 13 | Info | Rate limit is per IP, so IPv6 address rotation gets round it; the Origin check is not authentication | ✅ yes |

---

## 1. High: one request crashes the server

**What:** `readBody` re-throws network errors. When a client disconnects halfway through sending a body, the `Error` reaches `end(res, status)`, and `res.writeHead(Error)` throws `ERR_HTTP_INVALID_STATUS_CODE` inside an async handler. That is an unhandled rejection, and Node exits.

```
RangeError [ERR_HTTP_INVALID_STATUS_CODE]: Invalid status code: Error: aborted
    at end (yearly-server.mjs:327)   at push (yearly-server.mjs:347)
```

**Attack:** send `PUT /push/devices/<any 16 chars>` (or `POST /auth/token`) with `Content-Length: 5000`, send a few bytes, close the socket. No account and no token needed, just a spoofed `Origin` header.

**Impact:** systemd restarts the server (`Restart=on-failure`), but its default start limit is 5 restarts in 10 s. A slow loop of these requests therefore keeps the server down until someone restarts it by hand. While it's down, every user's sign-in expires within the hour and notifications stop. Apache probably passes the client's abort on to the backend, but I didn't verify that.

**Fix** (`yearly-server.mjs`, both `catch (status)` blocks at lines 346 and 394):
```js
} catch (status) {
  return end(res, typeof status === 'number' ? status : 400);
}
```
Optionally also add a last-resort `process.on('unhandledRejection', console.error)`, and `StartLimitIntervalSec=0` in the unit file.

## 2. High: Apache access logs vs. the privacy policy

**What:** the policy says the server's IP addresses are "not written to disk or logged", and that forwarded requests including keys pass through "without storing or logging them". The Node process does keep that promise. But `install.sh` puts Apache in front with no `CustomLog`, so Debian/Ubuntu's default `other_vhosts_access.log` records every request line:
- every visitor's IP address
- `GET /app.ticketmaster.com/discovery/v2/events.json?...&apikey=<user's key>`, because Ticketmaster takes its key in the query string (`live.service.ts:78`, `integrations.ts:44`)

**Impact:** a GDPR and trust problem once the app is public, and users' API keys sit in plain text on the VPS for 14 days of log rotation.

**Fix:** in the vhost template in `install.sh`, add `CustomLog /dev/null common`. A vhost with its own CustomLog doesn't inherit the server-wide one. certbot copies the :80 vhost into `yearly-api-le-ssl.conf`, so on the existing VPS edit that file too, then delete the old logs. Or run `a2disconf other-vhosts-access-log` if nothing else on the VPS needs that log.

## 3. Medium: sign-in slots can be exhausted

`MAX_SESSIONS = 1000` is shared by every user. Once it's full, `/auth/token` answers 507. The app only falls back to an hour-long sign-in on a **503**, so on a 507 new users **can't sign in at all**. Unused sessions expire only after 180 days.

**Attack:** each slot needs one real Google sign-in code for this app's client. Anyone can get those by signing in to Yearly with their own throwaway Google account, so it's scriptable. In the sandbox (Google mocked), 1000 sign-ins filled the table and the next real user got 507.

**Fix (smallest):** when the table is full, drop the least recently used session instead of refusing (`usedAt` is already stored). Also have the client treat 507 like 503.

## 4. Medium: notification slots can be exhausted

`MAX_DEVICES = 1000`, and a device can be registered with no sign-in, using random bytes as the "keys": `validSubscription` checks only their lengths. Fake devices last 60 days. In the sandbox, 1000 fake devices took 2 s from rotating IPv6 addresses. From a single IPv4 address it takes about 17 minutes. After that, every new user who turns notifications on gets 507.

**Fix:** require a valid `/auth` session to register a new device (the server already has the sessions), or drop the oldest device when the table is full. Also cap new devices per IP (by /64 for IPv6).

## 5. Medium: outdated Angular

Angular 19.1.4: `npm audit` lists 8 high advisories (sanitizer bypasses and XSS). Most need a template the attacker controls, which Yearly doesn't have, so I found none that is directly exploitable here. But Angular 19 is past its end of support, and the app renders HTML from calendar invites (item 8) that relies entirely on Angular's sanitizer. Upgrade to a supported major before launch.

## 6. Medium: no CSP or other security headers

`firebase.json` sets only `Cache-Control`. The session secret (which gives 180 days of calendar access), the access token and users' API keys all live in `localStorage`, so any script injection reads them all. Add headers on `**`:
- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; connect-src 'self' https://*.googleapis.com https://api.<domain> <each API the app calls>; img-src 'self' data: https:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'`. maplibre needs `blob:` for its workers. Build the list from the app's real requests and test before deploying.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` with only geolocation enabled if the app uses it.

## 7. Medium: the server listens on every interface

`server.listen(PORT)` binds `0.0.0.0`/`::`, and `install.sh` sets no firewall. Unless the VPS blocks it, `http://<vps-ip>:8787` is reachable directly, in plain HTTP, without going through Apache. The rate limiter still counts real IPs there, so this is exposure, not a bypass. **Fix:** `server.listen(PORT, '127.0.0.1', …)`.

## 8. Low: remote images in invite descriptions

Anyone can send the user a calendar invite. When a description contains any known tag, `descriptionHtml` passes the HTML through untouched, and Angular's sanitizer removes scripts, `on*` handlers and `javascript:` links. I tried 8 payloads and none survived in a way that could run code; that is based on Angular's sanitizer rules, and I didn't render them in a browser. `<img src="https://tracker/…">` is kept, though, so opening an event can tell the sender when it was opened and from which IP. **Fix:** remove `<img>` from descriptions, or load images only after a tap.

## 9. Low: unused dependency with critical advisories

`@angular/fire` (and through it `firebase`, `protobufjs` (critical), `websocket-driver` (critical) and `@grpc/grpc-js`) isn't imported anywhere in `src/`. Nothing from it ends up in the bundle, but it makes every audit noisy. `npm uninstall @angular/fire`. `moment` has one moderate advisory.

## 10. Low: notification link filter

`cleanAlerts` accepts `/\evil.com`, and browsers resolve that to `https://evil.com/`. Only the device's owner can set its alerts, so nobody can use it against someone else today. One-character fix: `/^\/(?![\/\\])/`.

## 11. Low: CI

- `actions/*@v4` and `FirebaseExtended/action-hosting-deploy@v0` are pinned by tag. If either is taken over, it receives the Firebase service account. Pin them by commit SHA.
- `permissions: contents: write` applies to the `server` job too, which also holds the SSH key. Set permissions per job.
- `ssh-keyscan` trusts the host key on first sight; this is already marked as a `shortcut:` comment. Put the key in a secret.

## 12. Low: privacy policy wording

- "Notifications are end-to-end encrypted": the server stores event titles in plain text (`devices.json`) for up to 8 days. Only the leg from the server to the device is encrypted. Say that instead.
- "Your calendars and events … The Service Provider's server never stores them": notifications store event titles. Add an exception.

## 13. Info

- The `Origin` check isn't authentication: `curl` can send any Origin. Anyone can use the pass-through to the two allowed APIs with their own keys, at 60 requests per minute per IP. That's acceptable.
- The rate limit is per IP address. An IPv6 attacker has 2^64 addresses, so key the limit by /64.

---

## What held up

- **SSRF:** 11 path tricks (`@`, `\`, `%2f`, ports, absolute URLs, CRLF, case changes) all stayed pinned to the two allowed hosts or returned 404.
- **Push endpoints:** limited to the real push services; lookalike hosts are rejected.
- **Device takeover:** PUT or DELETE with the wrong token gets 403, and the token comparison is timing-safe.
- **Sessions:** a random session gets 401. Refresh tokens are encrypted with a key that only the device has. OAuth uses `state` and PKCE, `redirectUri` is pinned to the request's origin, and the code is removed from the address bar.
- **Input handling:** over 64 KB gets 413, broken JSON gets 400, and `__proto__` doesn't pollute anything.
- **Rate limit:** 60 per minute, then 429. A spoofed `X-Forwarded-For` is ignored, because the server reads the last entry, which Apache adds.
- **Secrets:** `server/google.env` is gitignored and was never committed. A scan of the whole git history found no client secrets, private keys or tokens.
- **systemd unit:** `DynamicUser=yes` with `StateDirectory` keeps the process unprivileged, and data files are mode 600.

## Not covered

- The live VPS (Apache/TLS config, firewall, SSH, OS patches) was not scanned: only the repository and a sandboxed copy of the server were. Run `nmap` against your own VPS and check the SSL Labs result once it's public.
- Google Cloud OAuth client settings (authorized redirect URIs, consent screen verification) and Firebase project IAM.
- The XSS payloads were checked against `descriptionHtml` and Angular's sanitizer rules, not rendered in a browser.
