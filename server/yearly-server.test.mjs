import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanAlerts, createServer, encrypt, network, openToken, sealToken, upstreamUrl, validSubscription, vapidAuthorization } from './yearly-server.mjs';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-'));
const ORIGIN = 'http://localhost:4200';

/** A server on a free port, with a fake clock and a sender that records instead of posting */
async function start({ google = { clientId: 'id', clientSecret: 'secret' } } = {}) {
  const sent = [];
  const googleCalls = [];
  const clock = { now: Date.UTC(2026, 10, 25, 9) };
  const dataDir = tempDir();
  const app = createServer({
    dataDir,
    origins: [ORIGIN],
    now: () => clock.now,
    send: async (subscription, payload) => {
      sent.push({ endpoint: subscription.endpoint, payload });
      return subscription.endpoint.endsWith('gone') ? 410 : 201;
    },
    google,
    // A fake Google: codes "good" and "noRefresh" succeed, refresh token "revoked" is refused
    googleRequest: async (url, params) => {
      googleCalls.push({ url, params });
      if (url.endsWith('/revoke')) return { status: 200, body: {} };
      if (params.grant_type === 'authorization_code') {
        if (params.code === 'good') return { status: 200, body: { access_token: 'a1', expires_in: 3599, refresh_token: 'refresh-token-r1' } };
        if (params.code === 'noRefresh') return { status: 200, body: { access_token: 'a1', expires_in: 3599 } };
        return { status: 400, body: { error: 'invalid_grant' } };
      }
      if (params.refresh_token === 'revoked') return { status: 400, body: { error: 'invalid_grant' } };
      return { status: 200, body: { access_token: 'a2', expires_in: 3599 } };
    },
  });
  await new Promise((resolve) => app.server.listen(0, resolve));
  const base = `http://localhost:${app.server.address().port}`;
  const call = (method, url, { token, body, origin = ORIGIN, headers = {} } = {}) =>
    fetch(base + url, {
      method,
      headers: { Origin: origin, ...headers, ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  /** Signs in like the app does; the header a new device needs */
  const signIn = async () => {
    const response = await call('POST', '/auth/token', { body: { code: 'good', redirectUri: `${ORIGIN}/`, codeVerifier: VERIFIER } });
    return { 'X-Yearly-Session': (await response.json()).session };
  };
  return { app, dataDir, sent, googleCalls, clock, call, signIn, close: () => app.server.close() };
}

const VERIFIER = 'v'.repeat(43);

const subscription = (endpoint = 'https://fcm.googleapis.com/fcm/send/abc') => ({
  endpoint,
  keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
});

test('only allow-listed hosts are forwarded', () => {
  assert.equal(upstreamUrl('/api.football-data.org/v4/matches?dateFrom=2026-11-28'), 'https://api.football-data.org/v4/matches?dateFrom=2026-11-28');
  assert.equal(upstreamUrl('/evil.example.com/steal'), null);
  assert.equal(upstreamUrl('/'), null);
});

test('rejects other origins and methods, answers preflight', async () => {
  const { call, close } = await start();
  try {
    assert.equal((await call('GET', '/api.football-data.org/v4/matches', { origin: 'https://evil.example' })).status, 403);
    assert.equal((await call('POST', '/api.football-data.org/v4/matches')).status, 405);
    const preflight = await call('OPTIONS', '/push/devices/x');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(preflight.headers.get('access-control-allow-methods'), /PUT/);
    assert.equal((await call('GET', '/evil.example.com/x')).status, 404);
  } finally {
    close();
  }
});

test('encrypts exactly like the example in RFC 8291', () => {
  const header =
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const ciphertext = '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ';
  const message = encrypt('When I grow up, I want to be a watermelon', subscription().keys, {
    asPrivate: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'),
    salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
  });
  assert.deepEqual(message, Buffer.concat([Buffer.from(header, 'base64url'), Buffer.from(ciphertext, 'base64url')]));
});

test('signs a VAPID token the push service can check', () => {
  const app = createServer({ dataDir: tempDir(), origins: [ORIGIN] });
  app.server.close();
  const auth = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', app.vapid, 'https://yearly.example', Date.UTC(2026, 0, 1));
  const [, token, key] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  const [header, claims, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), { aud: 'https://fcm.googleapis.com', exp: 1767225600 + 12 * 3600, sub: 'https://yearly.example' });
  const raw = Buffer.from(key, 'base64url');
  const publicKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') },
    format: 'jwk',
  });
  assert.ok(crypto.verify('sha256', Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
});

test('accepts only real push services and sane alerts', () => {
  assert.ok(validSubscription(subscription()));
  assert.ok(validSubscription(subscription('https://web.push.apple.com/abc')));
  assert.ok(!validSubscription(subscription('https://evil.example/fcm')));
  assert.ok(!validSubscription(subscription('http://fcm.googleapis.com/x')));
  assert.ok(!validSubscription(subscription('https://fcm.googleapis.com:8443/x')));
  assert.ok(!validSubscription(subscription('https://evil.example@fcm.googleapis.com/x')));
  assert.ok(!validSubscription({ ...subscription(), keys: { p256dh: 'short', auth: 'x' } }));

  const now = Date.UTC(2026, 10, 25, 9);
  const alerts = cleanAlerts(
    [
      { id: 'b', at: now + 2 * 3600_000, title: 'Later', body: 'x', url: '//evil.example' },
      { id: 'a', at: now + 3600_000, title: 'Soon', body: 'x', url: '/home' },
      { id: 'c', at: now + 3 * 3600_000, title: 'Sneaky', body: 'x', url: '/\\evil.example' },
      { id: 'past', at: now - 1, title: 'Past', body: 'x' },
      { id: 'far', at: now + 30 * 86_400_000, title: 'Far', body: 'x' },
    ],
    now
  );
  assert.deepEqual(alerts.map((a) => [a.id, a.url]), [['a', '/home'], ['b', '/home'], ['c', '/home']]);
  assert.equal(cleanAlerts([{ id: 1 }], now), null);
  assert.equal(cleanAlerts('nope', now), null);
});

test('stores a device, sends its alerts when due, and guards it with its token', async () => {
  const { app, sent, clock, call, signIn, close } = await start();
  const id = 'device-1234567890ab';
  const token = 'secret-token-1234567890';
  try {
    assert.equal((await call('GET', '/push/key')).status, 200);
    const at = clock.now + 30 * 60_000;
    const body = { subscription: subscription(), alerts: [{ id: 'leave:1', at, title: 'Leave by 18:10', body: 'Theatre', url: '/home' }] };
    assert.equal((await call('PUT', `/push/devices/${id}`, { token, body, headers: await signIn() })).status, 204);
    assert.equal((await call('PUT', `/push/devices/${id}`, { token: 'another-token-1234567890', body })).status, 403);
    assert.equal((await call('PUT', `/push/devices/${id}`, { body })).status, 401);

    await app.tick();
    assert.equal(sent.length, 0);
    clock.now = at;
    await app.tick();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].payload.notification.title, 'Leave by 18:10');
    assert.equal(app.devices()[id].alerts.length, 0);

    assert.equal((await call('POST', `/push/devices/${id}/test`, { token })).status, 204);
    assert.equal(sent[1].payload.notification.tag, 'yearly-test');
    assert.equal((await call('DELETE', `/push/devices/${id}`, { token })).status, 204);
    assert.equal(app.devices()[id], undefined);
  } finally {
    close();
  }
});

