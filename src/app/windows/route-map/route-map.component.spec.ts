import { arc, pinLabel } from './route-map.component';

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
