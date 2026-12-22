import { ApplicationRef, Injectable, signal } from '@angular/core';
import { withViewTransition } from '../view-transition';
import { pushBackStep } from '../back-steps';
import { StatisticsService } from '../services/statistics.service';
import { EventsListParameters } from './events-list/events-list.component';
import { EditEventParameters } from './event-edit/event-edit.component';
import { LeavePlannerParameters } from './leave-planner/leave-planner.component';
import { YearReviewParameters } from './year-review/year-review.component';
import { RouteMapParameters } from './route-map/route-map.component';
import { TaskParameters } from './task/task.component';

type WindowType = 'list-events' | 'edit-event' | 'leave-planner' | 'year-review' | 'route-map' | 'task';

export interface WindowParameters {
  date: Date;
}

export type WindowParametersType =
  | EventsListParameters
  | EditEventParameters
  | LeavePlannerParameters
  | YearReviewParameters
  | RouteMapParameters
  | TaskParameters;

interface Window {
  type: WindowType;
  parameters?: WindowParametersType;
  side: 'left' | 'right';
  onCloseEvent?: ((closingParameters: any) => void) | null;
  onBackEvent?: (() => void) | null;
  /** Forgets this window's back step (back-steps.ts) */
  endBackStep: () => void;
}

@Injectable()
export class WindowsService {
  constructor(
    private appRef: ApplicationRef,
    private statistics: StatisticsService
  ) {}

  /** A signal, so whatever draws the windows (OnPush) redraws when one opens or closes */
  private queue = signal<Window[]>([]);

  get windowQueue(): Window[] {
    return this.queue();
  }

  anyWindowOpen(): boolean {
    return this.windowQueue.length > 0;
  }

  openWindow(
    type: WindowType,
    parameters?: WindowParametersType,
    side: 'left' | 'right' | null = 'left',
    onCloseEvent: ((closingParameters: any) => void) | null = null,
    onBackEvent: (() => void) | null = null
  ): void {
    if (side == null) {
      side = this.getOpenedWindow()?.side == null ? 'left' : this.getOpenedWindow()!.side;
    }

    const window: Window = {
      type,
      parameters: parameters,
      side,
      onCloseEvent: onCloseEvent,
      onBackEvent: onBackEvent,
      // The back gesture closes the top window rather than the app
      endBackStep: pushBackStep(() => this.back()),
    };

    this.queue.update((queue) => [...queue, window]);
    this.statistics.count(type);
  }

  /** Puts another window in the top one's place; its back step stays, as closing one and opening another would race */
  replaceWindow(type: WindowType, parameters?: WindowParametersType): void {
    this.queue.update((queue) => [...queue.slice(0, -1), { ...queue.at(-1)!, type, parameters }]);
  }

  getOpenedWindow(): Window | null {
    return this.windowQueue[this.windowQueue.length - 1] || null;
  }

  /** Panels sit on the first window's side (window-container), so they slide out that way (styles.css) */
  private get closeTransition(): string {
    return `panel-${this.windowQueue[0]?.side ?? 'left'}`;
  }

  closeWindow(closingParameters?: any): void {
    withViewTransition(this.appRef, () => this.pop(true, closingParameters), this.closeTransition);
  }

  closeAllWindows(): void {
    withViewTransition(this.appRef, () => {
      while (this.anyWindowOpen()) this.pop(true);
    }, this.closeTransition);
  }

  back(): void {
    withViewTransition(this.appRef, () => this.pop(false), this.closeTransition);
  }

  backAllWindows(): void {
    if (!this.anyWindowOpen()) return;
    withViewTransition(this.appRef, () => {
      while (this.anyWindowOpen()) this.pop(false);
    }, this.closeTransition);
  }

  // Pops the top window synchronously; the public methods animate it out
  private pop(isClose: boolean, closingParameters?: any): void {
    const closedWindow = this.windowQueue.at(-1);
    this.queue.update((queue) => queue.slice(0, -1));
    closedWindow?.endBackStep();
    if (isClose) closedWindow?.onCloseEvent?.(closingParameters);
    else closedWindow?.onBackEvent?.();
  }
}
