import { HttpService } from '../api/http.service';
import { ServerService } from '../server.service';
import { StatisticsService } from '../statistics.service';
import { UtilService } from '../util.service';
import { GoogleAuthService } from './auth.service';

const CALENDAR = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';

describe('GoogleAuthService sign-in', () => {
  const server = vi.fn();
  const util = new UtilService('1', false, 'id', `${CALENDAR} https://www.googleapis.com/auth/tasks`, 'https://api.example');
  const create = (http = {} as HttpService) => new GoogleAuthService(http, util, { query: '', counted: () => {} } as StatisticsService, new ServerService(util));
  const comeBack = async (scope: string, state = 'mine') => {
    sessionStorage.setItem('googleSignIn', JSON.stringify({ state: 'mine', verifier: 'v' }));
    history.replaceState(null, '', `/?${new URLSearchParams({ state, code: 'c', scope })}`);
    const auth = create();
    await auth.completeSignIn();
    return auth;
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    util.serverDown.set(false);
    server.mockReset().mockResolvedValue(new Response(JSON.stringify({ session: 's', accessToken: 'a', expiresIn: 3600 })));
    vi.stubGlobal('fetch', server);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  it('asks again when a calendar permission was left unticked, rather than opening an empty year', async () => {
    const auth = await comeBack('email https://www.googleapis.com/auth/calendar.readonly');
    expect(auth.isLoggedIn).toBe(false);
    expect(auth.signInError).toContain('tick the calendar boxes');
    expect(server).not.toHaveBeenCalled();
  });

  it('signs in with the calendar permissions, whatever else was left unticked', async () => {
    const auth = await comeBack(`email ${CALENDAR}`);
    expect(auth.isLoggedIn).toBe(true);
    expect(auth.signInError).toBe('');
  });

  it('asks before leaving a page in use when the server no longer has the session', async () => {
    const signIn = vi.spyOn(GoogleAuthService.prototype, 'signIn').mockRejectedValue('left for Google');
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true });
    localStorage.setItem('googleSession', 's');
    server.mockImplementation(async (url: string) => new Response('', { status: url.includes('/auth/refresh') ? 401 : 200 }));
    const auth = create();
    await expect(auth.getAccessTokenAsync()).rejects.toContain('Sign in again');
    expect([auth.needsSignIn(), auth.hourLong()]).toEqual([true, 'ask']);
    expect(signIn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    delete (navigator as any).userActivation;
  });

  describe('when Google gives no refresh token', () => {
    const anHour = () => server.mockImplementation(async () => new Response(JSON.stringify({ accessToken: 'a', expiresIn: 3600 })));
    const used = (hasBeenActive: boolean) => Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive }, configurable: true });
    afterEach(() => {
      vi.restoreAllMocks();
      delete (navigator as any).userActivation;
    });

    it('signs in for an hour and offers to stay, until a sign-in that does', async () => {
      anHour();
      const auth = await comeBack(CALENDAR);
      expect([auth.isLoggedIn, auth.hourLong(), localStorage.getItem('googleSession')]).toEqual([true, 'ask', null]);
      auth.setHourLong('later');
      expect(create().hourLong()).toBe('later');
      const again = await comeBack(CALENDAR);
      expect(again.hourLong()).toBe('later'); // Not asked again...
      again.logOut();
      expect((await comeBack(CALENDAR)).hourLong()).toBe('ask'); // ...until logging out

      server.mockImplementation(async () => new Response(JSON.stringify({ session: 's', accessToken: 'a', expiresIn: 3600 })));
      expect((await comeBack(CALENDAR)).hourLong()).toBeNull();
      expect(create().hourLong()).toBeNull();
    });

    it('keeps a sign-in that already lasts', async () => {
      localStorage.setItem('googleSession', 'old');
      anHour();
      expect((await comeBack(CALENDAR)).hourLong()).toBeNull();
      expect(localStorage.getItem('googleSession')).toBe('old');
    });

    it('never leaves a page in use once the hour is over, but renews by itself when just opened', async () => {
      const signIn = vi.spyOn(GoogleAuthService.prototype, 'signIn').mockRejectedValue('left for Google');
      localStorage.setItem('googleSignInForAnHour', 'later');
      localStorage.setItem('googleAccessToken', JSON.stringify({ token: 'old', expiryDate: new Date(0) }));
      used(true);
      const auth = create();
      await expect(auth.getAccessTokenAsync()).rejects.toContain('Sign in again');
      expect(auth.needsSignIn()).toBe(true);
      expect(signIn).not.toHaveBeenCalled();

      used(false);
      await expect(create().completeSignIn()).rejects.toBe('left for Google');
      expect(signIn).toHaveBeenCalledExactlyOnceWith(false, true);
    });
  });

  it('asks to stay signed in only when told to, and otherwise signs in for an hour without offering it again', async () => {
    const assign = vi.fn();
    const asked = async (stay: boolean) => {
      assign.mockReset();
      vi.stubGlobal('location', { origin: 'http://localhost', assign });
      void create().signIn(stay);
      await vi.waitFor(() => expect(assign).toHaveBeenCalledOnce());
      vi.unstubAllGlobals();
      vi.stubGlobal('fetch', server);
      return new URL(assign.mock.lastCall![0]).searchParams;
    };
    localStorage.setItem('googleLoginHint', 'me@example.com');
    const stay = await asked(true);
    expect(['prompt', 'response_type', 'access_type'].map((key) => stay.get(key))).toEqual(['consent', 'code', 'offline']);
    const hour = await asked(false);
    expect(['prompt', 'response_type', 'access_type'].map((key) => hour.get(key))).toEqual([null, 'token', null]);

    history.replaceState(null, '', `/#${new URLSearchParams({ state: hour.get('state')!, access_token: 't', expires_in: '3600', scope: CALENDAR })}`);
    const auth = create();
    await auth.completeSignIn();
    expect([auth.isLoggedIn, auth.hourLong(), localStorage.getItem('googleSession')]).toEqual([true, 'later', null]);
  });

  describe('as an hour-long sign-in ends', () => {
    const MINUTE = 60_000;
    const keep = (token: string, minutes: number) =>
      localStorage.setItem('googleAccessToken', JSON.stringify({ token, expiryDate: new Date(Date.now() + minutes * MINUTE) }));
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true });
      localStorage.setItem('googleSignInForAnHour', 'ask');
      keep('a', 60);
    });
    afterEach(() => {
      vi.useRealTimers();
      delete (navigator as any).userActivation;
    });
    const after = (auth: GoogleAuthService, minutes: number) => {
      vi.setSystemTime(Date.now() + minutes * MINUTE);
      auth.checkHour();
    };

    it('warns near the end, also after an earlier not now, then asks to sign in again', async () => {
      const auth = create();
      auth.notNow();
      after(auth, 50);
      expect(auth.endsAt()).toBeNull();
      after(auth, 6);
      expect(auth.endsAt()).toBe(Date.now() + 4 * MINUTE);
      auth.notNow();
      after(auth, 1);
      expect(auth.endsAt()).toBeNull();
      expect(auth.needsSignIn()).toBe(false);
      after(auth, 4);
      await vi.waitFor(() => expect(auth.needsSignIn()).toBe(true));
    });

    it('stops once another tab has signed in again, and never warns a sign-in that lasts', () => {
      const auth = create();
      after(auth, 56);
      expect(auth.endsAt()).not.toBeNull();
      keep('b', 60);
      after(auth, 0);
      expect(auth.endsAt()).toBeNull();

      localStorage.removeItem('googleSignInForAnHour');
      localStorage.setItem('googleSession', 's');
      const staying = create();
      after(staying, 58);
      expect(staying.endsAt()).toBeNull();
    });
  });

  it("renews without a screen, and says so when Google can't", async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { origin: 'http://localhost', assign });
    localStorage.setItem('googleLoginHint', 'me@example.com');
    void create().signIn(false, true);
    await vi.waitFor(() => expect(assign).toHaveBeenCalledOnce());
    const asked = new URL(assign.mock.lastCall![0]).searchParams;
    expect(['prompt', 'response_type', 'login_hint', 'scope'].map((key) => asked.get(key))).toEqual(['none', 'token', 'me@example.com', CALENDAR]);
    expect(server).not.toHaveBeenCalled();
    vi.unstubAllGlobals();

    history.replaceState(null, '', `/#${new URLSearchParams({ state: asked.get('state')!, error: 'interaction_required' })}`);
    const auth = create();
    await auth.completeSignIn();
    expect([auth.isLoggedIn, auth.signInError]).toEqual([false, 'Your sign-in ran out. Continue with Google to carry on.']);
  });

  it("ignores a sign-in this tab didn't start", async () => {
    const auth = await comeBack(CALENDAR, 'someone-elses');
    expect(auth.isLoggedIn).toBe(false);
    expect(server).not.toHaveBeenCalled();
  });

  it('renews a token Google no longer takes and asks once more, unless told not to', async () => {
    localStorage.setItem('googleSession', 's');
    localStorage.setItem('googleAccessToken', JSON.stringify({ token: 'old', expiryDate: new Date(Date.now() + 3_600_000) }));
    const request = vi.fn().mockRejectedValueOnce('Unauthorized').mockResolvedValueOnce('answer').mockRejectedValueOnce('Unauthorized');
    const auth = create({ request } as unknown as HttpService);
    expect(await auth.makeRequest('/events', 'post', { summary: 'Lunch' })).toBe('answer');
    expect(request.mock.calls).toEqual(
      ['old', 'a'].map((token) => ['post', '/events', { Authorization: `Bearer ${token}` }, { summary: 'Lunch' }])
    );
    await expect(auth.makeRequest('/events', 'get', null, false)).rejects.toBe('Unauthorized');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("doesn't go back to Google when it refuses a sign-in it has just given, or that would never end", async () => {
    const signIn = vi.spyOn(GoogleAuthService.prototype, 'signIn').mockRejectedValue('left for Google');
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: false }, configurable: true });
    // The server forgot the session, then it's down, with and without a session
    for (const answer of [async () => new Response('', { status: 401 }), () => Promise.reject(new TypeError('Failed to fetch'))]) {
      for (const session of ['s', null]) {
        util.serverDown.set(false);
        server.mockResolvedValue(new Response(JSON.stringify({ session, accessToken: 'a', expiresIn: 3600 })));
        const auth = await comeBack(CALENDAR);
        server.mockImplementation(answer);
        await expect(auth.getAccessTokenAsync()).rejects.toBe('Unauthorized');
      }
    }
    expect(signIn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    delete (navigator as any).userActivation;
  });

  describe('with the server down', () => {
    /** Leaving for Google never comes back in real life; here it ends the wait, so the test can go on */
    const leaves = (auth: GoogleAuthService) => vi.spyOn(auth, 'signIn').mockRejectedValue('left for Google');
    const used = (hasBeenActive: boolean) =>
      Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive }, configurable: true });

    beforeEach(() => {
      server.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
      localStorage.setItem('googleSession', 's');
      used(true);
    });
    afterEach(() => {
      vi.restoreAllMocks();
      delete (navigator as any).userActivation;
    });

    it('goes back to Google when the server went down during the sign-in, instead of failing', async () => {
      const signIn = vi.spyOn(GoogleAuthService.prototype, 'signIn').mockRejectedValue('left for Google');
      await comeBack(CALENDAR).catch(() => {});
      expect(signIn).toHaveBeenCalledOnce();
    });

    it('asks for a sign-in rather than leaving a page in use, and stays signed in', async () => {
      const auth = create();
      const signIn = leaves(auth);
      await expect(auth.getAccessTokenAsync()).rejects.toContain('ran out');
      expect(signIn).not.toHaveBeenCalled();
      expect(auth.needsSignIn()).toBe(true);
      expect(localStorage.getItem('googleSession')).toBe('s');
    });

    it('renews through Google by itself when just opened, only once', async () => {
      used(false);
      const auth = create();
      const signIn = leaves(auth);
      await expect(auth.getAccessTokenAsync()).rejects.toBe('left for Google');
      await expect(auth.getAccessTokenAsync()).rejects.toContain('ran out');
      expect(signIn).toHaveBeenCalledOnce();
    });

    it('goes back to the server session once the server answers', async () => {
      const auth = create();
      await auth.getAccessTokenAsync().catch(() => {});
      util.serverDown.set(false);
      server.mockResolvedValue(new Response(JSON.stringify({ accessToken: 'b', expiresIn: 3600 })));
      await auth.getAccessTokenAsync();
      expect(auth.needsSignIn()).toBe(false);
      expect(JSON.parse(localStorage.getItem('googleAccessToken')!).token).toBe('b');
    });
  });
});
