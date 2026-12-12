import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { Day } from '../../../../interfaces/month.interface';
import { Event } from '../../../../interfaces/event.interface';
import { IconComponent } from '../../../../shared/icon/icon.component';
import * as lucide from 'lucide';

// Solid travel icons: Lucide only has outlines, so these are drawn here on its 24x24 grid
// (evenodd cuts out the windows and lights)
const solid = (d: string): lucide.IconNode => [['path', { d, fill: 'currentColor', stroke: 'none', 'fill-rule': 'evenodd' }]];
// Seen from above, turned 45° to fly up-right; a thin stroke rounds its corners
const PLANE: lucide.IconNode = [
  [
    'path',
    {
      d: 'M12 2c.9 0 1.5 1.2 1.5 2.5V9l7.5 4.5V16l-7.5-2.2V18l2 1.5V21L12 20l-3.5 1v-1.5l2-1.5v-4.2L3 16v-2.5L10.5 9V4.5C10.5 3.2 11.1 2 12 2z',
      transform: 'rotate(45 12 12)',
      fill: 'currentColor',
      'stroke-width': 1,
    },
  ],
];
// Sailboat: hull, mainsail and jib
const SHIP = solid('M3 16H21L18.5 20.5H5.5ZM11.2 2V14.5H4ZM12.8 4.5 20 14.5H12.8Z');
const TRAIN = solid(
  'M8 2h8a4 4 0 0 1 4 4v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a4 4 0 0 1 4-4zM7.5 5.5h9a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1zM9.7 14.5a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0zM16.7 14.5a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0zM8 19h2.4l-1.6 3H6.4zM13.6 19H16l1.6 3h-2.4z'
);
const BUS = solid(
  'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM7.5 6h9a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM9.2 14.5a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0zM17.2 14.5a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0zM6 19h3v1.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM15 19h3v1.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1z'
);

// Keyword in an event title -> icon. Order is the priority when several events match.
export const EVENT_ICONS: [string, lucide.IconNode][] = [
  ['flight', PLANE],
  ['ferry', SHIP],
  ['train', TRAIN],
  ['bus', BUS],
];

// Lines that fit under the day number; events in later lanes show as a "more" dot
const MAX_LANES = 3;

@Component({
  selector: 'app-day',
  templateUrl: './day.component.html',
  styleUrl: './day.component.css',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayComponent implements OnChanges {
  @Input({ required: true }) day!: Day;
  @Input() events: Event[] = [];
  @Input() isAddingEvent = false;
  @Output() dayClick = new EventEmitter<{ day: Day; mouseEvent: MouseEvent }>();
  /** The hovered day element, or null when the pointer leaves (days with events only) */
  @Output() hoverChange = new EventEmitter<HTMLElement | null>();

  // Only one icon per day due to space constraints
  icon?: lucide.IconNode;
  visibleEvents: Event[] = [];
  hasHiddenEvents = false;

  ngOnChanges(): void {
    this.visibleEvents = this.events.filter((event) => event.lane < MAX_LANES);
    this.hasHiddenEvents = this.visibleEvents.length < this.events.length;

    const matched = new Set<string>();
    for (const event of this.events) {
      const title = event.title?.toLowerCase() ?? '';
      // Per event, the keyword appearing first in the title wins
      let best: string | undefined;
      let bestIndex = Infinity;
      for (const [keyword] of EVENT_ICONS) {
        // Whole words only (plurals too), so "Blockbuster" isn't a bus
        const index = title.search(new RegExp(`(?<![\\p{L}\\p{N}])${keyword}(?:s|es)?(?![\\p{L}\\p{N}])`, 'u'));
        if (index > -1 && index < bestIndex) [best, bestIndex] = [keyword, index];
      }
      if (best) matched.add(best);
    }
    this.icon = EVENT_ICONS.find(([keyword]) => matched.has(keyword))?.[1];
  }
}
