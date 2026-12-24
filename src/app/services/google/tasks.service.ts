import { Injectable } from '@angular/core';
import moment from 'moment';
import { Event } from '../../interfaces/event.interface';
import { UtilService } from '../util.service';
import { GoogleAuthService } from './auth.service';

interface GoogleTask {
  id: string;
  title: string;
  status: 'needsAction' | 'completed';
  /** A whole day: midnight UTC of the local date (Google Tasks keeps no time) */
  due?: string;
  webViewLink?: string;
}

/** A task as Google Tasks has it, by the id in its web link (the same id the calendar's copy links to) */
export interface DayTask {
  id: string;
  title: string;
  done: boolean;
}

interface FoundTask extends DayTask {
  listId: string;
  taskId: string;
  /** YYYY-MM-DD */
  due: string;
  deleted?: boolean;
}

/** Google's answer when the sign-in predates the Tasks permission */
export const NEEDS_TASKS_ACCESS = 'needs-tasks-access';

/** The id in the link Google puts in a calendar task's description (tasks.google.com/task/<id>) */
export const taskLinkId = (event: Event) => event.description?.match(/tasks\.google\.com\/task\/([\w-]+)/)?.[1] ?? null;

/**
 * Reads, ticks and deletes Google Tasks. Google copies only timed, one-off tasks into the calendar; tasks without a time
 * and repeating ones are only here. A calendar copy's real task is found by its web link among the day's tasks.
 *
 * shortcut: no editing yet, as the Tasks API can't read or write a task's time, only its date. Google's request for it
 * is https://issuetracker.google.com/issues/166896024. Once it can, add a setTime here (due with a time, and a
 * 30-minute default length if Google adds lengths) and turn the task sheet (windows/task) into an editor of title,
 * notes, day and time. Title and notes could be patched already (the plain `title` and `notes` fields) if wanted sooner.
 */
@Injectable({ providedIn: 'root' })
export class GoogleTasksService {
  private baseUrl = 'https://tasks.googleapis.com/tasks/v1';
  /** By link id; mock mode keeps its ticks here too */
  private found = new Map<string, FoundTask>();
  /** Days (YYYY-MM-DD) already fetched around, so each is asked for once */
  private loaded = new Set<string>();

  constructor(
    private googleAuthService: GoogleAuthService,
    private utilService: UtilService
  ) {}

  /** Every task due on the day (whether or not the calendar has a copy), and the ones around it for the copies */
  async day(date: Date): Promise<DayTask[]> {
    const day = moment(date).format('YYYY-MM-DD');
    if (!this.utilService.mockData && !this.loaded.has(day)) await this.load(day);
    return [...this.found.values()].filter((task) => task.due === day && !task.deleted);
  }

  /** Whether a task is done, once its day has been loaded */
  isDone(id: string): boolean | undefined {
    return this.found.get(id)?.done;
  }

  async setDone(id: string, date: Date, done: boolean): Promise<void> {
    // completed: null clears Google's completion date when un-ticking
    const task = await this.patch(id, date, done ? { status: 'completed' } : { status: 'needsAction', completed: null });
    task.done = done;
  }

  /**
   * Sets Google's deleted flag rather than calling tasks.delete (which sets the same flag), so undoing can clear it and
   * bring back the same task, its time included; a new copy couldn't have one, as the API can't set times
   */
  async setDeleted(id: string, date: Date, deleted: boolean): Promise<void> {
    const task = await this.patch(id, date, { deleted });
    task.deleted = deleted;
  }

  /** Mock mode keeps the change here only */
  private async patch(id: string, date: Date, body: object): Promise<FoundTask> {
    if (this.utilService.mockData) {
      if (!this.found.has(id)) this.found.set(id, { id, title: '', due: '', listId: '', taskId: id, done: false });
      return this.found.get(id)!;
    }
    if (!this.found.has(id)) await this.load(moment(date).format('YYYY-MM-DD'));
    const task = this.found.get(id);
    if (!task) throw "Couldn't find this task in Google Tasks";
    await this.request(`${this.baseUrl}/lists/${encodeURIComponent(task.listId)}/tasks/${encodeURIComponent(task.taskId)}`, 'patch', body);
    return task;
  }

  /** Signs in again so Google asks for the Tasks permission (the page leaves for Google and comes back) */
  allowAccess(): Promise<never> {
    // Google shows its permission screen anyway, and a refresh token kept so far doesn't cover Tasks
    return this.googleAuthService.signIn(this.googleAuthService.hourLong() !== 'later');
  }

  /** Every list's tasks due within a day of the date, so a calendar copy late at night still finds its task */
  private async load(day: string): Promise<void> {
    const dueMin = moment.utc(day).subtract(1, 'day').toISOString();
    const dueMax = moment.utc(day).add(2, 'day').toISOString();
    const lists = await this.request<{ items?: { id: string }[] }>(`${this.baseUrl}/users/@me/lists?maxResults=100`, 'get');
    await Promise.all(
      (lists.items ?? []).map(async (list) => {
        const params = new URLSearchParams({ dueMin, dueMax, showCompleted: 'true', showHidden: 'true', maxResults: '100' });
        const tasks = await this.request<{ items?: GoogleTask[] }>(`${this.baseUrl}/lists/${encodeURIComponent(list.id)}/tasks?${params}`, 'get');
        for (const task of tasks.items ?? []) {
          const id = task.webViewLink?.match(/\/task\/([\w-]+)/)?.[1];
          if (id)
            this.found.set(id, {
              id,
              title: task.title,
              done: task.status === 'completed',
              // The date as written: converting it to local time could move it a day
              due: task.due?.slice(0, 10) ?? '',
              listId: list.id,
              taskId: task.id,
            });
        }
      })
    );
    // Only once it worked, so a failure (say, before Tasks access is granted) is asked again next time
    this.loaded.add(day);
  }

  private async request<T>(url: string, method: 'get' | 'patch', body: any = null): Promise<T> {
    try {
      return await this.googleAuthService.makeRequest<T>(url, method, body);
    } catch (e) {
      // Signed in before Yearly asked for Tasks: Google says the token lacks the scope
      if (typeof e === 'string' && /insufficient.*scope/i.test(e)) throw NEEDS_TASKS_ACCESS;
      throw e;
    }
  }
}
