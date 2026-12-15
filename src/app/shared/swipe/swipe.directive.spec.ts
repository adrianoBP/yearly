import { swipeStep } from './swipe.directive';

describe('swipeStep', () => {
  it('goes forward on a swipe left and back on a swipe right', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, -10)).toBe(-1);
  });

  it('ignores taps, short moves and mostly vertical scrolls', () => {
    expect(swipeStep(0, 0)).toBe(0);
    expect(swipeStep(-40, 0)).toBe(0);
    expect(swipeStep(-80, 60)).toBe(0);
  });
});
