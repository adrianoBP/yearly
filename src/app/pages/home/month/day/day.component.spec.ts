import { Event } from '../../../../interfaces/event.interface';
import { DayComponent } from './day.component';

const iconFor = (...titles: string[]) => {
  const day = new DayComponent();
  day.events = titles.map((title) => ({ title, lane: 0 }) as Event);
  day.ngOnChanges();
  return day.icon;
};

describe('DayComponent icon', () => {
  it('matches keywords as whole words only', () => {
    expect(iconFor('Blockbuster night')).toBeUndefined();
    expect(iconFor('Restraint')).toBeUndefined();
    expect(iconFor('Bus to Milan')).toBe('🚌');
    expect(iconFor('Buses, then train')).toBe('🚌');
    expect(iconFor('Flights home')).toBe('✈️');
  });
});
