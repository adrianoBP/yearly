import { Injector } from '@angular/core';
import { Subject } from 'rxjs';
import { IntegrationsService } from './integrations.service';
import { SyncFile } from './sync';
import { SyncService } from './sync.service';
import { UtilService } from './util.service';

describe('SyncService routes', () => {
  let remote: SyncFile | null;
  let uploads: SyncFile[];
  let sync: SyncService;

  beforeEach(() => {
    localStorage.removeItem('routeChoices');
    remote = { keys: {}, usage: {} };
    uploads = [];
    // A Drive that already has the file, keeps what's uploaded, and answers reads with it
    const auth = {
      isLoggedIn: true,
      makeRequest: async (url: string, method: string, body: SyncFile) => {
        if (url.includes('spaces=appDataFolder')) return { files: [{ id: 'file' }] };
        if (method === 'get') return JSON.parse(JSON.stringify(remote));
        uploads.push(body);
        remote = body;
        return {};
      },
    };
    const integrations = {
      changed: new Subject<void>(),
      deviceId: 'phone',
      syncData: () => ({ keys: {}, usage: { phone: {} } }),
      applySync: () => {},
    } as unknown as IntegrationsService;
    sync = new SyncService({ get: () => auth } as unknown as Injector, integrations, { mockData: false } as UtilService);
  });

  afterEach(() => localStorage.removeItem('routeChoices'));

  it("brings another device's choices and says so", async () => {
    remote!.routes = { '2026-12-19': { mode: 'transit', legs: { x2: 'foot' }, at: 5 } };
    const synced = vi.fn();
    sync.routesSynced.subscribe(synced);
    await sync.sync();
    expect(sync.routesFor('2026-12-19')).toEqual({ mode: 'transit', legs: { x2: 'foot' }, at: 5 });
    expect(synced).toHaveBeenCalledTimes(1);
  });

  it("doesn't write the file again when nothing changed", async () => {
    await sync.sync();
    const writes = uploads.length;
    await sync.sync();
    expect(uploads.length).toBe(writes);
  });

  it('syncs when the app comes back into view', async () => {
    sync.start();
    await sync.sync();
    remote!.routes = { '2026-12-20': { mode: 'car', legs: {}, at: 9 } };
    document.dispatchEvent(new Event('visibilitychange'));
    // Only the sync the event started, not one of the test's own
    await sync['queue'];
    expect(sync.routesFor('2026-12-20')?.mode).toBe('car');
  });

  it('uploads a change made here, and says when it has', async () => {
    sync.start();
    await sync.sync();
    expect(sync.routeSyncState('2026-12-21')).toBeNull();
    sync.saveRoutes('2026-12-21', { mode: 'foot', legs: {} });
    expect(sync.routeSyncState('2026-12-21')).toBe('syncing');
    await sync.sync();
    expect(uploads.at(-1)?.routes?.['2026-12-21'].mode).toBe('foot');
    expect(sync.routeSyncState('2026-12-21')).toBe('synced');
  });

  it('says choices stay on this device while sync is off', () => {
    sync.saveRoutes('2026-12-22', { mode: 'car', legs: {} });
    expect(sync.routeSyncState('2026-12-22')).toBe('local');
  });
});
