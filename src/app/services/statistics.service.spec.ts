import { StatisticsService } from './statistics.service';
import { UtilService } from './util.service';

describe('StatisticsService', () => {
  const send = vi.fn().mockResolvedValue(new Response());
  const create = (serverUrl = 'https://api.example') => new StatisticsService({ serverUrl } as UtilService);

  beforeEach(() => {
    localStorage.clear();
    send.mockClear();
    vi.stubGlobal('fetch', send);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends nothing until allowed, then each name once a day', () => {
    const statistics = create();
    statistics.count('visit');
    statistics.setAnswer('no');
    statistics.count('visit');
    expect(send).not.toHaveBeenCalled();

    statistics.setAnswer('yes');
    statistics.count('visit');
    statistics.count('visit');
    statistics.count('search');
    expect(send.mock.calls.map(([url]) => url)).toEqual(['https://api.example/stats/visit', 'https://api.example/stats/search']);

    localStorage.setItem('statisticsSent', JSON.stringify({ day: '2026-01-01', names: ['visit'] }));
    create().count('visit');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('stops when the answer changes, and never sends without a server', () => {
    const statistics = create();
    statistics.setAnswer('yes');
    statistics.setAnswer(null);
    statistics.count('visit');
    localStorage.setItem('statistics', 'yes');
    create('').count('visit');
    expect(send).not.toHaveBeenCalled();
  });
});
