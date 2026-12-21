import { Component } from '@angular/core';
import moment from 'moment';
import * as lucide from 'lucide';
import { IconComponent } from '../../shared/icon/icon.component';
import { WindowParameters, WindowsService } from '../windows.service';

export interface TaskParameters extends WindowParameters {
  title: string;
  /** Minutes from midnight, from its calendar copy; null for a task with no time */
  at: number | null;
  done: boolean;
  /** Its id in Google Tasks' web links (tasks.google.com/task/<id>) */
  linkId: string;
  /** Deletes it once the sheet has closed, with the opener's undo */
  onDelete: () => void;
}

/**
 * A task's sheet, opened from its name in the day panel.
 * shortcut: read-only but for Delete, as Google's Tasks API can't set a task's time (see GoogleTasksService); once it
 * can, give it the event editor's fields here (title, notes, day, time with a 30-minute default) and save as they change.
 */
@Component({
  selector: 'app-task',
  imports: [IconComponent],
  templateUrl: './task.component.html',
  styleUrl: './task.component.css',
})
export class TaskComponent {
  closeIcon = lucide.X;
  trashIcon = lucide.Trash2;
  clockIcon = lucide.Clock;
  externalIcon = lucide.ExternalLink;

  parameters: TaskParameters;
  when: string;

  constructor(public windowsService: WindowsService) {
    this.parameters = this.windowsService.getOpenedWindow()?.parameters as TaskParameters;
    const { date, at } = this.parameters;
    const day = moment(date).format('dddd D MMMM');
    this.when = at == null ? `${day}, no time` : `${day}, ${moment(date).startOf('day').add(at, 'minutes').format('HH:mm')}`;
  }

  get link(): string {
    return `https://tasks.google.com/task/${this.parameters.linkId}`;
  }

  delete() {
    this.windowsService.back();
    this.parameters.onDelete();
  }
}
