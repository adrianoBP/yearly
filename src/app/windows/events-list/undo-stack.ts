import { NEEDS_TASKS_ACCESS } from '../../services/google/tasks.service';

/** Tries a save up to three times, waiting a little longer each time, so a blip on mobile data doesn't lose a change */
export async function retry<T>(save: () => Promise<T>, tries = 3, wait = 600): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save();
    } catch (e) {
      // Missing Tasks access won't fix itself
      if (attempt >= tries || e === NEEDS_TASKS_ACCESS) throw e;
      await new Promise((r) => setTimeout(r, wait * attempt));
    }
  }
}

/**
 * Every change made since the panel opened, newest last; each puts its change back on screen at once (before its
 * first await), then in Google. Undo takes them off one at a time.
 */
export class UndoStack {
  steps: { text: string; run: () => Promise<unknown>; warning?: string }[] = [];
  /** Saves run one after another, so an undo never lands in Google before the change it undoes */
  private saving: Promise<unknown> = Promise.resolve();

  /** say: shows a message with a tick; failed: tells of a save that still failed after retrying */
  constructor(
    private say: (text: string) => void,
    private failed: (e: unknown, error: string) => void
  ) {}

  /** Says what changed and adds it to the header's Undo (and Ctrl+Z); warning: what undoing can't bring back, asked about first */
  saved(text: string, run: () => Promise<unknown>, warning?: string) {
    this.steps.push({ text, run, warning });
    this.say(text);
  }

  async undo() {
    const step = this.steps.at(-1);
    if (!step || (step.warning && !confirm(`${step.warning}\n\nUndo anyway?`))) return;
    this.steps.pop();
    const saved = step.run();
    // Named, as the change may be on another day than the one shown
    this.say(`Undone: ${step.text}`);
    try {
      await saved;
    } catch (e) {
      this.failed(e, "Couldn't undo it in Google.");
    }
  }

  /** Saves in the background, after the saves before it; if it still fails after retrying, puts the screen back */
  sync<T>(save: () => Promise<T>, putBack: () => void): Promise<T> {
    const run = this.saving
      .catch(() => {})
      .then(() => retry(save))
      .catch((e) => {
        putBack();
        throw e;
      });
    this.saving = run;
    return run;
  }

  /** A change shown at once and saved in the background, with Undo; save sends whatever is on screen when it runs */
  change(text: string, apply: () => void, revert: () => void, save: () => Promise<unknown>, error: string) {
    apply();
    this.sync(save, revert).catch((e) => this.failed(e, error));
    this.saved(text, async () => {
      revert();
      await this.sync(save, apply);
    });
  }
}
