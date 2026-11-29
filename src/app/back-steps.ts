/**
 * Steps the back gesture/button undoes one at a time (closing a panel, leaving add-event mode) before it leaves
 * the app. Each step adds a history entry that knows how many steps it sits on; going back to an entry undoes
 * the steps above it. Entries share the page's URL, so the router leaves them alone.
 */
const KEY = 'yearlyBackSteps';
const steps: (() => void)[] = [];
let listening = false;
let pendingBack = 0;

const depth = (): number => history.state?.[KEY] ?? 0;

function onPopState() {
  // pop() first, so an undo that ends its own step finds it gone and doesn't go back a second time
  while (steps.length > depth()) steps.pop()!();
}

/** Adds a step; call the returned function when it ends some other way (a close button, a save) */
export function pushBackStep(undo: () => void): () => void {
  // Added on first use, from a click, so zone.js runs the undos inside Angular's zone
  if (!listening) addEventListener('popstate', onPopState);
  listening = true;
  steps.push(undo);
  history.pushState({ ...history.state, [KEY]: steps.length }, '');
  return () => {
    const index = steps.indexOf(undo);
    if (index < 0) return;
    steps.splice(index, 1);
    // Entries count steps rather than name them, so dropping any one is undone by stepping back one entry.
    // Several ends at once (a save closing a panel and add mode) go back together: browsers drop repeated back()s
    if (pendingBack++ === 0)
      queueMicrotask(() => {
        history.go(-pendingBack);
        pendingBack = 0;
      });
  };
}
