import { Injectable, Injector, signal } from '@angular/core';
import { Subject, debounceTime, merge } from 'rxjs';
import { GoogleAuthService } from './google/auth.service';
import { IntegrationsService } from './integrations.service';
import { DayRoutes, RouteChoices, SyncFile, mergeSync } from './sync';
import { UtilService } from './util.service';

const FILE_NAME = 'yearly-sync.json';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const ROUTES = 'routeChoices';

function loadRoutes(): RouteChoices {
  try {
    return JSON.parse(localStorage.getItem(ROUTES) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'error';
/** Where a day's route choices are: in Drive for the other devices, on their way there, or only on this device */
export type RouteSyncState = 'synced' | 'syncing' | 'local';

/** Keeps API keys, usage and the map's route choices in the hidden app folder of the user's own Google Drive */
@Injectable()
export class SyncService {
  constructor(
    private injector: Injector,
    private integrations: IntegrationsService,
    private utilService: UtilService
  ) {}

  // Signals behind plain properties, so OnPush templates showing them redraw when a sync ends
  private _status = signal<SyncStatus>('off');
  get status() {
    return this._status();
  }
  set status(value: SyncStatus) {
    this._status.set(value);
  }
  private _error = signal('');
  /** Google's reason for the last failure, first sentence only */
  get error() {
    return this._error();
  }
  set error(value: string) {
    this._error.set(value);
  }
  private started = false;
  private fileId: string | null = null;
  /** Syncs run one after another so two never write the file at once */
  private queue = Promise.resolve();
  private routesChanged = new Subject<void>();
  /** A change here that hasn't reached Drive yet */
  private pending = false;
  /** Fires when a sync brings route choices made on another device */
  readonly routesSynced = new Subject<void>();
  /** The route choices in Drive as of the last good sync */
  private routesOnDrive: RouteChoices = {};

  /** Null when the day has no saved choices */
  routeSyncState(day: string): RouteSyncState | null {
    const choice = this.routesFor(day);
    if (!choice) return null;
    if (this.routesOnDrive[day]?.at === choice.at) return 'synced';
    // Off: not signed in to Google, or the mock calendar
    return this.status === 'error' || this.status === 'off' ? 'local' : 'syncing';
  }

  /** A day's saved route choices, from this device or a synced one */
  routesFor(day: string): DayRoutes | undefined {
    return loadRoutes()[day];
  }

  /** Saves a day's route choices straight away; they reach Drive with the next sync */
  saveRoutes(day: string, choice: Omit<DayRoutes, 'at'>) {
    localStorage.setItem(ROUTES, JSON.stringify({ ...loadRoutes(), [day]: { ...choice, at: Date.now() } }));
    this.pending = true;
    this.routesChanged.next();
  }

  /** Pulls once and then pushes after every change; safe to call more than once */
  start() {
    if (this.started || this.utilService.mockData) return;
    this.started = true;
    this.integrations.changed.subscribe(() => (this.pending = true));
    merge(this.integrations.changed, this.routesChanged)
      .pipe(debounceTime(3000))
      .subscribe(() => this.sync());
    // Phones keep the app alive in the background: coming back to it pulls what other devices changed meanwhile,
    // and leaving it sends what's waiting, rather than losing it if the app is closed before the 3 s are up
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' || this.pending) this.sync();
    });
    this.sync();
  }

  /** Logging out: the next account to sign in here would otherwise copy these into its own Drive */
  forget() {
    this.integrations.forget();
    localStorage.removeItem(ROUTES);
  }

  sync(): Promise<void> {
    this.queue = this.queue.then(() => this.run());
    return this.queue;
  }

  private async run() {
    const auth = this.injector.get(GoogleAuthService);
    this.status = 'syncing';
    this.pending = false;
    try {
      this.fileId ??= await this.findFile(auth);
      const remote = this.fileId ? await auth.makeRequest<SyncFile>(`${DRIVE}/${this.fileId}?alt=media`, 'get', null, false) : null;
      // Logged out while Drive answered: saving now would bring back what logging out just removed
      if (!auth.isLoggedIn) return;
      const local = loadRoutes();
      const merged = mergeSync({ ...this.integrations.syncData(), routes: local }, remote, this.integrations.deviceId);
      this.integrations.applySync(merged);
      localStorage.setItem(ROUTES, JSON.stringify(merged.routes));
      if (JSON.stringify(merged.routes) !== JSON.stringify(local)) this.routesSynced.next();

      if (this.fileId == null) {
        const created = await auth.makeRequest<{ id: string }>(DRIVE, 'post', { name: FILE_NAME, parents: ['appDataFolder'] }, false);
        this.fileId = created.id;
      }
      // Coming back to the app often changes nothing: no need to write the same file again
      if (JSON.stringify(merged) !== JSON.stringify(remote)) {
        await auth.makeRequest(`${UPLOAD}/${this.fileId}?uploadType=media`, 'patch', merged, false);
      }
      this.routesOnDrive = merged.routes ?? {};
      this.status = 'synced';
      this.error = '';
    } catch (e) {
      // e.g. a sign-in from before Drive access was asked for, or the Drive API is off in the Google Cloud project
      console.warn('Sync failed', e);
      this.error = typeof e === 'string' ? e.split(/(?<=\.)\s/)[0] : '';
      this.status = 'error';
      // Tried again on the next change or return to the app
      this.pending = true;
    }
  }

  private async findFile(auth: GoogleAuthService): Promise<string | null> {
    const query = encodeURIComponent(`name='${FILE_NAME}'`);
    const result = await auth.makeRequest<{ files: { id: string }[] }>(
      `${DRIVE}?spaces=appDataFolder&q=${query}&fields=files(id)`,
      'get',
      null,
      false
    );
    return result.files[0]?.id ?? null;
  }
}