test('forgets a device its push service no longer knows', async () => {
  const { app, clock, call, signIn, close } = await start();
  const id = 'device-gone-12345678';
  try {
    const body = { subscription: subscription('https://fcm.googleapis.com/fcm/send/gone'), alerts: [{ id: 'x', at: clock.now + 60_000, title: 't', body: 'b' }] };
    await call('PUT', `/push/devices/${id}`, { token: 'secret-token-1234567890', body, headers: await signIn() });
    clock.now += 60_000;
    await app.tick();
    assert.equal(app.devices()[id], undefined);
  } finally {
    close();
  }
});

test('behind Apache, each visitor gets their own rate limit', async () => {
  const { call, close } = await start();
  const key = (visitor) => call('GET', '/push/key', { headers: { 'X-Forwarded-For': visitor } });
  try {
    for (let i = 0; i < 60; i++) await key('203.0.113.1');
    assert.equal((await key('203.0.113.1')).status, 429);
    assert.equal((await key('203.0.113.2')).status, 200);
    // A whole /48 shares ten times one visitor's limit, however many /64s it spreads over
    for (let i = 0; i < 600; i++) await key(`2001:db8:1:${i % 20}::1`);
    assert.equal((await key('2001:db8:1:ffff::1')).status, 429);
    assert.equal((await key('2001:db8:2::1')).status, 200);
  } finally {
    close();
  }
});

test('refresh tokens are sealed with the session secret', () => {
  const session = crypto.randomBytes(32).toString('base64url');
  // Long enough that the random ciphertext can't contain it by chance (a 2-letter token did, about 1 run in 100)
  const token = 'refresh-token-in-the-clear';
  const sealed = sealToken(token, session);
  assert.equal(openToken(sealed, session), token);
  assert.equal(openToken(sealed, crypto.randomBytes(32).toString('base64url')), null);
  assert.ok(!sealed.includes(token));
});

