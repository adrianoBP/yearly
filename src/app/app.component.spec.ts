import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppComponent } from './app.component';
import { AuthService } from './services/api/auth.service';
import { UtilService } from './services/util.service';
import { WindowsService } from './windows/windows.service';

describe('AppComponent', () => {
  const windowOpen = signal(false);

  const setUp = (auth: Partial<AuthService> = { checkHour: () => {} }) => {
    const swUpdate = { isEnabled: true, versionUpdates: new Subject<{ type: string }>(), checkForUpdate: vi.fn().mockResolvedValue(false) };
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), { provide: SwUpdate, useValue: swUpdate }, { provide: WindowsService, useValue: { anyWindowOpen: windowOpen } }, { provide: AuthService, useValue: auth }, { provide: UtilService, useValue: new UtilService('1', false, 'id', 'scopes', '') }],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const card = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('[aria-labelledby="update-title"]');
    };
    return { fixture, swUpdate, card };
  };

  afterEach(() => vi.useRealTimers());

  it('looks for a new version when the app comes back on screen', () => {
    const { swUpdate } = setUp();

    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.visibilityState).toBe('visible');
    expect(swUpdate.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps looking for a new version while the app stays open', () => {
    vi.useFakeTimers();
    const { swUpdate } = setUp();

    vi.advanceTimersByTime(4 * 60_000);
    expect(swUpdate.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('says when a new version is ready, once no panel is open, until Later', () => {
    windowOpen.set(true);
    const { swUpdate, card } = setUp();
    swUpdate.versionUpdates.next({ type: 'VERSION_DETECTED' });
    swUpdate.versionUpdates.next({ type: 'VERSION_READY' });
    expect(card()).toBeNull();

    windowOpen.set(false);
    expect(card()?.textContent).toContain('A new version of Yearly is ready');

    card()!.querySelector('button')!.click();
    expect(card()).toBeNull();

    // The next deploy is news again
    swUpdate.versionUpdates.next({ type: 'VERSION_READY' });
    expect(card()).not.toBeNull();
  });

  it('reloads when another tab logs out, and not when it signs in or renews', () => {
    const reload = vi.spyOn(AppComponent.prototype, 'reload').mockImplementation(() => {});
    setUp();
    const stored = (key: string, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    stored('googleAccessToken', '{}');
    stored('googleSession', null);
    expect(reload).not.toHaveBeenCalled();
    stored('googleAccessToken', null);
    expect(reload).toHaveBeenCalledOnce();
    reload.mockRestore();
  });

  it('offers to stay signed in once no panel is open, and always when the sign-in ran out', () => {
    const hourLong = signal('ask');
    const needsSignIn = signal(false);
    const endsAt = signal<number | null>(null);
    const auth = {
      isLoggedIn: true,
      get hourLong() { return hourLong(); },
      get needsSignIn() { return needsSignIn(); },
      get endsAt() { return endsAt(); },
      notNow: vi.fn(),
      signIn: vi.fn(),
    };
    windowOpen.set(true);
    const { fixture } = setUp(auth);
    const buttons = () => {
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('[aria-labelledby="stay-title"] button')];
    };
    expect(buttons()).toEqual([]);

    windowOpen.set(false);
    buttons()[0].click();
    expect(auth.notNow).toHaveBeenCalledOnce();
    buttons()[1].click();
    expect(auth.signIn).toHaveBeenCalledExactlyOnceWith(true);

    hourLong.set('later');
    expect(buttons()).toEqual([]);
    endsAt.set(Date.now());
    expect(buttons().map((button) => button.textContent)).toEqual(['Not now', 'Extend by an hour', 'Stay signed in']);
    buttons()[1].click();
    expect(auth.signIn).toHaveBeenLastCalledWith();
    needsSignIn.set(true);
    windowOpen.set(true);
    expect(buttons().map((button) => button.textContent)).toEqual(['Sign in for an hour', 'Stay signed in']);
    windowOpen.set(false);
  });
});
