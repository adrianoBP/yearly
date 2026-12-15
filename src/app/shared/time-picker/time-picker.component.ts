import { ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { placePopover } from '../date-picker/date-picker.component';

const pad = (n: number) => String(n).padStart(2, '0');

/** Times travel as 'HH:mm' strings, like <input type="time">; the list offers every quarter hour */
const SLOTS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

/** Reads what people type: 9, 930, 9:30, 9.30, 14h30, 2pm, 2:30 pm -> 'HH:mm', or null */
export function parseTime(text: string): string | null {
  const match = /^\s*(\d{1,2})(?:[:.h]?(\d{2}))?\s*(?:([ap])\.?m?\.?)?\s*$/i.exec(text);
  if (!match) return null;
  let hours = +match[1];
  const minutes = match[2] ? +match[2] : 0;
  if (match[3]) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (match[3].toLowerCase() === 'p' ? 12 : 0);
  }
  return hours < 24 && minutes < 60 ? `${pad(hours)}:${pad(minutes)}` : null;
}

/** The quarter hour closest to a time, as an index into the list */
const nearestSlot = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return Math.min(95, Math.round((hours * 60 + minutes) / 15));
};

let nextId = 0;

/** A time field that takes typing and opens a list of quarter hours (combobox pattern: focus stays in the field) */
@Component({
  selector: 'app-time-picker',
  templateUrl: './time-picker.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './time-picker.component.css',
})
export class TimePickerComponent {
  @Input() value: string | null = null;
  @Input() disabled = false;
  @Input() label = 'Time';
  @Output() valueChange = new EventEmitter<string>();

  @ViewChild('field', { static: true }) field!: ElementRef<HTMLInputElement>;
  @ViewChild('list', { static: true }) list!: ElementRef<HTMLElement>;

  readonly slots = SLOTS;
  readonly id = `time-picker-${nextId++}`;
  isOpen = false;
  /** Highlighted quarter hour, moved by the arrow keys and by typing */
  active = -1;

  constructor(private cdr: ChangeDetectorRef) {}

  open() {
    if (this.isOpen || this.disabled) return;
    this.active = this.value ? nearestSlot(this.value) : 36; // 09:00 when empty
    this.isOpen = true;
    this.cdr.detectChanges();
    const list = this.list.nativeElement;
    list.style.minWidth = `${this.field.nativeElement.offsetWidth}px`;
    list.showPopover();
    placePopover(this.field.nativeElement, list);
    this.scrollToActive('center');
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.list.nativeElement.hidePopover();
  }

  onInput() {
    const time = parseTime(this.field.nativeElement.value);
    if (!time) return;
    this.open();
    this.active = nearestSlot(time);
    this.scrollToActive('center');
  }

  onKey(event: KeyboardEvent) {
    const field = this.field.nativeElement;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.isOpen) return this.open();
      this.active = Math.min(95, Math.max(0, this.active + (event.key === 'ArrowDown' ? 1 : -1)));
      field.value = this.slots[this.active];
      this.scrollToActive('nearest');
    } else if (event.key === 'Enter') {
      event.preventDefault(); // never submits the editor's form half-typed
      this.commit();
      this.close();
    } else if (event.key === 'Escape' && this.isOpen) {
      event.preventDefault();
      event.stopPropagation(); // closes the list, not the editor
      field.value = this.value ?? '';
      this.close();
    }
  }

  pick(slot: string) {
    this.field.nativeElement.value = slot;
    this.commit();
    this.close();
  }

  /** Keeps a time it can read; anything else goes back to the last good value */
  commit() {
    const field = this.field.nativeElement;
    const time = parseTime(field.value);
    field.value = time ?? this.value ?? '';
    if (time && time !== this.value) {
      this.value = time;
      this.valueChange.emit(time);
    }
  }

  onBlur() {
    this.commit();
    this.close();
  }

  private scrollToActive(block: ScrollLogicalPosition) {
    this.cdr.detectChanges();
    this.list.nativeElement.querySelector('.active')?.scrollIntoView({ block });
  }
}
