import { arc, pinLabel } from './map-geometry';
import { STYLES, STYLE_KEY, keyWorks, savedStyle } from './map-style';

describe('keyWorks', () => {
  it('until the key expires, and never without one', () => {
    const at = (day: string) => new Date(`${day}T12:00Z`);
    expect(keyWorks('key', '2027-12-23', at('2027-12-22'))).toBe(true);
    expect(keyWorks('key', '2027-12-23', at('2027-12-23'))).toBe(false);
    expect(keyWorks('', '2027-12-23', at('2027-12-22'))).toBe(false);
    expect(keyWorks('key', '', at('2027-12-22'))).toBe(false);
  });
});

describe('savedStyle', () => {
  afterEach(() => localStorage.clear());

  it('opens the last look, unless it is gone: satellite needs a key, which tests have none of', () => {
    expect(STYLES.map((s) => s.id)).toEqual(['positron', 'liberty', 'bright', 'dark', 'terrain']);
    localStorage.setItem(STYLE_KEY, 'satellite');
    expect(savedStyle(true)).toBe('positron');
    localStorage.setItem(STYLE_KEY, 'dark');
    expect(savedStyle(false)).toBe('dark');
    localStorage.setItem(STYLE_KEY, 'gone');
    expect(savedStyle(true)).toBe('positron');
  });
});

describe('pinLabel', () => {
  it('lists a shared pin\'s numbers, with three or more in a row as a range', () => {
    expect(pinLabel([4])).toBe('4');
    expect(pinLabel([2, 5])).toBe('2·5');
    expect(pinLabel([1, 2])).toBe('1·2');
    expect(pinLabel([1, 2, 3, 7])).toBe('1–3·7');
  });
});

describe('arc', () => {
  it('runs from a to b and bows to the right of the way', () => {
    const line = arc([0, 0], [0, 10], 0.15);
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]).toEqual([0, 10]);
    // Heading north, right is east
    expect(line[8][0]).toBeGreaterThan(0);
  });

  it('bows the way back to the other side, so there and back show apart', () => {
    expect(arc([0, 10], [0, 0], 0.15)[8][0]).toBeLessThan(0);
  });
});