test('signs in once, then hands out fresh access tokens until logged out', async () => {
  const { app, googleCalls, call, close } = await start();
  try {
    const signIn = await call('POST', '/auth/token', { body: { code: 'good', redirectUri: `${ORIGIN}/`, codeVerifier: VERIFIER } });
    assert.equal(signIn.status, 200);
    const { session, accessToken, expiresIn } = await signIn.json();
    assert.deepEqual([accessToken, expiresIn], ['a1', 3599]);
    assert.equal(googleCalls[0].params.client_secret, 'secret');
    assert.equal(googleCalls[0].params.code_verifier, VERIFIER);
    // Only the hash of the secret and the sealed token are kept
    const [[key, stored]] = Object.entries(app.sessions());
    assert.notEqual(key, session);
    // Long enough that the random sealed text can't contain it by chance, as 'r1' sometimes did
    assert.ok(!JSON.stringify(stored).includes('refresh-token-r1'));

    const refresh = await call('POST', '/auth/refresh', { token: session });
    assert.equal(refresh.status, 200);
    assert.equal((await refresh.json()).accessToken, 'a2');
    assert.equal(googleCalls[1].params.refresh_token, 'refresh-token-r1');

    assert.equal((await call('POST', '/auth/refresh', { token: 'x'.repeat(43) })).status, 401);
    assert.equal((await call('POST', '/auth/logout', { token: session })).status, 204);
    assert.equal(googleCalls[2].params.token, 'refresh-token-r1');
    assert.equal((await call('POST', '/auth/refresh', { token: session })).status, 401);
  } finally {
    close();
  }
});

test('refuses bad sign-ins and forgets sessions Google revoked', async () => {
  const { app, call, close } = await start();
  try {
    const signIn = (body) => call('POST', '/auth/token', { body: { code: 'good', redirectUri: `${ORIGIN}/`, codeVerifier: VERIFIER, ...body } });
    assert.equal((await signIn({ redirectUri: 'https://evil.example/' })).status, 400);
    assert.equal((await signIn({ codeVerifier: 'short' })).status, 400);
    assert.equal((await signIn({ code: 'wrong' })).status, 400);
    const noRefresh = await signIn({ code: 'noRefresh' });
    assert.deepEqual([noRefresh.status, await noRefresh.json()], [400, { error: 'no_refresh_token' }]);
    assert.equal((await call('POST', '/auth/token', { origin: 'https://evil.example', body: {} })).status, 403);

    const session = crypto.randomBytes(32).toString('base64url');
    const key = crypto.createHash('sha256').update(session).digest('hex');
    app.sessions()[key] = { sealed: sealToken('revoked', session), usedAt: Date.now() };
    assert.equal((await call('POST', '/auth/refresh', { token: session })).status, 401);
    assert.equal(app.sessions()[key], undefined);
  } finally {
    close();
  }
});

test('sign-in answers 503 without the client secret', async () => {
  const { call, close } = await start({ google: {} });
  try {
    const response = await call('POST', '/auth/token', { body: {} });
    assert.deepEqual([response.status, await response.json()], [503, { error: 'not_configured' }]);
  } finally {
    close();
  }
});

test('unused sessions expire', async () => {
  const { app, clock, close } = await start();
  try {
    app.sessions().old = { sealed: '', usedAt: clock.now - 181 * 24 * 3600 * 1000 };
    app.sessions().recent = { sealed: '', usedAt: clock.now - 24 * 3600 * 1000 };
    await app.tick();
    assert.deepEqual(Object.keys(app.sessions()), ['recent']);
  } finally {
    close();
  }
});

