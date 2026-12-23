import { layoutLanes, visibleRange } from './day-layout';
import { UndoStack, retry } from './undo-stack';

describe('UndoStack', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks before an undo that loses something, and keeps the step after a no', async () => {
    const ask = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    vi.stubGlobal('confirm', ask);
    const run = vi.fn().mockResolvedValue(undefined);
    const undo = new UndoStack(() => {}, () => {});
    undo.saved('Event moved', run);
    undo.saved('Event deleted', run, 'Guests are lost.');
    await undo.undo();
    expect([run.mock.calls.length, undo.steps.length]).toEqual([0, 2]);
    await undo.undo();
    await undo.undo();
    expect([run.mock.calls.length, undo.steps.length, ask.mock.calls.length]).toEqual([2, 0, 2]);
  });
});

describe('layoutLanes', () => {
  const block = (start: number, end: number) => ({ start, end, lane: 0, lanes: 1 });

  it('puts overlapping events side by side and leaves the rest full width', () => {
    const standup = block(570, 600);
    const review = block(585, 690);
    const lunch = block(750, 825);
    layoutLanes([lunch, review, standup]);
    expect([standup.lane, standup.lanes]).toEqual([0, 2]);
    expect([review.lane, review.lanes]).toEqual([1, 2]);
    expect([lunch.lane, lunch.lanes]).toEqual([0, 1]);
  });

  it('reuses a lane once its event has ended, within the same cluster', () => {
    const long = block(540, 720);
    const first = block(540, 600);
    const second = block(600, 660);
    layoutLanes([long, first, second]);
    expect(second.lane).toBe(first.lane);
    expect(long.lanes).toBe(2);
  });

  it('puts a short event beside the next one when its one-line height would reach it', () => {
    const lane = block(690, 720); // 11:30 - 12:00, drawn 40 minutes tall
    const market = block(720, 780);
    layoutLanes([lane, market], 40);
    expect([lane.lanes, market.lanes]).toEqual([2, 2]);
    expect(market.lane).not.toBe(lane.lane);
  });
});

describe('visibleRange', () => {
  it('shows 6:00 to 22:00 unless events fall outside, stretching to whole hours', () => {
    expect(visibleRange([{ start: 600, end: 660 }])).toEqual([360, 1320]);
    expect(visibleRange([{ start: 330, end: 390 }, { start: 1290, end: 1350 }])).toEqual([300, 1380]);
  });
});

describe('retry', () => {
  it('tries again until a save works, and gives up after the last try', async () => {
    let calls = 0;
    expect(await retry(async () => (++calls < 3 ? Promise.reject('blip') : 'ok'), 3, 0)).toBe('ok');
    expect(calls).toBe(3);
    calls = 0;
    await expect(retry(async () => (calls++, Promise.reject('down')), 3, 0)).rejects.toEqual('down');
    expect(calls).toBe(3);
  });
});
