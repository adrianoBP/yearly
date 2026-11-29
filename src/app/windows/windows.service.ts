import { Injectable, NgZone } from '@angular/core';
import { withViewTransition } from '../view-transition';
import { pushBackStep } from '../back-steps';
import { EventsListParameters } from './events-list/events-list.component';
import { EditEventParameters } from './event-edit/event-edit.component';
import { LeavePlannerParameters } from './leave-planner/leave-planner.component';
import { YearReviewParameters } from './year-review/year-review.component';
import { AskCalendarParameters } from './ask-calendar/ask-calendar.component';

type WindowType = 'list-events' | 'edit-event' | 'leave-planner' | 'year-review' | 'ask-calendar';

export interface WindowParameters {
  date: Date;
}

export type WindowParametersType =
  | EventsListParameters
  | EditEventParameters
  | LeavePlannerParameters
  | YearReviewParameters
  | AskCalendarParameters;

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
  constructor(private ngZone: NgZone) {}

  windowQueue: Window[] = [];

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

    this.windowQueue.push(window);
  }

  getOpenedWindow(): Window | null {
    return this.windowQueue[this.windowQueue.length - 1] || null;
  }

  /** Panels sit on the first window's side (window-container), so they slide out that way (styles.css) */
  private get closeTransition(): string {
    return `panel-${this.windowQueue[0]?.side ?? 'left'}`;
  }

  closeWindow(closingParameters?: any): void {
    withViewTransition(this.ngZone, () => this.pop(true, closingParameters), this.closeTransition);
  }

  closeAllWindows(): void {
    withViewTransition(this.ngZone, () => {
      while (this.anyWindowOpen()) this.pop(true);
    }, this.closeTransition);
  }

  back(): void {
    withViewTransition(this.ngZone, () => this.pop(false), this.closeTransition);
  }

  backAllWindows(): void {
    if (!this.anyWindowOpen()) return;
    withViewTransition(this.ngZone, () => {
      while (this.anyWindowOpen()) this.pop(false);
    }, this.closeTransition);
  }

  // Pops the top window synchronously; the public methods animate it out
  private pop(isClose: boolean, closingParameters?: any): void {
    const closedWindow = this.windowQueue.pop();
    closedWindow?.endBackStep();
    if (isClose) closedWindow?.onCloseEvent?.(closingParameters);
    else closedWindow?.onBackEvent?.();
  }
}
