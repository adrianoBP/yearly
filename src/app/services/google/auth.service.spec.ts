import { HttpService } from '../api/http.service';
import { StatisticsService } from '../statistics.service';
import { UtilService } from '../util.service';
import { GoogleAuthService } from './auth.service';

const CALENDAR = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';

describe('GoogleAuthService sign-in', () => {
  const server = vi.fn();
  const util = { serverUrl: 'https://api.example', googleLoginScopes: `${CALENDAR} https://www.googleapis.com/auth/tasks` } as UtilService;
  const comeBack = async (scope: string, state = 'mine') => {
    sessionStorage.setItem('googleSignIn', JSON.stringify({ state: 'mine', verifier: 'v' }));
    history.replaceState(null, '', `/?${new URLSearchParams({ state, code: 'c', scope })}`);
    const auth = new GoogleAuthService({} as HttpService, util, { query: '', counted: () => {} } as StatisticsService);
    await auth.completeSignIn();
    return auth;
  };

  beforeEach(() => {
    localStorage.clear();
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

  it("ignores a sign-in this tab didn't start", async () => {
    const auth = await comeBack(CALENDAR, 'someone-elses');
    expect(auth.isLoggedIn).toBe(false);
    expect(server).not.toHaveBeenCalled();
  });
});
