import { pushBackStep } from './back-steps';

/** Resolves after the next popstate, once back-steps.ts (listening since its first step) has handled it */
const popped = () => new Promise<void>((done) => addEventListener('popstate', () => setTimeout(done), { once: true }));

describe('Back steps', () => {
  it('undoes only the top step on back, and a step ended by hand takes its entry with it', async () => {
    const undone: string[] = [];
    pushBackStep(() => undone.push('add mode'));
    const endPanel = pushBackStep(() => undone.push('panel'));

    let next = popped();
    endPanel(); // e.g. the panel's close button: the app steps back over its entry itself
    await next;
    expect(undone).toEqual([]);

    next = popped();
    history.back();
    await next;
    expect(undone).toEqual(['add mode']);
  });
});
