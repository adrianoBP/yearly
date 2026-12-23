import { ServerService } from './server.service';
import { UtilService } from './util.service';

describe('ServerService', () => {
  const answer = vi.fn();
  const util = (address = 'https://api.example') => new UtilService('1', false, 'id', 'scopes', address);

  beforeEach(() => {
    sessionStorage.clear();
    answer.mockReset();
    vi.stubGlobal('fetch', answer);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('turns off what needs the server while it is down, and back on after', async () => {
    const app = util();
    const server = new ServerService(app);
    answer.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await server.check()).toBe(false);
    expect(server.down()).toBe(true);
    expect(app.serverUrl).toBe('');
    expect(app.serverAddress).toBe('https://api.example');

    server.hideNotice(true);
    expect(new ServerService(app).noticeHidden()).toBe(true); // Kept through a reload

    answer.mockResolvedValueOnce(new Response());
    expect(await server.check()).toBe(true);
    expect(app.serverUrl).toBe('https://api.example');
    expect(server.noticeHidden()).toBe(false); // The next outage is shown again
  });

  it("doesn't blame the server when this device is offline", async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answer.mockRejectedValue(new TypeError('Failed to fetch'));
    const server = new ServerService(util());
    await server.check();
    expect(server.down()).toBe(false);
  });

  it('is never down when no server is set up', async () => {
    const server = new ServerService(util(''));
    expect(await server.check()).toBe(false);
    expect(server.down()).toBe(false);
    expect(answer).not.toHaveBeenCalled();
  });
});
