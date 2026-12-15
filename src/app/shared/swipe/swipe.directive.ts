import { Directive, ElementRef, NgZone, OnDestroy, inject, output } from '@angular/core';

/** Far enough sideways, and mostly sideways, to be a swipe rather than a scroll or a tap */
const MIN_PX = 60;

/** Touch: holding still this long (ms) picks something up to drag */
export const LONG_PRESS_MS = 400;

/** Was this touch meant for something else: a drag (touch-action: none) or a text box */
function claimed(target: Element | null, host: Element): boolean {
  for (let el = target; el && el !== host; el = el.parentElement) {
    if (el.matches('input, textarea, [contenteditable]') || getComputedStyle(el).touchAction === 'none') return true;
  }
  return false;
}

/** 1 for a swipe left (forward), -1 for a swipe right, 0 for anything else */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < MIN_PX || Math.abs(dx) < 2 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** Touch only (a mouse drags, it doesn't swipe): `<div (appSwipe)="go($event)">` gets 1 or -1 */
@Directive({ selector: '[appSwipe]' })
export class SwipeDirective implements OnDestroy {
  appSwipe = output<1 | -1>();

  private el: HTMLElement = inject(ElementRef).nativeElement;
  private start: { x: number; y: number } | null = null;

  private onStart = (e: TouchEvent) => {
    const t = e.touches[0];
    this.start = e.touches.length === 1 && !claimed(e.target as Element, this.el) ? { x: t.clientX, y: t.clientY } : null;
  };
  private onEnd = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    const step = this.start && swipeStep(t.clientX - this.start.x, t.clientY - this.start.y);
    this.start = null;
    if (step) this.zone.run(() => this.appSwipe.emit(step));
  };
  private onCancel = () => (this.start = null);
  /** Something inside held the touch for itself (a long-press drag): not a swipe */
  private onMove = (e: TouchEvent) => {
    if (e.defaultPrevented) this.start = null;
  };

  constructor(private zone: NgZone) {
    // Passive and outside Angular: listening never holds up scrolling, nor re-renders on every touch
    zone.runOutsideAngular(() => {
      this.el.addEventListener('touchstart', this.onStart, { passive: true });
      this.el.addEventListener('touchmove', this.onMove, { passive: true });
      this.el.addEventListener('touchend', this.onEnd, { passive: true });
      this.el.addEventListener('touchcancel', this.onCancel, { passive: true });
    });
  }

  ngOnDestroy(): void {
    this.el.removeEventListener('touchmove', this.onMove);
    this.el.removeEventListener('touchstart', this.onStart);
    this.el.removeEventListener('touchend', this.onEnd);
    this.el.removeEventListener('touchcancel', this.onCancel);
  }
}
