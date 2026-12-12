import { parseTime } from './time-picker.component';

describe('parseTime', () => {
  it('reads the ways people type a time', () => {
    expect(parseTime('9')).toBe('09:00');
    expect(parseTime('930')).toBe('09:30');
    expect(parseTime('1430')).toBe('14:30');
    expect(parseTime('9:30')).toBe('09:30');
    expect(parseTime('9.30')).toBe('09:30');
    expect(parseTime('14h30')).toBe('14:30');
    expect(parseTime('2pm')).toBe('14:00');
    expect(parseTime('2:30 PM')).toBe('14:30');
    expect(parseTime('12am')).toBe('00:00');
    expect(parseTime('12 p.m.')).toBe('12:00');
  });

  it('rejects what is not a time', () => {
    expect(parseTime('')).toBeNull();
    expect(parseTime('25')).toBeNull();
    expect(parseTime('9:75')).toBeNull();
    expect(parseTime('13pm')).toBeNull();
    expect(parseTime('noon')).toBeNull();
  });
});
