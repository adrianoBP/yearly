import { GoogleTasksService } from './tasks.service';

describe('GoogleTasksService deleting', () => {
  it("sets the task's deleted flag, leaves it out of its day, and undoing brings it back", async () => {
    const patches: { url: string; body: unknown }[] = [];
    // One list holding one task due on the day
    const auth = {
      makeRequest: async (url: string, method: string, body: unknown) => {
        if (method === 'patch') return patches.push({ url, body }), {};
        if (url.includes('/users/@me/lists')) return { items: [{ id: 'list1' }] };
        return {
          items: [
            { id: 'task1', title: 'Pay rent', status: 'needsAction', due: '2026-12-21T00:00:00.000Z', webViewLink: 'https://tasks.google.com/task/link1' },
          ],
        };
      },
    };
    const tasks = new GoogleTasksService(auth as any, { mockData: false } as any);
    const day = new Date(2026, 11, 21);

    expect((await tasks.day(day)).map((t) => t.id)).toEqual(['link1']);

    await tasks.setDeleted('link1', day, true);
    expect(patches).toEqual([{ url: 'https://tasks.googleapis.com/tasks/v1/lists/list1/tasks/task1', body: { deleted: true } }]);
    expect(await tasks.day(day)).toEqual([]);

    await tasks.setDeleted('link1', day, false);
    expect(patches[1].body).toEqual({ deleted: false });
    expect((await tasks.day(day)).map((t) => t.id)).toEqual(['link1']);
  });
});