test('a client hanging up mid-request does not stop the server', async () => {
  const { app, call, close } = await start();
  try {
    for (const [method, url] of [['PUT', '/push/devices/device-1234567890ab'], ['POST', '/auth/token']]) {
      const socket = net.connect(app.server.address().port, 'localhost');
      socket.write(`${method} ${url} HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nAuthorization: Bearer secret-token-1234567890\r\nContent-Length: 5000\r\n\r\n{"a":`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      socket.destroy();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal((await call('GET', '/push/key')).status, 200);
  } finally {
    close();
  }
});

test('IPv6 visitors count per /64, or per /48 for the wider limit', () => {
  assert.equal(network('203.0.113.7'), '203.0.113.7');
  assert.equal(network('::ffff:203.0.113.7'), '::ffff:203.0.113.7');
  assert.equal(network('2001:db8:0:1::5'), '2001:db8:0:1::/64');
  assert.equal(network('2001:db8:0:1:ffff:1:2:3'), '2001:db8:0:1::/64');
  assert.equal(network('::1'), '0:0:0:0::/64');
  assert.equal(network('2001:db8:0:1::5', 48), '2001:db8:0::/48');
  assert.equal(network('203.0.113.7', 48), '203.0.113.7');
});

const device = (i) => `/push/devices/device-${String(i).padStart(12, '0')}`;
const PUT = { token: 'secret-token-1234567890', body: { subscription: subscription(), alerts: [] } };

test('a new device needs a sign-in, and a sign-in keeps one device', async () => {
  const { app, call, signIn, close } = await start();
  try {
    assert.equal((await call('PUT', device(1), PUT)).status, 401);
    assert.equal((await call('PUT', device(1), { ...PUT, headers: { 'X-Yearly-Session': 'x'.repeat(43) } })).status, 401);
    const session = await signIn();
    assert.equal((await call('PUT', device(1), { ...PUT, headers: session })).status, 204);
    // Known now: later updates need only the device's own token
    assert.equal((await call('PUT', device(1), PUT)).status, 204);
    assert.equal((await call('PUT', device(2), { ...PUT, headers: session })).status, 204);
    assert.deepEqual(Object.keys(app.devices()), ['device-000000000002']);
  } finally {
    close();
  }
});

test('without sign-ins set up, one network cannot fill the device table, and a full table makes room', async () => {
  const { app, call, close } = await start({ google: {} });
  const add = (i, visitor) => call('PUT', device(i), { ...PUT, headers: { 'X-Forwarded-For': visitor } });
  try {
    for (let i = 0; i < 20; i++) assert.equal((await add(i, '203.0.113.1')).status, 204);
    assert.equal((await add(20, '203.0.113.1')).status, 429);
    // The same /64 counts as one visitor
    for (let i = 0; i < 20; i++) await add(100 + i, `2001:db8::${i}`);
    assert.equal((await add(200, '2001:db8::ffff')).status, 429);

    for (let i = 1000; Object.keys(app.devices()).length < 5000; i++) app.devices()[`filler-${i}`] = { updatedAt: Date.now() + i, alerts: [] };
    assert.equal((await add(300, '203.0.113.2')).status, 204);
    assert.equal(Object.keys(app.devices()).length, 5000);
    assert.equal(app.devices()['device-000000000000'], undefined);
  } finally {
    close();
  }
});

test('a full sessions table makes room', async () => {
  const { app, signIn, close } = await start();
  try {
    for (let i = 0; i < 50_000; i++) app.sessions()[`s${i}`] = { sealed: '', usedAt: Date.now() + i };
    await signIn();
    assert.equal(Object.keys(app.sessions()).length, 50_000);
    assert.equal(app.sessions().s0, undefined);
  } finally {
    close();
  }
});

test('new devices and sign-ins are saved at once, other changes on the tick', async () => {
  const { app, dataDir, clock, call, signIn, close } = await start();
  const saved = (file) => JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));
  try {
    const session = await signIn();
    assert.equal(Object.keys(saved('sessions.json')).length, 1);
    assert.equal((await call('PUT', device(1), { ...PUT, headers: session })).status, 204);
    assert.deepEqual(saved('devices.json')['device-000000000001'].alerts, []);

    const alerts = [{ id: 'a', at: clock.now + 3600_000, title: 't', body: 'b' }];
    assert.equal((await call('PUT', device(1), { ...PUT, body: { ...PUT.body, alerts } })).status, 204);
    assert.deepEqual(saved('devices.json')['device-000000000001'].alerts, []);
    await app.tick();
    assert.equal(saved('devices.json')['device-000000000001'].alerts.length, 1);

    assert.equal((await call('DELETE', device(1), { token: PUT.token })).status, 204);
    app.flush();
    assert.deepEqual(saved('devices.json'), {});
  } finally {
    close();
  }
});

test("ids named like Object.prototype's members are ordinary ids", async () => {
  const { app, call, signIn, close } = await start();
  try {
    for (const id of ['__defineGetter__', 'propertyIsEnumerable']) {
      assert.equal((await call('PUT', `/push/devices/${id}`, PUT)).status, 401);
      assert.equal((await call('PUT', `/push/devices/${id}`, { ...PUT, headers: await signIn() })).status, 204);
      assert.equal((await call('DELETE', `/push/devices/${id}`, { token: PUT.token })).status, 204);
    }
    assert.deepEqual(Object.keys(app.devices()), []);
  } finally {
    close();
  }
});
