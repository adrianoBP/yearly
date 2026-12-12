import { Event } from '../../../../interfaces/event.interface';
import { DayComponent, EVENT_ICONS } from './day.component';

const icon = (keyword: string) => EVENT_ICONS.find(([word]) => word === keyword)?.[1];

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
    expect(icon('bus')).toBeDefined();
    expect(iconFor('Bus to Milan')).toBe(icon('bus'));
    expect(iconFor('Buses, then train')).toBe(icon('bus'));
    expect(iconFor('Flights home')).toBe(icon('flight'));
  });
});
